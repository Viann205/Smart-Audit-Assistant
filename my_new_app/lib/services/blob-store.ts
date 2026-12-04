import { del, get, list, put } from "@vercel/blob";

export function originalBlobPath(id: string, fileName: string): string {
  const cleanName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  return `documents/${id}/original-${cleanName}`;
}

export async function uploadOriginalDocument(
  id: string,
  fileName: string,
  bytes: Buffer,
  contentType: string
): Promise<string> {
  const blob = await put(originalBlobPath(id, fileName), bytes, {
    access: "private",
    contentType,
    addRandomSuffix: false,
  });
  return blob.url;
}

/** Reads an original document using the server-side Blob token. */
export async function readOriginalDocument(urlOrPathname: string): Promise<{
  bytes: Buffer;
  contentType: string;
}> {
  const blob = await get(urlOrPathname, { access: "private", useCache: false });
  if (!blob || blob.statusCode !== 200 || !blob.stream) {
    throw new Error("Original document was not found in the private Blob store.");
  }
  return {
    bytes: Buffer.from(await new Response(blob.stream).arrayBuffer()),
    contentType: blob.blob.contentType,
  };
}

export async function deleteDocumentBlobs(id: string): Promise<void> {
  const blobs = await list({ prefix: `documents/${id}/` });
  if (blobs.blobs.length > 0) {
    await del(blobs.blobs.map((blob) => blob.url));
  }
}
