import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export type ExtractedPdf = { pageCount: number; pages: Array<{ pageNumber: number; text: string }>; text: string; characterCount: number; likelyScanned: boolean; ocrUsed: boolean };
export type OcrAdapter = { extract(bytes: Uint8Array, pageCount: number): Promise<Array<{ pageNumber: number; text: string }>> };

export class PdfExtractionError extends Error { constructor(message: string) { super(message); this.name = "PdfExtractionError"; } }
export class OcrUnavailableError extends Error {
  constructor(readonly extractedText: string, readonly pageCount: number, readonly characterCount: number) { super("This PDF appears scanned or contains too little extractable text, and no OCR provider is configured. Human review is required."); this.name = "OcrUnavailableError"; }
}

export async function extractPdfText(bytes: Uint8Array, ocr?: OcrAdapter): Promise<ExtractedPdf> {
  if (bytes.byteLength < 8 || new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") throw new PdfExtractionError("The uploaded file is not a supported PDF.");
  let document;
  try { document = await getDocument({ data: ocr ? bytes.slice() : bytes, useSystemFonts: true, isEvalSupported: false }).promise; }
  catch (error) { throw new PdfExtractionError(error instanceof Error && /password/i.test(error.message) ? "Password-protected PDFs are not supported." : "The PDF is empty, corrupt, or cannot be opened."); }
  if (document.numPages < 1) throw new PdfExtractionError("The PDF has no pages.");
  const pageCount = document.numPages;
  const pages: Array<{ pageNumber: number; text: string }> = [];
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
    try {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push({ pageNumber, text: content.items.map((item) => "str" in item ? item.str : "").join(" ").replace(/\s+/g, " ").trim() });
      page.cleanup();
    } catch { throw new PdfExtractionError(`Could not extract text from PDF page ${pageNumber}.`); }
  }
  await document.destroy();
  let text = pages.map((page) => `--- Page ${page.pageNumber} ---\n${page.text}`).join("\n\n");
  const characterCount = pages.reduce((sum, page) => sum + page.text.length, 0);
  const likelyScanned = characterCount < Math.max(80, document.numPages * 40);
  let ocrUsed = false;
  if (likelyScanned) {
    if (!ocr) throw new OcrUnavailableError(text, pageCount, characterCount);
    const ocrPages = await ocr.extract(bytes, pageCount);
    if (ocrPages.length !== pageCount || ocrPages.some((page, index) => page.pageNumber !== index + 1)) throw new PdfExtractionError("OCR returned incomplete or invalid page references.");
    pages.splice(0, pages.length, ...ocrPages);
    ocrUsed = true;
    text = pages.map((page) => `--- Page ${page.pageNumber} ---\n${page.text}`).join("\n\n");
  }
  if (!text.replace(/--- Page \d+ ---/g, "").trim()) throw new PdfExtractionError("No readable text was found in the PDF.");
  return { pageCount, pages, text, characterCount: pages.reduce((sum, page) => sum + page.text.length, 0), likelyScanned, ocrUsed };
}

export function configuredOcrAdapter(env: NodeJS.ProcessEnv = process.env): OcrAdapter | undefined {
  const endpoint = env.OCR_API_URL?.trim();
  const apiKey = env.OCR_API_KEY?.trim();
  if (!endpoint || !apiKey) return undefined;
  return { async extract(bytes, pageCount) {
    const response = await fetch(endpoint, { method: "POST", headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/pdf", "x-expected-pages": String(pageCount) }, body: bytes.slice().buffer as ArrayBuffer });
    if (!response.ok) throw new Error(`OCR provider returned HTTP ${response.status}.`);
    const data = await response.json() as { pages?: Array<{ pageNumber: number; text: string }> };
    if (!Array.isArray(data.pages)) throw new Error("OCR provider returned an invalid response.");
    return data.pages;
  } };
}
