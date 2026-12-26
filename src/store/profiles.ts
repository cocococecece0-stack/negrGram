import type { TD } from "./useAppStore";
import { active, query } from "./lookup";
export type ProfileTarget={kind:"me"}|{kind:"user"|"chat";id:number};
export type ProfileData={user?:TD,chat?:TD,group?:TD,full?:TD};
export async function loadProfile(target:ProfileTarget):Promise<ProfileData>{
  const session=active(), ask=(type:string,data:TD={})=>query(type,data,session);
  if(target.kind!=="me" && (!Number.isSafeInteger(target.id)||!target.id)) throw Error("Некорректный идентификатор");
  const chat=target.kind==="chat"?await ask("getChat",{chat_id:target.id}):undefined;
  const optional=async(type:string,fields:TD)=>{try{return await ask(type,fields);}catch{active(session);return undefined;}};
  if(!chat || ["chatTypePrivate","chatTypeSecret"].includes(chat.type?.["@type"])){
    const user=target.kind==="me"?await ask("getMe"):await ask("getUser",{user_id:chat?.type.user_id??target.id});
    const full=await optional("getUserFullInfo",{user_id:user.id});
    return {user,chat,full};
  }
  const basic=chat.type?.["@type"]==="chatTypeBasicGroup",id=chat.type?.[basic?"basic_group_id":"supergroup_id"];
  if(!id)return {chat};
  const key=basic?"basic_group_id":"supergroup_id",prefix=basic?"getBasicGroup":"getSupergroup";
  const [group,full]=await Promise.all([optional(prefix,{[key]:id}),optional(prefix+"FullInfo",{[key]:id})]);
  return {chat,group,full};
}
