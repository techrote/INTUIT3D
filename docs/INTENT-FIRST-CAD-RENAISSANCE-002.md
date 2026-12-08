# INTENT-FIRST-CAD-RENAISSANCE-002

Experimental / Draft / HOLD. Owner-authorized bounded ChatGPT Pro mission,
8 December 2026, with one parent and exactly three actual specialists.
No scheduled-worker changes, Codex launch, merge or owner acceptance.

## Integrated implementation and disposition

The cumulative experimental candidate is [Draft PR #358](https://github.com/techrote/INTUIT3D/pull/358),
branch `intuit/integration/intent-first-cad-renaissance-002`. Checkpoint eight is
`d3f1c768aa0e8d4ad97940064b6a600e50ed3c1b`, tree
`755b530c3ff02c4f4c32c684d59e078d2348a00e`. It contains the original #356 donor
reconciliation and all three mission specialists' integrated implementations.
This document records implemented contracts and explicitly identified evidence;
the PR's final qualification ledger records subsequent exact-head runs and
downloadable delivery identities. A pass at one SHA is not a pass at another.

| Layer | Implemented behavior | Explicit boundary |
| --- | --- | --- |
| SKETCH / FEATUREOPS / KERNEL | Native analytic-profile v7: circles, annuli, supported closed line/arc profiles, internal circular voids, named-body extrusion, disjoint circular/rectangular blind and through cuts, explicit concentric counterbores | Bounded axial solids; at most 16 admitted cuts. No new general solid union/intersection, revolve, fillet, arbitrary angled feature or associative pattern claim |
| INTENT / MODEL | Durable source profile and body identity, retrospective named depth bindings, dependency-preserving independent history movement, semantic topology bookmarks and transactional explicit repair | No kernel face index, triangulation or cached observation becomes model authority |
| RUNTIME | Source/revision/body fencing, isolated body invalidation, explicit missing-profile repair, native-result revocation on source or selected-body changes, canonical archive replay | Native observations are memory-only and must be rebuilt after reopening |
| WORKBENCH | Ordinary circle/annulus/rectangle/obround authoring, named body and cut controls, numeric edits, direct handles, parameter controls, source and bookmark repair, dependency navigation, orthographic/perspective cameras, selected-body native export | Viewport remains an explicitly labelled semantic tessellation preview, not the exact B-rep |
| PLATFORM | Actual MSVC OCCT 8.0.1 build and relocation, Windows x64 portable Node/Python/native runtime, integrity-checked launcher, private loopback pairing, process lifetime containment | Hosted Windows and extracted-package browser execution are distinct from owner hardware acceptance |

The useful vertical slice is complete for the bounded mechanical operations:
ordinary UI authoring produces semantic source; explicit dependency contracts
derive the native request; earlier edits revoke old observations and exports;
archives reconstruct the source; genuine C++ executes the requested body; and
the original STEP can be independently imported. The archive can contain
multiple bodies, while each current STEP transaction explicitly exports only
its selected body. Repeated holes in the specimens are individually authored
cuts, not an unimplemented associative feature-pattern node.

## Exact geometry and failure boundaries

OCCT is pinned to 8.0.1 source
`b8f597c677811d1f9f4d8a97f5ae2825c0353a42`. The native provider builds exact
wires/faces/solids and applies admitted cuts; it retains source and reimported
B-rep validity, body count, bounds, volume, area and cylindrical-support
observations. Unsupported contacts, intersecting cutters, insufficient blind
floors and ambiguous annular recess intent fail explicitly. The fixed
1e-6 mm separation/floor boundary is not increased to make a fixture pass.
The new counterbore must be explicitly concentric with exactly one void and
strictly blind; an arbitrary overlapping cutter is not silently reinterpreted.

Executed native boundary work includes 32 positive scale fixtures across four
families and eight scales, plus refusals, source revisions and staged STEP
publication controls. The largest exercised outer diameter was 600,000 mm;
1.1e-6 mm clearance passed while below-boundary geometry refused. These are
recorded envelope probes, not a claim about every geometry at those scales.

The provider continues to run outside the browser and host process. Requests
are bounded, timeouts and cancellation are fenced, failed work cannot publish
a current receipt, and later valid work recovers. A real Windows cancellation
campaign found two native children still alive after their disposable Python
supervisor returned. The integrated fix assigns that one-shot supervisor to a
kill-on-close Job Object before spawning C++; setup failure refuses execution.
The sole handle survives until OS process teardown, preserving normal output
flush. Windows cleanup retries a bounded 1.5 seconds for sharing violations and
still propagates a final failure. Embedded Python `execute()` calls are outside
this one-shot CLI lifetime contract.

The actual integrated Windows cancellation/deadline/crash/recovery and direct
descendant tests passed at checkpoint eight in
[run 48141353703](https://github.com/techrote/INTUIT3D/actions/runs/48141353703).
The final evidence retains observed PIDs, process creation identity, terminal
state and absence of a published STEP. Unicode request/report/STEP paths are
also exercised on actual Windows, including Greek, CJK and supplementary-plane
characters. This corrected native C++ file I/O; it did not substitute OCP.

## Semantic correspondence and repair

`mechanical-topology/v1` derives roles from authored feature ownership and
source geometry. The closed MODEL `analytic-topology-reference/v1` record
persists provenance and user intent. Native correspondence adds fresh,
source-bound cylindrical-support evidence with fixed 1e-7 signature comparison.
That comparison threshold is not a geometry-healing tolerance.

The adversarial campaign includes an earlier outer radius becoming a later
inner-wall radius, counterbore creation changing four faces to six, a blind
pocket becoming through and losing its floor, deleted/replaced source profiles,
explicit replacement, undo/redo and archive reopen. Original ownership prevents
a geometrically plausible but semantically wrong wall from being selected.
Lost or ambiguous roles retain their original references and expose explicit
repair candidates. The ordinary workbench now lets users name, inspect and
repair these bookmarks without editing JSON.

Nine retained native STEP captures were independently imported with 702
material/void rays and two wrong-history controls. Split/coincident/merged
candidate matcher tests are labelled synthetic where applicable; they do not
claim a native split-face correspondence solution. Current native observations
do not establish plane, edge or trimming ancestry. Bookmarks are usable
annotations; they are not general sketch-plane, fillet or chamfer attachments.

## Ten editable mechanical specimens

`tooling/mechanical-specimens.mjs` authors every specimen from an empty MODEL
document through the real semantic workflow. It never creates its demonstration
geometry directly in OCCT. `tooling/mechanical-catalogue.mjs` exercises initial,
edited and reopened histories; `tooling/mechanical-oracle.mjs` independently
derives volume, surface area, centroid, covariance and material/void witnesses.

| Specimen | Initial envelope, mm | Distinct engineering geometry |
| --- | --- | --- |
| Shaft spacing collar | 40 × 40 × 15 | Annulus with through shaft void |
| Recessed bearing cup | 60 × 60 × 14 | Circular stock and blind bearing seat |
| Stepped bearing collar | 60 × 60 × 16 | Annulus, concentric counterbore, separate fixing bore |
| Four-bolt flange | 80 × 80 × 8 | Central void and four explicit bolt bores |
| Obround tie link | 100 × 30 × 10 | Tangent line/arc outline, two bores and blind recess |
| Electronics cradle | 120 × 70 × 18 | Curved stock, rectangular blind cavity and mounting bores |
| Instrument bezel | 90 × 60 × 7 | Rectangular through opening and corner fixing bores |
| Mixed-depth tool block | 100 × 64 × 24 | Rectangular slot and two independently deep blind holes |
| Rotary index disk | 90 × 90 × 6 | Shaft bore and six individually authored stations |
| Recessed sensor carrier | 110 × 48 × 16 | Offset circular seat, cable opening and fixing holes |

Each history changes an earlier profile, introduces a depth parameter
retrospectively, exercises undo/redo and reorders the independent parameter.
Cut-bearing specimens deliberately break a target and explicitly repair it.
Every saved archive reopens canonically before fresh native reconstruction.
The delivered library includes 20 convenient editable initial/edited projects,
all 30 original STEP exports and complete receipts, witnesses and logs.

The original Linux campaign at `b0667c807c434e61531fdb2cf20d72dc61bdc687`
passed 30 native/independent exports, 2,363 distributed material/void rays and
14 negative controls. Its unchanged independent limits are 0.3% volume/area,
0.12 mm centroid, and max(0.05 mm², 0.5%) covariance. Independent source is
AnvilCAD `50c053840933c92d598976e837e63ccd7626c312`, separately compiled and
executable-digest pinned. Maximum observed relative volume and area errors
were 0.08734% and 0.06212%. Preview images are derived from those original STEP
imports; a plausible image is not used as the qualification result.

The original Windows 30-export campaign at
`ac93c9b3d8368353de3e84957934136c5ba987b1` separately passed the same 2,363 rays
and mass properties with 20 wrong-history substitutions rejected. Six further
metadata controls refuse wrong external source/worker pins, wrong body target,
stale receipt revision, a forged wider witness and changed STEP bytes before
import. `tooling/verify-windows-native-package.mjs` verifies these original bytes
without invoking native regeneration. Its independent Linux consumer does not
turn into a Windows execution claim; Windows production receipts are retained
separately.

## Ordinary interaction and measured performance

Actual Chromium campaigns cover an empty document, numeric annular creation,
blind/through cuts, direct sketch-handle edits, retrospective named depth,
explicit missing-profile and named-bookmark repair, undo/redo, Worker archive
reopen, fresh native export and selected-body change revocation. The expanded
campaign has 19 checks and layouts at 1920×1080, 1280×800 and 960×720. The
original 15-check Windows extracted-package journey at
`686f3157518ea9907233961d47f69168fc4ffd12` used the actual persistent packaged
launcher and source Vite server on port 5173, not a separately started provider.
Its 144 recorded network requests were loopback-only; its original downloaded
archive/receipt/STEP ZIP and no-persisted-token record are retained.

Depth-only edits now avoid journaling an unchanged sketch. For the paired
48-edit workload at 1/8/24 bodies, events fell from 98/112/144 to 50/64/96 and
archives from 160,372/188,974/252,631 to 51,240/79,839/143,496 bytes. One undo frame
and isolated invalidation remain intact. The current checkpoint-eight run
measured repeated-edit medians of 9.39/47.76/147.90 ms and reopen medians of
5.20/14.53/12.49 ms. All 16 reopen cycles per workload retained identical source
bytes. Post-GC retained heap deltas were approximately 0.47/1.27/1.00 MB; these
include live histories and are not an absence-of-leaks certificate. The existing
constrained plate's median solve was 0.53 ms in this run.

Topology inspection shares an immutable prefix within one inspection, reducing
underlying inspection calls from 137 to 24/25 while preserving source digests.
The paired one/eight-body medians improved from 290.03/598.36 to 50.75/112.51 ms.
No persistent cache is trusted across edits. These are measured workloads on a
shared executor; mixed timing behavior elsewhere prevents a general speed claim.

Camera-only changes no longer reassign the canvas drawing-buffer dimensions.
In a matched 960px investigation, 12 width and 12 height assignments became
zero; an actual resize still wrote each dimension once. Median elapsed camera
action time did not improve (104.5→112.3 ms), so the claim is removal of needless
buffer resets, not a universal viewport speedup. Native operation timings in
the original 30-export Linux campaign were 189–853 ms including transport.

## Windows delivery and custody

`evaluation/START-NATIVE-HERE.md` contains the user launch instructions. The
portable evaluator ships the application, Node, Python, exact MSVC worker,
OCCT/runtime DLLs, licenses and 20 source projects. The root double-click command
starts the source-matched local workbench; the user pairs the private console
URL/token with the ordinary native controls. No npm, compiler or separate Python
installation is needed. Pairing remains explicit and the service remains
loopback-only. Actual application files, including Vite configuration and launch
scripts, are verified before workspace aliases are prepared.

An independent audit of the actual earlier `ac93c9` portable found all 7,469
sealed files internally consistent but 1,103 packaged source files changed by
Windows CRLF checkout conversion. Nine retained original topology STEP hashes
also changed. That package therefore fails original-byte custody despite its
actual native and browser executions. `.gitattributes` now preserves exact Git
blob bytes. `evaluation/inspect-native-package.py` independently checks the
produced ZIP, complete inventory, public source bytes, retained STEP identities,
runtime manifests and AMD64 PE headers. The final downloadable package must
pass that audit; the earlier internally sealed package is not substituted.

The final portable workflow also places the complete extracted application
under a directory containing spaces, Greek, CJK and a supplementary-plane
character. Inventory verification, both real command-file startups, all 30
native exports and the persistent-launcher browser campaign run under that
same root. This is an explicit whole-package path gate; the earlier standalone
Unicode worker fixture alone does not establish it.

## Outstanding admission requirements

The final PR ledger must identify the exact source, produced executable, actual
downloaded package, model archives, provider receipts and original STEP hashes
for each retained campaign. Fresh source-matched Linux and Windows CI, extracted
delivery and browser runs are separate gates. Completed earlier physical
campaigns remain evidence only for their stated source.

The historical external-CAD workflow still depends on expired original Actions
artifacts. Read-only recovery of available retained archives found no matching
original hashes. Fresh campaigns demonstrate current capability but do not
recreate, relabel or waive the historical custody gate. Its failed status is
retained for explicit admission disposition.

Physical owner acceptance, the remaining historical/private Windows archive
obligations, general 3D topology correspondence and unsupported geometry remain
open. No mission result merges the candidate or promotes it to production.

## Source intake

Accepted main: `bf7347f9030d6842f44388bab51eaecc89d91019`.
Cumulative predecessor #356: `277d1fc4de8afafc5cf4bf9234537c989187c415`.
Its reconciled #324/#325/#351/#357 sources are retained.
The owner's new instruction authorizes substantial isolated feature work;
ST-011's former feature-expansion restriction is superseded for this mission
only. Permanent-worker scheduling and all exactness gates remain unchanged.

## Verified predecessor evidence

[Native campaign 47436520413](https://github.com/techrote/INTUIT3D/actions/runs/47436520413)
passed eight authored specimens / 24 native STEP exports and independent
AnvilCAD imports, real Chromium-authored STEP with wrong-solid negatives, and
Linux native package installation. Downloaded artifact 15897869669 SHA-256
`596ca7f5805c6d1bd97c75f4d99322a6ced76db5a934cc3fcdace83918cff086`
was verified and its results/custody records inspected.

Workspace 47436520523 and lock qualification 47436520292 passed.
[Windows evaluator 47436520320](https://github.com/techrote/INTUIT3D/actions/runs/47436520320)
built and extracted successfully but its real Firefox authoring test failed:
the inspector obscured the ordinary Add hole button at (1778,962).
This is a retained product defect, not a passed user workflow.

## Execution interruption and source recovery

The shared executor exhausted disk space and later suffered repeated
memory-related process termination. At approximately 17:34 UTC it went offline.
Before interruption, the original cumulative baseline passed local source CI;
a newly compiled baseline C++ worker passed 8/12mm native STEP and Part 21
checks using verified pinned dependencies. Native v7 and semantic-authoring
specialists completed implemented slices and tests; their exact original local
commits and test scope are recorded in recovered branch handoffs.

Publication was interrupted before the local combined tree reached GitHub.
Source recovery uses the actual tool-call implementation and fetched exact
baseline files through Git Data APIs. Recovered commits have new identities and
require fresh hosted qualification. Local binaries and transient evidence must
not be called remotely recoverable or source-matched to these recovered heads.

## First remote checkpoint

Adds actual MSVC build/provisioning and relocated Windows-native execution
harness plus CI. It retains original STEP bytes, analytic/native readback,
source and executable identity, per-command logs and timings. Windows-native,
independent CAD, browser and human qualification are separate flags.
The recovered harness also strictly verifies cached prefix inventory.

Geometry, semantic-runtime and ordinary-workbench source recovery and integrated
qualification continue on isolated branches. No unsupported production
geometry or owner acceptance is claimed.
