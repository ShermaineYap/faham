export type Passage = { id: string; text: string };

const TARGET_WORDS = 140;
const MAX_WORDS = 220;
const MIN_WORDS = 25;

/** Normalise whitespace, drop page-number lines and rejoin words split by PDF line breaks. */
export function cleanText(raw: string): string {
  return raw
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => !/^(page\s*)?\d{1,4}(\s*(of|\/)\s*\d{1,4})?$/i.test(l))
    .join("\n")
    .replace(/[ \t]+/g, " ")
    // "computer- vision" -> "computer-vision" (hyphen left by a line break)
    .replace(/(\p{L})- (\p{Ll})/gu, "$1-$2")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const norm = (w: string) => w.toLowerCase().replace(/\d+/g, "#");

/**
 * Remove running headers and footers: the longest run of words that opens (or
 * closes) at least 60% of pages, ignoring page numbers. PDF text often has the
 * header glued onto the first sentence with no line break, so this works on
 * words rather than lines.
 */
export function stripRunningHeaders(pages: string[]): string[] {
  const nonEmpty = pages.filter((p) => p.trim());
  if (nonEmpty.length < 3) return pages;
  const toks = pages.map((p) => p.trim().split(/\s+/).filter(Boolean));
  const need = Math.ceil(nonEmpty.length * 0.6);
  const runLength = (fromEnd: boolean) => {
    let best = 0;
    for (let k = 1; k <= 20; k++) {
      const counts = new Map<string, number>();
      for (const t of toks) {
        if (t.length <= k + 5) continue;
        const slice = fromEnd ? t.slice(-k) : t.slice(0, k);
        const key = slice.map(norm).join(" ");
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      const top = Math.max(0, ...counts.values());
      if (top >= need) best = k;
      else break;
    }
    return best;
  };
  const head = runLength(false);
  const tail = runLength(true);
  if (!head && !tail) return pages;
  const headKey = (t: string[]) => t.slice(0, head).map(norm).join(" ");
  const tailKey = (t: string[]) => t.slice(-tail).map(norm).join(" ");
  const tally = (f: (t: string[]) => string) => {
    const c = new Map<string, number>();
    for (const t of toks) if (t.length) c.set(f(t), (c.get(f(t)) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  const commonHead = head ? tally(headKey) : undefined;
  const commonTail = tail ? tally(tailKey) : undefined;
  // Cut words off the original strings so line breaks inside the page survive.
  const dropFirst = (str: string, k: number) => str.replace(new RegExp(`^\\s*(?:\\S+\\s+){${k}}`), "");
  const dropLast = (str: string, k: number) => str.replace(new RegExp(`(?:\\s+\\S+){${k}}\\s*$`), "");
  // The same header/footer words can also sit mid-page (e.g. a heading printed
  // after the footer), so remove every occurrence, with any page number.
  const anywhere = (key: string | undefined) => {
    if (!key) return null;
    const parts = key.split(" ").map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/#/g, "\\d+"));
    if (parts.join("").replace(/\\d\+/g, "").length < 12) return null; // too short to be safe
    return new RegExp(`(?:^|\\s)${parts.join("\\s+")}(?=\\s|$)`, "gi");
  };
  const headRe = anywhere(commonHead);
  const tailRe = anywhere(commonTail);
  return pages.map((page, i) => {
    const t = toks[i];
    let out = page;
    if (head && t.length > head && headKey(t) === commonHead) out = dropFirst(out, head);
    if (tail && t.length > head + tail && tailKey(t) === commonTail) out = dropLast(out, tail);
    if (headRe) out = out.replace(headRe, " ");
    if (tailRe) out = out.replace(tailRe, " ");
    return out.replace(/[ \t]{2,}/g, " ").trim();
  });
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

const ABBREV = /(?:\bet al|\be\.g|\bi\.e|\betc|\bvs|\bfig|\bfigs|\beq|\bno|\bdr|\bprof|\bmr|\bmrs|\bms|\bcf|\bapprox|\bsect?|\bp|\bpp|\bvol|\b[A-Z])\.$/i;

/** Split into sentences without breaking after "et al.", "e.g.", "Fig.", initials or decimals. */
export function sentences(par: string): string[] {
  const parts = par.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [par];
  const out: string[] = [];
  for (const part of parts) {
    const prev = out[out.length - 1];
    if (prev !== undefined && (ABBREV.test(prev.trimEnd()) || /\d\.$/.test(prev.trimEnd()) && /^\d/.test(part))) {
      out[out.length - 1] = prev + part;
    } else out.push(part);
  }
  return out;
}

function splitLong(par: string): string[] {
  if (words(par) <= MAX_WORDS) return [par];
  const sentences_ = sentences(par);
  const out: string[] = [];
  let cur = "";
  for (const s of sentences_) {
    if (cur && words(cur + s) > TARGET_WORDS) {
      out.push(cur.trim());
      cur = "";
    }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * Split a document into passages of roughly 140 words, keeping paragraph
 * boundaries where possible. Each passage gets a stable id (P1, P2, ...)
 * that questions and grades point back to.
 */
export function toPassages(raw: string): Passage[] {
  const pars = cleanText(raw)
    .split(/\n\s*\n|\n(?=[A-Z0-9][^\n]{0,80}\n)/)
    .map((p) => p.replace(/\n/g, " ").trim())
    .filter(Boolean)
    .flatMap(splitLong);

  const merged: string[] = [];
  let buf = "";
  for (const p of pars) {
    const next = buf ? `${buf} ${p}` : p;
    if (words(next) < TARGET_WORDS && words(p) < TARGET_WORDS) {
      buf = next;
      continue;
    }
    if (buf && words(buf) >= MIN_WORDS) {
      merged.push(buf);
      buf = p;
    } else {
      merged.push(next);
      buf = "";
    }
  }
  if (buf) {
    if (words(buf) < MIN_WORDS && merged.length) merged[merged.length - 1] += ` ${buf}`;
    else merged.push(buf);
  }
  return merged.map((text, i) => ({ id: `P${i + 1}`, text }));
}

/**
 * Pick an evenly spread subset of passages so long reports fit the model's
 * budget while still covering beginning, middle and end.
 */
export function sampleSpread(ps: Passage[], max: number): Passage[] {
  if (ps.length <= max) return ps;
  const step = ps.length / max;
  return Array.from({ length: max }, (_, i) => ps[Math.floor(i * step)]);
}
