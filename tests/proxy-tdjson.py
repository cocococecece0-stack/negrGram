"""Verify the pinned TDLib's actual proxy lifecycle before account authorization.

Uses temporary profile directories, networkTypeNone, syntactically valid dummy
application parameters and loopback addresses. Never supplies a Telegram phone
number, auth code, real credentials or an external proxy. A loopback SOCKS5
listener refuses a native ping attempt without forwarding a single byte.
"""
import ctypes as c
import json
import socket
from threading import Thread
from pathlib import Path
from tempfile import TemporaryDirectory
import time

LIBRARY = Path(__file__).resolve().parents[1] / "src-tauri" / "tdjson.bin"
td = c.CDLL(str(LIBRARY))


def bind(name, result, *args):
    func = getattr(td, "td_json_client_" + name)
    func.restype, func.argtypes = result, args
    return func


create = bind("create", c.c_void_p)
destroy = bind("destroy", None, c.c_void_p)
send = bind("send", None, c.c_void_p, c.c_char_p)
receive = bind("receive", c.c_char_p, c.c_void_p, c.c_double)
execute = bind("execute", c.c_char_p, c.c_void_p, c.c_char_p)
encode = lambda value: json.dumps(value).encode()
execute(None, encode({"@type": "setLogVerbosityLevel", "new_verbosity_level": 0}))


class Client:
    def __init__(self, root):
        self.root = root
        self.handle = create()
        self.i = 0
        self.results = {}

    def request(self, method, **args):
        self.i += 1
        send(self.handle, encode({"@type": method, "@extra": self.i, **args}))
        return self.i

    def wait(self, token, expected_type):
        end = time.monotonic() + 8
        while token not in self.results and time.monotonic() < end:
            raw = receive(self.handle, 0.10)
            if raw:
                value = json.loads(raw)
                if "@extra" in value:
                    self.results[value["@extra"]] = value
        assert token in self.results, ("no response", token, expected_type)
        value = self.results.pop(token)
        # Don't dump native payloads: raw proxy records can contain secrets.
        assert value["@type"] == expected_type, (value["@type"], expected_type)
        return value

    def call(self, method, expected_type="ok", **args):
        return self.wait(self.request(method, **args), expected_type)

    def __enter__(self):
        return self

    def boot(self, early_proxy=None):
        self.call("getAuthorizationState", "authorizationStateWaitTdlibParameters")
        # TDLib queues both operations below until the local parameters arrive.
        network = self.request("setNetworkType", type={"@type": "networkTypeNone"})
        early_add = (self.request("addProxy", proxy=early_proxy, enable=True)
                     if early_proxy is not None else None)
        early_list = self.request("getProxies")
        self.call("setTdlibParameters", database_directory=str(self.root),
                  files_directory=str(self.root / "files"), use_test_dc=True,
                  api_id=1, api_hash="0" * 32, system_language_code="en",
                  device_model="Offline QA", system_version="1", application_version="1")
        self.wait(network, "ok")
        if early_add is not None:
            row = self.wait(early_add, "addedProxy")
            assert row["is_enabled"] is True
            assert row["proxy"]["server"] == early_proxy["server"]
        entries = self.wait(early_list, "addedProxies")["proxies"]
        self.call("getAuthorizationState", "authorizationStateWaitPhoneNumber")
        return entries

    def proxies(self):
        return self.call("getProxies", "addedProxies")["proxies"]

    def __exit__(self, *unused):
        try:
            self.call("close")
            end = time.monotonic() + 5
            while time.monotonic() < end:
                raw = receive(self.handle, 0.10)
                if raw:
                    state = json.loads(raw).get("authorization_state", {})
                    if state.get("@type") == "authorizationStateClosed":
                        break
        finally:
            destroy(self.handle)


def enabled(rows):
    return [p["id"] for p in rows if p["is_enabled"]]


def verify_local_route(client):
    # A deliberate refusal gives a deterministic negative network test. Unlike a
    # fixture response, this proves the real library actually contacted our proxy.
    # No mock success and no forwarding to a Telegram DC or third-party service.
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen(1)
        listener.settimeout(5)
        handshake = []

        def refuse():
            try:
                peer, _ = listener.accept()
                with peer:
                    peer.settimeout(2)
                    first = peer.recv(1)
                    handshake.append(first == b"\x05")
                    peer.sendall(b"\x05\xff")  # no acceptable SOCKS5 auth method
            except OSError:
                handshake.append(False)

        worker = Thread(target=refuse, daemon=True)
        worker.start()
        target = {"@type": "proxy", "server": "127.0.0.1",
                  "port": listener.getsockname()[1],
                  "type": {"@type": "proxyTypeSocks5", "username": "", "password": ""}}
        response = client.call("pingProxy", "error", proxy=target)
        worker.join(5)
        assert not worker.is_alive() and handshake == [True], "no SOCKS5 handshake on loopback"
        assert response["code"] != 0


def run():
    with TemporaryDirectory(prefix="negrgram-proxy-qa-") as folder:
        slot1, slot2 = Path(folder) / "slot1", Path(folder) / "slot2"
        socks = {"@type": "proxy", "server": "127.0.0.1", "port": 1080,
                 "type": {"@type": "proxyTypeSocks5", "username": "fixture",
                          "password": "synthetic-only"}}
        mtproto = {"@type": "proxy", "server": "127.0.0.1", "port": 443,
                   "type": {"@type": "proxyTypeMtproto", "secret": "0123456789abcdef" * 2}}
        with Client(slot1) as a:
            early = a.boot(early_proxy=socks)
            assert len(early) == 1 and enabled(early) == [early[0]["id"]]
            verify_local_route(a)
            one = a.call("addProxy", "addedProxy", proxy=socks, enable=True)
            two = a.call("addProxy", "addedProxy", proxy=mtproto, enable=True)
            assert one["id"] != two["id"]
            assert enabled(a.proxies()) == [two["id"]]
            assert a.call("addProxy", "addedProxy", proxy=socks, enable=True)["id"] == one["id"]
            assert len(a.proxies()) == 2
            a.call("disableProxy")
            assert enabled(a.proxies()) == []
            a.call("enableProxy", proxy_id=one["id"])
            assert enabled(a.proxies()) == [one["id"]]
        with Client(slot2) as b:
            assert b.boot() == []  # Separate account cannot see proxy or secrets.
        with Client(slot1) as a:
            rows = a.boot()
            assert enabled(rows) == [one["id"]] and len(rows) == 2
            a.call("removeProxy", proxy_id=one["id"])
            assert enabled(a.proxies()) == []
            a.call("removeProxy", proxy_id=two["id"])
            assert a.proxies() == []
            failed = a.call("enableProxy", "error", proxy_id=one["id"])
            assert failed["code"] == 400


if __name__ == "__main__":
    run()
    print("Pinned TDLib proxy lifecycle passed: queued addProxy before setTdlibParameters, SOCKS5 + MTProto, "
          "enable/disable, dedupe, isolation, restart, removal, error and a loopback SOCKS5 ping refusal.")
