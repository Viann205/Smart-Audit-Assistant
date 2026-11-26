/**
 * Internal types for the OCR pipeline (tesseract.js word-level output).
 */

export interface OcrWord {
  text: string;
  /** Tesseract confidence 0..100. */
  confidence: number;
  left: number;
  top: number;
  width: number;
  height: number;
  block: number;
  paragraph: number;
  line: number;
}

export interface OcrPageData {
  /** 1-based page index. */
  page: number;
  /** Page-level confidence (average of word confidences). */
  confidence: number;
  text: string;
  words: OcrWord[];
}

export interface OcrFullResult {
  pages: OcrPageData[];
  /** Concatenated raw text across pages. */
  rawText: string;
  /** Overall average word confidence across all pages. */
  avgWordConfidence: number;
}