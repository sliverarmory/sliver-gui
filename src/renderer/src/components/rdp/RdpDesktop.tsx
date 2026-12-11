import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Button } from "../../eva/controls";
import type { RdpCursor, RdpInputEvent, RdpScaleMode, RdpTab, RdpWindowAPI } from "../../../../shared/rdp-contracts";
import { RdpDisplay } from "./rdp-display";
import { DesktopKeyboard, desktopPoint, specialKeyInputs, unicodeInputs } from "./rdp-input";
import { RdpPreview } from "./rdp-preview";
import { rdpWindowResize } from "./rdp-resize";
import { isRdpReady, RdpTransport } from "./rdp-transport";
import type { ApplicationLanguage } from "../../../../shared/application-settings-contracts";
import { useApplicationLanguage } from "../../i18n/ApplicationLocaleProvider";
import { formatMessage } from "../../i18n/messages";
import { rdpWindowText, type RdpWindowCopyKey } from "../../i18n/rdp-window-copy";

export interface RdpDesktopHandle {
  focus(): void;
  release(): void;
  specialKey(kind: "ctrl-alt-delete" | "windows"): void;
  resizeToWindow(): void;
  savePreview(): Promise<void>;
}

interface Props {
  readonly api: RdpWindowAPI;
  readonly tab: RdpTab;
  readonly active: boolean;
  readonly inputEnabled: boolean;
  readonly scaleMode: RdpScaleMode;
  readonly autoResize: boolean;
  readonly highDpi?: boolean;
}

const viewerErrorKeys: Readonly<Record<string, RdpWindowCopyKey>> = {
  "The remote desktop sent an invalid display message.": "invalidDisplayMessage",
  "The remote desktop display stream is invalid. Reattach the viewer to recover.": "invalidDisplayStream",
  "The remote desktop display stream could not be read.": "displayStreamUnreadable",
  "This remote desktop connection has changed. Reattach its viewer.": "connectionChanged",
  "The remote desktop attachment is invalid.": "attachmentInvalid",
  "The remote desktop viewer could not attach. Try again.": "attachmentTimeout",
};

function localizeViewerError(message: string, language: ApplicationLanguage): string {
  const key = viewerErrorKeys[message];
  return key ? rdpWindowText(language, key) : message;
}

export const RdpDesktop = forwardRef<RdpDesktopHandle, Props>(function RdpDesktop({ api, tab, active, inputEnabled, scaleMode, autoResize, highDpi = false }, ref) {
  const language = useApplicationLanguage();
  const languageRef = useRef(language);
  languageRef.current = language;
  // Keep transport callbacks stable when a user switches the interface language.
  const t = useCallback((key: RdpWindowCopyKey) => rdpWindowText(languageRef.current, key), []);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cursorRef = useRef<HTMLCanvasElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const transportRef = useRef<RdpTransport | undefined>(undefined);
  const previewRef = useRef<RdpPreview | undefined>(undefined);
  const initialSize = useRef({ width: tab.width, height: tab.height });
  const captureRef = useRef({ generation: 0, captured: false, pending: false });
  const queuedInput = useRef<RdpInputEvent[]>([]);
  const pressedButtons = useRef(new Set<number>());
  const keyboardRef = useRef(new DesktopKeyboard());
  const composingRef = useRef(false);
  const cursorBitmapRef = useRef<HTMLCanvasElement | undefined>(undefined);
  const cursorHotspotRef = useRef({ x: 0, y: 0 });
  const pointerRef = useRef<{ x: number; y: number } | undefined>(undefined);
  const [cursorKind, setCursorKind] = useState<"default" | "hidden" | "bitmap">("default");
  const [error, setError] = useState<string>();
  const [attached, setAttached] = useState(false);
  const [hasFrame, setHasFrame] = useState(false);
  const [frameCount, setFrameCount] = useState(0);
  const [captureState, setCaptureState] = useState<"released" | "pending" | "captured">("released");
  const [retry, setRetry] = useState(0);
  const allowedRef = useRef(false);
  allowedRef.current = attached && active && inputEnabled && tab.state === "active";

  const resizeAllowedRef = useRef(false);
  resizeAllowedRef.current = attached && active && tab.state === "active";
  const highDpiRef = useRef(highDpi);
  highDpiRef.current = highDpi;
  const lastResizeRef = useRef<{ width: number; height: number; scaleFactor: number } | undefined>(undefined);
  const resizeTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const sendInputs = useCallback((events: readonly RdpInputEvent[]): void => {
    if (!allowedRef.current || !transportRef.current || events.length === 0) return;
    if (!captureRef.current.captured) {
      if (captureRef.current.pending && queuedInput.current.length + events.length <= 256) queuedInput.current.push(...events);
      return;
    }
    // Composition can deliver many characters at once. Keep each control frame bounded.
    for (let offset = 0; offset < events.length; offset += 64) transportRef.current.send({ type: "input", events: events.slice(offset, offset + 64) });
  }, []);

  const release = useCallback((): void => {
    captureRef.current = { generation: captureRef.current.generation + 1, captured: false, pending: false };
    setCaptureState("released");
    queuedInput.current = [];
    pressedButtons.current.clear();
    keyboardRef.current.releaseAll();
    composingRef.current = false;
    if (inputRef.current) inputRef.current.value = "";
    transportRef.current?.send({ type: "releaseAll" });
    void api.setInputCapture({ tabId: tab.id, captured: false }).catch(() => undefined);
  }, [api, tab.id]);

  const capture = useCallback((): void => {
    if (!allowedRef.current || captureRef.current.captured || captureRef.current.pending) return;
    const generation = captureRef.current.generation;
    captureRef.current.pending = true;
    setCaptureState("pending");
    void api.setInputCapture({ tabId: tab.id, captured: true }).then((result) => {
      if (generation !== captureRef.current.generation || !allowedRef.current || document.activeElement !== inputRef.current) return;
      captureRef.current.pending = false;
      if (!result.ok) { queuedInput.current = []; setCaptureState("released"); setError(result.error); return; }
      captureRef.current.captured = true;
      setCaptureState("captured");
      const queued = queuedInput.current.splice(0);
      if (queued.length) sendInputs(queued);
    }).catch(() => {
      if (generation === captureRef.current.generation) {
        captureRef.current.pending = false; queuedInput.current = []; setCaptureState("released");
        setError(t("keyboardCaptureFailed"));
      }
    });
  }, [api, sendInputs, tab.id, t]);

  const focus = useCallback((): void => {
    if (!allowedRef.current) return;
    inputRef.current?.focus({ preventScroll: true });
    // Window blur releases capture without changing the focused DOM element.
    capture();
  }, [capture]);

  const resize = useCallback((): void => {
    const bounds = hostRef.current?.getBoundingClientRect();
    if (!bounds || !resizeAllowedRef.current) return;
    const dimensions = rdpWindowResize(bounds, highDpiRef.current, window.devicePixelRatio);
    if (!dimensions) return;
    const { width, height, scaleFactor } = dimensions;
    const previous = lastResizeRef.current;
    if (!transportRef.current || previous?.width === width && previous.height === height && previous.scaleFactor === scaleFactor) return;
    transportRef.current.send({ type: "resize", width, height, scaleFactor });
    // Keep this across reattachment and server reactivation. ResizeObserver emits
    // an initial notification whenever observation resumes, even at the same size.
    lastResizeRef.current = { width, height, scaleFactor };
  }, []);

  const cancelResize = useCallback((): void => {
    clearTimeout(resizeTimerRef.current);
    resizeTimerRef.current = undefined;
  }, []);
  const scheduleResize = useCallback((): void => {
    cancelResize();
    resizeTimerRef.current = setTimeout(() => { resizeTimerRef.current = undefined; resize(); }, 350);
  }, [cancelResize, resize]);

  useImperativeHandle(ref, () => ({ focus, release, resizeToWindow: resize, savePreview: () => previewRef.current?.flush() ?? Promise.resolve(), specialKey: (kind) => {
    focus();
    sendInputs(specialKeyInputs(kind));
  } }), [focus, release, resize, sendInputs]);

  const drawCursor = useCallback((): void => {
    const canvas = cursorRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    const bitmap = cursorBitmapRef.current;
    const pointer = pointerRef.current;
    if (bitmap && pointer) context.drawImage(bitmap, pointer.x - cursorHotspotRef.current.x, pointer.y - cursorHotspotRef.current.y);
  }, []);

  const acceptCursor = useCallback((cursor: RdpCursor): void => {
    if (cursor.kind === "position") {
      if (!Number.isSafeInteger(cursor.x) || !Number.isSafeInteger(cursor.y) || cursor.x! < 0 || cursor.y! < 0 || cursor.x! > 8191 || cursor.y! > 8191) throw new Error(t("invalidCursorPosition"));
      pointerRef.current = { x: cursor.x!, y: cursor.y! };
    } else if (cursor.kind === "bitmap") {
      const { width, height, hotspotX, hotspotY, data } = cursor;
      if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width! < 1 || height! < 1 || width! > 256 || height! > 256 ||
        !Number.isSafeInteger(hotspotX) || !Number.isSafeInteger(hotspotY) || hotspotX! < 0 || hotspotY! < 0 || hotspotX! >= width! || hotspotY! >= height! ||
        !(data instanceof ArrayBuffer) || data.byteLength !== width! * height! * 4) throw new Error(t("invalidCursor"));
      const bitmap = document.createElement("canvas");
      bitmap.width = width!;
      bitmap.height = height!;
      const context = bitmap.getContext("2d");
      if (!context) throw new Error(t("cursorUnavailable"));
      context.putImageData(new ImageData(new Uint8ClampedArray(data), width!, height!), 0, 0);
      cursorBitmapRef.current = bitmap;
      cursorHotspotRef.current = { x: hotspotX!, y: hotspotY! };
      setCursorKind("bitmap");
    } else if (cursor.kind === "default" || cursor.kind === "hidden") {
      cursorBitmapRef.current = undefined;
      setCursorKind(cursor.kind);
    } else throw new Error(t("invalidCursor"));
    drawCursor();
  }, [drawCursor, t]);

  useEffect(() => {
    // Reattaching the viewer keeps the connection attempt. Share its save queue
    // so an older viewer's pending final image cannot overwrite a newer frame.
    const preview = tab.profileId && !tab.temporary ? new RdpPreview((dataUrl) => api.savePreview({ tabId: tab.id, attempt: tab.attempt, dataUrl })) : undefined;
    previewRef.current = preview;
    return () => {
      preview?.stop();
      if (previewRef.current === preview) previewRef.current = undefined;
    };
  }, [api, tab.attempt, tab.id, tab.profileId, tab.temporary]);

  const live = tab.state !== "disconnected" && tab.state !== "failed";
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !live) return;
    const controller = new AbortController();
    let transport: RdpTransport | undefined;
    let lastCursorSequence: number | undefined;
    setError(undefined);
    setAttached(false);
    setHasFrame(false);
    setFrameCount(0);
    let display: RdpDisplay;
    try { display = new RdpDisplay(canvas); }
    catch { setError(t("canvasFailed")); return; }
    const preview = previewRef.current;
    void RdpTransport.open(api, tab.id, tab.attempt, controller.signal, (message) => {
      if (controller.signal.aborted) return;
      if (message.type === "ready") {
        if (!isRdpReady(message)) throw new Error(t("unsupportedProtocol"));
        setAttached(true);
        transportRef.current?.send({ type: "snapshot" });
      } else if (message.type === "frame") {
        const committed = display.apply(message);
        transportRef.current?.send({ type: "ack", seq: message.seq });
        if (committed) {
          preview?.completedFrame(canvas);
          if (cursorRef.current && (cursorRef.current.width !== canvas.width || cursorRef.current.height !== canvas.height)) {
            cursorRef.current.width = canvas.width;
            cursorRef.current.height = canvas.height;
            drawCursor();
          }
          setHasFrame(true);
          setFrameCount((count) => count + 1);
        }
      } else if (message.type === "cursor") {
        if (!Number.isSafeInteger(message.seq) || message.seq < 1 || (lastCursorSequence !== undefined && message.seq !== lastCursorSequence + 1)) throw new Error(t("invalidCursorSequence"));
        acceptCursor(message);
        lastCursorSequence = message.seq;
        transportRef.current?.send({ type: "cursorAck", seq: message.seq });
      }
      else if (message.type === "closed") { void preview?.flush(); setError(t("viewerDetached")); setAttached(false); release(); }
      else throw new Error(t("unsupportedMessage"));
    }, (message) => { if (!controller.signal.aborted) { void preview?.flush(); setError(localizeViewerError(message, languageRef.current)); setAttached(false); release(); } }).then((connected) => {
      if (controller.signal.aborted) { connected.close(); return; }
      transport = connected;
      transportRef.current = connected;
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? localizeViewerError(cause.message, languageRef.current) : t("viewerAttachFailed"));
    });
    return () => {
      void preview?.flush();
      controller.abort();
      release();
      transport?.close();
      if (transportRef.current === transport) transportRef.current = undefined;
    };
  }, [acceptCursor, api, drawCursor, live, release, retry, tab.attempt, tab.id, tab.profileId, t]);

  useEffect(() => {
    if (!active || !inputEnabled) { release(); inputRef.current?.blur(); }
  }, [active, inputEnabled, release]);

  useEffect(() => {
    window.addEventListener("blur", release);
    const visibility = (): void => { if (document.hidden) release(); };
    document.addEventListener("visibilitychange", visibility);
    return () => { window.removeEventListener("blur", release); document.removeEventListener("visibilitychange", visibility); };
  }, [release]);

  useEffect(() => {
    if (!autoResize || !active || !attached || !hostRef.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(scheduleResize);
    observer.observe(hostRef.current);
    return () => { cancelResize(); observer.disconnect(); };
  }, [active, attached, autoResize, cancelResize, scheduleResize]);

  useEffect(() => {
    if (!autoResize || !highDpi || !active || !attached) return;
    let resolution: MediaQueryList;
    const changed = (): void => {
      resolution.removeEventListener("change", changed);
      watch();
      scheduleResize();
    };
    const watch = (): void => {
      resolution = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      resolution.addEventListener("change", changed);
    };
    // Moving the window between displays can change DPR without changing its
    // CSS dimensions. Re-arm the query after every density change.
    watch();
    return () => resolution.removeEventListener("change", changed);
  }, [active, attached, autoResize, highDpi, scheduleResize]);

  useEffect(() => {
    // A window may have changed size while the server was reconnecting. Apply
    // that latest size once active without replacing the observer for each phase.
    if (autoResize && active && attached && tab.state === "active") scheduleResize();
    else cancelResize();
    return cancelResize;
  }, [active, attached, autoResize, cancelResize, highDpi, scheduleResize, tab.state]);

  const point = useCallback((event: { clientX: number; clientY: number }): { x: number; y: number } | undefined => {
    const canvas = canvasRef.current;
    if (!canvas || !allowedRef.current) return undefined;
    const box = canvas.getBoundingClientRect();
    const ratio = scaleMode === "fit" ? Math.min(box.width / canvas.width, box.height / canvas.height) : 1;
    const bounds = { left: box.left + (box.width - canvas.width * ratio) / 2, top: box.top + (box.height - canvas.height * ratio) / 2,
      width: canvas.width * ratio, height: canvas.height * ratio };
    return desktopPoint(event.clientX, event.clientY, bounds, canvas.width, canvas.height);
  }, [scaleMode]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const wheel = (event: WheelEvent): void => {
      const position = point(event);
      if (!position) return;
      // React's wheel listener is passive; prevent the local actual-size viewport
      // from scrolling alongside the remote application.
      event.preventDefault();
      const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 800 : 1;
      const vertical = Math.round(Math.max(-32767, Math.min(32767, -event.deltaY * multiplier)));
      const horizontal = Math.round(Math.max(-32767, Math.min(32767, event.deltaX * multiplier)));
      if (vertical) sendInputs([{ kind: "mouse", ...position, wheel: vertical, horizontal: false }]);
      if (horizontal) sendInputs([{ kind: "mouse", ...position, wheel: horizontal, horizontal: true }]);
    };
    host.addEventListener("wheel", wheel, { passive: false });
    return () => host.removeEventListener("wheel", wheel);
  }, [point, sendInputs]);

  return <div className="rdp-viewer" data-active={active}>
    <div className="rdp-screen" data-application-context-menu-policy="inspect-only" data-scale={scaleMode} data-cursor={cursorKind} data-frame-count={frameCount} data-input-capture={captureState} ref={hostRef}
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        const position = point(event);
        const button = pointerButton(event.button);
        if (!position || !button) return;
        event.preventDefault();
        pressedButtons.current.add(event.button);
        focus();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        sendInputs([{ kind: "mouse", ...position, button, down: true }]);
      }}
      onPointerUp={(event) => {
        pressedButtons.current.delete(event.button);
        const position = point(event);
        const button = pointerButton(event.button);
        if (position && button) sendInputs([{ kind: "mouse", ...position, button, down: false }]);
        if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onPointerCancel={release}
      onLostPointerCapture={() => { if (pressedButtons.current.size) release(); }}
      onPointerMove={(event) => {
        const position = point(event);
        if (!position) return;
        pointerRef.current = position;
        drawCursor();
        sendInputs([{ kind: "mouse", ...position }]);
      }}
      onPointerLeave={() => { pointerRef.current = undefined; drawCursor(); }}>
      <canvas aria-label={formatMessage(t("desktopFor"), { name: tab.label })} className="rdp-screen__canvas" ref={canvasRef} width={initialSize.current.width} height={initialSize.current.height} />
      <canvas aria-hidden className="rdp-screen__cursor" ref={cursorRef} width={initialSize.current.width} height={initialSize.current.height} />
      <textarea aria-label={formatMessage(t("keyboardInputFor"), { name: tab.label })} className="rdp-screen__input" ref={inputRef} autoCapitalize="off" autoComplete="off" spellCheck={false}
        tabIndex={active && inputEnabled ? 0 : -1}
        onFocus={capture}
        onBlur={release}
        onKeyDown={(event) => {
          if (!allowedRef.current) return;
          if (event.ctrlKey && event.altKey && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); release(); inputRef.current?.blur(); return; }
          if (event.nativeEvent.isComposing || composingRef.current || event.key === "Dead" || event.key === "Process") return;
          event.preventDefault();
          event.stopPropagation();
          sendInputs(keyboardRef.current.keyDown(event.nativeEvent));
        }}
        onKeyUp={(event) => { event.preventDefault(); event.stopPropagation(); sendInputs(keyboardRef.current.keyUp(event.nativeEvent)); }}
        onCompositionStart={() => { composingRef.current = true; }}
        onCompositionEnd={(event) => { composingRef.current = false; sendInputs(unicodeInputs(event.data)); event.currentTarget.value = ""; }}
        onInput={(event) => { if (!composingRef.current && event.currentTarget.value) { sendInputs(unicodeInputs(event.currentTarget.value)); event.currentTarget.value = ""; } }} />
      {(!hasFrame || error || !live) && <div className="rdp-screen__message" role={error ? "alert" : "status"}>
        <p className="text-sm">{live ? error ?? tab.error ?? (tab.state === "active" ? t("waitingDesktop") : phaseLabel(tab.state, language)) : tab.error ?? phaseLabel(tab.state, language)}</p>
        {error && live ? <Button size="sm" variant="secondary" onPress={() => setRetry((value) => value + 1)}>{t("reattachViewer")}</Button> : null}
      </div>}
    </div>
  </div>;
});

function pointerButton(button: number): "left" | "middle" | "right" | "back" | "forward" | undefined {
  return (["left", "middle", "right", "back", "forward"] as const)[button];
}

export function phaseLabel(phase: RdpTab["state"], language: ApplicationLanguage = "en"): string {
  switch (phase) {
    case "connecting": return rdpWindowText(language, "connecting");
    case "certificate-review": return rdpWindowText(language, "certificateReview");
    case "authenticating": return rdpWindowText(language, "signingIn");
    case "active": return rdpWindowText(language, "connected");
    case "disconnected": return rdpWindowText(language, "disconnected");
    case "failed": return rdpWindowText(language, "connectionFailed");
  }
}
