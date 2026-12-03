import { stripRunningHeaders } from "./passages";
export const MAX_BYTES = 8 * 1024 * 1024;

/** Extract plain text from a PDF, DOCX, TXT or Markdown upload. */
export async function extractText(name: string, buf: ArrayBuffer): Promise<string> {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) {
    const { extractText: pdfText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const { text } = await pdfText(pdf, { mergePages: false });
    return stripRunningHeaders(text as string[]).join("\n\n");
  }
  if (lower.endsWith(".docx")) {
    const mammoth = await import("mammoth");
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(buf) });
    return value;
  }
  if (lower.endsWith(".txt") || lower.endsWith(".md")) return new TextDecoder().decode(buf);
  throw new Error("Upload a PDF, Word (.docx), .txt or .md file.");
}
