import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installAutoHideScrollbars } from "./autoHideScrollbars";

describe("auto-hiding scrollbars", () => {
  let dispose: () => void;
  const active = (element: Element) =>
    element.hasAttribute("data-tabby-scrolling");
  const scroll = (target: EventTarget) =>
    target.dispatchEvent(new Event("scroll"));

  beforeEach(() => {
    vi.useFakeTimers();
    dispose = installAutoHideScrollbars();
  });

  afterEach(() => {
    dispose();
    vi.useRealTimers();
  });

  it("handles newly mounted nested panels independently, ignoring hover and wheel alone", () => {
    const panel = document.body.appendChild(document.createElement("div"));
    const list = panel.appendChild(document.createElement("div"));
    list.dispatchEvent(new Event("mouseover"));
    list.dispatchEvent(new Event("wheel"));
    expect(active(list)).toBe(false);
    scroll(list);
    expect(active(list)).toBe(true);
    expect(active(panel)).toBe(false);
    vi.advanceTimersByTime(400);
    scroll(panel);
    vi.advanceTimersByTime(300);
    expect(active(list)).toBe(false);
    expect(active(panel)).toBe(true);
    panel.remove();
    vi.advanceTimersByTime(400);
    expect(active(panel)).toBe(false);
  });

  it("keeps the viewport visible until the last scroll settles", () => {
    scroll(document);
    vi.advanceTimersByTime(600);
    scroll(document);
    vi.advanceTimersByTime(600);
    expect(active(document.documentElement)).toBe(true);
    vi.advanceTimersByTime(100);
    expect(active(document.documentElement)).toBe(false);
  });

  it("removes pending timers, state and the listener on teardown", () => {
    scroll(document);
    scroll(document.body);
    dispose();
    expect(vi.getTimerCount()).toBe(0);
    expect(active(document.body)).toBe(false);
    scroll(document);
    expect(active(document.documentElement)).toBe(false);
  });
});
