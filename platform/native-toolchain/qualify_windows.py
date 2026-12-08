#!/usr/bin/env python3
"""Build and execute the pinned C++ provider with MSVC; retain original STEP.

This is a Windows-native, same-engine and analytic gate. It does not assert
independent CAD interoperability, browser qualification or owner acceptance.
An existing prefix is reusable only with its complete source/hash manifest.
"""
from __future__ import annotations
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
import time

from qualify import COMMIT, PIN, TOOLKITS, compare_geometry, sha256

SCHEMA = "intuit3d.windows-native-qualification/v1"
PREFIX_SCHEMA = "intuit3d.windows-occt-prefix/v1"
ANALYTIC_FIXTURES = (
    "occt8-circular-adaptor", "occt8-obround-mount",
    "occt8-stepped-support-voids", "occt8-stepped-bearing-collar",
)
NATIVE_SOURCE_FILES = (
    "native/occt8/plate_worker.cpp", "native/occt8/analytic_profile_v7.hxx",
    "native/occt8/CMakeLists.txt", "native/occt8_bridge.py",
    "native/occt8_analytic_contract.py", "native/process_supervision.py",
    "native/protocol.py", "native/plate_envelope.py", "native/occt8_cut_contract.py",
    "native/occt8_profile_contract.py", "native/occt8_orthogonal_contract.py",
    "native/occt8_linear_contract.py", "platform/native-toolchain/qualify_windows.py",
    "platform/native-toolchain/qualify.py", "native/occt8/part21_oracle.py",
    "native/examples/plate-two-holes.request.json",
    *[f"native/examples/{name}.request.json" for name in ANALYTIC_FIXTURES],
)


def source_identities(kernel_tree: Path) -> dict:
    return {name: sha256(kernel_tree / name) for name in NATIVE_SOURCE_FILES}


def analytic_contract(kernel_tree: Path):
    spec = importlib.util.spec_from_file_location(
        "intuit3d_windows_analytic_contract", kernel_tree / "native/occt8_analytic_contract.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def analytic_cases(kernel_tree: Path) -> list[tuple[str, dict]]:
    """Exact contract fixtures, explicitly separate from workbench specimens."""
    cases = []
    for name in ANALYTIC_FIXTURES:
        original = json.loads((kernel_tree / f"native/examples/{name}.request.json").read_text())
        for stage in ("initial", "retrospective-depth"):
            request = json.loads(json.dumps(original))
            request["requestId"] = f"windows.{name}.{stage}"
            request["exportStep"] = True
            if stage != "initial":
                before = request["profile"]["thickness"]
                request["profile"]["thickness"] += 5
                request["revision"] += 1
                for cut in request["cuts"]:
                    if cut["cutDepthMm"] == before:
                        cut["cutDepthMm"] = request["profile"]["thickness"]
            cases.append((name + "-" + stage, request))
    return cases


def compare_analytic_geometry(result: dict, request: dict, step: Path, contract) -> dict:
    contract.validate_analytic_request(request)
    core = {key: value for key, value in result.items()
            if key not in ("stepPath", "stepSha256", "stepVerification")}
    contract.validate_analytic_result(request, core)
    if result.get("stepVerification") != "occt-8.0.1-same-engine":
        raise ValueError("Analytic STEP same-engine receipt is absent")
    if Path(result.get("stepPath", "")).resolve() != step.resolve():
        raise ValueError("Analytic STEP path identity changed")
    size = step.stat().st_size if step.is_file() else 0
    if not 256 <= size <= 32 * 1024 * 1024 or sha256(step) != result.get("stepSha256"):
        raise ValueError("Original analytic STEP bytes/digest mismatch")
    with step.open("rb") as stream:
        if not stream.read(64).lstrip().startswith(b"ISO-10303-21;"):
            raise ValueError("Analytic STEP physical header is absent")
    return {"protocol": request["protocol"], "requestId": request["requestId"],
            "featureId": request["featureId"], "revision": request["revision"],
            "expected": contract.expected_analytic_metrics(request),
            "observed": {"source": result["source"], "stepReadback": result["stepReadback"]},
            "step": str(step.resolve()), "stepSha256": result["stepSha256"], "stepBytes": size,
            "proof": "actual_relocated_worker_plus_same_engine_analytic_v7",
            "authority": "native_contract_fixture_not_workbench_authoring",
            "independentCadInteroperability": False}


def blind_floor_negative_cases(kernel_tree: Path) -> list[tuple[str, dict]]:
    base = json.loads((kernel_tree / "native/examples/occt8-circular-adaptor.request.json").read_text())
    cases = []
    for kind in ("circle", "rectangle"):
        request = json.loads(json.dumps(base))
        request["requestId"] = "windows.raw.invalid-floor." + kind
        request["exportStep"] = True
        request["cuts"] = [next(cut for cut in request["cuts"] if cut["kind"] == kind)]
        request["cuts"][0]["cutDepthMm"] = request["profile"]["thickness"] - 1e-8
        cases.append(("invalid-floor-" + kind, request))
    return cases


def build_flags(prefix: Path) -> list[str]:
    return [
        "-DCMAKE_BUILD_TYPE=Release", f"-DCMAKE_INSTALL_PREFIX={prefix}",
        "-DBUILD_CPP_STANDARD=C++17", "-DBUILD_LIBRARY_TYPE=Shared",
        "-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreadedDLL",
        "-DINSTALL_DIR_BIN=bin", "-DINSTALL_DIR_LIB=lib",
        "-DINSTALL_DIR_INCLUDE=include/opencascade",
        "-DINSTALL_DIR_CMAKE=lib/cmake/opencascade",
        *[f"-DBUILD_MODULE_{name}=OFF" for name in (
            "FoundationClasses", "ModelingData", "ModelingAlgorithms",
            "ApplicationFramework", "DataExchange", "Visualization", "Draw")],
        f"-DBUILD_ADDITIONAL_TOOLKITS={';'.join(TOOLKITS)}",
        *[f"-DUSE_{name}=OFF" for name in (
            "TCL", "TK", "FREETYPE", "FREEIMAGE", "TBB", "VTK", "OPENVR",
            "RAPIDJSON", "DRACO", "FFMPEG", "EIGEN", "OPENGL", "XLIB")],
    ]


def verify_prefix(prefix: Path) -> dict:
    receipt = json.loads((prefix / "WINDOWS-SOURCE-MANIFEST.json").read_text())
    if receipt.get("schema") != PREFIX_SCHEMA or receipt.get("occtCommit") != COMMIT:
        raise ValueError("Windows OCCT cache has a different source identity")
    header = (prefix / "include/opencascade/Standard_Version.hxx").read_text()
    if not re.search(r'^\s*#define OCC_VERSION_COMPLETE "8\.0\.1"\s*$', header, re.M):
        raise ValueError("Windows OCCT header version mismatch")
    if (prefix / "RCS006_SOURCE_PIN.txt").read_text() != "".join(f"{k}={v}\n" for k,v in PIN.items()):
        raise ValueError("Windows OCCT source/build profile mismatch")
    files = receipt.get("files")
    if not isinstance(files, dict) or not files:
        raise ValueError("Windows OCCT manifest has no files")
    observed = {p.relative_to(prefix).as_posix() for p in prefix.rglob("*")
                if p.is_file() and p.name != "WINDOWS-SOURCE-MANIFEST.json"}
    if observed != set(files):
        raise ValueError("Windows OCCT prefix file inventory changed")
    for name, digest in files.items():
        path = prefix / name
        if not path.resolve().is_relative_to(prefix.resolve()) or sha256(path) != digest:
            raise ValueError(f"Windows OCCT prefix file changed: {name}")
    for name in TOOLKITS:
        if f"bin/{name}.dll" not in files or f"lib/{name}.lib" not in files:
            raise ValueError(f"Windows OCCT prefix lacks {name} DLL/import library")
        if (prefix / f"bin/{name}.dll").read_bytes()[:2] != b"MZ":
            raise ValueError(f"Windows OCCT toolkit is not a PE image: {name}")
    return receipt


def qualify(args) -> int:
    if args.output.exists():
        raise ValueError("Output already exists; retain prior failed evidence")
    args.output.mkdir(parents=True)
    report = {"schema": SCHEMA, "status": "BLOCKED", "nativeCppExecuted": False,
              "independentCadInteroperability": False, "windowsBrowserQualified": False,
              "ownerAccepted": False, "commands": [], "artifacts": [], "negativeControls": [],
              "unicodePath": {"status": "NOT_RUN", "qualified": False},
              "host": {"platform": sys.platform, "machine": platform.machine(),
                       "python": sys.version, "windows": platform.platform()}}

    def run(argv, *, env=None, stdin=None, limit=None, expected_returncode=0):
        index = len(report["commands"]) + 1
        log_name = f"command-{index:02d}.log"
        item = {"argv": [str(v) for v in argv], "log": log_name}
        report["commands"].append(item)
        start = time.perf_counter()
        # Stream build logs to disk; native bridge JSON is explicitly bounded.
        if stdin is None:
            with (args.output / log_name).open("wb") as log:
                result = subprocess.run(item["argv"], stdout=log, stderr=subprocess.STDOUT,
                                        env=env, check=False, timeout=limit or args.timeout)
            output = (args.output / log_name).read_bytes()
        else:
            result = subprocess.run(item["argv"], input=stdin, stdout=subprocess.PIPE,
                                    stderr=subprocess.STDOUT, env=env, check=False,
                                    timeout=limit or args.timeout)
            output = result.stdout
            (args.output / log_name).write_bytes(output)
        item.update(returncode=result.returncode, expectedReturncode=expected_returncode,
                    elapsedSeconds=time.perf_counter()-start)
        if result.returncode != expected_returncode:
            raise RuntimeError(f"Command failed; inspect {log_name}")
        return output.decode("utf-8", errors="replace").strip()

    try:
        if sys.platform != "win32":
            raise ValueError("MSVC execution requires Windows; source tests are a separate gate")
        if not shutil.which("cl") or not shutil.which("ninja"):
            raise ValueError("Run in an x64 MSVC developer environment with Ninja")
        source_sha = run(["git", "-C", args.kernel_tree, "rev-parse", "HEAD"])
        if not re.fullmatch("[0-9a-f]{40}", source_sha):
            raise ValueError("Cannot identify exact application source")
        if run(["git", "-C", args.kernel_tree, "status", "--porcelain", "--untracked-files=no"]):
            raise ValueError("Application tracked source changed before native build")
        report["sourceCommit"] = source_sha
        report["sourceFiles"] = source_identities(args.kernel_tree)
        report["occtCommit"] = COMMIT
        report["compiler"] = run(["cmd", "/d", "/c", "cl 2>&1 & exit /b 0"])
        if not args.prefix.exists():
            if not args.source or run(["git", "-C", args.source, "rev-parse", "HEAD"]) != COMMIT:
                raise ValueError("A clean exact pinned OCCT source checkout is required")
            if run(["git", "-C", args.source, "status", "--porcelain"]):
                raise ValueError("Pinned OCCT source is modified")
            build = args.output / "occt-build"
            run(["cmake", "-S", args.source, "-B", build, "-G", "Ninja", *build_flags(args.prefix)])
            run(["cmake", "--build", build, "--parallel", str(args.jobs)])
            run(["cmake", "--install", build])
            (args.prefix / "RCS006_SOURCE_PIN.txt").write_text("".join(f"{k}={v}\n" for k,v in PIN.items()))
            files = {p.relative_to(args.prefix).as_posix(): sha256(p)
                     for p in sorted(args.prefix.rglob("*")) if p.is_file()}
            (args.prefix / "WINDOWS-SOURCE-MANIFEST.json").write_text(json.dumps({
                "schema": PREFIX_SCHEMA, "occtCommit": COMMIT, "compiler": report["compiler"],
                "flags": build_flags(args.prefix), "files": files}, indent=2)+"\n")
        prefix_receipt = verify_prefix(args.prefix)
        report["prefixManifestSha256"] = sha256(args.prefix / "WINDOWS-SOURCE-MANIFEST.json")
        report["prefixCompiler"] = prefix_receipt["compiler"]
        worker_build = args.output / "worker-build"
        run(["cmake", "-S", args.kernel_tree / "native/occt8", "-B", worker_build,
             "-G", "Ninja", "-DCMAKE_BUILD_TYPE=Release",
             f"-DINTUIT3D_OCCT8_PREFIX={args.prefix}"])
        run(["cmake", "--build", worker_build, "--parallel", str(args.jobs)])
        build_records = [worker_build / name for name in (
            "CMakeCache.txt", "build.ninja", "CMakeFiles/rules.ninja")]
        build_records += sorted((worker_build / "CMakeFiles").glob("*/CMakeCXXCompiler.cmake"))
        report["workerBuildFiles"] = {path.relative_to(worker_build).as_posix(): sha256(path)
                                      for path in build_records}
        for path in build_records:
            retained = args.output / "worker-build-records" / path.relative_to(worker_build)
            retained.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, retained)
        worker = worker_build / "intuit3d_occt8_plate.exe"
        if worker.read_bytes()[:2] != b"MZ":
            raise ValueError("Native worker is not an actual Windows PE executable")
        runtime = args.output / "native-runtime"
        binary_dir = runtime / "bin"
        binary_dir.mkdir(parents=True)
        shutil.copy2(worker, binary_dir / worker.name)
        for dll in (args.prefix / "bin").glob("*.dll"):
            shutil.copy2(dll, binary_dir / dll.name)
        redist = Path(os.environ.get("VCToolsRedistDir", ""))
        crt_dirs = sorted(redist.glob("x64/Microsoft.VC*.CRT")) if redist.is_dir() else []
        if not crt_dirs:
            raise ValueError("MSVC x64 app-local redistributable CRT directory is unavailable")
        for dll in crt_dirs[-1].glob("*.dll"):
            shutil.copy2(dll, binary_dir / dll.name)
        licenses = runtime / "licenses"
        licenses.mkdir()
        if args.source:
            for name in ("LICENSE_LGPL_21.txt", "OCCT_LGPL_EXCEPTION.txt"):
                shutil.copy2(args.source / name, licenses / name)
        else:
            for name in ("LICENSE_LGPL_21.txt", "OCCT_LGPL_EXCEPTION.txt"):
                matches = list(args.prefix.rglob(name))
                if not matches: raise ValueError(f"Missing OCCT dependency license {name}")
                shutil.copy2(matches[0], licenses / name)
        (licenses / "MICROSOFT-CRT.txt").write_text(
            "App-local Microsoft Visual C++ Runtime DLLs from the Visual Studio x64 "
            "REDIST directory. These components remain Microsoft redistributables; "
            "no INTUIT3D project license is assigned to them.\n")
        relocated = binary_dir / worker.name
        env = dict(os.environ)
        env["PATH"] = os.pathsep.join(v for v in env.get("PATH", "").split(os.pathsep)
                                      if Path(v).resolve() != (args.prefix / "bin").resolve())
        fixture = json.loads((args.kernel_tree / "native/examples/plate-two-holes.request.json").read_text())
        for thickness in (8, 12):
            request = json.loads(json.dumps(fixture))
            request.update(requestId=f"windows.plate.{thickness}", revision=thickness)
            request["plate"]["thickness"] = thickness
            step = args.output / f"plate-{thickness}mm.step"
            response = run([sys.executable, args.kernel_tree / "native/occt8_bridge.py",
                            "--worker", relocated, "--step-output", step,
                            "--timeout", "60", "--part21-step-audit"], env=env,
                           stdin=json.dumps(request).encode(), limit=75)
            result = json.loads(response)
            (args.output / f"response-{thickness}mm.json").write_text(response+"\n")
            report["artifacts"].append(compare_geometry(result, request, step))
        contract = analytic_contract(args.kernel_tree)
        for name, request in analytic_cases(args.kernel_tree):
            contract.validate_analytic_request(request)
            request_path = args.output / f"{name}.request.json"
            request_path.write_text(json.dumps(request, indent=2)+"\n", encoding="utf-8")
            step = args.output / f"{name}.step"
            response = run([sys.executable, args.kernel_tree / "native/occt8_bridge.py",
                            "--worker", relocated, "--step-output", step,
                            "--timeout", "60"], env=env,
                           stdin=json.dumps(request).encode(), limit=75)
            result = json.loads(response)
            (args.output / f"{name}.response.json").write_text(response+"\n", encoding="utf-8")
            checked = compare_analytic_geometry(result, request, step, contract)
            checked.update(requestFile=request_path.name, requestSha256=sha256(request_path))
            report["artifacts"].append(checked)
        for name, request in blind_floor_negative_cases(args.kernel_tree):
            canonical = args.output / f"{name}.canonical.txt"
            # Intentionally bypass Python/JS validation: native admission must
            # reject the same numerical boundary before generating any STEP.
            canonical.write_text(contract.canonical_analytic_request(request), encoding="ascii")
            native_report, step = args.output / f"{name}.must-not-exist.json", args.output / f"{name}.must-not-exist.step"
            diagnostic = run([relocated, canonical, native_report, step], env=env,
                             limit=15, expected_returncode=2)
            if "blind cut leaves less than 0.000001 mm" not in diagnostic or native_report.exists() or step.exists():
                raise ValueError("Raw native floor boundary was not explicitly rejected without artifacts")
            report["negativeControls"].append({"case": name, "status": "PASS", "nativeExecuted": True,
                                               "requestSha256": sha256(canonical), "returncode": 2})
        # Non-ASCII user paths are an independent attempt, never an inferred
        # consequence of compiling under MSVC. A blocked attempt remains visible.
        unicode_root = args.output / "owner path-\u0394-\u96f6"
        unicode_root.mkdir()
        unicode_env = dict(env)
        unicode_env.update({name: str(unicode_root) for name in ("TMPDIR", "TEMP", "TMP")})
        name, request = analytic_cases(args.kernel_tree)[-1]
        request["requestId"] = "windows.unicode-path.counterbore"
        step = unicode_root / "bearing collar-\u0394.step"
        try:
            response = run([sys.executable, args.kernel_tree / "native/occt8_bridge.py",
                            "--worker", relocated, "--step-output", step, "--timeout", "60"],
                           env=unicode_env, stdin=json.dumps(request).encode(), limit=75)
            checked = compare_analytic_geometry(json.loads(response), request, step, contract)
            report["unicodePath"] = {"status": "PASS", "qualified": True, "artifact": checked}
        except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
            report["unicodePath"] = {"status": "BLOCKED", "qualified": False, "failure": str(error),
                                     "boundary": "non-ASCII native request/output paths are not qualified"}
        if source_identities(args.kernel_tree) != report["sourceFiles"]:
            raise ValueError("Native source changed during compilation or execution")
        report["nativeCppExecuted"] = True
        report["protocolsExecuted"] = [fixture["protocol"], contract.SCHEMA]
        report["workerSha256"] = sha256(relocated)
        manifest = {"schema": "intuit3d.windows-native-runtime/v1", "sourceCommit": source_sha,
                    "occtCommit": COMMIT, "worker": "bin/"+worker.name,
                    "workerSha256": report["workerSha256"], "nativeCppExecuted": True,
                    "sourceFiles": report["sourceFiles"], "workerBuildFiles": report["workerBuildFiles"],
                    "protocolsExecuted": report["protocolsExecuted"], "unicodePathQualified": report["unicodePath"]["qualified"],
                    "independentCadInteroperability": False,
                    "files": {p.relative_to(runtime).as_posix(): sha256(p)
                              for p in sorted(runtime.rglob("*")) if p.is_file()}}
        (runtime / "NATIVE-MANIFEST.json").write_text(json.dumps(manifest, indent=2)+"\n")
        report["nativeRuntime"] = str(runtime)
        report["status"] = "WINDOWS_NATIVE_ANALYTIC_PASS"
        return 0
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
        report["failure"] = f"{type(error).__name__}: {error}"
        return 2
    finally:
        (args.output / "qualification.json").write_text(json.dumps(report, indent=2)+"\n")
        print(json.dumps({"status": report["status"], "report": str(args.output / "qualification.json"),
                          "failure": report.get("failure")}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--kernel-tree", type=Path, required=True)
    parser.add_argument("--source", type=Path)
    parser.add_argument("--prefix", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--jobs", type=int, default=2)
    parser.add_argument("--timeout", type=int, default=7200)
    args = parser.parse_args()
    if not 1 <= args.jobs <= 8 or not 60 <= args.timeout <= 9000:
        parser.error("jobs must be 1..8 and timeout 60..9000 seconds")
    for key in ("kernel_tree", "source", "prefix", "output"):
        if getattr(args, key) is not None: setattr(args, key, getattr(args, key).resolve())
    raise SystemExit(qualify(args))
