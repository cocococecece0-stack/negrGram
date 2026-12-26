// Correlate renderer requests with TDLib replies, not merely acceptance of IPC.
// One bounded registry per renderer. The store cancels it on lock/switch.
import { invoke } from "@tauri-apps/api/core";
import { sameSession, sessionOf, type Session } from "./session";
import { get, type TD } from "./useAppStore";

const waits = new Map<string, {ok:(value:TD)=>void; fail:(e:unknown)=>void}>();
export function active(expected?:Session):Session {
  const s=get(), session=sessionOf(s.security);
  if (!session || s.auth!=="Ready" || s.security.locked || s.switching!==null || s.logoutPending || (expected && !sameSession(expected,session)))
    throw Error("Сеанс аккаунта сменился или заблокирован");
  return session;
}
export function query(type:string, fields:TD={}, session=active(), timeoutMs=30_000):Promise<TD> {
  active(session);
  if (waits.size>=40) return Promise.reject(Error("Слишком много запросов"));
  const token=crypto.randomUUID();
  return new Promise((resolve,reject)=>{
    const clear=()=>{clearTimeout(timer);waits.delete(token);};
    const fail=(e:unknown)=>{clear();reject(e instanceof Error?e:Error(String(e)));};
    const timer=setTimeout(()=>fail("Telegram не ответил вовремя"),timeoutMs);
    waits.set(token,{ok:(v)=>{clear();try{active(session);resolve(v);}catch(e){fail(e);}},fail});
    invoke("request",{session,q:{"@type":type,...fields,"@extra":{lookup:token}}}).catch(fail);
  });
}
export function resolveLookup(v:TD) {
  const token=v["@extra"]?.lookup;
  if(typeof token!=="string")return false;
  const w=waits.get(token);
  if(v["@type"]==="error")w?.fail(v.message || "Telegram отклонил запрос");else w?.ok(v);
  return true;
}
let revision=0;
export const lookupEpoch=()=>revision;
export function cancelLookups(){revision++;for(const w of [...waits.values()])w.fail("Сеанс аккаунта изменился");}
