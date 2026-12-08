#!/usr/bin/env python3
"""Stage Windows-specific portable runtimes and the exact qualified native build."""
from __future__ import annotations
import argparse
import hashlib
import json
import platform
from pathlib import Path
import shutil
import subprocess
import sys
import urllib.request


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def fetch_text(url):
    if not url.startswith("https://"):
        raise ValueError("Runtime provenance requires HTTPS")
    with urllib.request.urlopen(url, timeout=120) as response:
        data=response.read(2_000_001)
    if len(data)>2_000_000:
        raise ValueError("Unexpected oversized runtime provenance")
    return data


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source",type=Path,required=True)
    parser.add_argument("--qualification",type=Path,required=True)
    parser.add_argument("--stage",type=Path,required=True)
    parser.add_argument("--node",type=Path,required=True)
    args=parser.parse_args()
    if sys.platform!="win32" or platform.machine().lower() not in ("amd64","x86_64"):
        raise ValueError("Portable Windows staging requires actual Windows x64")
    source=args.source.resolve(); stage=args.stage.resolve(); node=args.node.resolve()
    commit=subprocess.check_output(["git","-C",source,"rev-parse","HEAD"],text=True).strip()
    if subprocess.check_output(["git","-C",source,"status","--porcelain","--untracked-files=no"],text=True).strip():
        raise ValueError("Source must be clean before staging")
    report=json.loads((args.qualification/"qualification.json").read_text())
    if report.get("sourceCommit")!=commit or report.get("status")!="WINDOWS_NATIVE_ANALYTIC_PASS" or report.get("nativeCppExecuted") is not True:
        raise ValueError("Native qualification does not match this exact source")
    native=args.qualification/"native-runtime"
    native_manifest=json.loads((native/"NATIVE-MANIFEST.json").read_text())
    if native_manifest["sourceCommit"]!=commit:
        raise ValueError("Relocated native runtime source mismatch")
    for name,digest in native_manifest["files"].items():
        if sha(native/name)!=digest:
            raise ValueError("Native runtime changed before packaging: "+name)
    stage.mkdir(parents=True,exist_ok=False)
    ignore=shutil.ignore_patterns("node_modules",".git","__pycache__","*.pyc","browser-evidence*","*.tsbuildinfo")
    for name in ("apps","packages","native","tooling","docs","platform","conformance","evaluation"):
        shutil.copytree(source/name,stage/name,ignore=ignore)
    for name in ("README.md","AGENTS.md","package.json","package-lock.json"):
        shutil.copy2(source/name,stage/name)
    shutil.copytree(native,stage/"native-runtime")
    shutil.copy2(source/"evaluation/START-NATIVE-HERE.md",stage/"START-HERE.md")
    shutil.copy2(source/"evaluation/Start-Native-INTUIT3D.cmd",stage/"Start INTUIT3D.cmd")
    runtime=stage/"runtime";node_dir=runtime/"node";python_dir=runtime/"python"
    node_dir.mkdir(parents=True);python_dir.mkdir()
    node_version=subprocess.check_output([node,"-p","process.versions.node"],text=True).strip()
    if node_version.split(".")[0]!="22":
        raise ValueError("This package is qualified with Node 22 only")
    sums_url=f"https://nodejs.org/dist/v{node_version}/SHASUMS256.txt"
    sums=fetch_text(sums_url);expected={line.split()[1]:line.split()[0] for line in sums.decode().splitlines() if len(line.split())==2}
    if sha(node)!=expected.get("win-x64/node.exe"):
        raise ValueError("Installed Node differs from official Windows x64 release checksum")
    shutil.copy2(node,node_dir/"node.exe")
    (node_dir/"SHASUMS256.txt").write_bytes(sums)
    license_url=f"https://raw.githubusercontent.com/nodejs/node/v{node_version}/LICENSE"
    (node_dir/"LICENSE.txt").write_bytes(fetch_text(license_url))
    python_root=Path(sys.base_prefix)
    shutil.copy2(Path(sys.executable),python_dir/"python.exe")
    for dll in python_root.glob("*.dll"):
        shutil.copy2(dll,python_dir/dll.name)
    license_path=python_root/"LICENSE.txt"
    if not license_path.is_file():
        raise ValueError("Installed Python distribution has no license")
    shutil.copy2(license_path,python_dir/"LICENSE.txt")
    python_ignore=shutil.ignore_patterns("site-packages","__pycache__","*.pyc","test","tests","idlelib","tkinter","ensurepip","_tkinter.pyd")
    for name in ("Lib","DLLs"):
        shutil.copytree(python_root/name,python_dir/name,ignore=python_ignore)
    # DLL-adjacent _pth isolates imports from ambient PYTHONPATH/user packages.
    (python_dir/f"python{sys.version_info.major}{sys.version_info.minor}._pth").write_text(
        "Lib\nDLLs\n.\n../../native\n",encoding="ascii")
    files={p.relative_to(runtime).as_posix():sha(p) for p in sorted(runtime.rglob("*")) if p.is_file()}
    manifest={"schema":"intuit3d.portable-runtimes/v1","platform":"win32","arch":"x64",
              "node":{"version":node_version,"sha256":sha(node_dir/"node.exe"),"officialChecksums":sums_url,"licenseSource":license_url},
              "python":{"version":platform.python_version(),"sha256":sha(python_dir/"python.exe"),
                        "distribution":"actual actions/setup-python installation, copied standard library and extension modules; no site packages"},
              "files":files}
    (runtime/"PORTABLE-RUNTIMES.json").write_text(json.dumps(manifest,indent=2)+"\n")
    print(json.dumps({"status":"WINDOWS_NATIVE_STAGE_CREATED","sourceCommit":commit,"stage":str(stage),"runtimeFiles":len(files),
                      "nativeWorkerSha256":native_manifest["workerSha256"],"node":node_version,"python":platform.python_version()}))


if __name__=="__main__":main()
