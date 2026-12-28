// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { attachReadingGestures } from "./gestures.js";

function harness() {
  const article = document.createElement("article");
  const step = vi.fn();
  let enabled = true;
  const dispose = attachReadingGestures(article, () => enabled, step);
  const touch = (type: string, points: [number, number][], target = article) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "touches", {
      value: points.map(([clientX, clientY]) => ({ clientX, clientY, target })),
    });
    target.dispatchEvent(event);
    return event;
  };
  return {
    article,
    step,
    dispose,
    touch,
    disable: () => {
      enabled = false;
    },
  };
}

describe("reading gestures", () => {
  it.each([
    [79, -1],
    [80, -1],
    [81, 0],
    [124, 0],
    [125, 1],
    [126, 1],
  ])("commits pinch distance %i only on final lift", (distance, direction) => {
    const { touch, step } = harness();
    touch("touchstart", [[0, 0]]);
    touch("touchstart", [
      [0, 0],
      [100, 0],
    ]);
    touch("touchmove", [
      [0, 0],
      [distance!, 0],
    ]);
    expect(step).not.toHaveBeenCalled();
    touch("touchend", [[0, 0]]);
    expect(step).not.toHaveBeenCalled();
    touch("touchend", []);
    expect(step.mock.calls).toEqual(direction ? [["length", direction]] : []);
    touch("touchend", []);
    expect(step).toHaveBeenCalledTimes(direction ? 1 : 0);
  });
  it.each([
    [59, 0, 0],
    [60, 0, 1],
    [-60, 0, -1],
    [60, 60, 0],
    [0, 100, 0],
  ])("distinguishes horizontal swipe %i/%i from scroll", (x, y, direction) => {
    const { touch, step } = harness();
    touch("touchstart", [[0, 0]]);
    const event = touch("touchmove", [[x!, y!]]);
    if (y === 100) {
      expect(event.defaultPrevented).toBe(false);
    }
    touch("touchend", []);
    expect(step.mock.calls).toEqual(direction ? [["depth", direction]] : []);
  });
  it.each(["cancel", "disabled", "dispose", "third finger"])("never submits after %s", (mode) => {
    const { touch, step, disable, dispose } = harness();
    touch("touchstart", [
      [0, 0],
      [100, 0],
    ]);
    touch("touchmove", [
      [0, 0],
      [150, 0],
    ]);
    if (mode === "cancel") {
      touch("touchcancel", []);
    }
    if (mode === "disabled") {
      disable();
    }
    if (mode === "dispose") {
      dispose();
    }
    if (mode === "third finger") {
      touch("touchstart", [
        [0, 0],
        [150, 0],
        [50, 50],
      ]);
    }
    touch("touchend", []);
    expect(step).not.toHaveBeenCalled();
  });
  it("rejects a pinch with a finger outside the reading", () => {
    const { article, touch, step } = harness();
    touch("touchstart", [[0, 0]]);
    const event = new Event("touchmove", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "touches", {
      value: [
        { clientX: 0, clientY: 0, target: article },
        { clientX: 150, clientY: 0, target: document.body },
      ],
    });
    article.dispatchEvent(event);
    touch("touchend", []);
    expect(event.defaultPrevented).toBe(false);
    expect(step).not.toHaveBeenCalled();
  });
  it("does not replay a pinch after an outside contact outlives the local contacts", () => {
    const { article, touch, step } = harness();
    touch("touchstart", [
      [0, 0],
      [100, 0],
    ]);
    touch("touchmove", [
      [0, 0],
      [150, 0],
    ]);
    const event = new Event("touchend", { bubbles: true });
    Object.defineProperty(event, "touches", {
      value: [{ clientX: 300, clientY: 0, target: document.body }],
    });
    article.dispatchEvent(event);
    touch("touchstart", [[0, 0]]);
    touch("touchend", []);
    expect(step).not.toHaveBeenCalled();
  });
  it("does not consume touches on links or horizontally scrollable content", () => {
    const { article, touch, step } = harness();
    for (const tag of ["a", "pre", "table"]) {
      const child = document.createElement(tag);
      article.append(child);
      touch(
        "touchstart",
        [
          [0, 0],
          [100, 0],
        ],
        child,
      );
      expect(
        touch(
          "touchmove",
          [
            [0, 0],
            [150, 0],
          ],
          child,
        ).defaultPrevented,
      ).toBe(false);
      touch("touchend", [], child);
    }
    expect(step).not.toHaveBeenCalled();
  });

  it("emits live preview updates when crossing threshold and clears on release", () => {
    const article = document.createElement("article");
    const step = vi.fn();
    const preview = vi.fn();
    attachReadingGestures(article, () => true, step, preview);
    const fire = (type: string, points: [number, number][]) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "touches", {
        value: points.map(([clientX, clientY]) => ({ clientX, clientY, target: article })),
      });
      article.dispatchEvent(event);
    };
    fire("touchstart", [[0, 0]]);
    fire("touchmove", [[40, 0]]);
    expect(preview).not.toHaveBeenCalled();
    fire("touchmove", [[70, 0]]);
    expect(preview).toHaveBeenLastCalledWith({ axis: "depth", direction: 1 });
    fire("touchmove", [[30, 0]]);
    expect(preview).toHaveBeenLastCalledWith(null);
    fire("touchmove", [[-65, 0]]);
    expect(preview).toHaveBeenLastCalledWith({ axis: "depth", direction: -1 });
    fire("touchend", []);
    expect(preview).toHaveBeenLastCalledWith(null);
    expect(step).toHaveBeenCalledWith("depth", -1);
  });
});
