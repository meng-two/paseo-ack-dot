import { Platform } from "react-native";

interface KeyEventLike {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}

interface KeyTarget {
  addEventListener(type: "keydown", listener: (event: KeyEventLike) => void, capture: boolean): void;
  removeEventListener(type: "keydown", listener: (event: KeyEventLike) => void, capture: boolean): void;
}

/**
 * Web only: takes Tab (and Shift+Tab) before anything else sees it, so focus does not move and only
 * `onTab` runs. Returns the cleanup. No-op on native, which has no Tab key.
 */
export function captureTabKey(onTab: () => void): () => void {
  if (Platform.OS !== "web") return () => {};
  const target = globalThis as unknown as KeyTarget;
  const listener = (event: KeyEventLike) => {
    if (event.key !== "Tab" || event.altKey || event.metaKey) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    // Ctrl+Tab and Ctrl+Shift+Tab are swallowed so tab switching behind the modal does not run.
    if (!event.ctrlKey) onTab();
  };
  target.addEventListener("keydown", listener, true);
  return () => target.removeEventListener("keydown", listener, true);
}

interface WindowLike {
  addEventListener(type: string, listener: (event: KeyEventLike) => void, capture: boolean): void;
  removeEventListener(type: string, listener: (event: KeyEventLike) => void, capture: boolean): void;
}

/**
 * Web only: Alt held alone for `delayMs` calls `onHold`; releasing it (or leaving the window) calls
 * `onRelease`. Any other key while Alt is down cancels, so Alt+V and similar combos never trigger it.
 */
export function watchAltHold(onHold: () => void, onRelease: () => void, delayMs = 200): () => void {
  if (Platform.OS !== "web") return () => {};
  const target = globalThis as unknown as WindowLike;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let armed = false;
  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const down = (event: KeyEventLike & { repeat?: boolean }) => {
    if (event.key === "Alt" && !event.ctrlKey && !event.metaKey) {
      if (event.repeat || timer || armed) return;
      timer = setTimeout(() => {
        timer = null;
        armed = true;
        onHold();
      }, delayMs);
      return;
    }
    cancel();
  };
  const up = (event: KeyEventLike) => {
    if (event.key !== "Alt") return;
    cancel();
    if (armed) {
      armed = false;
      onRelease();
    }
  };
  const blur = () => up({ key: "Alt" } as KeyEventLike);
  target.addEventListener("keydown", down, true);
  target.addEventListener("keyup", up, true);
  target.addEventListener("blur", blur, true);
  return () => {
    cancel();
    target.removeEventListener("keydown", down, true);
    target.removeEventListener("keyup", up, true);
    target.removeEventListener("blur", blur, true);
  };
}

const POINTER_TYPES = ["pointerdown", "pointerup", "mousedown", "mouseup", "click"] as const;

/**
 * Web only: presses ignore pointer events that carry Alt. While mounted, each such event is
 * swallowed and re-sent to the same element as a copy without Alt, so holding Alt still clicks.
 */
export function allowAltClicks(): () => void {
  if (Platform.OS !== "web") return () => {};
  const target = globalThis as unknown as {
    addEventListener(type: string, listener: (event: Event) => void, capture: boolean): void;
    removeEventListener(type: string, listener: (event: Event) => void, capture: boolean): void;
  };
  const listener = (event: Event) => {
    const e = event as Event & { altKey?: boolean };
    if (!e.altKey || !event.isTrusted || !event.target) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    const init: Record<string, unknown> = {};
    for (const key in event) init[key] = (event as unknown as Record<string, unknown>)[key];
    init.altKey = false;
    const Ctor = event.constructor as new (type: string, init: object) => Event;
    event.target.dispatchEvent(new Ctor(event.type, init));
  };
  POINTER_TYPES.forEach((type) => target.addEventListener(type, listener, true));
  return () => POINTER_TYPES.forEach((type) => target.removeEventListener(type, listener, true));
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const storage = (globalThis as { localStorage?: StorageLike }).localStorage;

/** Device-local value that survives restarts (web only; elsewhere it lasts for the session). */
export function loadPref(key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function savePref(key: string, value: string) {
  try {
    storage?.setItem(key, value);
  } catch {}
}
