import assert from "node:assert/strict";
import { test } from "node:test";

import { summarizeUiTrace } from "./summarize-ui-trace.mjs";

test("trace summary unions nested renderer slices and preserves FunctionCall attribution", () => {
  const summary = summarizeUiTrace({ traceEvents: [
    { ph: "M", pid: 1, tid: 2, name: "thread_name", args: { name: "CrRendererMain" } },
    { ph: "X", pid: 1, tid: 2, name: "RunTask", ts: 0, dur: 100_000 },
    { ph: "X", pid: 1, tid: 2, name: "FunctionCall", ts: 10_000, dur: 60_000,
      args: { data: { functionName: "update", url: "sliver://app/index.js", lineNumber: 12 } } },
    { ph: "X", pid: 1, tid: 2, name: "Layout", ts: 20_000, dur: 20_000 },
    { ph: "X", pid: 1, tid: 2, name: "RunTask", ts: 120_000, dur: 10_000 },
    { ph: "B", pid: 1, tid: 2, name: "Paint", ts: 140_000 },
    { ph: "E", pid: 1, tid: 2, ts: 145_000 },
    { ph: "X", pid: 1, tid: 9, name: "OtherThread", ts: 0, dur: 200_000 },
  ] });
  const [renderer] = summary.rendererMainThreads;
  assert.equal(renderer.tracedBusyMs, 115);
  assert.equal(renderer.unmatchedBegins, 0);
  assert.equal(renderer.unmatchedEnds, 0);
  assert.deepEqual(renderer.topFunctionCalls[0], {
    functionName: "update", url: "sliver://app/index.js", lineNumber: 12, columnNumber: null,
    count: 1, inclusiveDurationMs: 60, maxDurationMs: 60, over16_67Ms: 1, atLeast50Ms: 1,
  });
});

test("pipeline outcomes deduplicate boundaries and retain forked outcomes separately", () => {
  const reporter = (sequence, state, frameType, phase = "b") => ({
    name: "PipelineReporter", ph: phase, pid: 1, tid: 3, ts: sequence * 100,
    args: { frame_reporter: {
      frame_source: 4, frame_sequence: sequence, layer_tree_host_id: 5,
      state, ...(frameType ? { frame_type: frameType } : {}),
      affects_smoothness: state === "STATE_DROPPED",
    } },
  });
  const summary = summarizeUiTrace([
    reporter(1, "STATE_PRESENTED_ALL"),
    reporter(1, "STATE_PRESENTED_ALL", undefined, "e"),
    reporter(1, "STATE_PRESENTED_PARTIAL", "FORKED"),
    reporter(2, "STATE_DROPPED"),
    reporter(3, "STATE_NO_UPDATE_DESIRED"),
    { name: "PipelineReporter", pid: 1, args: { frame_reporter: { state: "STATE_DROPPED" } } },
  ]);
  assert.equal(summary.pipeline.rawRecords, 6);
  assert.equal(summary.pipeline.uniqueReporterOutcomes, 4);
  assert.equal(summary.pipeline.uniqueBaseFrames, 3);
  assert.equal(summary.pipeline.recordsWithoutFrameIdentity, 1);
  assert.equal(summary.pipeline.smoothnessAffectedReporters, 1);
  assert.deepEqual(summary.pipeline.statesByFrameType, {
    PRIMARY: { STATE_PRESENTED_ALL: 1, STATE_DROPPED: 1, STATE_NO_UPDATE_DESIRED: 1 },
    FORKED: { STATE_PRESENTED_PARTIAL: 1 },
  });
  assert.equal(summary.compositorFps, null);
});

test("conflicting states are not silently counted as successful presentation", () => {
  const frame = { layer_tree_host_id: 1, frame_source: 2, frame_sequence: 3 };
  const summary = summarizeUiTrace(["STATE_DROPPED", "STATE_PRESENTED_ALL"].map((state) => ({
    name: "PipelineReporter", pid: 1, args: { chrome_frame_reporter: { ...frame, state } },
  })));
  assert.equal(summary.pipeline.ambiguousReporterOutcomes, 1);
  assert.equal(summary.pipeline.states.STATE_PRESENTED_ALL, 0);
  assert.equal(summary.pipeline.states.STATE_DROPPED, 0);
  assert.deepEqual(summary.rendererMainThreads, []);
  assert.equal(summary.compositorFps, null);
});
