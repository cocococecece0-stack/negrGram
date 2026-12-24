import { expect, it } from "vitest";
import { bezel, edgeOf, refract } from "../src/glass/optics";
it("refracts the rim more than the interior", () => {
  expect(
    Math.max(...Array.from({ length: 256 }, (_, i) => bezel(i / 255))),
  ).toBe(1);
  expect(bezel(0)).toBeGreaterThan(0.99);
  expect(bezel(0.15)).toBeGreaterThan(bezel(0.8));
  expect(bezel(1)).toBe(0);
});
it("normal follows a round corner", () => {
  const edge = { distance: 0, x: 0, y: 0 };
  edgeOf(48, 48, 50, 50, 10, edge);
  expect(edge.x).toBeCloseTo(Math.SQRT1_2);
  expect(edge.y).toBeCloseTo(Math.SQRT1_2);
  expect(edge.distance).toBeGreaterThan(0);
});
it("separates colours on a grayscale ramp and leaves the center clear", () => {
  const make = () =>
    ({
      width: 100,
      height: 100,
      data: new Uint8ClampedArray(40000),
    }) as ImageData;
  const src = make(),
    dst = make();
  for (let i = 0; i < 10000; i++)
    src.data.fill((i % 100) * 1.8, i * 4, i * 4 + 3);
  refract(dst, src, 0, 0, 25, 2);
  const index = (50 * 100 + 2) * 4;
  expect(dst.data[index]).toBeGreaterThan(dst.data[index + 2]);
  expect(dst.data[index + 3]).toBeGreaterThan(230);
  expect(dst.data[(50 * 100 + 50) * 4 + 3]).toBe(0);
});
