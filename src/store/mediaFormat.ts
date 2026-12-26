// Rust canonicalize may return Windows verbatim paths. convertFileSrc expects
// normal absolute operating-system paths (not file URLs, also not NT device paths).
export function displayPath(path:string){
  if(path.startsWith("\\\\?\\UNC\\")) return "\\\\"+path.slice(8);
  if(/^\\\\\?\\[A-Za-z]:\\/.test(path))return path.slice(4);
  if(/^\\\\[.?]\\/.test(path))return "";
  return path;
}
export function privateMediaPath(path:string) {
  return /(?:^|[/\\])db[/\\](?:profile_photos|stickers|thumbnails)[/\\]/i.test(path);
}
export function mediaMime(b:Uint8Array,hint=""){
  const ascii=(i:number,n:number)=>String.fromCharCode(...b.subarray(i,i+n));
  if(ascii(0,4)==="OggS")return "audio/ogg";
  if(ascii(0,3)==="ID3" || (b[0]===255&&(b[1]&0xe0)===0xe0))return "audio/mpeg";
  if(ascii(4,4)==="ftyp")return hint.startsWith("audio/")?"audio/mp4":"video/mp4";
  if(b[0]===0x1a&&b[1]===0x45&&b[2]===0xdf&&b[3]===0xa3)return hint.startsWith("audio/")?"audio/webm":"video/webm";
  if(ascii(0,4)==="RIFF"&&ascii(8,4)==="WEBP")return "image/webp";
  if(ascii(0,4)==="RIFF"&&ascii(8,4)==="WAVE")return "audio/wav";
  if(b[0]===255&&b[1]===216&&b[2]===255)return "image/jpeg";
  if(b[0]===137&&ascii(1,3)==="PNG")return "image/png";
  if(["GIF87a","GIF89a"].includes(ascii(0,6)))return "image/gif";
  if(b[0]===31&&b[1]===139)return "application/gzip"; // TGS
  return "application/octet-stream";
}
