import path from "path";

/** Extract readable text from a PDF (text-based) or DOCX buffer. */
export async function extractKnowledgeText(fileName: string, bytes: Buffer): Promise<string> {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".pdf") return extractPdfText(bytes);
  if (ext === ".docx") return extractDocxText(bytes);
  throw new Error("Unsupported file type. Upload a PDF or DOCX file.");
}

function extractPdfText(bytes: Buffer): string {
  const raw = bytes.toString("latin1");
  const parts: string[] = [];
  const tjRe = /\((?:\\.|[^\\()])*\)\s*(?:Tj|')/g;
  const tJRe = /\[(?:[^\[\]]*)\]\s*TJ/g;
  let m: RegExpExecArray | null;
  while ((m = tjRe.exec(raw)) !== null) parts.push(decodePdfLiteral(m[0]));
  while ((m = tJRe.exec(raw)) !== null) {
    const inner = m[0].slice(0, m[0].lastIndexOf("]"));
    const litRe = /\((?:\\.|[^\\()])*\)/g;
    let l: RegExpExecArray | null;
    while ((l = litRe.exec(inner)) !== null) parts.push(decodePdfLiteral(l[0]));
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

function decodePdfLiteral(literal: string): string {
  let s = literal.replace(/\s*(Tj|')\s*$/, "");
  if (s.startsWith("(") && s.endsWith(")")) s = s.slice(1, -1);
  s = s.replace(/\\n/g, "\n").replace(/\\r/g, "\r").replace(/\\t/g, "\t").replace(/\\\(/g, "(").replace(/\\\)/g, ")").replace(/\\\\/g, "\\");
  return s;
}

async function extractDocxText(bytes: Buffer): Promise<string> {
  const { inflateRawSync, inflateSync } = await import("zlib");
  const data = new Uint8Array(bytes);
  const docXml = extractZipEntry(data, "word/document.xml", inflateRawSync, inflateSync);
  if (!docXml) throw new Error("Could not read document.xml from the DOCX file. The file may be corrupt.");
  const text = new TextDecoder().decode(docXml);
  const matches = [...text.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((x) => x[1]);
  const decoded = matches.map((t) => t.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")).join(" ");
  return decoded.replace(/\s+/g, " ").trim();
}

function extractZipEntry(
  data: Uint8Array,
  entryName: string,
  inflateRawSync: (b: Buffer) => Buffer,
  inflateSync: (b: Buffer) => Buffer
): Buffer | null {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u16 = (i: number) => view.getUint16(i, true);
  const u32 = (i: number) => view.getUint32(i, true);
  let offset = 0;
  while (offset + 46 <= data.length) {
    if (u32(offset) !== 0x04034b50) break;
    const method = u16(offset + 8);
    const compSize = u32(offset + 18);
    const nameLen = u16(offset + 26);
    const extraLen = u16(offset + 28);
    const nameBytes = data.slice(offset + 30, offset + 30 + nameLen);
    const name = new TextDecoder().decode(nameBytes);
    const bodyStart = offset + 30 + nameLen + extraLen;
    const body = Buffer.from(data.slice(bodyStart, bodyStart + compSize));
    if (name === entryName) {
      if (method === 0) return body;
      if (method === 8) {
        try {
          return inflateRawSync(body);
        } catch {
          return inflateSync(body);
        }
      }
      throw new Error(`Unsupported DOCX compression method (${method}).`);
    }
    offset = bodyStart + compSize;
  }
  return null;
}
