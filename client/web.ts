import { Platform } from "react-native";

interface KeyEventLike {
  key: string;
  code: string;
  shiftKey: boolean;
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

/**
 * Web only: number row (Digit1..Digit0) and numpad (Numpad1..Numpad0) keys without modifiers call
 * `onDigit` with 1..9, and 10 for 0. Uses `code`, so it works with any layout and NumLock off.
 */
export function captureDigitKeys(onDigit: (n: number) => void): () => void {
  if (Platform.OS !== "web") return () => {};
  const target = globalThis as unknown as KeyTarget;
  const listener = (event: KeyEventLike) => {
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const match = /^(?:Digit|Numpad)([0-9])$/.exec(event.code);
    if (!match) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    onDigit(match[1] === "0" ? 10 : Number(match[1]));
  };
  target.addEventListener("keydown", listener, true);
  return () => target.removeEventListener("keydown", listener, true);
}

/**
 * Web only: printable characters typed without Ctrl/Alt/Meta go to `onChar`, Backspace to
 * `onBackspace`. A key is swallowed only when its handler returns true. Digits are never passed;
 * they belong to captureDigitKeys.
 */
export function captureTyping(onChar: (char: string) => boolean, onBackspace: () => boolean): () => void {
  if (Platform.OS !== "web") return () => {};
  const target = globalThis as unknown as KeyTarget;
  const listener = (event: KeyEventLike) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    let handled: boolean;
    if (event.key === "Backspace") handled = onBackspace();
    else if (
      event.key.length !== 1 ||
      /[0-9]/.test(event.key) ||
      (!event.shiftKey && /^(?:Digit|Numpad)[0-9]$/.test(event.code))
    )
      return;
    else handled = onChar(event.key);
    if (!handled) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  target.addEventListener("keydown", listener, true);
  return () => target.removeEventListener("keydown", listener, true);
}

/**
 * Web only: calls `onEnter` when Enter (not Shift+Enter, not an IME commit) is pressed outside
 * dialogs and single-line inputs. `textarea` is the text when focus is in a multi-line text box
 * (like the agent composer), else null. Observes only; the key still does its normal job.
 */
export function watchEnter(onEnter: (textarea: string | null) => void): () => void {
  if (Platform.OS !== "web") return () => {};
  const target = globalThis as unknown as {
    addEventListener(type: "keydown", listener: (event: Event) => void, capture: boolean): void;
    removeEventListener(type: "keydown", listener: (event: Event) => void, capture: boolean): void;
  };
  const listener = (event: Event) => {
    const e = event as Event & { key?: string; shiftKey?: boolean; isComposing?: boolean };
    if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    const el = event.target as {
      tagName?: string;
      value?: string;
      isContentEditable?: boolean;
      closest?(selector: string): unknown;
    } | null;
    if (el?.closest?.('[role="dialog"], [aria-modal="true"]')) return;
    if (el?.tagName === "INPUT" || el?.isContentEditable) return;
    onEnter(el?.tagName === "TEXTAREA" ? (el.value ?? "") : null);
  };
  target.addEventListener("keydown", listener, true);
  return () => target.removeEventListener("keydown", listener, true);
}

const POINTER_TYPES =["pointerdown", "pointerup", "mousedown", "mouseup", "click"] as const;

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
