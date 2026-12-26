"""Offline regression: inspect real TDLib request objects after its JSON parser.

No account, real phone/API credentials, user files, or network initialization.
The older flat form silently produces a null InputFile; testing for mere JSON
acceptance would miss precisely the regression reported by users. Capture only
the constructor name and presence of the synthetic file, never write TD traces.
"""
import ctypes as c
import json
import time
from pathlib import Path

lib = c.CDLL(str(Path(__file__).resolve().parents[1] / "src-tauri" / "tdjson.bin"))
ptr, buf = c.c_void_p, c.c_char_p
enc = lambda v: json.dumps(v).encode()

def bind(name, ret, *args):
    f = getattr(lib, name)
    f.restype, f.argtypes = ret, args
    return f

call = bind("td_json_client_execute",buf,ptr,buf)
create = bind("td_json_client_create",ptr)
send = bind("td_json_client_send",None,ptr,buf)
recv = bind("td_json_client_receive",buf,ptr,c.c_double)
destroy = bind("td_json_client_destroy",None,ptr)
callback_type = c.CFUNCTYPE(None, c.c_int, buf)
register = bind("td_set_log_message_callback",None,c.c_int,callback_type)
shapes = []
caption_shapes = []
kinds = {"Photo":"photo", "Document":"document","VoiceNote":"voice_note","Sticker":"sticker","Animation":"animation"}

@callback_type
def on_native_request(_, msg):
    if b"Receive request " not in msg:
        return
    if b": sendMessageAlbum {" in msg:
        caption_shapes.append(("album",msg.count(b"photo = inputFileLocal {"),msg.count(b'text = "NG_CAPTION_ALBUM"'),msg.count(b'text = ""')))
        return
    if b": sendMessage {" not in msg:
        return
    if b'text = "NG_CAPTION_SINGLE"' in msg:
        caption_shapes.append(("single",msg.count(b"photo = inputFileLocal {"),msg.count(b'text = "NG_CAPTION_SINGLE"'),msg.count(b'text = ""')))
        return
    for typ, field in kinds.items():
        if ("input_message_content = inputMessage" + typ + " {").encode() in msg:
            shapes.append((typ, (field + " = inputFileLocal {").encode() in msg, (field + " = inputFileId {").encode() in msg))
            return

call(None,enc({"@type":"setLogStream","log_stream":{"@type":"logStreamEmpty"}}))
register(4,on_native_request)
call(None,enc({"@type":"setLogVerbosityLevel","new_verbosity_level":4}))
assert json.loads(call(None,enc({"@type":"getOption","name":"version"})))["value"]=="1.8.72"
for filename,mime in [("voice.oga","audio/ogg"),("voice.ogg","audio/ogg"),("sticker.webp","image/webp"),("animation.mp4","video/mp4")]:
    assert json.loads(call(None,enc({"@type":"getFileMimeType","file_name":filename})))["text"] == mime
h=create()
try:
    expected=[]
    for typ,key in kinds.items():
        for fixed in [False,True]:
            remote=typ in ["Sticker","Animation"]
            file={"@type":"inputFileId","id":12} if remote else {"@type":"inputFileLocal","path":"synthetic-unused-file"}
            content={"@type":"inputMessage"+typ,key:{"@type":"input"+typ,key:file} if fixed else file}
            token=len(expected)+1
            expected.append((typ, fixed and not remote, fixed and remote))
            send(h,enc({"@type":"sendMessage","chat_id":1,"input_message_content":content,"@extra":token}))
    responses=set()
    end=time.monotonic()+8
    while len(responses)<len(expected) and time.monotonic()<end:
        raw=recv(h,0.1)
        if not raw: continue
        v=json.loads(raw)
        if "@extra" in v:
            assert v["@type"]=="error" and "setTdlibParameters" in v["message"]
            responses.add(v["@extra"])
    assert len(responses)==len(expected)
    assert shapes==expected, (shapes,expected)
    photo=lambda caption:{"@type":"inputMessagePhoto","photo":{"@type":"inputPhoto","photo":{"@type":"inputFileLocal","path":"synthetic-unused-file.png"}},"caption":{"@type":"formattedText","text":caption,"entities":[]}}
    send(h,enc({"@type":"sendMessage","chat_id":1,"input_message_content":photo("NG_CAPTION_SINGLE"),"@extra":{"lookup":"single"}}))
    send(h,enc({"@type":"sendMessageAlbum","chat_id":1,"input_message_contents":[photo("NG_CAPTION_ALBUM"),photo("")],"@extra":{"lookup":"album"}}))
    captions=set()
    until=time.monotonic()+8
    while len(captions)<2 and time.monotonic()<until:
        raw=recv(h,0.1)
        if not raw:continue
        v=json.loads(raw)
        token=v.get("@extra")
        if isinstance(token,dict) and token.get("lookup") in ["single","album"]:
            assert v["@type"]=="error" and "setTdlibParameters" in v["message"]
            captions.add(token["lookup"])
    assert captions=={"single","album"}
    assert caption_shapes==[("single",1,1,0),("album",2,1,1)],caption_shapes
finally:
    destroy(h)
    register(0,callback_type())
print("Pinned TDLib 1.8.72: real parser dropped five old flat InputFiles and preserved five wrapped InputFiles; four media MIME outputs and single/album caption correlation verified. No account or network.")
