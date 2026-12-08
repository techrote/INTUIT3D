# Intent-first 002: semantic history measurements

These are executed source-workload measurements, retained as experimental
evidence. They do not qualify native geometry, independent STEP import, viewport
responsiveness, or physical owner acceptance.

## Reproducible workload and source identity

Run from the repository root with Node 24 and installed workspace packages:

```sh
node --expose-gc packages/workflow-runtime/test/mechanical-history.benchmark.mjs result.json
```

The workload uses actual mechanical authoring, solved circle/annulus/rectangle/
obround source sketches, dependency inspection, v7 request mapping, 48 depth
edits, and 16 complete save/reopen checks for each of 1, 8 and 24 independent
bodies. Every reopened archive must equal the original canonical archive. Each
edit checks that no unrelated extrusion is invalidated. The existing constrained
two-hole plate is measured separately as a baseline.

The baseline authoring source is the exact `mechanical-authoring.mjs` at remote
commit `c7bf642889a56e1349028fdeaec3614727c8841a`. To repeat that variant, save that
file beside the current module and set `INTUIT3D_BENCHMARK_AUTHORING_MODULE` to its
local path. The optimized source is at
`e5ab2cb2a3598638151fe7fcbc223b96efc3c3c2`. Both retained reports identify the
authoring module, runtime and identical benchmark bytes by SHA-256. They also
record Node version, platform, CPU description and whether explicit GC was used.

One benchmark process ran at a time on the shared mission executor. Other work
can affect timing. An earlier exploratory run experienced substantial scheduling
delays; these retained paired reports repeat the same source-identified workload.

## Measured results

All times below are median milliseconds. Archive bytes and event counts are
deterministic for these source histories; timings are observations.

| Independent bodies | Journal events before / after | Archive bytes before / after | Repeated depth edit before / after | Save/reopen before / after |
| --- | ---: | ---: | ---: | ---: |
| 1 | 98 / 50 | 160,372 / 51,240 | 35.09 / 9.96 | 34.38 / 5.38 |
| 8 | 112 / 64 | 188,974 / 79,839 | 124.08 / 71.52 | 38.50 / 13.73 |
| 24 | 144 / 96 | 252,631 / 143,496 | 325.40 / 178.13 | 28.41 / 13.05 |

The existing constrained plate measured 0.98 ms for its sketch solve, 4.96 ms for
runtime inspection and 1.12 ms for save/reopen in the optimized run. Its source
and algorithms were unchanged by this optimization.

The initial eight-edit median for the 24-body workload increased from 259.21 ms
to 479.06 ms in this pair, while the subsequent 40-edit median decreased. The
reports retain every sample summary, including maxima and p95. This variation
precludes a blanket performance claim. A 24-body history still has noticeable
editing latency, and further profiling is warranted before claiming comfortable
large-model interaction.

## What changed, and what remained authoritative

Previously each depth-only edit journaled an identical sketch payload as well
as the changed extrusion. The command now validates the current source, compares
semantic shape fields without depending on object-key order, and appends only
the changed extrusion intent. It preserves the exact source feature, one undo
frame, parameter bindings and isolated dependency invalidation. No tolerance,
native operation, validation result or stale-state requirement was changed.

The dedicated regression checks identical retained source bytes, one semantic
event, extrusion-only invalidation and undo. There is no new solver or geometry
cache. All required current-source inspection remains active.

After explicit GC, retained heap deltas were approximately 0.47, 1.27 and 0.72 MB
for the three optimized workloads. These include the live source history and
are not an absence-of-leaks certificate. Every 16-cycle archive reopening check
completed without source drift or loss of body inventory.

## Genuine loopback native path

`test/analytic-body.integration.test.mjs` also includes an optional actual native
test. With `INTUIT3D_OCCT8_WORKER` set to a trusted pinned executable, it authors
an annulus with an explicit through-hole, saves/reopens the model, pairs through
the real local HTTP bridge, executes C++ OCCT, captures the current source-bound
STEP, changes depth, verifies immediate STEP revocation, and rebuilds fresh bytes.
The test checks volume, body identity, archive SHA and STEP SHA. A private copy of
the executable was hashed before and after execution; the exact native source
commit is required when `INTUIT3D_NATIVE_SOURCE_COMMIT` is supplied.

The loopback receipt uses `occt8_same_engine_step_readback`. It neither grants
independent interoperability nor weakens the existing plate-only Part21 and
non-OCCT witness gate. All new runtime results retain `exactAuthority: false`
and `independentInteroperability: false`.
