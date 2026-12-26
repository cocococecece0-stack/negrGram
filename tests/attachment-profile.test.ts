import {beforeEach,expect,it,vi} from "vitest";
import {invoke} from "@tauri-apps/api/core";
import {get,set,type TD} from "../src/store/useAppStore";
import {resolveLookup} from "../src/store/lookup";
import {loadProfile} from "../src/store/profiles";
import {getSavedMedia,sendAttachment} from "../src/store/attachments";
vi.mock("@tauri-apps/api/core",()=>({invoke:vi.fn()}));
beforeEach(()=>{
  vi.clearAllMocks();set({security:{slot:1,generation:"session-a",locked:false},switching:null,current:7,auth:"Ready",logoutPending:false});
});
function server(response:(q:TD)=>TD){
  vi.mocked(invoke).mockImplementation(async(_,args)=>{
    const a=args as {q:TD,session:TD}; expect(a.session.generation).toBe("session-a");
    const q=a.q;queueMicrotask(()=>resolveLookup({...response(q),"@extra":q["@extra"]}));
  });
}
it("queries own, foreign and group profiles without sending status, messages or reads",async()=>{
  const sent:string[]=[];
  server(q=>{sent.push(q["@type"]);switch(q["@type"]){
    case "getMe":return {"@type":"user",id:71,first_name:"Own"};
    case "getUser":return {"@type":"user",id:q.user_id,first_name:"Peer"};
    case "getUserFullInfo":return {"@type":"userFullInfo",bio:{text:"Bio"}};
    case "getChat":return {"@type":"chat",type:{"@type":"chatTypeSupergroup",supergroup_id:18}};
    case "getSupergroup":return {"@type":"supergroup",id:q.supergroup_id};
    case "getSupergroupFullInfo":return {"@type":"supergroupFullInfo",description:"Group"};
    default:throw Error(q["@type"]);
  }});
  expect((await loadProfile({kind:"me"})).user?.id).toBe(71);
  expect((await loadProfile({kind:"user",id:16})).full?.bio.text).toBe("Bio");
  expect((await loadProfile({kind:"chat",id:-5})).full?.description).toBe("Group");
  expect(sent).toHaveLength(7);
});
it("renegotiates an installed sticker pack when recents are empty without losing 64-bit IDs",async()=>{
  const id="7349183453769348201";
  server(q=>q["@type"]==="getRecentStickers"?{stickers:[]}:q["@type"]==="getInstalledStickerSets"?{sets:[{id}]}:
    (expect(q.set_id).toBe(id),{stickers:[{sticker:{id:3}},{sticker:{id:3}}]}));
  expect(await getSavedMedia("sticker")).toEqual([{sticker:{id:3}}]);
});
it("rejects stale account upload after file read and rejects stale completion after locking",async()=>{
  const f={size:4,name:"x.png",arrayBuffer:async()=>{set({security:{...get().security,generation:"session-b"}});return new ArrayBuffer(4);}} as File;
  await expect(sendAttachment(f,7,true)).rejects.toThrow("Сеанс");
  expect(invoke).not.toHaveBeenCalled();
  set({security:{slot:1,generation:"session-a",locked:false}});
  vi.mocked(invoke).mockResolvedValue(undefined);
  const p=loadProfile({kind:"me"});set({security:{...get().security,locked:true}});
  await expect(p).rejects.toThrow("Сеанс");expect(invoke).toHaveBeenCalledTimes(1);
});
it("keeps chat and bytes bound to explicit send, propagates native attachment errors",async()=>{
  const file={name:"Рисунок.png",size:3,arrayBuffer:async()=>new Uint8Array([1,2,3]).buffer} as File;
  server(q=>{expect(q["@type"]).toBe("pasteAttachment");expect(q.data).toBe("AQID");expect(q.chat_id).toBe(7);
    return {"@type":"error",message:"Upload refused"};});
  await expect(sendAttachment(file,7,true)).rejects.toThrow("Upload refused");
  await expect(sendAttachment(file,8,true)).rejects.toThrow("Чат"); expect(invoke).toHaveBeenCalledTimes(1);
});
