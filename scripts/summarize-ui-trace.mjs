import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const FRAME_STATES = [
  "STATE_NO_UPDATE_DESIRED", "STATE_PRESENTED_ALL", "STATE_PRESENTED_PARTIAL", "STATE_DROPPED",
];

const threadKey = (event) => `${event.pid}:${event.tid}`;
const milliseconds = (microseconds) => Math.round(microseconds / 10) / 100;

function unionDuration(events) {
  const intervals = events.map((event) => [event.ts, event.ts + event.dur])
    .sort((left, right) => left[0] - right[0]);
  let total = 0;
  let end = -Infinity;
  for (const [start, nextEnd] of intervals) {
    total += Math.max(0, nextEnd - Math.max(start, end));
    end = Math.max(end, nextEnd);
  }
  return total;
}

function durationGroups(events, identify) {
  const groups = new Map();
  for (const event of events) {
    const identity = identify(event);
    const key = JSON.stringify(identity);
    const group = groups.get(key) ?? { identity, events: [] };
    group.events.push(event);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ identity, events: entries }) => ({
    ...identity,
    count: entries.length,
    // Each group is unioned too; recursive FunctionCall slices must not inflate it.
    inclusiveDurationMs: milliseconds(unionDuration(entries)),
    maxDurationMs: milliseconds(entries.reduce((maximum, entry) => Math.max(maximum, entry.dur), 0)),
    over16_67Ms: entries.filter((entry) => entry.dur > 1_000_000 / 60).length,
    atLeast50Ms: entries.filter((entry) => entry.dur >= 50_000).length,
  })).sort((left, right) => right.inclusiveDurationMs - left.inclusiveDurationMs);
}

function synchronousSlices(events) {
  const slices = [];
  const stack = [];
  let unmatchedEnds = 0;
  for (const event of [...events].sort((left, right) => left.ts - right.ts)) {
    if (event.ph === "X" && Number.isFinite(event.dur) && event.dur >= 0) slices.push(event);
    if (event.ph === "B") stack.push(event);
    if (event.ph === "E") {
      const begin = stack.pop();
      if (begin && event.ts >= begin.ts) {
        slices.push({ ...begin, ph: "X", dur: event.ts - begin.ts, args: { ...begin.args, ...event.args } });
      } else unmatchedEnds += 1;
    }
  }
  return { slices, unmatchedBegins: stack.length, unmatchedEnds };
}

function functionIdentity(event) {
  const data = event.args?.data ?? event.args ?? {};
  const frame = data.stackTrace?.[0] ?? {};
  return {
    functionName: data.functionName ?? frame.functionName ?? "(anonymous)",
    url: data.url ?? data.scriptName ?? frame.url ?? "(unattributed)",
    lineNumber: data.lineNumber ?? frame.lineNumber ?? null,
    columnNumber: data.columnNumber ?? frame.columnNumber ?? null,
  };
}

function pipelineSummary(events) {
  const reporters = new Map();
  const baseFrames = new Map();
  let rawRecords = 0;
  let recordsWithoutFrameIdentity = 0;
  let recordsWithoutState = 0;
  for (const event of events) {
    if (event.name !== "PipelineReporter") continue;
    const frame = event.args?.frame_reporter ?? event.args?.chrome_frame_reporter
      ?? event.args?.data?.frame_reporter ?? event.args?.data?.chrome_frame_reporter;
    if (!frame) continue; // Async end events often repeat the name but carry no payload.
    rawRecords += 1;
    const state = typeof frame.state === "number" ? FRAME_STATES[frame.state] : frame.state;
    if (!state) { recordsWithoutState += 1; continue; }
    if (frame.frame_source === undefined || frame.frame_sequence === undefined || frame.layer_tree_host_id === undefined) {
      recordsWithoutFrameIdentity += 1;
      continue;
    }
    // The same pipeline can appear on both async boundaries. A FORKED reporter
    // shares its source/sequence with the primary; keep its outcome separate.
    const identity = [event.pid, frame.layer_tree_host_id, String(frame.frame_source), String(frame.frame_sequence)];
    const baseKey = JSON.stringify(identity);
    const frameType = typeof frame.frame_type === "number"
      ? ["FORKED", "BACKFILL"][frame.frame_type] ?? `UNKNOWN_${frame.frame_type}`
      : frame.frame_type ?? "PRIMARY";
    const key = JSON.stringify([...identity, frameType]);
    const record = reporters.get(key) ?? {
      frameType, states: new Set(), reasons: new Set(), affectsSmoothness: false,
    };
    record.states.add(state);
    if (frame.reason !== undefined) record.reasons.add(String(frame.reason));
    record.affectsSmoothness ||= frame.affects_smoothness === true;
    reporters.set(key, record);
    const group = baseFrames.get(baseKey) ?? new Set();
    group.add(state);
    baseFrames.set(baseKey, group);
  }
  const states = Object.fromEntries(FRAME_STATES.map((state) => [state, 0]));
  const frameTypes = {};
  const statesByFrameType = {};
  const dropReasons = {};
  let ambiguousReporterOutcomes = 0;
  let smoothnessAffectedReporters = 0;
  for (const reporter of reporters.values()) {
    frameTypes[reporter.frameType] = (frameTypes[reporter.frameType] ?? 0) + 1;
    if (reporter.states.size !== 1) { ambiguousReporterOutcomes += 1; continue; }
    const [state] = reporter.states;
    states[state] = (states[state] ?? 0) + 1;
    statesByFrameType[reporter.frameType] ??= {};
    statesByFrameType[reporter.frameType][state] = (statesByFrameType[reporter.frameType][state] ?? 0) + 1;
    if (reporter.affectsSmoothness) smoothnessAffectedReporters += 1;
    if (state === "STATE_DROPPED" || state === "STATE_PRESENTED_PARTIAL") {
      for (const reason of reporter.reasons) dropReasons[reason] = (dropReasons[reason] ?? 0) + 1;
    }
  }
  const baseFrameStateCombinations = {};
  for (const combination of baseFrames.values()) {
    const name = [...combination].sort().join(" + ");
    baseFrameStateCombinations[name] = (baseFrameStateCombinations[name] ?? 0) + 1;
  }
  return {
    rawRecords,
    uniqueReporterOutcomes: reporters.size,
    uniqueBaseFrames: baseFrames.size,
    states, frameTypes, statesByFrameType, dropReasons, baseFrameStateCombinations,
    ambiguousReporterOutcomes, smoothnessAffectedReporters,
    recordsWithoutFrameIdentity, recordsWithoutState,
    note: "Reporter outcomes are not additive display-frame counts: forked pipelines can share a base frame. No-update-desired is not a dropped frame. Missing identities and conflicting outcomes are excluded from state counts.",
  };
}

export function summarizeUiTrace(trace) {
  const events = Array.isArray(trace) ? trace : trace.traceEvents;
  if (!Array.isArray(events)) throw new Error("Expected Chromium JSON traceEvents or a trace event array");
  const threadNames = new Map(events.filter((event) => event.ph === "M" && event.name === "thread_name")
    .map((event) => [threadKey(event), event.args?.name]));
  const rendererThreads = [];
  for (const [key, name] of threadNames) {
    if (!/^(?:Cr)?RendererMain$/u.test(name ?? "")) continue;
    const threadEvents = events.filter((event) => threadKey(event) === key && Number.isFinite(event.ts));
    const { slices, unmatchedBegins, unmatchedEnds } = synchronousSlices(threadEvents);
    const [pid, tid] = key.split(":").map(Number);
    rendererThreads.push({
      pid, tid, name,
      tracedBusyMs: milliseconds(unionDuration(slices)),
      synchronousSliceCount: slices.length,
      unmatchedBegins, unmatchedEnds,
      topEvents: durationGroups(slices, (event) => ({ name: event.name })).slice(0, 25),
      topFunctionCalls: durationGroups(slices.filter((event) => event.name === "FunctionCall"), functionIdentity).slice(0, 20),
      longestEvents: [...slices].sort((left, right) => right.dur - left.dur).slice(0, 15)
        .map((event) => ({ name: event.name, timestampUs: event.ts, durationMs: milliseconds(event.dur),
          ...(event.name === "FunctionCall" ? functionIdentity(event) : {}) })),
    });
  }
  const frameEvents = events.filter((event) => /FramePresented|PipelineReporter|FrameSequenceTracker|Graphics\.Pipeline\.DrawAndSwap/u.test(event.name ?? ""));
  const frameEventNames = {};
  for (const event of frameEvents) frameEventNames[event.name] = (frameEventNames[event.name] ?? 0) + 1;
  return {
    traceEventCount: events.length,
    rendererMainThreads: rendererThreads,
    pipeline: pipelineSummary(events),
    frameEventNames,
    compositorFps: null,
    notes: [
      "Timing uses trace microseconds converted to milliseconds. Busy time is the union of synchronous slices per thread; category and function totals overlap and must not be summed.",
      ...(rendererThreads.length ? [] : ["No renderer-main thread metadata found; no CPU main-thread attribution was inferred."]),
      "No compositor FPS is computed. Presentation cadence requires a matched foreground surface and active sequence with presentation feedback; draw/submit events and rAF frequency alone are insufficient.",
    ],
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [input, ...options] = process.argv.slice(2);
  if (!input || options.some((value) => !value.startsWith("--output="))) {
    throw new Error("Usage: node scripts/summarize-ui-trace.mjs <trace.json> [--output=summary.json]");
  }
  const source = await readFile(resolve(input), "utf8");
  if (!/^[\s]*[\[{]/u.test(source)) {
    throw new Error("Expected JSON trace. Electron contentTracing emits Perfetto protobuf; use CDP Tracing.start with streamFormat:'json', or convert with Perfetto traceconv.");
  }
  const result = summarizeUiTrace(JSON.parse(source));
  const serialized = `${JSON.stringify({ tracePath: resolve(input), ...result }, null, 2)}\n`;
  const output = options.find((value) => value.startsWith("--output="))?.slice("--output=".length);
  if (output) await writeFile(resolve(output), serialized);
  else process.stdout.write(serialized);
}
