import test from "node:test";
import assert from "node:assert/strict";
import { MAX_MEDIA_BYTES, sanitizeOriginalName, validateMediaMetadata, matchesImageSignature } from "../src/media-validation.js";

test("accepts supported image metadata within the 5 MB limit", () => {
  assert.deepEqual(validateMediaMetadata({ name: "shop photo.png", type: "image/png", size: 1024 }), {
    ok: true, originalName: "shop photo.png", mimeType: "image/png", byteSize: 1024
  });
  assert.equal(validateMediaMetadata({ name: "large.jpg", type: "image/jpeg", size: MAX_MEDIA_BYTES }).ok, true);
});

test("rejects SVG, GIF, invalid sizes and oversized files", () => {
  for (const type of ["image/svg+xml", "image/gif", "text/html"]) {
    assert.equal(validateMediaMetadata({ name: "x", type, size: 10 }).ok, false);
  }
  for (const size of [0, -1, MAX_MEDIA_BYTES + 1, 1.5, "100"]) {
    assert.equal(validateMediaMetadata({ name: "x", type: "image/png", size }).ok, false);
  }
});

test("sanitizes filenames and strips path components and control characters", () => {
  assert.equal(sanitizeOriginalName("../../my photo.png"), "my photo.png");
  assert.equal(sanitizeOriginalName("bad\u0000name.svg"), "badname.svg");
});

test("checks actual file signatures rather than trusting MIME headers", () => {
  assert.equal(matchesImageSignature("image/jpeg", Uint8Array.from([0xff,0xd8,0xff,0x00])), true);
  assert.equal(matchesImageSignature("image/png", Uint8Array.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])), true);
  assert.equal(matchesImageSignature("image/webp", new TextEncoder().encode("RIFF1234WEBP")), true);
  assert.equal(matchesImageSignature("image/avif", new TextEncoder().encode("0000ftypavif")), true);
  assert.equal(matchesImageSignature("image/png", new TextEncoder().encode("<svg></svg>")), false);
  assert.equal(matchesImageSignature("image/jpeg", new TextEncoder().encode("not a jpeg")), false);
});
