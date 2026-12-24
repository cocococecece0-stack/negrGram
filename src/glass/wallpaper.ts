// A single texture for the window and every optical surface.
export function paint(canvas: HTMLCanvasElement, accent: string, base: string) {
  const w = (canvas.width = innerWidth),
    h = (canvas.height = innerHeight);
  const c = canvas.getContext("2d", { willReadFrequently: true });
  if (!c) return;
  c.fillStyle = "#090e24";
  c.fillRect(0, 0, w, h);
  function bloom(x: number, y: number, r: number, color: string) {
    const g = c!.createRadialGradient(x * w, y * h, 0, x * w, y * h, r * w);
    g.addColorStop(0, color);
    g.addColorStop(1, color.slice(0, 7) + "00");
    c!.fillStyle = g;
    c!.fillRect(0, 0, w, h);
  }
  bloom(0.12, 0.87, 0.58, base);
  bloom(0.8, 0.1, 0.6, accent + "85");
  bloom(0.09, 0.25, 0.35, "#517dc780");
  bloom(0.94, 0.82, 0.42, "#974cbd62");
  c.globalCompositeOperation = "screen";
  // Rounded bands of light with a narrow caustic and a broad, soft tail.
  function ribbon(
    points: number[],
    end: number[],
    colors: string[],
    spread: number,
  ) {
    const g = c!.createLinearGradient(0, h, w, 0);
    colors.forEach((s, i) => g.addColorStop(i / (colors.length - 1), s));
    c!.strokeStyle = g;
    c!.lineWidth = 2;
    for (let i = 0; i < 150; i++) {
      const t = i / 149;
      const p = points.map((a, j) => (a + (end[j] - a) * t) * (j % 2 ? h : w));
      c!.beginPath();
      c!.moveTo(p[0], p[1]);
      c!.bezierCurveTo(p[2], p[3], p[4], p[5], p[6], p[7]);
      c!.globalAlpha =
        spread *
        (0.11 * (1 - t) ** 2 +
          0.23 * Math.exp(-t * 50) +
          (i % 22 === 0 ? 0.07 : 0));
      c!.stroke();
    }
  }
  ribbon(
    [-0.1, 0.71, 0.36, 0.13, 0.46, 0.83, 0.95, -0.1],
    [-0.1, 0.46, 0.21, -0.09, 0.63, 1.21, 1.03, -0.1],
    ["#b998ff", "#6382ff", "#53faff"],
    0.74,
  );
  ribbon(
    [0.1, 1.14, 0.31, 0.37, 0.91, 1.17, 1.04, 0.21],
    [-0.18, 1.15, 0.59, 0.29, 0.81, 1.68, 1.16, 0.27],
    ["#fc9adb", "#9865fc", accent],
    0.98,
  );
  ribbon(
    [-0.05, 0.05, 0.34, -0.12, 0.1, 0.44, 0.55, 1.16],
    [-0.08, 0.31, 0.16, -0.09, 0.24, 0.76, 0.66, 1.21],
    [accent, "#73cfff", "#e1dfff"],
    0.62,
  );
  c.globalAlpha = 1;
  c.globalCompositeOperation = "source-over";
  return c.getImageData(0, 0, w, h);
}
