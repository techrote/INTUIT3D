# Engineering specimen catalogue (bounded evaluation)

This catalogue uses the existing blank INTENT document, accepted SKETCH contour
and hole transactions, and RUNTIME's explicit extrusion and targeted cut.
It does not introduce a second model authority. It deliberately restricts its
first eight examples to single-body rectangular through-bore components
rather than pretending that the plate-v1 provider can export assemblies,
recesses, bent flanges, curved outer contours or stepped solids.

The Windows evaluation ZIP includes **Specimens/**, containing eight initial
and eight retrospectively edited .i3d-model.json files, and CATALOGUE.json.
Open an archive using the normal model-backed Workbench Open/Replace flow.
Try editing the outline, undo/redo, saving, reopening and changing the
extrusion depth. The edited archive widens the original by 10 mm while
retaining its authored bore coordinates and semantic body identity.

Catalogue entries: mounting plate, motor-foot adapter, fixture plate,
instrument panel, spacer plate, bearing retainer, cable-gland panel, and
sensor mount. The index records dimensions, nominal body count, centred
bore positions and independent analytic volume in mm³. The sketch origin
is the lower-left of the authored rectangle; the plate-v1 export is centred.

**Evidence distinction:** The bundled archives and their checks are source
and analytic evidence only. They are not STEP files and do not establish
native execution, mouse authoring, Firefox acceptance or general CAD
accuracy. No mock geometry is shipped.

From a locked development checkout (Node 22, npm ci):

    node tooling/cad-specimen-catalogue.mjs --source-only ./new-specimens
    node tooling/cad-specimen-catalogue.mjs --verify ./new-specimens

The generator refuses an existing output directory. Verification checks
digests, canonical reopen and actual analytic reconstruction. The root test
suite also exercises all eight from-empty retrospective workflows and an
atomic self-intersecting-contour refusal.

## Optional actual pinned Linux native campaign

Use the already verified offline OCCT 8.0.1 executable and separately
compiled non-OCCT AnvilCAD probe. See platform/native-toolchain/README.md.
Set the absolute canonical executable paths and independently verified binary
SHA-256 values in INTUIT3D_OCCT8_WORKER, INTUIT3D_OCCT8_WORKER_SHA256,
INTUIT3D_ANVIL_STEP_PROBE and INTUIT3D_ANVIL_PROBE_SHA256. Never use archive
hashes as executable hashes. Run from a clean tracked source checkout:

    node tooling/cad-specimen-catalogue.mjs --native ./new-native-evidence

The runner demands the real authenticated pinned local provider, captures
the original/edited/reopened source archives and actual STEP bytes, validates
the native plate metrics against authored dimensions and sends the same
current STEP to the independent importer. It retains per-specimen receipts,
binary/source provenance and any failures. A failed run remains failed;
no OCP or synthetic fallback. This campaign is NOT a Windows-native or
graphical proof. Neither the generator nor the native runner changes the
application's source, provider authority, or STEP acceptance policy.

## Cumulative native campaign

The fresh-build `native-cad-catalogue.yml` workflow compiles the exact candidate
OCCT worker against pinned OCCT 8.0.1 and the independent probe against pinned
AnvilCAD source. It executes the from-empty RUNTIME donor and all eight
specimens in initial, edited and reopened states using those actual executables.
It publishes receipts and build provenance even on failure; no old Actions
artifact or synthetic provider substitutes for physical execution. The catalogue
also analytically checks the independent probe's fixed material/void ray
locations before the physical campaign. The large gland bore is located at
100 mm in the authored sketch so the edited specimen's fixed material rays
remain inside material. Browser and Windows-native qualification remain separate.

The fresh native campaign also packages and installs the compiled Linux worker
using the existing offline archive tooling and independently checks the original
whole-edge pointer-edited Chromium STEP and earlier wrong-geometry negative.
Per-specimen receipts include native/custody and independent import timing.
In the Workbench, expand **Topology / Body Repair** to view the current fenced
reference inventory. A wrong-body cut can be repaired only by explicitly choosing
its single existing authored body writer; the result remains pending native.
The current plate provider does not supply face/edge successor observations.

## Windows Firefox source-only qualification

The evaluation workflow now launches actual stock Firefox through a test-only
Selenium dependency on the independently extracted Windows evaluator. It uses
real pointer clicks, native keyboard interactions, OS filesystem downloads,
archive reopen, explicit wrong-body repair and undo/redo. It never calls a
mock or real provider; successful source authoring does not establish Windows
native geometry, independent STEP, or the owner's hardware acceptance.
