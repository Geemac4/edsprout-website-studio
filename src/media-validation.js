export const MAX_MEDIA_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif"
]);

export function sanitizeOriginalName(value) {
  if (typeof value !== "string") return "image";
  const name = value.normalize("NFKC").split(/[\\/]/).pop()
    .replace(/[\\u0000-\\u001f\\u007f]/g, "")
    .replace(/[^\\p{L}\\p{N}._ -]/gu, "")
    .trim().slice(0, 120);
  return name || "image";
}

export function validateMediaMetadata({ name, type, size } = {}) {
  if (!ALLOWED_IMAGE_TYPES.has(type)) {
    return { ok: false, code: "UNSUPPORTED_MEDIA_TYPE", message: "Upload a JPEG, PNG, WebP or AVIF image." };
  }
  if (!Number.isInteger(size) || size < 1 || size > MAX_MEDIA_BYTES) {
    return { ok: false, code: "INVALID_MEDIA_SIZE", message: "Images must be between 1 byte and 5 MB." };
  }
  return { ok: true, originalName: sanitizeOriginalName(name), mimeType: type, byteSize: size };
}

export function matchesImageSignature(type, input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input ?? []);
  const starts = bytes => bytes.every((value, index) => b[index] === value);
  if (type === "image/jpeg") return starts([0xff, 0xd8, 0xff]);
  if (type === "image/png") return starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (type === "image/webp") return b.length >= 12 &&
    starts([0x52, 0x49, 0x46, 0x46]) &&
    [0x57, 0x45, 0x42, 0x50].every((value, index) => b[8 + index] === value);
  if (type === "image/avif") return b.length >= 12 &&
    [0x66, 0x74, 0x79, 0x70].every((value, index) => b[4 + index] === value) &&
    ["avif", "avis"].includes(String.fromCharCode(...b.slice(8, 12)));
  return false;
}
