import { describe, expect, it } from "vitest";
import {
  avatarFile,
  avatarInitials,
  type FilePaths,
  completedPath,
  miniThumbnail,
  photoFile,
  updateFilePath,
} from "../src/store/mediaFiles";
const file = (id: number, path = "") => ({
  id,
  local: {
    is_downloading_completed: !!path,
    path,
  },
});
describe("TDLib media metadata", () => {
  it("accepts direct files and completion updates; incomplete updates hide stale snapshots", () => {
    const embedded = file(3, "/old.png");
    let files = new Map() as FilePaths;
    expect(completedPath(embedded, files)).toBe("/old.png");
    files = updateFilePath(files, file(3));
    expect(completedPath(embedded, files)).toBe("");
    files = updateFilePath(files, file(3, "/new.png"));
    expect(completedPath(embedded, files)).toBe("/new.png");
    const version = files.get(3)?.revision;
    expect(updateFilePath(files, file(3, "/new.png"))).toBe(files);
    files = updateFilePath(files, file(3));
    files = updateFilePath(files, file(3, "/new.png"));
    expect(files.get(3)?.revision).toBeGreaterThan(version!);
    expect(updateFilePath(files, { id: 0, local: embedded.local })).toBe(files);
  });
  it("chooses a usable small or big avatar without using zero IDs", () => {
    const photo = { small: file(1), big: file(2, "/big.png") };
    const files = new Map() as FilePaths;
    expect(avatarFile(photo, files)?.id).toBe(2);
    expect(
      avatarFile(photo, updateFilePath(files, file(1, "/small.png")))?.id,
    ).toBe(1);
    expect(avatarFile({ small: file(0), big: photo.big }, files)?.id).toBe(2);
    expect(avatarFile(null as any, files)).toBeUndefined();
  });
  it("uses a light 480px preview and keeps the largest size for gallery/export", () => {
    const sizes = [
      { width: 2000, height: 1500, photo: { id: 1, size: 7 * 1024 * 1024 } },
      { width: 90, height: 80, photo: { id: 2, size: 2000 } },
      { width: 480, height: 350, photo: { id: 3, size: 90000 } },
    ];
    expect(photoFile({ sizes })?.id).toBe(3);
    expect(photoFile({ sizes }, true)?.id).toBe(1);
    expect(sizes[0].photo.id).toBe(1);
    expect(photoFile({ sizes: [] })).toBeUndefined();
  });
  it("uses readable gradient initials", () => {
    expect(avatarInitials("Алексей Орлов")).toBe("АО");
    expect(avatarInitials("Дизайн-студия")).toBe("ДИ");
    expect(avatarInitials(" ")).toBe("?");
  });
  it("only accepts bounded JPEG minithumbnails", () => {
    expect(miniThumbnail({ data: "/9j/4AAQSkZJRg==" })).toMatch(
      /^data:image\/jpeg;base64,/,
    );
    expect(miniThumbnail({ data: "data:image/svg+xml,<svg/>" })).toBe("");
    expect(miniThumbnail({ data: "/9j/" + "a".repeat(65536) })).toBe("");
  });
});
