/** Agent metadata key: ISO time the last turn completed. Present until the user acknowledges it. */
export const DONE_KEY = "paseo-ack-dot.doneAt";

export function doneAt(metadata: Readonly<Record<string, unknown>>): string | null {
  const value = metadata[DONE_KEY];
  return typeof value === "string" ? value : null;
}
