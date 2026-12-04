import { GoogleGenAI, ThinkingLevel, type Part } from "@google/genai";
import { z } from "zod";

let client: GoogleGenAI | null = null;

export function hasKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

function ai(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not set");
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return client;
}

let resolved: string | null = null;
let thinkingOk = true;

export const MODEL = () => resolved || process.env.GEMINI_MODEL || "gemini-3.8-flash";
/** Models that recently answered "high demand", skipped until the time shown. */
const busyUntil = new Map<string, number>();

/**
 * Rank model ids: stable Flash models newest first, then Flash-Lite models as a
 * last resort when every Flash model is overloaded. Preview, live, image and
 * other special variants are skipped.
 */
export function rankFlash(ids: string[]): string[] {
  const version = (id: string) => Number(id.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? 0);
  const clean = ids.map((id) => id.replace(/^models\//, ""));
  const byVersion = (a: string, b: string) => version(b) - version(a) || a.length - b.length;
  const flash = clean.filter((id) => /^gemini-\d+(\.\d+)?-flash(-\d{3})?$/.test(id) && version(id) >= 3).sort(byVersion);
  const lite = clean.filter((id) => /^gemini-\d+(\.\d+)?-flash-lite(-\d{3})?$/.test(id) && version(id) >= 3).sort(byVersion);
  return [...flash, ...lite];
}

let candidates: string[] | null = null;

/** Every Flash model this key can use, newest first. */
async function flashModels(): Promise<string[]> {
  if (candidates) return candidates;
  const ids: string[] = [];
  const pager = await ai().models.list();
  for await (const m of pager) {
    if (m.name && (m.supportedActions ?? ["generateContent"]).includes("generateContent")) ids.push(m.name);
  }
  candidates = rankFlash(ids);
  if (!candidates.length) throw new Error("No Gemini Flash model is available for this API key.");
  return candidates;
}

/** Move to the next Flash model that has not recently been overloaded. */
async function switchModel(): Promise<boolean> {
  const list = await flashModels();
  const now = Date.now();
  const free = list.filter((m) => m !== MODEL() && (busyUntil.get(m) ?? 0) < now);
  const next = free[0];
  if (!next) return false;
  console.warn(`[faham] switching model ${MODEL()} -> ${next}`);
  resolved = next;
  return true;
}

const msg = (e: unknown) => String((e as Error)?.message ?? e);
const isNotFound = (e: unknown) => /NOT_FOUND|"code":\s*404|is not found/i.test(msg(e));
const isBusy = (e: unknown) =>
  (e as Error)?.name === "TimeoutError" ||
  (e as Error)?.name === "AbortError" ||
  /UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|aborted|timed? ?out|"code":\s*(503|429|500|504)/i.test(msg(e));
const CALL_TIMEOUT_MS = Number(process.env.GEMINI_CALL_TIMEOUT_MS ?? 45_000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Run one model request, recovering from the failures seen in practice:
 * an unknown model id (pick an available Flash model), a model that rejects
 * thinking settings (drop them), and temporary overload (back off, then move
 * to another Flash model).
 */
async function withRecovery<R>(run: () => Promise<R>): Promise<R> {
  let rounds = 0;
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      return await run();
    } catch (e) {
      console.warn(`[faham] ${MODEL()} attempt ${attempt + 1}: ${msg(e).slice(0, 160)}`);
      if (thinkingOk && /thinking/i.test(msg(e)) && !isBusy(e)) {
        thinkingOk = false;
      } else if (isNotFound(e)) {
        busyUntil.set(MODEL(), Date.now() + 24 * 3600_000);
        if (!(await switchModel())) throw e;
      } else if (isBusy(e)) {
        busyUntil.set(MODEL(), Date.now() + 120_000);
        if (!(await switchModel())) {
          // Every model is overloaded: wait briefly, then start again from the top.
          if (++rounds > 2) throw new Error("The AI service is busy. Try again in a minute.");
          busyUntil.clear();
          resolved = (await flashModels())[0];
          await sleep(2500);
        }
      } else throw e;
    }
  }
  throw new Error("The AI service is busy. Try again in a minute.");
}

export type Usage = { calls: number; inputTokens: number; outputTokens: number; ms: number };
export const usage: Usage = { calls: 0, inputTokens: 0, outputTokens: 0, ms: 0 };

/**
 * Call the model and parse a JSON reply against a zod schema. The JSON schema
 * is passed to the API so the reply is structured; zod re-checks it anyway and
 * one retry is made on a parse failure.
 */
export async function generateJson<T extends z.ZodType>(
  schema: T,
  system: string,
  parts: (string | Part)[],
  opts: { temperature?: number; thinking?: "MINIMAL" | "LOW" } = {},
): Promise<z.infer<T>> {
  const jsonSchema = z.toJSONSchema(schema, { target: "draft-7" });
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const t0 = Date.now();
    const call = () =>
      ai().models.generateContent({
        model: MODEL(),
        contents: [{ role: "user", parts: parts.map((p) => (typeof p === "string" ? { text: p } : p)) }],
        config: {
          systemInstruction: system,
          temperature: opts.temperature ?? 0.2,
          responseMimeType: "application/json",
          responseJsonSchema: jsonSchema,
          // A model can accept a request and then never answer under load; give up and move on.
          abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS),
          ...(thinkingOk ? { thinkingConfig: { thinkingLevel: ThinkingLevel[opts.thinking ?? "MINIMAL"] } } : {}),
        },
      });
    const res = await withRecovery(call);
    console.log(`[faham] ${MODEL()} ${Date.now() - t0}ms in=${res.usageMetadata?.promptTokenCount ?? 0} out=${res.usageMetadata?.candidatesTokenCount ?? 0}`);
    usage.calls++;
    usage.ms += Date.now() - t0;
    usage.inputTokens += res.usageMetadata?.promptTokenCount ?? 0;
    usage.outputTokens += res.usageMetadata?.candidatesTokenCount ?? 0;
    try {
      return schema.parse(JSON.parse(res.text ?? ""));
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`Model reply did not match the expected format: ${String(lastErr)}`);
}
