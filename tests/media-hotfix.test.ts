import { describe, expect,it } from "vitest";
import { displayPath,privateMediaPath,mediaMime } from "../src/store/mediaFormat";
const ascii=(s:string)=>Uint8Array.from(s,c=>c.charCodeAt(0));
describe("native media on desktop",()=>{
  it("normalizes Win32 disk/UNC paths, never treats NT device paths as assets",()=>{
    expect(displayPath(String.raw`\\?\C:\Users\Вадим\voice\x.oga`)).toBe(String.raw`C:\Users\Вадим\voice\x.oga`);
    expect(displayPath(String.raw`\\?\UNC\host\share\x.webp`)).toBe(String.raw`\\host\share\x.webp`);
    expect(displayPath(String.raw`\\.\PhysicalDrive0`)).toBe("");
  });
  it("routes only TDLib display cache classes around blocked asset scopes",()=>{
    expect(privateMediaPath(String.raw`C:\app\profile3\db\profile_photos\x.jpg`)).toBe(true);
    expect(privateMediaPath("/app/profile2/db/stickers/x.webp")).toBe(true);
    expect(privateMediaPath("/app/profile1/db/td.sqlite")).toBe(false);
  });
  it("sniffs Ogg/MP3/M4A/animated GIF/WebP/video without trusting sender MIME labels",()=>{
    expect(mediaMime(ascii("OggS"),"text/html")).toBe("audio/ogg");
    expect(mediaMime(ascii("ID3."),"audio/ogg")).toBe("audio/mpeg");
    expect(mediaMime(ascii("....ftypM4A "),"audio/ogg")).toBe("audio/mp4");
    expect(mediaMime(ascii("....ftypisom"),"video/mp4")).toBe("video/mp4");
    expect(mediaMime(ascii("GIF89a"))).toBe("image/gif");
    expect(mediaMime(ascii("RIFF....WEBP"))).toBe("image/webp");
    expect(mediaMime(ascii("<svg onload="),"image/svg+xml")).toBe("application/octet-stream");
  });
});
