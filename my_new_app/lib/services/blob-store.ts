import { del, list, put } from "@vercel/blob";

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
    access: "public",
    contentType,
    addRandomSuffix: false,
  });
  return blob.url;
}

export async function deleteDocumentBlobs(id: string): Promise<void> {
  const blobs = await list({ prefix: `documents/${id}/` });
  if (blobs.blobs.length > 0) {
    await del(blobs.blobs.map((blob) => blob.url));
  }
}
