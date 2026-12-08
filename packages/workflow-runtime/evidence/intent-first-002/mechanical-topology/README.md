# Source-owned analytic topology, experimental v1

This checkpoint adds named, durable semantic roles for the new analytic body
workflow. It does **not** establish complete native face or edge correspondence.
The current pinned OCCT v7 receipt reports cylindrical surface supports and
aggregate physical metrics; it has no per-face trim bounds, plane inventory,
edge inventory or ancestry map.

## Evidence boundaries

| Result | What it establishes |
| --- | --- |
| `observed_support` | One current source-owned cylinder matches exactly one reported native cylinder support, and no other source role competes for it. The same source role remained available through all relevant semantic edits. |
| `source_only` / `pending_native` | The source describes a role, but native identity is unobserved. This always applies to planes and edges with the current provider. |
| `deleted` | The original source-owned role is absent. The stored reference remains unchanged. |
| `requires_reconciliation` | Source continuity was interrupted, evidence is ambiguous, or a current support cannot be matched. Later geometric resemblance does not restore a lost identity. |
| `pending_model` | The current source contract cannot be evaluated. There is no substitute preview or guessed topology. |
| `invalid_reference` | Imported intent does not establish the claimed source ownership, revision or explicit dependencies. |

The geometric matching band is fixed at `1e-7 mm` and is used only to compare
derived observations. It does not modify dimensions or increase the native
contact tolerance. Full source SHA-256, canonical archive bytes, selected body,
revision, request identity and the pinned source metric contract fence each
observation. Observations are immutable and memory-only; JSON cannot restore
their session identity. The authoritative archive contains source feature IDs,
profile entity IDs and role intent, without provider enumeration or signatures.

## Executed campaign

`qualification.json` records nine genuine pinned C++ executions, each from a
saved and reopened RUNTIME project. The accompanying `.model.json` files are
editable semantic sources; `.step` files are the original provider bytes;
`.evaluation.json` files retain measured source and same-engine STEP metrics.
Hashes in the manifest bind all archives, original STEP bytes, implementation
sources, test source and executable. Native source is
`e7dd08cc97b13091db48b405744f89f6d8c662eb`; the worker SHA-256 is
`fd9afb79c6f4a33cc249dcdc06a2f3f4c27bffb7799077026fd5c34e17c40b16`.

| History | Observed outcome |
| --- | --- |
| Annulus, outer radius 30 → 35 mm and inner radius 12 → 30 mm | A numeric-only match to the old radius would select the wrong inner wall. Semantic provenance keeps the outer role attached to the current 35 mm support. |
| Thickness 16 → 24 mm | The source-owned support survives; the previous observation becomes stale. |
| Annulus plus concentric blind counterbore | Four faces become six. The inner cylindrical support remains unique, while its trimming is source-described only. The original upper void rim is deleted; a new cut-owned ledge role is offered, without silently reusing the old edge. |
| Blind circular pocket → through-all | Five faces become four; the blind floor role is deleted. |
| Undo through-all | Geometry returns, but the floor reference requires reconciliation because the source role disappeared during history. |
| Explicit floor repair | One undoable transaction rebinds the intended floor role. It remains `pending_native`, since native plane identity is not reported. |

Twelve semantic/runtime tests and two MODEL parser tests cover old-signature traps,
source replacement, ambiguity, stale/forged observations, explicit dependency
contracts, independent body changes, timeline reordering, source break/undo,
repair undo/redo and archive reopening. Four-quarter arcs on the same circle
remain refused by existing SKETCH and v7 profile admission. Split/merge matching
uses explicitly synthetic signatures to exercise the shared matcher; this is
not evidence that coincident-arc geometry or native face splitting is supported.

The additional adversarial histories include a temporarily forged cut claiming
one body while writing another, and a retrospective named depth parameter that
passes through an invalid negative value. Deleting the bad cut or undoing the
bad parameter value does not erase that unproven source interval.

This campaign does not independently re-import STEP with a non-OCCT engine.
Same-engine source/readback evidence is kept separate from the parent mission's
independent mechanical specimen campaign. No geometry authority or owner
acceptance is promoted by this checkpoint.

## Public consumer contract

Use `@intuit3d/workflow-runtime/mechanical-topology/v1`. The application supplies
its existing RUNTIME and current history:

```js
const observation = await createMechanicalTopologyObservation(
  history, actualAnalyticBodyClientResult, {runtime},
);
const inventory = inspectMechanicalTopologyReferences(history, bodyId, {
  runtime, observation,
});
```

The consumer must keep the selected role blank until the user chooses one.
`createMechanicalTopologyReference` and `repairMechanicalTopologyReference`
require the exact reviewed archive, current revision, explicit role key and
named semantic feature identity. `require_observed_support` additionally
requires the exact current observation digest and unique support result.
`permit_source_role` records source intent while retaining the unobserved label.
No command accepts a native face index. Repair also requires the unchanged
original reference. Both commands return the existing `MechanicalAuthoringResult`
shape, suitable for one `session.applyEdit(...)` undo transaction.

These references are semantic bookmarks and explicit repair intent. They do
not yet attach a sketch plane, chamfer or fillet to a qualified native face or
edge. Consumers must keep that modelling boundary visible.

The resulting feature has kind `topology_reference`, no body writes, and explicit
dependencies on its producer and source sketch. Its payload uses the strict
MODEL parser `@intuit3d/model/analytic-topology-reference/v1`. Archive consumers
must permit broken references to remain present for repair; they must not
silently bind them to similar sources. The workbench consumer is an integration
boundary until explicitly connected and browser-qualified.

## Measured continuity inspection

The first implementation re-evaluated each historical source for every named
role. The benchmark reproduced 137 RUNTIME inspections for eight references
after sixteen relevant depth edits. The revised inspector shares exact journal
prefix results **within one call**; the map is discarded afterwards. It retains
the same source checks and the 256 relevant-change refusal bound, without a
persistent geometry or semantic cache.

| Workload | Baseline median | Shared-prefix median | RUNTIME calls |
| --- | ---: | ---: | ---: |
| One body, eight references, sixteen depth edits | 290.03 ms | 50.75 ms | 137 → 24 |
| Eight bodies, eight references, sixteen selected-body edits plus thirty-two independent edits | 598.36 ms | 112.51 ms | 137 → 25 |

Both runs used one warm-up and five measured samples. Semantic result digests,
journal sizes and archive sizes match. `performance-baseline.json` and
`performance-shared-prefix.json` record exact implementation/benchmark hashes
and the individual runtime call counts. The shared mission executor was not
isolated, so the timings are measured observations, not hardware guarantees or
native/kernel/viewport claims. The deterministic reduction in repeated calls
does not rely on timing. Fresh native execution after the change repeated all
nine exports successfully; the manifest identifies that implementation source.

Reproduce the native test with an existing qualified worker and a **new** output
directory (the provider deliberately refuses overwriting an existing STEP):

```sh
INTUIT3D_OCCT8_WORKER=/trusted/intuit3d_occt8_plate \
INTUIT3D_NATIVE_SOURCE_COMMIT=e7dd08cc97b13091db48b405744f89f6d8c662eb \
INTUIT3D_TOPOLOGY_NATIVE_EVIDENCE_DIR=/new/retained/output \
node --test --test-concurrency=1 \
  packages/model/test/analytic-topology-reference.test.mjs \
  packages/workflow-runtime/test/mechanical-topology.integration.test.mjs
```
