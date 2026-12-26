import { active,query,lookupEpoch } from "./lookup";
import { useAppStore as store, draft, type TD } from "./useAppStore";
const MB=1024*1024;
export async function sendAttachment(file:File,chatId:number,photo:boolean,caption=""):Promise<void>{
  const session=active(),epoch=lookupEpoch();
  if(!Number.isSafeInteger(chatId)||chatId===0||store.getState().current!==chatId)throw Error("Чат изменился");
  if(caption.length>1024)throw Error("Подпись должна быть не длиннее 1024 символов");
  const limit=(photo?10:16)*MB;
  if(file.size===0||file.size>limit)throw Error(photo?"Фотография должна быть не больше 10 МБ":"Файл должен быть не больше 16 МБ. Для больших файлов используйте скрепку");
  const bytes=new Uint8Array(await file.arrayBuffer());
  active(session);
  if(epoch!==lookupEpoch())throw Error("Сеанс аккаунта изменился");
  if(store.getState().current!==chatId)throw Error("Чат изменился");
  let plain="";
  for(let n=0;n<bytes.length;n+=8192)plain+=String.fromCharCode(...bytes.subarray(n,n+8192));
  const result=await query("pasteAttachment",{chat_id:chatId,name:file.name||(photo?"photo.png":"file"),data:btoa(plain),photo,caption},session);
  if(!["message","messages"].includes(result["@type"]))throw Error("Telegram не подтвердил отправку вложения");
}
let nativePicker=false;
export async function chooseAttachment(chatId:number, photo:boolean) {
  if(nativePicker)return;
  const session=active(), epoch=lookupEpoch();
  const s=store.getState(), caption=s.drafts[chatId]||"";
  if(s.current!==chatId)throw Error("Чат изменился");
  if(caption.length>1024)throw Error("Подпись должна быть не длиннее 1024 символов");
  nativePicker=true;
  try {
    const result=await query("attach",{chat_id:chatId,photo,caption},session,600_000);
    active(session);
    if(epoch===lookupEpoch() && ["message","messages"].includes(result["@type"]) &&
       store.getState().drafts[chatId]===caption) draft(chatId,"");
  } finally {nativePicker=false;}
}
export type ShelfKind="sticker"|"animation";
export async function getSavedMedia(kind:ShelfKind):Promise<TD[]> {
  const session=active(),key=kind==="sticker"?"stickers":"animations";
  const v=await query(kind==="sticker"?"getRecentStickers":"getSavedAnimations",{},session);
  const items=Array.isArray(v[key])?v[key].slice(0,512):[];
  // Fresh accounts often have no recents. Load the first three installed
  // regular packs lazily in that case; never send an item from another slot.
  if(kind!=="sticker" || items.length)return items;
  const packs=await query("getInstalledStickerSets",{},session);
  const sets=Array.isArray(packs.sets)?packs.sets.slice(0,3):[];
  const pages=await Promise.all(sets.map((p:TD)=>query("getStickerSet",{set_id:String(p.id)},session)));
  const seen=new Set<number>();
  return pages.flatMap(p=>Array.isArray(p.stickers)?p.stickers.slice(0,128):[]).filter((x:TD)=>{
    const id=x.sticker?.id;if(!Number.isSafeInteger(id)||id<=0||seen.has(id))return false;seen.add(id);return true;
  });
}
export async function sendSavedMedia(kind:ShelfKind,fileId:number,chatId:number):Promise<void>{
  if(store.getState().current!==chatId || !chatId || !Number.isSafeInteger(fileId) || fileId<=0)throw Error("Чат или файл изменился");
  await query("sendShelfItem",{kind,file_id:fileId,chat_id:chatId});
}
