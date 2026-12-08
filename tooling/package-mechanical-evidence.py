#!/usr/bin/env python3
"""Package original semantic archives, STEP bytes and qualification without regeneration."""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import zipfile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("evidence", type=Path)
    parser.add_argument("previews", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--browser", type=Path)
    parser.add_argument("--browser-independent", type=Path)
    args = parser.parse_args()
    results = json.loads((args.evidence / "RESULTS.json").read_text())
    assert results["status"] == "MECHANICAL_NATIVE_INDEPENDENT_PASS" and not results["failures"]
    assert len(results["captures"]) == 3 * len(results["passed"])
    for item in results["files"]:
        name = PurePosixPath(item["file"])
        assert not name.is_absolute() and ".." not in name.parts
        assert digest((args.evidence / name).read_bytes()) == item["sha256"], name
    previews = json.loads((args.previews / "PREVIEWS.json").read_text())
    assert previews["sourceCommit"] == results["sourceCommit"]
    for item in previews["files"]:
        assert digest((args.previews / item["file"]).read_bytes()) == item["sha256"]
    captures = results["captures"]
    ray_count = sum(c["independent"]["materialRays"] for c in captures)
    assert all(c["independent"]["status"] == "ACCEPT" for c in captures)
    assert all(n["status"] == "PASS" for n in results["negativeControls"])
    rows = []
    for capture in captures:
        if capture["stage"] != "initial":
            continue
        want = capture["expected"]
        rows.append(f'| {capture["id"].replace("-", " ").title()} | '
                    f'{want["widthMm"]:g} × {want["heightMm"]:g} × {want["depthMm"]:g} | '
                    f'{want["volumeMm3"]:.6f} |')
    readme = f"""# INTUIT3D — editable mechanical specimen collection

**Experimental / Draft / HOLD. No production admission or physical owner acceptance.**

This collection preserves actual semantic CAD projects and their original pinned
OCCT 8.0.1 C++ STEP exports. The native campaign source is
`{results['sourceCommit']}`. These files were authored through INTUIT3D semantic
sketch, extrusion, cut, parameter and history APIs; they were not constructed as
standalone demonstration solids directly in OCCT.

## Open and edit

Use the cumulative INTUIT3D workbench from Draft PR #358 or a source-matched
experimental evaluator. Open a `Projects/Initial/*.i3d-model.json` file through
the ordinary project-open control. Select its named mechanical body. Edit the
profile dimensions, extrusion depth or individual cuts in the workbench.
`Projects/Edited/` contains the retrospective result of each saved history.

The edit campaign changes an earlier profile dimension, introduces a named
depth parameter retrospectively, exercises undo and redo, reorders an independent
parameter operation, breaks and explicitly repairs a cut-body reference, saves
the complete semantic history and reconstructs it after reopening. The full
original reopened archive is preserved under `Evidence/Native-Linux/`.

Exact evaluation requires the paired pinned native provider. The browser preview
remains provisional. Export is explicitly scoped to the selected named body;
it is not a claim that an entire multi-body document was exported.

## Designs and initial dimensions

All dimensions use millimetres. Volumes below come from the independent analytic
specimen definitions, not a fit to the native result.

| Design | Initial bounding dimensions (mm) | Expected volume (mm³) |
| --- | --- | ---: |
{chr(10).join(rows)}

## What passed

The source-bound campaign passed {len(results['passed'])} distinct designs,
{len(captures)} original STEP imports (initial, edited and reopened),
{ray_count:,} material/void witness rays and {len(results['negativeControls'])}
negative controls. Original STEP bytes were imported by the separately compiled
non-OCCT AnvilCAD witness, pinned at
`50c053840933c92d598976e837e63ccd7626c312`.

The witness checks one solid, unit scale, imported topology, volume, area,
centroid, second moments and distributed material/void samples. Its existing
fixed numerical thresholds were retained. Native B-rep validity, dimensions and
same-engine STEP readback are recorded separately. The PNG and STL previews are
derived tessellations of these original STEP imports; they are not exact geometry
or manufacturing drawings.

Negative controls cover a wrong target, altered STEP identity, a source revision
changing in flight, a cutter wholly inside an existing void, and each initial
solid tested against its edited witness. A passing specimen campaign does not
establish universal STEP interoperability, machining tolerances or fitness for
a physical application.

## Contents and original identities

- `Projects/`: convenient initial and retrospectively edited semantic archives.
- `STEP/`: the original initial, edited and reopened exact exports.
- `Previews/`: geometry-derived PNGs and their STEP-bound identity manifest.
- `Evidence/Native-Linux/`: every original campaign file, including archives,
  provider receipts, analytic witnesses, native metrics, timings, negative
  controls and independent-import logs.
- `Evidence/Browser/` and `Evidence/Browser-Independent/`, when present: original
  ordinary-workbench downloads and the separate import of those exact bytes.
- `MANIFEST.json`: SHA-256 and byte length of every other archive member.

Native worker SHA-256: `{results['workerSha256']}`.
Independent probe SHA-256: `{results['probeSha256']}`.
`Evidence/Native-Linux/RUN.json` records source pins and native source-file hashes.
Each capture in `RESULTS.json` binds its source archive, STEP and witness.
No original artifact bytes were regenerated or rewritten during packaging.

## Modelling boundary

This collection qualifies supported circle, annulus, rectangle and obround
extrusions, disjoint circular and rectangular through or blind cuts, and the
explicit concentric counterbore case. Fixed contact and thin-floor boundaries
are enforced. Generic intersecting cutters, arbitrary booleans, fillets,
revolutions, angled solids and full face/edge identity are not established by
this collection. Consult the cumulative Draft PR for the exact current scope.

Repository: https://github.com/techrote/INTUIT3D
Cumulative Draft PR: https://github.com/techrote/INTUIT3D/pull/358
"""
    entries = {"README.md": readme.encode()}

    def collect(root, prefix):
        for path in sorted(root.rglob("*")):
            if path.is_symlink():
                raise ValueError(f"Symlink refused: {path}")
            if path.is_file():
                relative = path.relative_to(root).as_posix()
                if any(part.startswith(".") for part in PurePosixPath(relative).parts):
                    continue
                entries[f"{prefix}/{relative}"] = path.read_bytes()

    collect(args.evidence, "Evidence/Native-Linux")
    collect(args.previews, "Previews")
    for capture in captures:
        stem = f'{capture["id"]}-{capture["stage"]}'
        step = (args.evidence / (stem + ".step")).read_bytes()
        archive = (args.evidence / (stem + ".i3d-model.json")).read_bytes()
        assert digest(step) == capture["stepSha256"]
        assert digest(archive) == capture["archiveSha256"]
        entries[f'STEP/{capture["stage"].title()}/{capture["id"]}.step'] = step
        if capture["stage"] != "reopened":
            entries[f'Projects/{capture["stage"].title()}/{capture["id"]}.i3d-model.json'] = archive
    if args.browser:
        collect(args.browser, "Evidence/Browser")
    if args.browser_independent:
        independent = json.loads((args.browser_independent / "INDEPENDENT-RESULT.json").read_text())
        assert independent["status"] == "BROWSER_MULTIBODY_SELECTED_STEP_INDEPENDENT_PASS"
        assert digest((args.browser_independent / "current.step").read_bytes()) == independent["stepSha256"]
        assert digest((args.browser_independent / "current.archive.json").read_bytes()) == independent["archiveSha256"]
        collect(args.browser_independent, "Evidence/Browser-Independent")
    manifest = {
        "format": "intuit3d.mechanical-delivery/v1", "sourceCommit": results["sourceCommit"],
        "status": "EXPERIMENTAL_HOLD", "originalArtifactsPreserved": True,
        "specimens": len(results["passed"]), "nativeStepCaptures": len(captures),
        "independentMaterialRays": ray_count,
        "files": [{"path": name, "bytes": len(data), "sha256": digest(data)}
                  for name, data in sorted(entries.items())]
    }
    entries["MANIFEST.json"] = (json.dumps(manifest, indent=2) + "\n").encode()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(args.output, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for name, data in sorted(entries.items()):
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, data, compresslevel=6)
    with zipfile.ZipFile(args.output) as archive:
        assert archive.testzip() is None
        for item in manifest["files"]:
            data = archive.read(item["path"])
            assert len(data) == item["bytes"] and digest(data) == item["sha256"]
    checksum = digest(args.output.read_bytes())
    args.output.with_suffix(args.output.suffix + ".sha256").write_text(checksum + "  " + args.output.name + "\n")
    print(json.dumps({"file": str(args.output), "bytes": args.output.stat().st_size,
                      "sha256": checksum, "members": len(entries), "sourceCommit": results["sourceCommit"]}))


if __name__ == "__main__":
    main()
