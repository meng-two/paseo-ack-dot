/**
 * Fuzzy subsequence matching (VS Code/Sublime style), ported from ming_helper's palette: the query's
 * characters must appear in order, not necessarily contiguously, case-insensitive. The score rewards
 * word-boundary hits (string start, after a separator, camelCase hump), consecutive hits and an
 * unbroken whole-query run; it penalizes unmatched leading and leftover characters.
 */
const SEQUENTIAL_BONUS = 15;
const BOUNDARY_BONUS = 30;
const FIRST_LETTER_BONUS = 15;
const LEADING_PENALTY = -3;
const MAX_LEADING_PENALTY = -9;
const UNMATCHED_PENALTY = -1;
const CONTIGUOUS_BONUS = 60;
const WORD_PREFIX_BONUS = 30;
const SEPARATORS = new Set([" ", "_", "-", ".", "/", "\\", "("]);

function isBoundary(text: string, i: number): boolean {
  if (i === 0) return true;
  const prev = text[i - 1]!;
  if (SEPARATORS.has(prev)) return true;
  const cur = text[i]!;
  return prev !== prev.toUpperCase() && cur !== cur.toLowerCase();
}

/** Score of the best alignment of `query` in `text`, higher is better; null when it does not match. */
export function fuzzyScore(query: string, text: string): number | null {
  if (!query) return 0;
  const q = query.toLowerCase();
  const tl = text.toLowerCase();
  const n = q.length;
  const m = text.length;
  if (n > m) return null;
  // best[j]: best score with the current query char landing on text index j.
  let best: (number | null)[] = new Array(m).fill(null);
  for (let j = 0; j < m; j++) {
    if (tl[j] !== q[0]) continue;
    best[j] =
      (isBoundary(text, j) ? BOUNDARY_BONUS : 0) +
      (j === 0 ? FIRST_LETTER_BONUS : 0) +
      Math.max(MAX_LEADING_PENALTY, LEADING_PENALTY * j);
  }
  for (let i = 1; i < n; i++) {
    const next: (number | null)[] = new Array(m).fill(null);
    for (let j = i; j < m; j++) {
      if (tl[j] !== q[i]) continue;
      const boundary = isBoundary(text, j) ? BOUNDARY_BONUS : 0;
      let candidate: number | null = null;
      for (let k = i - 1; k < j; k++) {
        const prev = best[k];
        if (prev == null) continue;
        const value = prev + boundary + (k === j - 1 ? SEQUENTIAL_BONUS : 0);
        if (candidate === null || value > candidate) candidate = value;
      }
      next[j] = candidate;
    }
    best = next;
  }
  let top: number | null = null;
  for (const s of best) if (s !== null && (top === null || s > top)) top = s;
  if (top === null) return null;
  let score = top + UNMATCHED_PENALTY * (m - n);
  const pos = tl.indexOf(q);
  if (pos !== -1) {
    score += CONTIGUOUS_BONUS;
    if (isBoundary(text, pos)) score += WORD_PREFIX_BONUS;
  }
  return score;
}
