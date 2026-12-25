"""Owner-thread protocol: no raw TDLib object can reach the HTTP layer."""
import base64
import re
import secrets
from collections import deque

STEPS = {
    "params": "WaitTdlibParameters",
    "setAuthenticationPhoneNumber": "WaitPhoneNumber",
    "checkAuthenticationCode": "WaitCode",
    "checkAuthenticationPassword": "WaitPassword",
}
KNOWN = set(STEPS.values()) | {
    "WaitEmailAddress", "WaitEmailCode", "WaitOtherDeviceConfirmation", "WaitRegistration",
    "WaitPremiumPurchase", "LoggingOut", "Closing", "Closed", "Ready",
}
TAG = re.compile(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")
ACCESS = "Command unavailable in private web test"
INVALID = "Invalid request"
BUSY = "Authorization request already pending"
STALE = "Authorization state or session changed"


class Reject(Exception):
    """Only raise with static, safe strings."""


def exact(obj, keys):
    if not isinstance(obj, dict) or set(obj) != set(keys):
        raise Reject(INVALID)


class Protocol:
    def __init__(self, send, profile, allow_read=False, api=None):
        self.send = send
        self.profile = profile
        self.session = {"slot": 1, "generation": secrets.token_hex(16)}
        self.key = base64.b64encode(secrets.token_bytes(32)).decode("ascii")
        self.api = api
        self.allow_read = allow_read
        self.reads = False
        self.phase = ""
        self.version = self.serial = self.cursor = 0
        self.attempt = self.flight = self.waiting = self.probe = self.error = None
        self.events = deque(maxlen=64)

    def status(self):
        return {"ready": self.phase == "Ready", "readsEnabled": self.reads,
                "authState": self.phase, "pending": bool(self.attempt),
                "pendingAuth": self.attempt, "lastAuthError": self.error, "cursor": self.cursor}

    def publish(self, event, payload):
        self.cursor += 1
        self.events.append({"seq": self.cursor, "event": event, "payload": payload})

    def state_event(self):
        state = self.status()
        state["cursor"] = self.cursor + 1
        self.publish("web_status", state)

    def invoke(self, cmd, args):
        if cmd == "security":
            exact(args, ["op"])
            if args["op"] != "state":
                raise Reject(ACCESS)
            return {**self.session, "locked": False}
        if cmd not in ("start", "request", "web_enable_read", "web_read_self_summary"):
            raise Reject(ACCESS)
        exact(args, ["session", "q"] if cmd == "request" else ["session"])
        session = args["session"]
        if not isinstance(session, dict) or type(session.get("slot")) is not int or session != self.session:
            raise Reject(STALE)
        if cmd == "start":
            return {}
        if cmd == "web_enable_read":
            if not self.allow_read or self.phase != "Ready":
                raise Reject(ACCESS)
            self.reads = True
            self.state_event()
            return {}
        if cmd == "web_read_self_summary":
            # Only on an operator-enabled run AND separate explicit invocations.
            # Return a type/flags check, never names, IDs, photos, contacts or chat history.
            if not self.reads or self.phase != "Ready" or self.probe:
                raise Reject(ACCESS)
            self.probe = secrets.token_hex(16)
            self.send({"@type": "getMe", "@extra": {"selfProbe": self.probe}})
            return {}
        self.offer(args["q"])
        return {}

    def offer(self, q):
        if not isinstance(q, dict) or not isinstance(q.get("@type"), str) or q["@type"] not in STEPS:
            raise Reject(ACCESS)
        kind = q["@type"]
        if STEPS[kind] != self.phase:
            raise Reject(STALE)
        if self.attempt:
            raise Reject(BUSY)
        extra = q.get("@extra")
        exact(extra, ["auth"])
        tag = extra["auth"]
        if not isinstance(tag, str) or not TAG.fullmatch(tag):
            raise Reject(INVALID)
        def text_field(key, max_len):
            exact(q, ["@type", "@extra", key])
            v = q[key]
            if not isinstance(v, str) or not (1 <= len(v) <= max_len) or "\x00" in v:
                raise Reject(INVALID)
            return v
        if kind == "params":
            exact(q, ["@type", "@extra", "id", "hash"])
            if (type(q["id"]) is not int or not 0 < q["id"] <= 2147483647
                    or not isinstance(q["hash"], str) or not re.fullmatch(r"[a-fA-F0-9]{32}", q["hash"])):
                raise Reject("Invalid application credentials format")
            native = {
                "@type": "setTdlibParameters", "api_id": q["id"], "api_hash": q["hash"],
                "database_directory": str(self.profile / "db"), "files_directory": str(self.profile / "media"),
                "database_encryption_key": self.key, "use_file_database": False,
                "use_chat_info_database": False, "use_message_database": False, "use_secret_chats": False,
                "system_language_code": "en", "device_model": "negrGram localhost test",
                "application_version": "web-test", "use_test_dc": False,
            }
        elif kind == "setAuthenticationPhoneNumber":
            v = re.sub(r"[ ()-]", "", text_field("phone_number", 40))
            if not re.fullmatch(r"\+[1-9][0-9]{4,14}", v):
                raise Reject("Invalid phone format")
            native = {"@type": kind, "phone_number": v}
        elif kind == "checkAuthenticationCode":
            native = {"@type": kind, "code": text_field("code", 128)}
        else:
            native = {"@type": kind, "password": text_field("password", 1024)}
        self.attempt = tag
        self.error = None
        self.waiting = native
        self.flush()
        self.state_event()

    def flush(self):
        if not self.flight and self.waiting is not None:
            native, self.waiting = self.waiting, None
            self.serial += 1
            self.flight = (self.serial, self.version, self.attempt)
            native["@extra"] = {"authSerial": self.serial}
            self.send(native)

    def receive(self, v):
        if not isinstance(v, dict):
            return
        kind = v.get("@type")
        state = v.get("authorization_state") if kind == "updateAuthorizationState" else None
        if isinstance(kind, str) and kind.startswith("authorizationState") and not self.phase and v.get("@extra") == "initial":
            state = v
        if isinstance(state, dict) and isinstance(state.get("@type"), str):
            phase = state["@type"].removeprefix("authorizationState")
            phase = phase if phase in KNOWN else "Unsupported"
            if phase != self.phase:
                self.phase = phase
                self.version += 1
                self.attempt = self.waiting = self.error = self.probe = None
                self.reads = False
                if phase != "Ready":  # Never activate desktop boot/autoload via Ready.
                    self.publish("td", {"session": self.session, "payload": {
                        "@type": "updateAuthorizationState",
                        "authorization_state": {"@type": "authorizationState" + phase}}})
                self.state_event()
                if phase == "WaitTdlibParameters" and self.api:
                    api, self.api = self.api, None
                    from uuid import uuid4
                    self.offer({"@type": "params", "@extra": {"auth": str(uuid4())}, **api})
            return
        extra = v.get("@extra")
        if not isinstance(extra, dict):
            return
        if self.flight is not None and extra == {"authSerial": self.flight[0]} and kind in ("ok", "error"):
            _, version, tag = self.flight
            self.flight = None
            if kind == "error" and version == self.version:
                self.error = "Telegram did not accept the authorization step"
                self.attempt = None
                self.publish("td", {"session": self.session, "payload": {
                    "@type": "error", "code": 400, "message": self.error,
                    "@extra": {"auth": tag, "authStep": self.phase}}})
                self.state_event()
            self.flush()
        elif self.reads and self.probe and extra == {"selfProbe": self.probe}:
            self.probe = None
            self.publish("web_read_result", {"matchedUser": kind == "user"})
        # Otherwise drop all unsolicited TDLib updates and replies.
