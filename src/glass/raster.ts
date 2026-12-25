// Parse dimensions before decoding a potentially tiny, highly compressed giant
// image. Follow JPEG marker lengths / PNG chunks; never decode pixels here.
export function boundedRaster(mime: string, encoded: string): boolean {
  let bytes: string;
  try {
    bytes = atob(encoded);
  } catch {
    return false;
  }
  const b = (i: number) => bytes.charCodeAt(i),
    be16 = (i: number) => b(i) * 256 + b(i + 1),
    be32 = (i: number) => be16(i) * 65536 + be16(i + 2),
    le24 = (i: number) => b(i) + b(i + 1) * 256 + b(i + 2) * 65536;
  const size = (w: number, h: number) =>
    Number.isInteger(w) &&
    Number.isInteger(h) &&
    w > 0 &&
    h > 0 &&
    w <= 8192 &&
    h <= 8192 &&
    w * h <= 24_000_000;
  if (mime === "image/png") {
    if (
      bytes.length < 33 ||
      !bytes.startsWith("\x89PNG\r\n\x1a\n") ||
      be32(8) !== 13 ||
      bytes.slice(12, 16) !== "IHDR" ||
      !size(be32(16), be32(20))
    )
      return false;
    for (let at = 8; at + 12 <= bytes.length;) {
      const len = be32(at),
        tag = bytes.slice(at + 4, at + 8);
      if (at + 12 + len > bytes.length || tag === "acTL") return false;
      if (tag === "IDAT") return true;
      at += len + 12;
    }
    return false;
  }
  if (mime === "image/jpeg") {
    if (bytes.slice(0, 2) !== "\xff\xd8") return false;
    for (let at = 2; at + 4 < bytes.length;) {
      if (b(at++) !== 255) return false;
      while (at < bytes.length && b(at) === 255) at++;
      const marker = b(at++);
      if (marker === 0xda || marker === 0xd9) return false;
      const length = be16(at);
      if (length < 2 || at + length > bytes.length) return false;
      if (
        [
          0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd,
          0xce, 0xcf,
        ].includes(marker)
      )
        return length >= 8 && size(be16(at + 5), be16(at + 3));
      at += length;
    }
    return false;
  }
  if (
    mime === "image/webp" &&
    bytes.startsWith("RIFF") &&
    bytes.slice(8, 12) === "WEBP"
  ) {
    const tag = bytes.slice(12, 16);
    if (tag === "VP8X" && bytes.length >= 30)
      return !(b(20) & 2) && size(le24(24) + 1, le24(27) + 1);
    if (tag === "VP8 " && bytes.slice(23, 26) === "\x9d\x01\x2a")
      return size(
        (b(26) + 256 * b(27)) & 0x3fff,
        (b(28) + 256 * b(29)) & 0x3fff,
      );
    if (tag === "VP8L" && bytes.length >= 25 && b(20) === 0x2f)
      return size(
        (b(21) | ((b(22) & 0x3f) << 8)) + 1,
        ((b(22) >> 6) | (b(23) << 2) | ((b(24) & 15) << 10)) + 1,
      );
  }
  return false;
}
