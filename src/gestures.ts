export type ReadingStep = (axis: "length" | "depth", direction: -1 | 1) => void;
export type GesturePreview = { axis: "length" | "depth"; direction: -1 | 1 };

/** Opt-in touchscreen gestures; touch-action: pan-y leaves vertical scrolling native. */
export function attachReadingGestures(
  element: HTMLElement,
  enabled: () => boolean,
  step: ReadingStep,
  onPreview?: (preview: GesturePreview | null) => void,
) {
  let start: { x: number; y: number; distance: number } | undefined;
  let deltaX = 0;
  let deltaY = 0;
  let ratio = 1;
  let pinched = false;
  let lastPreviewKey = "";
  const emitPreview = (preview: GesturePreview | null) => {
    if (!onPreview) {
      return;
    }
    const key = preview ? `${preview.axis}:${preview.direction}` : "";
    if (key !== lastPreviewKey) {
      lastPreviewKey = key;
      onPreview(preview);
    }
  };
  const clear = () => {
    start = undefined;
    deltaX = 0;
    deltaY = 0;
    ratio = 1;
    pinched = false;
    emitPreview(null);
  };
  const distance = (touches: TouchList) =>
    Math.hypot(
      touches[0]!.clientX - touches[1]!.clientX,
      touches[0]!.clientY - touches[1]!.clientY,
    );
  const belongsToReading = (touches: TouchList) =>
    Array.from(touches).every(
      (touch) =>
        touch.target instanceof Element &&
        element.contains(touch.target) &&
        !touch.target.closest("a, pre, table"),
    );
  const begin = (event: TouchEvent) => {
    if (!enabled() || event.touches.length > 2 || !belongsToReading(event.touches)) {
      clear();
      return;
    }
    if (event.touches.length === 2) {
      start = { x: 0, y: 0, distance: distance(event.touches) };
      pinched = true;
      ratio = 1;
    } else if (!pinched) {
      clear();
      start = { x: event.touches[0]!.clientX, y: event.touches[0]!.clientY, distance: 0 };
    }
  };
  const move = (event: TouchEvent) => {
    if (!start || !enabled() || !belongsToReading(event.touches)) {
      clear();
      return;
    }
    if (pinched && event.touches.length === 2 && start.distance > 0) {
      ratio = distance(event.touches) / start.distance;
      event.preventDefault();
      emitPreview(
        ratio <= 0.8 || ratio >= 1.25
          ? { axis: "length", direction: ratio > 1 ? 1 : -1 }
          : null,
      );
    } else if (!pinched && event.touches.length === 1) {
      deltaX = event.touches[0]!.clientX - start.x;
      deltaY = event.touches[0]!.clientY - start.y;
      if (Math.abs(deltaX) > 20 && Math.abs(deltaX) > Math.abs(deltaY) * 1.5) {
        event.preventDefault();
      }
      emitPreview(
        Math.abs(deltaX) >= 60 && Math.abs(deltaX) > Math.abs(deltaY) * 1.5
          ? { axis: "depth", direction: deltaX > 0 ? 1 : -1 }
          : null,
      );
    }
  };
  const end = (event: TouchEvent) => {
    if (!belongsToReading(event.touches)) {
      clear();
      return;
    }
    if (event.touches.length) {
      return;
    }
    if (start && enabled()) {
      if (pinched && (ratio <= 0.8 || ratio >= 1.25)) {
        step("length", ratio > 1 ? 1 : -1);
      } else if (!pinched && Math.abs(deltaX) >= 60 && Math.abs(deltaX) > Math.abs(deltaY) * 1.5) {
        step("depth", deltaX > 0 ? 1 : -1);
      }
    }
    clear();
  };
  element.addEventListener("touchstart", begin, { passive: true });
  element.addEventListener("touchmove", move, { passive: false });
  element.addEventListener("touchend", end);
  element.addEventListener("touchcancel", clear);
  return () => {
    element.removeEventListener("touchstart", begin);
    element.removeEventListener("touchmove", move);
    element.removeEventListener("touchend", end);
    element.removeEventListener("touchcancel", clear);
    clear();
  };
}
