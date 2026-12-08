#!/usr/bin/env python3
"""Independently extract and inspect a produced Windows ZIP without executing PE files."""
from __future__ import annotations
import argparse
import fnmatch
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import stat
import struct
import subprocess
import zipfile


def digest(data):
    return hashlib.sha256(data).hexdigest()


SOURCE_ROOTS = {"apps", "packages", "native", "tooling", "docs", "platform", "conformance", "evaluation"}
SOURCE_FILES = {"README.md", "AGENTS.md", "package.json", "package-lock.json"}
STAGING_IGNORES = ("node_modules", ".git", "__pycache__", "*.pyc", "browser-evidence*", "*.tsbuildinfo")
SHA256 = re.compile(r"[0-9a-f]{64}\Z")
COMMIT = re.compile(r"[0-9a-f]{40}\Z")


def public_source_inventory(repository, commit):
    """Apply the explicit stage-native.py copy policy to immutable Git blobs."""
    assert COMMIT.fullmatch(commit), "Expected immutable full public source commit"
    tree = subprocess.check_output(["git", "-C", str(repository), "ls-tree", "-rz", "--full-tree", commit])
    expected = {}
    for row in tree.split(b"\0"):
        if not row:
            continue
        meta, raw = row.split(b"\t", 1)
        mode, kind, object_id = meta.decode().split()
        name = raw.decode()
        parts = PurePosixPath(name).parts
        if name not in SOURCE_FILES and parts[0] not in SOURCE_ROOTS:
            continue
        if any(fnmatch.fnmatchcase(part, pattern) for part in parts for pattern in STAGING_IGNORES):
            continue
        assert kind == "blob" and mode in ("100644", "100755"), "Unsupported staged source mode: " + name
        expected[name] = object_id
    assert SOURCE_FILES <= expected.keys(), "Missing required public repository roots"
    return expected


def source_path_differences(files, expected):
    """The seal cannot authorize missing or injected public source by itself."""
    missing = sorted(set(expected) - set(files))
    extra = sorted(name for name in files if
                   (name in SOURCE_FILES or PurePosixPath(name).parts[0] in SOURCE_ROOTS)
                   and name not in expected and not name.startswith("apps/web/dist/"))
    return missing, extra


def inventory_member(prefix, name, files):
    assert isinstance(name, str) and name and "\\" not in name and "\0" not in name
    path = PurePosixPath(name)
    assert not path.is_absolute() and ".." not in path.parts and path.as_posix() == name
    assert all(":" not in part for part in path.parts)
    member = prefix + "/" + name
    assert member in files, "Runtime inventory refers outside the sealed package: " + member
    return member


def verify_hosted_originals(evidence, source_commit, worker_sha256):
    """Byte custody only. RUNTIME reconstruction and independent CAD are separate."""
    directory = evidence / "extracted-mechanical"
    report_bytes = (directory / "NATIVE-PACKAGE-RESULTS.json").read_bytes()
    executed = json.loads(report_bytes)
    assert executed["format"] == "intuit3d.extracted-windows-native-package/v1"
    assert executed["status"] == "EXTRACTED_WINDOWS_NATIVE_PASS" and executed["failures"] == []
    assert executed["sourceCommit"] == source_commit and executed["nativeWorkerSha256"] == worker_sha256
    assert executed["platform"] == "win32" and executed["arch"] == "x64" and executed["nativeCppExecuted"] is True
    assert executed["independentCadInteroperability"] is False and executed["ownerAccepted"] is False
    assert len(executed["entries"]) == 30
    records, stages, names = [], {}, set()
    for entry in executed["entries"]:
        assert re.fullmatch(r"[a-z][a-z0-9-]{0,63}", entry["id"])
        assert entry["stage"] in ("initial", "edited", "reopened")
        label = entry["id"] + "-" + entry["stage"]
        assert label not in names, "Duplicate hosted capture: " + label
        names.add(label)
        stages.setdefault(entry["id"], set()).add(entry["stage"])
        assert entry["stepFile"] == label + ".step" and entry["witnessFile"] == label + ".witness.txt"
        for key in ("stepSha256", "archiveSha256", "witnessSha256"):
            assert SHA256.fullmatch(entry[key]), "Invalid hosted hash: " + label
        archive = (directory / (label + ".i3d-model.json")).read_bytes()
        step = (directory / entry["stepFile"]).read_bytes()
        witness = (directory / entry["witnessFile"]).read_bytes()
        receipt_bytes = (directory / (label + ".receipt.json")).read_bytes()
        receipt = json.loads(receipt_bytes)
        assert digest(step) == entry["stepSha256"], "Original hosted STEP changed: " + label
        assert digest(archive) == entry["archiveSha256"], "Original hosted archive changed: " + label
        assert digest(witness) == entry["witnessSha256"], "Original hosted witness changed: " + label
        assert receipt["format"] == "intuit3d.source-bound-step-receipt" and receipt["version"] == 1
        assert receipt["sourceCommit"] == source_commit and receipt["source"]["archiveSha256"] == entry["archiveSha256"]
        assert receipt["step"]["sha256"] == entry["stepSha256"]
        assert receipt["producer"]["backend"] == "OCCT-cxx-8.0.1" and receipt["producer"]["occtVersion"] == "8.0.1"
        assert receipt["producer"]["requestId"] == "windows.package." + label
        assert receipt["result"]["artifact"]["sha256"] == entry["stepSha256"]
        assert receipt["result"]["artifact"]["bytes"] == len(step)
        records.append({"label": label, "stepSha256": entry["stepSha256"], "stepBytes": len(step),
                        "archiveSha256": entry["archiveSha256"], "witnessSha256": entry["witnessSha256"],
                        "receiptSha256": digest(receipt_bytes)})
    assert len(stages) == 10 and all(s == {"initial", "edited", "reopened"} for s in stages.values())
    for suffix in (".step", ".i3d-model.json", ".receipt.json", ".witness.txt"):
        assert {p.name for p in directory.iterdir() if p.name.endswith(suffix)} == {label + suffix for label in names}
    return {"sourceCommit": source_commit, "nativeWorkerSha256": worker_sha256, "originalStepCaptures": 30,
            "platform": executed["platform"], "reportSha256": digest(report_bytes), "byteVerifiedCaptures": records}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--expected-sha256", required=True)
    parser.add_argument("--source-commit", required=True)
    parser.add_argument("--repository", required=True, type=Path)
    parser.add_argument("--native-evidence", required=True, type=Path)
    args = parser.parse_args()
    assert SHA256.fullmatch(args.expected_sha256) and digest(args.archive.read_bytes()) == args.expected_sha256
    assert COMMIT.fullmatch(args.source_commit)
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
            member = inventory_member(prefix, name, seal["files"])
            assert digest((destination / member).read_bytes()) == expected, name
    worker_member = inventory_member("native-runtime", native["worker"], seal["files"])
    assert digest((destination / worker_member).read_bytes()) == native["workerSha256"]
    for name, expected in native["sourceFiles"].items():
        assert seal["files"][name]["sha256"] == expected, name
    report["nativeWorkerSha256"] = native["workerSha256"]
    report["unicodePathQualified"] = native["unicodePathQualified"]
    report["portableRuntimeVersions"] = {"node": portable["node"]["version"], "python": portable["python"]["version"]}

    expected_sources = public_source_inventory(args.repository, args.source_commit)
    missing, extra = source_path_differences(seal["files"], expected_sources)
    report["missingPublicSourceFiles"], report["unexpectedSourceFiles"] = missing, extra
    report["expectedPublicSourceFiles"] = len(expected_sources)
    require(not missing, "Package omits required public source files")
    require(not extra, "Package includes untracked source outside generated apps/web/dist")
    checked_sources = 0
    for name, object_id in expected_sources.items():
        if name not in seal["files"]:
            continue
        original = subprocess.check_output(["git", "-C", str(args.repository), "cat-file", "blob", object_id])
        supplied = (destination / name).read_bytes()
        checked_sources += 1
        if original != supplied:
            report["sourceDifferences"].append({"path": name, "gitBytesSha256": digest(original),
                "packagedBytesSha256": digest(supplied), "newlineConversionOnly": supplied.replace(b"\r\n", b"\n") == original})
    report["gitSourceFilesChecked"] = checked_sources
    require(checked_sources == len(expected_sources), "Incomplete public source inspection")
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
    report["hostedExecution"] = verify_hosted_originals(args.native_evidence, args.source_commit, native["workerSha256"])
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
