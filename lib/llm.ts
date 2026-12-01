import { GoogleGenAI, type Part } from "@google/genai";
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

export const MODEL = () => process.env.GEMINI_MODEL || "gemini-flash-latest";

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
  opts: { temperature?: number } = {},
): Promise<z.infer<T>> {
  const jsonSchema = z.toJSONSchema(schema, { target: "draft-7" });
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const t0 = Date.now();
    const res = await ai().models.generateContent({
      model: MODEL(),
      contents: [{ role: "user", parts: parts.map((p) => (typeof p === "string" ? { text: p } : p)) }],
      config: {
        systemInstruction: system,
        temperature: opts.temperature ?? 0.2,
        responseMimeType: "application/json",
        responseJsonSchema: jsonSchema,
      },
    });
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
