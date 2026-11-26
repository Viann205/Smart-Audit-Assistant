/**
 * Minimal type declarations for `pdf-poppler` (packaged Poppler binaries for
 * Windows/macOS). See the package source for exact runtime behavior:
 *   - convert(file, opts)  → runs pdftocairo, resolves when done
 *   - info(file)           → runs pdfinfo, resolves parsed metadata
 */

declare module "pdf-poppler" {
  export type PdfConvertFormat =
    | "png"
    | "jpeg"
    | "tiff"
    | "pdf"
    | "ps"
    | "eps"
    | "svg";

  export interface PdfConvertOptions {
    format: PdfConvertFormat;
    /** Longest-side target pixels (maps to pdftocairo `-scale-to`). */
    scale?: number;
    out_dir?: string | null;
    out_prefix?: string | null;
    /** Single page number or null for all pages. */
    page?: number | null;
  }

  export interface PdfInfo {
    [key: string]: string;
    pages: string;
    page_size?: string;
  }

  export function convert(file: string, opts: PdfConvertOptions): Promise<string>;
  export function info(file: string): Promise<PdfInfo>;
  export function imgdata(file: string, opts?: unknown): Promise<unknown>;

  export const path: string;
  export const exec_options: {
    encoding: string;
    maxBuffer: number;
    shell: boolean;
  };
}