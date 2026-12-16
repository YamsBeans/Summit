import { Platform } from "react-native";

export type ImageKind = { ext: "jpg" | "png" | "gif" | "webp"; mimeType: string };

const BY_EXT: Record<string, ImageKind> = {
  jpg: { ext: "jpg", mimeType: "image/jpeg" },
  jpeg: { ext: "jpg", mimeType: "image/jpeg" },
  png: { ext: "png", mimeType: "image/png" },
  gif: { ext: "gif", mimeType: "image/gif" },
  webp: { ext: "webp", mimeType: "image/webp" },
  heic: { ext: "jpg", mimeType: "image/jpeg" },
};

const BY_MIME: Record<string, ImageKind> = {
  "image/jpeg": BY_EXT.jpg,
  "image/jpg": BY_EXT.jpg,
  "image/png": BY_EXT.png,
  "image/gif": BY_EXT.gif,
  "image/webp": BY_EXT.webp,
};

/**
 * Works out the file type of a picked image. Native pickers give a file:// or
 * content:// path with an extension; web pickers give a data: or blob: URI with
 * none, so the MIME type (from the data: header or the fetched blob) wins.
 * Anything unrecognised is treated as JPEG, which is what the pickers produce.
 */
export function imageKind(uri: string, mimeType?: string | null): ImageKind {
  const mime = (mimeType ?? "").toLowerCase();
  if (BY_MIME[mime]) return BY_MIME[mime];
  const dataMime = /^data:([^;,]+)/i.exec(uri)?.[1]?.toLowerCase();
  if (dataMime && BY_MIME[dataMime]) return BY_MIME[dataMime];
  if (uri.startsWith("data:") || uri.startsWith("blob:")) return BY_EXT.jpg;
  const path = uri.split("?")[0].split("#")[0];
  const last = path.split("/").pop() ?? "";
  const dot = last.lastIndexOf(".");
  const ext = dot >= 0 ? last.slice(dot + 1).toLowerCase() : "";
  return BY_EXT[ext] ?? BY_EXT.jpg;
}

/**
 * The body to hand to supabase.storage.upload for a picked image.
 * - Native: FormData with a {uri, name, type} part. fetch().blob() on local
 *   file:// / content:// URIs is unreliable on Android and often comes back empty.
 * - Web: the actual Blob. A browser's FormData turns the {uri,...} object into
 *   the text "[object Object]", which used to be saved as the "photo".
 */
export async function imageUploadBody(
  uri: string,
  baseName: string,
): Promise<{ body: Blob | FormData; kind: ImageKind }> {
  if (Platform.OS === "web") {
    const blob = await (await fetch(uri)).blob();
    if (!blob.size) throw new Error("Couldn't read the picked image");
    return { body: blob, kind: imageKind(uri, blob.type) };
  }
  const kind = imageKind(uri);
  const formData = new FormData();
  formData.append("file", { uri, name: `${baseName}.${kind.ext}`, type: kind.mimeType } as any);
  return { body: formData, kind };
}
