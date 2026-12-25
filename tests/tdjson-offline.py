"""Exercise the shipped TDLib with real native handles and no Telegram account.

No API credentials, user files, network requests, DB directories or authentication
parameters are used. This deliberately stops before interactive authorization.
"""
import ctypes as c
import json
from pathlib import Path
import time

library = c.CDLL(str(Path(__file__).resolve().parents[1] / "src-tauri" / "tdjson.bin"))
def bind(name, result, *args):
    fn = getattr(library, "td_json_client_" + name)
    fn.argtypes, fn.restype = args, result
    return fn

create = bind("create", c.c_void_p)
destroy = bind("destroy", None, c.c_void_p)
send = bind("send", None, c.c_void_p, c.c_char_p)
receive = bind("receive", c.c_char_p, c.c_void_p, c.c_double)
execute = bind("execute", c.c_char_p, c.c_void_p, c.c_char_p)
def encode(value):
    return json.dumps(value, ensure_ascii=False).encode()

execute(None, encode({"@type":"setLogVerbosityLevel", "new_verbosity_level":0}))
# Exercise a synchronous API actually used by message formatting workflows:
# Telegram entity offsets are UTF-16 units, not Unicode scalar indices.
res = json.loads(execute(None, encode({"@type":"parseTextEntities",
      "text":"😀 *слово*", "parse_mode":{"@type":"textParseModeMarkdown","version":2}})))
assert res["@type"] == "formattedText" and res["text"] == "😀 слово", res
entity = res["entities"][0]
assert entity["type"]["@type"] == "textEntityTypeBold" and (entity["offset"],entity["length"]) == (3,5)
clients = []
try:
    for _ in range(3):
        handle = create()
        assert handle and handle not in clients
        clients.append(handle)
    for slot, client in enumerate(clients, 1):
        for n in range(2):
            send(client, encode({"@type":"getAuthorizationState", "@extra":{"slot":slot, "request":n}}))
    for slot, client in enumerate(clients, 1):
        seen = set()
        until = time.monotonic() + 5
        while len(seen) < 2 and time.monotonic() < until:
            raw = receive(client, 0.1)
            if not raw: continue
            value = json.loads(raw)
            extra = value.get("@extra")
            if extra is None: continue
            assert extra["slot"] == slot and extra["request"] not in seen, value
            assert value["@type"] == "authorizationStateWaitTdlibParameters", value
            seen.add(extra["request"])
        assert seen == {0, 1}, (slot, seen)
finally:
    for client in clients:
        destroy(client)
print("Bundled TDLib: UTF-16 entities and 3 independently correlated native pre-auth clients passed (offline).")
