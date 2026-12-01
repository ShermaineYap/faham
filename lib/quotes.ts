/**
 * Quote verification. The grader must back every judgement with short quotes
 * from the passage and from the student's transcript. Models sometimes
 * paraphrase or invent quotes, so every quote is checked against the source
 * text and unverified ones are dropped before a lecturer ever sees them.
 */

export function normalise(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[‘’“”"'`]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(s: string): string[] {
  return normalise(s).split(" ").filter(Boolean);
}

/**
 * True when the quote appears in the source exactly (after normalisation), or
 * when at least `minOverlap` of its words appear in one contiguous window of
 * the source of the same length. Short quotes (under 3 words) must match
 * exactly, because fuzzy matching on 1-2 words proves nothing.
 */
export function quoteFound(quote: string, source: string, minOverlap = 0.85): boolean {
  const q = normalise(quote);
  const src = normalise(source);
  if (!q) return false;
  if (src.includes(q)) return true;
  const qt = tokens(quote);
  if (qt.length < 3) return false;
  const st = tokens(source);
  const n = qt.length;
  for (let i = 0; i + n <= st.length + 2; i++) {
    const win = new Set(st.slice(i, i + n + 2));
    let hit = 0;
    for (const t of qt) if (win.has(t)) hit++;
    if (hit / n >= minOverlap) return true;
  }
  return false;
}

export type Quote = { text: string; source: "passage" | "answer" };

export function verifyQuotes(
  quotes: Quote[],
  passage: string,
  answer: string,
): { kept: Quote[]; dropped: Quote[] } {
  const kept: Quote[] = [];
  const dropped: Quote[] = [];
  for (const q of quotes) {
    const src = q.source === "passage" ? passage : answer;
    (quoteFound(q.text, src) ? kept : dropped).push(q);
  }
  return { kept, dropped };
}
