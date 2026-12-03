"use client";

/**
 * Pull plain text out of an upload in the browser, so only the text is sent to
 * the server. Long reports with figures can be tens of MB, far over the 4.5 MB
 * request limit on Vercel functions, but their text is usually under 1 MB.
 */
import { stripRunningHeaders } from "./passages";

export const MAX_TEXT_CHARS = 600_000;

export async function extractInBrowser(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  const buf = await file.arrayBuffer();
  if (name.endsWith(".pdf")) {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const { text } = await extractText(pdf, { mergePages: false });
    return stripRunningHeaders(text as string[]).join("\n\n");
  }
  if (name.endsWith(".docx")) {
    const mammoth = (await import("mammoth")).default ?? (await import("mammoth"));
    const { value } = await mammoth.extractRawText({ arrayBuffer: buf });
    return value;
  }
  if (name.endsWith(".txt") || name.endsWith(".md")) return new TextDecoder().decode(buf);
  throw new Error("Upload a PDF, Word (.docx), .txt or .md file.");
}
