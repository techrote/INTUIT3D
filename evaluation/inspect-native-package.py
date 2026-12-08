#!/usr/bin/env python3
"""Independently extract and inspect a produced Windows ZIP without executing PE files."""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import stat
import struct
import subprocess
import zipfile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--expected-sha256", required=True)
    parser.add_argument("--source-commit", required=True)
    parser.add_argument("--repository", required=True, type=Path)
    parser.add_argument("--native-evidence", required=True, type=Path)
    args = parser.parse_args()
    assert len(args.expected_sha256) == 64 and digest(args.archive.read_bytes()) == args.expected_sha256
    assert len(args.source_commit) == 40
    args.output.mkdir(parents=True, exist_ok=False)
    destination = args.output / "extracted"
    destination.mkdir()
    report = {"format": "intuit3d.independent-portable-inspection/v1", "status": "RUNNING",
              "archive": args.archive.name, "archiveSha256": args.expected_sha256,
              "sourceCommit": args.source_commit, "executedWindowsHere": False,
              "inspection": "original ZIP extraction, complete inventory, public Git source and PE architecture",
              "failures": [], "sourceDifferences": [], "peImages": []}
    failures = report["failures"]

    def require(ok, message):
        if not ok:
            failures.append(message)

    with zipfile.ZipFile(args.archive) as archive:
        assert len(archive.infolist()) <= 20000
        assert sum(i.file_size for i in archive.infolist()) <= 1_000_000_000
        members = {}
        folded = set()
        for entry in archive.infolist():
            raw = entry.filename
            assert "\\" not in raw and "\0" not in raw
            path = PurePosixPath(raw)
            assert not path.is_absolute() and ".." not in path.parts
            assert all(":" not in part for part in path.parts)
            assert not stat.S_ISLNK(entry.external_attr >> 16)
            if entry.is_dir():
                continue
            name = path.as_posix()
            assert name not in members and name.casefold() not in folded
            members[name] = entry
            folded.add(name.casefold())
        seal = json.loads(archive.read(members["EVALUATION-MANIFEST.json"]))
        assert seal["schema"] == "intuit3d-evaluation-bundle/v1"
        assert seal["source"]["repository"] == "techrote/INTUIT3D"
        assert seal["source"]["commit"] == args.source_commit
        assert seal["target"]["platform"] == "win32" and seal["target"]["arch"] == "x64"
        assert set(members) == set(seal["files"]) | {"EVALUATION-MANIFEST.json"}
        assert len(seal["files"]) == seal["fileCount"]
        for name, entry in sorted(members.items()):
            data = archive.read(entry)
            if name != "EVALUATION-MANIFEST.json":
                wanted = seal["files"][name]
                assert len(data) == wanted["bytes"] and digest(data) == wanted["sha256"], name
            target = destination / name
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as stream:
                stream.write(data)
        report["verifiedFileCount"] = len(seal["files"])
        report["extractedBytes"] = sum(i.file_size for i in members.values())
        report["sealSha256"] = digest((destination / "EVALUATION-MANIFEST.json").read_bytes())

    native = json.loads((destination / "native-runtime/NATIVE-MANIFEST.json").read_text())
    portable = json.loads((destination / "runtime/PORTABLE-RUNTIMES.json").read_text())
    assert native["schema"] == "intuit3d.windows-native-runtime/v1"
    assert native["sourceCommit"] == args.source_commit and native["nativeCppExecuted"] is True
    assert native["occtCommit"] == "b8f597c677811d1f9f4d8a97f5ae2825c0353a42"
    assert "intuit3d/kernel/analytic-profile-v7" in native["protocolsExecuted"]
    assert portable["schema"] == "intuit3d.portable-runtimes/v1"
    assert portable["platform"] == "win32" and portable["arch"] == "x64"
    for prefix, inventory in [("native-runtime", native["files"]), ("runtime", portable["files"])]:
        for name, wanted in inventory.items():
            expected = wanted if isinstance(wanted, str) else wanted["sha256"]
            assert digest((destination / prefix / name).read_bytes()) == expected, name
    assert digest((destination / "native-runtime" / native["worker"]).read_bytes()) == native["workerSha256"]
    for name, expected in native["sourceFiles"].items():
        assert seal["files"][name]["sha256"] == expected, name
    report["nativeWorkerSha256"] = native["workerSha256"]
    report["unicodePathQualified"] = native["unicodePathQualified"]
    report["portableRuntimeVersions"] = {"node": portable["node"]["version"], "python": portable["python"]["version"]}

    tree = subprocess.check_output(["git", "-C", str(args.repository), "ls-tree", "-rz", "--full-tree", args.source_commit])
    checked_sources = 0
    for line in tree.split(b"\0"):
        if not line:
            continue
        meta, raw = line.split(b"\t", 1)
        mode, kind, object_id = meta.decode().split()
        name = raw.decode()
        if kind != "blob" or name not in seal["files"]:
            continue
        original = subprocess.check_output(["git", "-C", str(args.repository), "cat-file", "blob", object_id])
        supplied = (destination / name).read_bytes()
        checked_sources += 1
        if original != supplied:
            report["sourceDifferences"].append({"path": name, "gitBytesSha256": digest(original),
                "packagedBytesSha256": digest(supplied), "newlineConversionOnly": supplied.replace(b"\r\n", b"\n") == original})
    report["gitSourceFilesChecked"] = checked_sources
    require(checked_sources > 500, "Incomplete public source inspection")
    require(not report["sourceDifferences"], "Packaged source differs byte-for-byte from its public Git commit")
    for staged, source in [("Start INTUIT3D.cmd", "evaluation/Start-Native-INTUIT3D.cmd"),
                           ("START-HERE.md", "evaluation/START-NATIVE-HERE.md")]:
        assert (destination / staged).read_bytes() == (destination / source).read_bytes()

    for path in sorted(destination.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in (".exe", ".dll", ".pyd"):
            continue
        data = path.read_bytes()
        assert data[:2] == b"MZ" and len(data) > 256, path
        offset = struct.unpack_from("<I", data, 0x3c)[0]
        assert offset + 26 <= len(data) and data[offset:offset+4] == b"PE\0\0", path
        machine = struct.unpack_from("<H", data, offset + 4)[0]
        magic = struct.unpack_from("<H", data, offset + 24)[0]
        assert machine == 0x8664 and magic == 0x20b, path
        report["peImages"].append({"path": path.relative_to(destination).as_posix(),
                                    "sha256": digest(data), "bytes": len(data), "architecture": "PE32+ AMD64"})

    retained = destination / "packages/workflow-runtime/evidence/intent-first-002/mechanical-topology"
    originals = json.loads((retained / "qualification.json").read_text())
    for entry in originals["records"]:
        require(digest((retained / (entry["label"] + ".step")).read_bytes()) == entry["stepSha256"],
                "Retained original STEP identity changed: " + entry["label"])
        require(digest((retained / (entry["label"] + ".model.json")).read_bytes()) == entry["archiveSha256"],
                "Retained original semantic archive identity changed: " + entry["label"])
    executed = json.loads((args.native_evidence / "extracted-mechanical/NATIVE-PACKAGE-RESULTS.json").read_text())
    assert executed["status"] == "EXTRACTED_WINDOWS_NATIVE_PASS" and not executed["failures"]
    assert executed["sourceCommit"] == args.source_commit and executed["nativeWorkerSha256"] == native["workerSha256"]
    assert len(executed["entries"]) == 30
    report["hostedExecution"] = {"sourceCommit": executed["sourceCommit"], "nativeWorkerSha256": native["workerSha256"],
        "originalStepCaptures": len(executed["entries"]), "platform": executed["platform"],
        "reportSha256": digest((args.native_evidence / "extracted-mechanical/NATIVE-PACKAGE-RESULTS.json").read_bytes())}
    report["status"] = "FAIL" if failures else "INDEPENDENT_PORTABLE_INSPECTION_PASS"
    (args.output / "INSPECTION.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({"status": report["status"], "sourceCommit": args.source_commit,
                      "files": report["verifiedFileCount"], "gitSources": checked_sources,
                      "sourceDifferences": len(report["sourceDifferences"]), "peImages": len(report["peImages"]),
                      "failures": failures}))
    if failures:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
