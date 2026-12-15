const IDLE_MS = 700;
const SCROLLING = "data-tabby-scrolling";

/** Capture non-bubbling scrolls, including nested panels and portaled dialogs. */
export function installAutoHideScrollbars() {
  const timers = new Map<Element, number>();

  function onScroll(event: Event) {
    const target =
      event.target === document ? document.documentElement : event.target;
    if (!(target instanceof Element)) return;

    const previous = timers.get(target);
    if (previous === undefined) target.setAttribute(SCROLLING, "");
    else window.clearTimeout(previous);

    const timer = window.setTimeout(() => {
      target.removeAttribute(SCROLLING);
      timers.delete(target);
    }, IDLE_MS);
    timers.set(target, timer);
  }

  document.addEventListener("scroll", onScroll, {
    capture: true,
    passive: true,
  });
  return () => {
    document.removeEventListener("scroll", onScroll, true);
    for (const [target, timer] of timers) {
      window.clearTimeout(timer);
      target.removeAttribute(SCROLLING);
    }
    timers.clear();
  };
}
