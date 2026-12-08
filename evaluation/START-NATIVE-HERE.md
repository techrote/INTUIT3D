# INTUIT3D portable native evaluator

**Experimental / Draft / HOLD.** This package contains the source-matched web
application, Windows x64 Node and Python runtimes, a genuine MSVC-built pinned
OCCT 8.0.1 C++ provider, and editable mechanical examples. It requires no npm,
Python, compiler or OCCT installation on the evaluator's computer.

## Start and pair

1. Extract the entire ZIP into a writable local folder. Keep every subfolder.
2. Double-click **Start INTUIT3D.cmd** and keep its console open.
3. When `LOCAL_CAD_WORKBENCH_READY` appears, open
   [http://127.0.0.1:5173](http://127.0.0.1:5173) in a current browser.
4. In **Local native STEP**, copy the local provider URL and session pairing
   token from the console. The token stays local and is not saved in projects.
5. Open an archive from **Mechanical-Projects**, select its named body, edit a
   dimension, and use **Build pinned evidence** to evaluate the current source
   and download its original STEP together with the source-bound receipt.

Stop with Ctrl+C. The next start creates a new pairing token. Keep the token
out of screenshots and support logs. The service binds only to loopback;
neither models nor native requests require a cloud service.

## What to exercise

The examples include shaft collars, a bearing cup, a counterbored bearing
collar, a bolt flange, an obround tie link, an electronics cradle, an instrument
bezel, a tool block, an index disk and a sensor carrier. Each has an initial
archive and a retrospectively edited archive. These archives hold semantic
sketches, dimensions, parameters and feature dependencies. They reconstruct
native geometry when evaluated; saved preview geometry is not authoritative.

Create a body with the mechanical tools; add a blind or through cut to an
explicitly selected body; edit the earlier profile or a named depth parameter;
try the direct sketch handles; remove a sketch source and explicitly choose a
repair candidate; exercise undo/redo and save/reopen. At every stage inspect
whether the UI says preview, pending, failed, stale or current native result.
Use the ordinary file picker for archive opening and the browser download
controls for STEP and evidence ZIPs.

## Qualification boundaries

`EVALUATION-MANIFEST.json` records the exact application commit and every shipped
file. `native-runtime/NATIVE-MANIFEST.json` records the compiled native worker,
OCCT pin and runtime DLL hashes. The launcher checks executable identity,
runtime inventory and source-bound adapters before opening the local provider.
These custody checks do not by themselves prove geometric correctness.

The accompanying CI evidence records actual Windows native execution and
extracted-package tests separately from Linux independent CAD verification.
Read the recorded results; absence of a result is not a pass. Browser tests on
hosted machines do not constitute physical owner acceptance on your hardware.

Supported mechanical operations are deliberately bounded. New bodies use
circle, annular, rectangular or horizontal obround profiles. The selected
native body can have supported disjoint circular/rectangular blind and
through cuts, or an explicitly concentric annular counterbore. Unsupported
contacts and ambiguous references refuse with diagnostics. General solid
union/intersection, freeform fillets, assemblies and arbitrary 3D face-based
sketching are not admitted by this candidate.

## If startup fails

Extract the full package again into a short writable local path. Do not copy a
different worker or DLL over the recorded runtime. A hash mismatch must be
investigated; the launcher does not bypass it. Antivirus quarantine, browser
WebGL availability and local process restrictions can affect startup. Preserve
the exact error, package checksum and source commit when reporting a failure.
The independently extracted-package campaign records the tested path and
runtime; other hardware and paths remain evaluator checks.
