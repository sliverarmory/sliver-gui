# UI frame performance

## Measured results

The strict goal of uninterrupted 60 Hz rendering across the entire UI is **not
met**. The fixes resolve the traced CSS-invalidation and beacon-clock
bottlenecks, but the complete tour still contains cold panel/window mounts,
palette openings, and other intervals above the 16.67 ms budget. High average
callback frequency does not erase those outliers.

Measurements used an Apple M5 Max with 64 GiB RAM, Electron 45.7.0, Chromium
156.0.8078.129, and a visible, focused 1440 × 950 window with normal motion. The
attached displays reported 120.04 Hz and 60 Hz at scale factor 2; the tested
window showed approximately 120 Hz callback cadence. GPU compositing and
rasterization were enabled. The renderer was a production build loaded through
`sliver://`, with sandboxing/CSP and an in-process synthetic backend. No real
operator server or target was used.

### Complete tour of the final build

`artifacts/ui-performance/final-verified-full.json` started at
2026-12-16 02:39:20 UTC, using `index-DfQFqNfz.js` and `index-7gy7wGqS.css`;
complete SHA-256 hashes are recorded in the report. Each sample observed at
least three seconds, with 25 sessions and 25 beacons. Tracing, profiling, and CSS
experiments were disabled. All 142 measured samples retained visibility and
focus, with no scenario failures or renderer errors. Two additional results
skip the unavailable Registry tab, one per style: 144 results total.

| Full-tour summary | EVA | Classic |
| --- | ---: | ---: |
| Measured samples / total time | 71 / 214.35 s | 71 / 214.35 s |
| Per-sample average rAF/s range | 101.32–124.85 | 102.66–125.19 |
| Largest per-sample p95 / p99 interval | 14.6 / 31.3 ms | 14.8 / 28.1 ms |
| Largest individual interval | 123.6 ms | 103.4 ms |
| Samples with an interval ≥25 ms | 51 | 43 |
| Total intervals ≥25 ms / ≥50 ms | 105 / 22 | 71 / 16 |
| Observed main-thread long tasks | 10 | 13 |

Representative interactions from this complete run:

| Interaction | EVA average rAF/s / max interval / ≥25 ms count | Classic average rAF/s / max interval / ≥25 ms count |
| --- | ---: | ---: |
| Saved-config hover | 112.68 / 58.6 ms / 2 | 121.88 / 33.2 ms / 1 |
| Overview pan/zoom | 117.62 / 17.3 ms / 0 | 116.36 / 15.8 ms / 0 |
| Sidebar collapse/expand | 111.43 / 16.1 ms / 0 | 114.07 / 16.0 ms / 0 |
| 25-beacon idle | 124.85 / 34.2 ms / 2 | 121.44 / 27.3 ms / 1 |
| Command palette, three cycles | 112.41 / 38.1 ms / 2 | 115.31 / 53.4 ms / 2 |
| Files scroll | 120.23 / 17.1 ms / 0 | 112.85 / 15.9 ms / 0 |
| Processes scroll | 113.46 / 24.5 ms / 0 | 117.16 / 28.3 ms / 1 |
| Environment scroll | 107.83 / 69.8 ms / 3 | 112.54 / 48.9 ms / 3 |
| Terminal input | 115.67 / 16.9 ms / 0 | 115.06 / 22.6 ms / 0 |
| Beacon workspace idle | 112.78 / 35.1 ms / 3 | 109.80 / 39.6 ms / 2 |
| Editor typing | 115.85 / 14.3 ms / 0 | 112.94 / 23.9 ms / 0 |

Files, Processes, and Environment scroll samples verified actual movement.
Files mount reached 123.6/74.9 ms, Processes mount 107.1/83.5 ms, and editor
setup 80.1/71.5 ms (EVA/Classic). Classic's largest interval, 103.4 ms, occurred
when opening the Jobs & listeners Websites tab. These outliers remain in the
report; none were discarded to improve the aggregate.

This full tour shows more callback-scheduling variation than the focused runs
below and the earlier `final-full.json`. That variation also appears in idle
samples without observed long tasks; its cause is not established by these
uninstrumented results. Above-120 callback rates come from recorded short,
positive intervals, not a display-FPS measurement. Checks of the raw intervals,
frame counts, summed durations, and recomputed averages found no arithmetic
mismatch. The isolated stress and presentation evidence below remains separate
from this complete tour.

### Latest build: beacon stress and presentation evidence

`artifacts/ui-performance/final-large.json` records five-second, 100-beacon idle
samples started at 2026-12-16 02:28:09 UTC. It uses `index-DfQFqNfz.js` and
`index-7gy7wGqS.css`; complete asset hashes are in the report. Tracing, CPU
profiling, and CSS experiments were disabled. Both samples retained visibility
and focus, with no renderer errors.

| 100-beacon idle | Average rAF/s | p95 interval | Maximum interval | Intervals ≥25 ms | Long tasks |
| --- | ---: | ---: | ---: | ---: | ---: |
| EVA | 120.04 | 9.6 ms | 10.3 ms | 0 | 0 |
| Classic | 120.04 | 9.6 ms | 10.3 ms | 0 | 0 |

The original and CSS-only builds each had five periodic stalls in this same
five-second scenario, with maximum intervals of 84–100 ms. The rebuilt result
validates this observed case, not arbitrary inventories or live update rates.

The same assets were traced in `final-topology-diagnostic.json`. Matching trace
and generated summary files use the basename
`final-topology-diagnostic-<style>-<scenario>` under `artifacts/ui-performance/`.
Deduplicated primary pipeline outcomes were:

| Traced scenario | Presented | No update desired | Dropped | Distinct primary frames |
| --- | ---: | ---: | ---: | ---: |
| Original EVA overview pan/zoom | 338 | 0 | 28 | 366 |
| Rebuilt EVA overview pan/zoom | 363 | 0 | 0 | 363 |
| Rebuilt EVA sidebar collapse/expand | 363 | 0 | 0 | 363 |
| Rebuilt Classic overview pan/zoom | 58 | 306 | 0 | 364 |
| Rebuilt Classic sidebar collapse/expand | 37 | 325 | 0 | 362 |

The rebuilt traces have no missing frame identities or ambiguous outcomes.
Each EVA trace also has 363 forked partial reporters sharing the primary frames;
these are not additional display drops. No-update outcomes are not drops. These
counts do **not** establish compositor FPS. The largest renderer-main task was
6.82/6.73 ms for EVA overview/sidebar and 6.38/7.13 ms for Classic. Recorded rAF
intervals peaked at 10.4 ms, with no long tasks.

## Validation

### Current commit CI

[Build and Release run 49706231142](https://github.com/sliverarmory/sliver-gui/actions/runs/49706231142)
passed for commit `64bda280f1af66ede16b6034aedb25e86982208e`. Its Linux Electron
E2E suite completed in one full run with **67 passed, one platform skip, and zero
failures**, in 837,068.132588 ms (about 13 minutes 57 seconds). This adds a clean
full-suite result without changing the local macOS rerun history below. It does
not establish the uninterrupted 60 Hz performance goal. Current package and
platform evidence is recorded in
[the platform support ADR](adr/0001-platform-support.md#current-verification-evidence-2026-12-16).

### Local measurement checkpoint, 2026-12-16

| Check | Result |
| --- | --- |
| `npm test` | 331 test files passed; 6,377 tests passed and 16 skipped. |
| `npm run test:performance-tools` | 12 tests passed: CSS adapter and trace summarizer. |
| Typecheck and production build | Passed. The measured renderer assets are identified above. |
| Local macOS Electron workflows | All 67 applicable tests passed across the full run and focused reruns; one platform skip. The full run had 65 passes and two failures while macOS console/session locking was observed. After verified unlock and readiness fixes, both failed tests passed their focused reruns. This is an aggregate result, not a single clean full-suite run. |
| Complete performance tour | 142 measured samples and two Registry skips; no scenario failures/errors. The strict entire-UI 60 Hz target remains unmet. |

The final long Electron workflow passed in 42.55 seconds. Its readiness checks
wait for Sheet entry and final viewport geometry through scroll snapping before
input/assertions, with a five-second deadline and the existing 0.5 px tolerance.
The native-focus checks and security assertions remain intact.

Component regressions cover localized beacon sorting across status changes,
live locale/timezone/countdown updates, selection/focus and timer cleanup,
palette native-toggle lifecycle and focus restoration, fresh commands and
shortcuts, isolation from the underlying Credentials page, and Files hover/drop
transitions without rebuilding unchanged cells. Existing file actions, upload
review, and stale-route protections remain covered. Selector-equivalence tests
cover calendar states. Electron checks exercise selector invalidation scope,
sidebar behavior, and Settings preview layout in both styles. Timing is not a
shared-CI pass/fail threshold.

## Reproduce

Use the Node/npm versions and dependency setup in the README, then run:

```sh
npm run perf:ui -- --styles=eva,classic --duration-ms=3000 --targets=25 --output=artifacts/ui-performance/local.json
npm run perf:ui -- --styles=eva,classic --targets=100 --duration-ms=5000 --filter=Beacons-idle --last=Beacons-idle --output=artifacts/ui-performance/beacons-idle.json
```

`perf:ui` first runs `build:e2e-app`: typechecking, the production Electron/Vite
build, preload verification, and compilation of the synthetic test main process.
It uses temporary config/client/application-data directories and owns the test
windows. Generated reports, profiles, and traces are ignored artifacts.

Keep the window visible and focused. Do not run builds/tests concurrently,
minimize it, or change displays during comparisons. The harness rejects samples
that lose focus or visibility. It does not disable hardware acceleration,
change refresh rates, or enable reduced motion for better numbers.

| Option | Default | Meaning |
| --- | --- | --- |
| `--styles=eva,classic` | Both | Serial style runs. |
| `--duration-ms=3000` | 3,000 | Minimum observation time; minimum accepted value 1,000. |
| `--targets=25` | 25 | Synthetic session and beacon inventory size. |
| `--output=path.json` | `artifacts/ui-performance/latest.json` | JSON including raw intervals and build metadata. |
| `--filter=text` | All | Record matching names; preceding setup still runs. |
| `--from=sample-name`, `--last=sample-name` | First/last | Exact recorded scenario bounds. |
| `--trace=true`, `--cpu-profile=true` | Off | Chromium JSON trace / V8 sampling profile per sample. |
| `--invalidation=true` | Off | Detailed style-invalidation events; use with tracing. |
| `--experiment=selector-text` | Off | Disposable CSSOM rule removal; `broad-has` selects the investigated rules. Diagnostic only. |

Example trace and summary:

```sh
npm run perf:ui -- --styles=eva --filter=overview-pan-zoom --last=overview-pan-zoom --trace=true --output=artifacts/ui-performance/overview.json
node scripts/summarize-ui-trace.mjs artifacts/ui-performance/overview-eva-overview-pan-zoom.trace.json --output=artifacts/ui-performance/overview-summary.json
```

Compare final callback measurements with tracing, profiling, and experiments
**off**, using the same display, window size, and data. Reports record commit,
dirty status, renderer asset SHA-256 hashes, runtime/GPU data, and display rates.
An old report only describes its recorded assets.

## Metric limits

`frame-performance.ts` records rAF intervals, average callback frequency,
p50/p95/p99/maximum, counts ≥25/50 ms, estimated missed 60 Hz opportunities, and
supported long-task/long-animation-frame attribution. A 120 Hz display normally
has approximately 8.33 ms intervals. Averages and percentiles can conceal short
stalls followed by idle time; inspect maximum intervals too.

rAF measures renderer scheduling, not displayed frames. The trace summarizer
deduplicates `PipelineReporter` outcomes by process, layer-tree host, source,
sequence, and reporter type; forked/backfill outcomes remain separate. It does
not infer compositor FPS from draw/submit/swap counts. Chromium's
[scroll and animation jank guide](https://chromium.googlesource.com/chromium/src/+/main/docs/speed/debug-janks.md)
describes active presentation sequences and feedback needed for that analysis.
Renderer busy time unions nested trace intervals; event/function totals overlap
and must not be added together.

The tour covers primary pages, topology, palettes, sidebar, session/beacon panels,
terminal input, and available auxiliary windows. A `scrollable: false` result is
an idle observation, not scrolling evidence. Synthetic fixtures cannot cover
every configuration, live update rate, terminal workload, RDP stream, or remote
service delay.

## Diagnostic appendix

All artifact paths below are relative to `artifacts/ui-performance/`.

**Relational CSS invalidation.** Original EVA topology pan/zoom in
`diagnostic.json` averaged 110.76 rAF/s, with a 166.7 ms maximum and three
intervals ≥25 ms. The temporary `broad-has-experiment.json` reached 120.05 rAF/s,
9.2 ms maximum, and zero slow intervals. Removing only sidebar rules still
reached 158.3 ms. The original nondetailed trace summary,
`eva-overview-pan-zoom.summary.json`, attributed a 172.10 ms input task to
161.86 ms of style work; React peaked at 1.28 ms. Detailed invalidation was
captured separately in `baseline-overview-pan-zoom.trace.json`; the working
`eva-overview-pan-zoom.trace.json` was overwritten and is not that old summary's
input.

`scripts/cssInvalidationPlugin.mjs` narrows two HeroUI 3.2.9 range-calendar
universal descendants to `:where(.range-calendar__cell)`, preserving specificity.
It also replaces terminal slot attributes with mandatory component classes in
19 reviewed rules (14 calendar + 14 range-calendar + one accordion + two command
fragments). The sole command input receives an explicit application class.
Exact-count and pinned-component contract tests reject upstream drift; match
fixtures cover calendar/range, reduced-motion, accordion, and prefix/suffix states.
The adapter changes expanded CSS before extraction, never `node_modules`.
Explicit Settings-preview and firewall-cell classes bound two application rules.
The default sidebar provider omits its unnecessary `data-state` DOM attribute,
while context and the actual aside retain state; stable provider markers keep
header-rule specificity. Existing controls and their behavior remain intact.

**Beacon clock.** Original five-second/100-beacon samples in `baseline-large.json`
had five periodic stalls: EVA maximum 100.0 ms, Classic 91.6 ms. CSS-only
`after-large.json` still had five: EVA 84.2 ms, Classic 91.7 ms.
`beacons-diagnostic-summary.json` measured five React tasks ≥50 ms, maximum
110.21 ms. The parent clock rebuilt the whole DataGrid collection every second.
`target-checkin-clock.tsx` now owns the same single timer, with status/countdown
and active-header consumers. `TargetCatalogGrid.tsx` preserves stable ordinary
columns and the library's uncontrolled sort/selection; when Status is sorted,
actual localized status changes update its comparator. Data/locale changes
still rebuild the relevant collection. A separate timezone context invalidates
cached catalog dates when the OS timezone changes, resolving the zone once per
tick. Header formatting remains unchanged. No per-row timers or RPCs were added.

**Palette scope.** `palette-diagnostic-summary.json` recorded opening tasks of
57.70/46.26/48.22 ms and dismissal tasks of 30.11/44.81/30.44 ms; these include
profiling overhead. Parent visibility state rerendered the underlying Credentials
DataGrid, including cell visibility checks. `AppCommandPaletteLauncher.tsx`
localizes state and the native subscription while retaining the controlled
palette, trigger, portal, commands, and focus behavior. Actual application
updates still refresh commands. Remaining opening outliers are reported above.

**Files hover.** `files-scroll-diagnostic-eva-session-Files-scroll.trace.json`
contained a 48.99 ms React task immediately after pointer entry and before the
first wheel event. The DropZone render callback recreated the entire table on
hover changes. `SessionFilesPanel` now constructs directory contents in the
panel render and reuses them inside that callback; only the drop overlay depends
on `isDropTarget`. Real directory/action changes still rebuild the contents.

**Invisible indicator transitions.** EVA already hides tab/segment indicators
with `opacity: 0`, filling selected items itself. Setting `transition-property:
none` on those indicators skips React Aria shared-element snapshots without
changing Classic indicators, keyboard selection, or tab-scroller measurements.
Before/after captures are `remaining-mount-diagnostic` and
`hidden-transitions-diagnostic`, with panel files
`<capture>-eva-session-<Processes|Network>.trace.json` and matching CPU profiles.
After the change, no `getAnimations` CPU was sampled, versus 38.05/19.13 ms before
(Processes/Network); this does not prove zero calls. Style-event counts fell
34→22/48→34, layout counts 23→5/37→4, and unioned busy time
313.91→292.36/156.85→136.95 ms. Cold-mount work remains above budget; this is a
modest diagnostic improvement, not evidence of complete 60 Hz rendering.
