export type Passage = { id: string; text: string };

const TARGET_WORDS = 140;
const MAX_WORDS = 220;
const MIN_WORDS = 25;

/** Normalise whitespace and drop lines that look like page furniture. */
export function cleanText(raw: string): string {
  return raw
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => !/^(page\s*)?\d{1,4}(\s*(of|\/)\s*\d{1,4})?$/i.test(l))
    .join("\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

function splitLong(par: string): string[] {
  if (words(par) <= MAX_WORDS) return [par];
  const sentences = par.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [par];
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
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
