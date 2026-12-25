import tide from "./wallpapers/tide.svg?url";
import dune from "./wallpapers/dune.svg?url";
export const walls = {
  plain: { labelKey: "plainWall", url: "" },
  tide: { labelKey: "tideWall", url: tide },
  dune: { labelKey: "duneWall", url: dune },
} as const;
// Built-in, trusted static drawings are bundled; imports can never supply SVG or URLs.
export function builtinWall(key: unknown) {
  return typeof key === "string" && Object.hasOwn(walls, key)
    ? walls[key as keyof typeof walls].url
    : "";
}
