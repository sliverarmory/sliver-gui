import type { Page } from "playwright-core";

type VisibilitySample = { elapsedMs: number; state: string };
type FocusSample = { elapsedMs: number; focused: boolean };

interface BrowserAnimationFrameScript {
  sourceURL?: string;
  sourceFunctionName?: string;
  duration: number;
  forcedStyleAndLayoutDuration?: number;
}

interface BrowserFrameMeasurement {
  startedAt: number;
  timestamps: number[];
  animationFrame: number;
  startTimeout: number;
  observers: Array<{ disconnect(): void; takeRecords(): BrowserPerformanceEntry[] }>;
  observedEntryTypes: string[];
  longTasks: BrowserPerformanceEntry[];
  longAnimationFrames: BrowserPerformanceEntry[];
  visibilityAtStart: string;
  focusedAtStart: boolean;
  visibilityChanges: VisibilitySample[];
  focusChanges: FocusSample[];
  onVisibilityChange(): void;
  onFocusChange(): void;
}

interface BrowserPerformanceEntry {
  startTime: number;
  duration: number;
  blockingDuration?: number;
  entryType: string;
  scripts?: BrowserAnimationFrameScript[];
}

interface MeasurementBrowser {
  __SLIVER_GUI_FRAME_MEASUREMENT__?: BrowserFrameMeasurement;
  performance: { now(): number };
  document: {
    visibilityState: string;
    hasFocus(): boolean;
    addEventListener(type: string, listener: () => void): void;
    removeEventListener(type: string, listener: () => void): void;
  };
  requestAnimationFrame(callback: (timestamp: number) => void): number;
  cancelAnimationFrame(handle: number): void;
  setTimeout(callback: () => void, delayMs: number): number;
  clearTimeout(handle: number): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
  PerformanceObserver?: {
    new(callback: (list: { getEntries(): BrowserPerformanceEntry[] }) => void): {
      observe(options: { type: string; buffered: boolean }): void;
      disconnect(): void;
      takeRecords(): BrowserPerformanceEntry[];
    };
    supportedEntryTypes: readonly string[];
  };
}

export interface FrameMeasurement {
  /** Wall-clock interval from the initial animation frame until stop. */
  durationMs: number;
  /** Sum of complete requestAnimationFrame intervals; excludes the final partial frame. */
  sampledDurationMs: number;
  frames: number;
  averageFps: number;
  p50IntervalMs: number;
  p95IntervalMs: number;
  p99IntervalMs: number;
  maxIntervalMs: number;
  intervalsAtLeast25Ms: number;
  intervalsAtLeast50Ms: number;
  /** Estimate at a 60 Hz budget, not compositor presentation or display-refresh telemetry. */
  estimatedDropped60HzFrames: number;
  intervalsMs: number[];
  observedEntryTypes: string[];
  longTaskDurationsMs: number[];
  longAnimationFrameDurationsMs: number[];
  longAnimationFrameBlockingDurationsMs: number[];
  longAnimationFrames: Array<{
    elapsedMs: number;
    durationMs: number;
    blockingDurationMs: number;
    scripts: Array<{
      sourceURL: string;
      sourceFunctionName: string;
      durationMs: number;
      forcedStyleAndLayoutDurationMs: number;
    }>;
  }>;
  visibilityAtStart: string;
  visibilityAtEnd: string;
  focusedAtStart: boolean;
  focusedAtEnd: boolean;
  visibilityChanges: VisibilitySample[];
  focusChanges: FocusSample[];
  visibleThroughout: boolean;
  focusedThroughout: boolean;
}

/**
 * Starts renderer scheduling measurements through the test driver only. No app
 * bridge, injected script tag, altered animation preference, or CSP bypass is used.
 * Bring the window to the foreground first. Resolves at the first animation frame
 * so the caller's interactions start within a complete measured interval.
 */
export async function startFrameMeasurement(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const browser = globalThis as unknown as MeasurementBrowser;
    if (browser.__SLIVER_GUI_FRAME_MEASUREMENT__) {
      throw new Error("A frame measurement is already active");
    }
    if (browser.document.visibilityState !== "visible") {
      throw new Error("Frame measurements require a visible renderer");
    }
    const measurement: BrowserFrameMeasurement = {
      startedAt: browser.performance.now(),
      timestamps: [],
      animationFrame: 0,
      startTimeout: 0,
      observers: [],
      observedEntryTypes: [],
      longTasks: [],
      longAnimationFrames: [],
      visibilityAtStart: browser.document.visibilityState,
      focusedAtStart: browser.document.hasFocus(),
      visibilityChanges: [],
      focusChanges: [],
      onVisibilityChange() {
        measurement.visibilityChanges.push({
          elapsedMs: browser.performance.now() - measurement.startedAt,
          state: browser.document.visibilityState,
        });
      },
      onFocusChange() {
        measurement.focusChanges.push({
          elapsedMs: browser.performance.now() - measurement.startedAt,
          focused: browser.document.hasFocus(),
        });
      },
    };
    const Observer = browser.PerformanceObserver;
    for (const type of ["longtask", "long-animation-frame"]) {
      if (!Observer?.supportedEntryTypes.includes(type)) continue;
      const observer = new Observer((list) => {
        const target = type === "longtask" ? measurement.longTasks : measurement.longAnimationFrames;
        for (const entry of list.getEntries()) {
          target.push({
            entryType: entry.entryType,
            startTime: entry.startTime,
            duration: entry.duration,
            ...(entry.blockingDuration === undefined ? {} : { blockingDuration: entry.blockingDuration }),
            ...(entry.scripts === undefined ? {} : { scripts: entry.scripts.map((script) => ({
              sourceURL: script.sourceURL ?? "",
              sourceFunctionName: script.sourceFunctionName ?? "",
              duration: script.duration,
              forcedStyleAndLayoutDuration: script.forcedStyleAndLayoutDuration ?? 0,
            })) }),
          });
        }
      });
      observer.observe({ type, buffered: false });
      measurement.observers.push(observer);
      measurement.observedEntryTypes.push(type);
    }
    browser.__SLIVER_GUI_FRAME_MEASUREMENT__ = measurement;
    browser.document.addEventListener("visibilitychange", measurement.onVisibilityChange);
    browser.addEventListener("focus", measurement.onFocusChange);
    browser.addEventListener("blur", measurement.onFocusChange);
    await new Promise<void>((resolve, reject) => {
      measurement.startTimeout = browser.setTimeout(() => {
        browser.cancelAnimationFrame(measurement.animationFrame);
        for (const observer of measurement.observers) observer.disconnect();
        browser.document.removeEventListener("visibilitychange", measurement.onVisibilityChange);
        browser.removeEventListener("focus", measurement.onFocusChange);
        browser.removeEventListener("blur", measurement.onFocusChange);
        delete browser.__SLIVER_GUI_FRAME_MEASUREMENT__;
        reject(new Error("No animation frame arrived within 5 seconds; ensure the measured window is foreground and visible"));
      }, 5_000);
      const tick = (timestamp: number): void => {
        if (measurement.timestamps.length === 0) {
          browser.clearTimeout(measurement.startTimeout);
          measurement.startedAt = timestamp;
          resolve();
        }
        measurement.timestamps.push(timestamp);
        measurement.animationFrame = browser.requestAnimationFrame(tick);
      };
      measurement.animationFrame = browser.requestAnimationFrame(tick);
    });
  });
}

/** Stops and removes the observer/rAF instrumentation, returning raw and summary evidence. */
export async function stopFrameMeasurement(page: Page): Promise<FrameMeasurement> {
  const sample = await page.evaluate(() => {
    const browser = globalThis as unknown as MeasurementBrowser;
    const measurement = browser.__SLIVER_GUI_FRAME_MEASUREMENT__;
    if (!measurement) throw new Error("No frame measurement is active");
    const stoppedAt = browser.performance.now();
    browser.cancelAnimationFrame(measurement.animationFrame);
    browser.clearTimeout(measurement.startTimeout);
    browser.document.removeEventListener("visibilitychange", measurement.onVisibilityChange);
    browser.removeEventListener("focus", measurement.onFocusChange);
    browser.removeEventListener("blur", measurement.onFocusChange);
    for (const observer of measurement.observers) {
      for (const entry of observer.takeRecords()) {
        const target = entry.entryType === "longtask" ? measurement.longTasks : measurement.longAnimationFrames;
        target.push({
          entryType: entry.entryType,
          startTime: entry.startTime,
          duration: entry.duration,
          ...(entry.blockingDuration === undefined ? {} : { blockingDuration: entry.blockingDuration }),
          ...(entry.scripts === undefined ? {} : { scripts: entry.scripts.map((script) => ({
            sourceURL: script.sourceURL ?? "",
            sourceFunctionName: script.sourceFunctionName ?? "",
            duration: script.duration,
            forcedStyleAndLayoutDuration: script.forcedStyleAndLayoutDuration ?? 0,
          })) }),
        });
      }
      observer.disconnect();
    }
    delete browser.__SLIVER_GUI_FRAME_MEASUREMENT__;
    const duringSample = (entry: BrowserPerformanceEntry): boolean =>
      entry.startTime >= measurement.startedAt && entry.startTime < stoppedAt;
    return {
      durationMs: stoppedAt - measurement.startedAt,
      timestamps: measurement.timestamps,
      observedEntryTypes: measurement.observedEntryTypes,
      longTaskDurationsMs: measurement.longTasks.filter(duringSample).map((entry) => entry.duration),
      longAnimationFrameDurationsMs: measurement.longAnimationFrames.filter(duringSample).map((entry) => entry.duration),
      longAnimationFrameBlockingDurationsMs: measurement.longAnimationFrames.filter(duringSample)
        .map((entry) => entry.blockingDuration ?? 0),
      longAnimationFrames: measurement.longAnimationFrames.filter(duringSample).map((entry) => ({
        elapsedMs: entry.startTime - measurement.startedAt,
        durationMs: entry.duration,
        blockingDurationMs: entry.blockingDuration ?? 0,
        scripts: (entry.scripts ?? []).map((script) => ({
          sourceURL: script.sourceURL ?? "",
          sourceFunctionName: script.sourceFunctionName ?? "",
          durationMs: script.duration,
          forcedStyleAndLayoutDurationMs: script.forcedStyleAndLayoutDuration ?? 0,
        })),
      })),
      visibilityAtStart: measurement.visibilityAtStart,
      visibilityAtEnd: browser.document.visibilityState,
      focusedAtStart: measurement.focusedAtStart,
      focusedAtEnd: browser.document.hasFocus(),
      visibilityChanges: measurement.visibilityChanges,
      focusChanges: measurement.focusChanges,
    };
  });
  const { timestamps, ...evidence } = sample;
  if (timestamps.length < 2) throw new Error("A frame measurement needs at least two animation frames");
  const intervalsMs = timestamps.slice(1).map((timestamp, index) => timestamp - timestamps[index]!);
  const sorted = [...intervalsMs].sort((left, right) => left - right);
  const percentile = (fraction: number): number => sorted[Math.ceil(sorted.length * fraction) - 1]!;
  const sampledDurationMs = intervalsMs.reduce((total, interval) => total + interval, 0);
  return {
    ...evidence,
    sampledDurationMs,
    frames: timestamps.length,
    averageFps: intervalsMs.length * 1_000 / sampledDurationMs,
    p50IntervalMs: percentile(0.5),
    p95IntervalMs: percentile(0.95),
    p99IntervalMs: percentile(0.99),
    maxIntervalMs: sorted.at(-1)!,
    intervalsAtLeast25Ms: intervalsMs.filter((interval) => interval >= 25).length,
    intervalsAtLeast50Ms: intervalsMs.filter((interval) => interval >= 50).length,
    estimatedDropped60HzFrames: intervalsMs.reduce((total, interval) =>
      total + Math.max(0, Math.round(interval / (1_000 / 60)) - 1), 0),
    intervalsMs,
    visibleThroughout: evidence.visibilityAtStart === "visible" && evidence.visibilityAtEnd === "visible"
      && evidence.visibilityChanges.every((change) => change.state === "visible"),
    focusedThroughout: evidence.focusedAtStart && evidence.focusedAtEnd
      && evidence.focusChanges.every((change) => change.focused),
  };
}
