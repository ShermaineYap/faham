import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Faham keeps no database. The session (passages, questions and the points a
 * genuine author should mention) is encrypted with AES-256-GCM and handed to
 * the browser as an opaque token, so the student cannot read the expected
 * points in dev tools and cannot tamper with them.
 */
function key(): Buffer {
  const secret = process.env.SESSION_SECRET || process.env.GEMINI_API_KEY || "faham-dev-only-secret";
  return createHash("sha256").update(secret).digest();
}

export function seal(data: unknown): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(JSON.stringify(data), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}

export function unseal<T>(token: string): T {
  const raw = Buffer.from(token, "base64url");
  const d = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8")) as T;
}
