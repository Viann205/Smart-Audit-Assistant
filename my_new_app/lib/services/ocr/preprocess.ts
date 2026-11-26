import { execFile } from "child_process";
import { promises as fs } from "fs";
import path from "path";
import { promisify } from "util";

const run = promisify(execFile);

/** PDF rasterization + image validation for the OCR pipeline. */
export const RENDERED_PAGE_PREFIX = "page";
export const RASTER_SCALE = 3000;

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

/** Rasterize a PDF with Linux Poppler (`pdftocairo`). */
export async function rasterizePdf(
  pdfPath: string,
  outDir: string
): Promise<string[]> {
  await fs.mkdir(outDir, { recursive: true });

  const existing = await fs.readdir(outDir).catch(() => [] as string[]);
  await Promise.all(
    existing
      .filter((file) => /^page-\d+\.png$/i.test(file))
      .map((file) => fs.rm(path.join(outDir, file), { force: true }))
  );

  await run(
    "pdftocairo",
    [
      "-png",
      "-r",
      String(Math.round(RASTER_SCALE / 10)),
      pdfPath,
      path.join(outDir, RENDERED_PAGE_PREFIX),
    ],
    { timeout: 120_000, maxBuffer: 10 * 1024 * 1024 }
  );

  const files = (await fs.readdir(outDir))
    .filter((file) => /^page-\d+\.png$/i.test(file))
    .sort((a, b) => pageNumber(a) - pageNumber(b));

  return files.map((file) => path.join(outDir, file));
}

function pageNumber(fileName: string): number {
  const match = fileName.match(/-(\d+)\.png$/i);
  return match ? parseInt(match[1], 10) : 0;
}

/** Read page count with Linux Poppler (`pdfinfo`). */
export async function getPdfPageCount(pdfPath: string): Promise<number | null> {
  try {
    const { stdout } = await run("pdfinfo", [pdfPath], { timeout: 30_000 });
    const match = /^Pages:\s+(\d+)$/mi.exec(stdout);
    return match ? Number.parseInt(match[1], 10) : null;
  } catch {
    return null;
  }
}

/** Validates a buffer's magic bytes against the claimed extension. */
export function validateFileSignature(
  fileName: string,
  buffer: Buffer
): boolean {
  const ext = path.extname(fileName).toLowerCase();

  if (ext === ".pdf") return buffer.subarray(0, 5).toString("latin1") === "%PDF-";
  if (ext === ".png") return buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
  if (ext === ".jpg" || ext === ".jpeg") return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (ext === ".tif" || ext === ".tiff") {
    return buffer.length > 4 && (buffer.subarray(0, 4).equals(Buffer.from("49492a00", "hex")) || buffer.subarray(0, 4).equals(Buffer.from("4d4d002a", "hex")));
  }
  if (ext === ".bmp") return buffer.length > 2 && buffer[0] === 0x42 && buffer[1] === 0x4d;
  if (ext === ".webp") return buffer.length > 12 && buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WEBP";
  return false;
}