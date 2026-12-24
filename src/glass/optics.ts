// Portions adapted from Glisse (MIT) © 2026 Kelvin Zhang.
// https://github.com/0kzh/glisse/tree/91ea5e93786588b57c952ba28add1a4192caecc0/src/internal
// lens.ts: edgeOf (round corners), BEZEL, bezel, RGB separation.
// refraction.ts: rimMap. See src-tauri/GLISSE-LICENSE.txt.
const clamp = (x: number, min: number, max: number) =>
  Math.min(max, Math.max(min, x));
type Edge = { x: number; y: number; distance: number };
export function edgeOf(
  x: number,
  y: number,
  halfWidth: number,
  halfHeight: number,
  radius: number,
  edge: Edge,
): void {
  const qx = Math.abs(x) - halfWidth + radius;
  const qy = Math.abs(y) - halfHeight + radius;
  if (qx > 0 && qy > 0) {
    const length = Math.hypot(qx, qy);
    edge.distance = length - radius;
    edge.x = qx / length;
    edge.y = qy / length;
  } else if (qx > qy) {
    edge.distance = qx - radius;
    edge.x = 1;
    edge.y = 0;
  } else {
    edge.distance = qy - radius;
    edge.x = 0;
    edge.y = 1;
  }
}
// How far a rounded bezel bends, from 1 at its edge to 0 where it meets the
// flat of the glass, `t` being how far in that is: a ray straight down
// through a squircle's surface, bent by glass of index 1.5, lands further in
// by the tangent of how far it turned, times the glass under it.
const BEZEL = (() => {
  const samples = new Float32Array(256);
  let most = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = Math.max(0.004, i / (samples.length - 1));
    const surface = (1 - (1 - t) ** 4) ** 0.25;
    const incident = Math.atan((1 - t) ** 3 / surface ** 3);
    const refracted = Math.asin(Math.sin(incident) / 1.5);
    samples[i] = Math.tan(incident - refracted) * (0.6 + surface);
    most = Math.max(most, samples[i]!);
  }
  return samples.map((sample) => sample / most);
})();

export function bezel(t: number): number {
  const at = clamp(t, 0, 1) * (BEZEL.length - 1);
  const lower = Math.floor(at);
  const a = BEZEL[lower]!;
  return a + (BEZEL[Math.min(lower + 1, BEZEL.length - 1)]! - a) * (at - lower);
}
// Only sample the curved band. The transparent interior transmits the real
// wallpaper directly, so no per-frame readback or capture of private content.
export function refract(
  dst: ImageData,
  src: ImageData,
  left: number,
  top: number,
  radius: number,
  strength: number,
) {
  const { width: w, height: h, data } = dst,
    sw = src.width,
    sh = src.height;
  const r = Math.min(radius, w / 2, h / 2);
  const depth = Math.min(35, w * 0.3, h * 0.3, Math.max(9, r * 1.15));
  const edge = { distance: 0, x: 0, y: 0 };
  const spectrum = [1.12, 1.06, 1];
  for (let y = 0; y < h; y++) {
    const skip =
      y > depth && h - y > depth && w > 2 * (r + depth + 1)
        ? Math.ceil(r + depth)
        : 0;
    for (let x = 0; x < w; x++) {
      if (skip && x === skip) x = w - skip;
      const dx = x + 0.5 - w / 2,
        dy = y + 0.5 - h / 2;
      edgeOf(dx, dy, w / 2, h / 2, r, edge);
      const d = -edge.distance;
      if (d < 0 || d > depth) continue;
      const nx = Math.sign(dx) * edge.x,
        ny = Math.sign(dy) * edge.y;
      const facing = Math.abs(nx + ny);
      const along = d / (1.4 * Math.sqrt(Math.max(1, facing)));
      const light =
        along < 1
          ? Math.min(1, facing) ** 1.5 *
            (1 - along ** 1.5) *
            (nx + ny < 0 ? 0.96 : 0.55)
          : 0;
      const pull = bezel(d / depth) * strength * depth;
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const u = clamp(
          Math.round(left + x - nx * pull * spectrum[c]),
          0,
          sw - 1,
        );
        const v = clamp(
          Math.round(top + y - ny * pull * spectrum[c]),
          0,
          sh - 1,
        );
        const color = src.data[(v * sw + u) * 4 + c] * 1.36;
        data[i + c] = color + (255 - color) * light + 16 * (1 - d / depth);
      }
      data[i + 3] = 255 * (1 - (d / depth) ** 1.65);
    }
  }
}
