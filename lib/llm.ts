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

export const MODEL = () => resolved || process.env.GEMINI_MODEL || "gemini-flash-latest";

/** Rank model ids so the newest stable Flash model comes first. */
export function rankFlash(ids: string[]): string[] {
  const version = (id: string) => Number(id.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? 0);
  return ids
    .map((id) => id.replace(/^models\//, ""))
    .filter((id) => /^gemini-\d+(\.\d+)?-flash(-\d{3})?$/.test(id))
    .sort((a, b) => version(b) - version(a) || a.length - b.length);
}

/** Ask the API which models this key can use and pick the newest Flash model. */
async function resolveModel(): Promise<string> {
  const ids: string[] = [];
  const pager = await ai().models.list();
  for await (const m of pager) {
    if (m.name && (m.supportedActions ?? ["generateContent"]).includes("generateContent")) ids.push(m.name);
  }
  const best = rankFlash(ids)[0];
  if (!best) throw new Error("No Gemini Flash model is available for this API key.");
  resolved = best;
  return best;
}

const isNotFound = (e: unknown) => /NOT_FOUND|404|not found/i.test(String((e as Error)?.message ?? e));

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
          ...(thinkingOk ? { thinkingConfig: { thinkingLevel: ThinkingLevel[opts.thinking ?? "MINIMAL"] } } : {}),
        },
      });
    let res;
    try {
      res = await call();
    } catch (e) {
      if (thinkingOk && /thinking/i.test(String((e as Error)?.message))) {
        // Older models reject thinkingLevel; fall back to their defaults.
        thinkingOk = false;
        res = await call();
      } else if (!resolved && isNotFound(e)) {
        await resolveModel();
        res = await call();
      } else throw e;
    }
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
