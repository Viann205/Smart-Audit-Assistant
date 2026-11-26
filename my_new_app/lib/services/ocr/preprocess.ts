import { promises as fs } from "fs";
import path from "path";
import pdf from "pdf-poppler";

/**
 * PDF rasterization + image validation for the OCR pipeline.
 *
 * pdf-poppler bundles static Poppler binaries (Windows/macOS only) and
 * exposes `convert()` (pdftocairo) and `info()` (pdfinfo). We render pages
 * as high-resolution PNGs for tesseract.
 */

/** Longest-side target in pixels used when rasterizing PDF pages. */
export const RASTER_SCALE = 3000;

const PAGE_PREFIX = "page";

export function isPdfFile(fileName: string): boolean {
  return path.extname(fileName).toLowerCase() === ".pdf";
}

export function isImageFile(fileName: string): boolean {
  return SUPPORTED_IMAGE_EXTENSIONS.has(path.extname(fileName).toLowerCase());
}

export const SUPPORTED_IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".tif",
  ".tiff",
  ".bmp",
  ".webp",
]);

/**
 * Rasterizes a PDF into PNG files at `outDir`. Returns the sorted list of
 * page image paths. Existing `page-*.png` files are cleared first so
 * reprocessing never mixes in stale pages.
 */
export async function rasterizePdf(
  pdfPath: string,
  outDir: string
): Promise<string[]> {
  await fs.mkdir(outDir, { recursive: true });

  // Clear previous rasters.
  const existing = await fs.readdir(outDir).catch(() => [] as string[]);
  await Promise.all(
    existing
      .filter((f) => f.startsWith(`${PAGE_PREFIX}-`) && f.toLowerCase().endsWith(".png"))
      .map((f) => fs.rm(path.join(outDir, f), { force: true }))
  );

  await pdf.convert(pdfPath, {
    format: "png",
    scale: RASTER_SCALE,
    out_dir: outDir,
    out_prefix: PAGE_PREFIX,
    page: null,
  });

  const files = (await fs.readdir(outDir))
    .filter((f) => /^page-\d+\.png$/i.test(f))
    .sort((a, b) => pageNumber(a) - pageNumber(b));

  return files.map((f) => path.join(outDir, f));
}

function pageNumber(fileName: string): number {
  const match = fileName.match(/-(\d+)\.png$/i);
  return match ? parseInt(match[1], 10) : 0;
}

/** Returns the PDF's declared page count, or null when unavailable. */
export async function getPdfPageCount(pdfPath: string): Promise<number | null> {
  try {
    const info = await pdf.info(pdfPath);
    const pages = parseInt(String(info.pages), 10);
    return Number.isFinite(pages) && pages > 0 ? pages : null;
  } catch {
    return null;
  }
}

/**
 * Validates that a buffer's magic bytes match its claimed file extension
 * (guards against disguised uploads). Returns true when acceptable.
 */
export function validateFileSignature(
  fileName: string,
  buffer: Buffer
): boolean {
  const ext = path.extname(fileName).toLowerCase();

  if (ext === ".pdf") {
    return buffer.subarray(0, 5).toString("latin1") === "%PDF-";
  }
  if (ext === ".png") {
    return (
      buffer.length > 8 &&
      buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
    );
  }
  if (ext === ".jpg" || ext === ".jpeg") {
    return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (ext === ".tif" || ext === ".tiff") {
    return (
      buffer.length > 4 &&
      (buffer.subarray(0, 4).equals(Buffer.from("49492a00", "hex")) ||
        buffer.subarray(0, 4).equals(Buffer.from("4d4d002a", "hex")))
    );
  }
  if (ext === ".bmp") {
    return buffer.length > 2 && buffer[0] === 0x42 && buffer[1] === 0x4d;
  }
  if (ext === ".webp") {
    return (
      buffer.length > 12 &&
      buffer.subarray(0, 4).toString("latin1") === "RIFF" &&
      buffer.subarray(8, 12).toString("latin1") === "WEBP"
    );
  }
  return false;
}