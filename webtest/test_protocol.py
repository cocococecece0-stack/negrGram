"""Offline only. Synthetic auth inputs never reach a network or native login call."""
import os
from pathlib import Path
import tempfile
import time
import unittest
from uuid import uuid4

from .protocol import BUSY, Protocol, Reject
from .worker import Worker

ROOT = Path(__file__).resolve().parent.parent


def report(protocol, state, **extra):
    protocol.receive({"@type": "updateAuthorizationState", "authorization_state": {
        "@type": "authorizationState" + state, **extra}})


def form(kind, **fields):
    return {"@type": kind, "@extra": {"auth": str(uuid4())}, **fields}


class ProtocolTests(unittest.TestCase):
    def setUp(self):
        self.sent = []
        self.p = Protocol(self.sent.append, Path("/unused"))
        self.args = {"session": self.p.session}

    def offer(self, q):
        self.p.invoke("request", {**self.args, "q": q})

    def test_double_submit_ok_before_state(self):
        report(self.p, "WaitCode")
        first = form("checkAuthenticationCode", code="fixture")
        self.offer(first)
        self.p.receive({"@type": "ok", "@extra": self.sent[0]["@extra"]})
        self.assertTrue(self.p.status()["pending"])
        with self.assertRaisesRegex(Reject, BUSY):
            self.offer(first)
        self.assertEqual(len(self.sent), 1)

    def test_queued_step_waits_for_previous_transport_reply(self):
        report(self.p, "WaitPhoneNumber")
        self.offer(form("setAuthenticationPhoneNumber", phone_number="+15550100000"))
        report(self.p, "WaitCode")
        self.offer(form("checkAuthenticationCode", code="fixture"))
        self.assertEqual(len(self.sent), 1)
        self.p.receive({"@type": "error", "@extra": {"authSerial": 1000}})
        self.assertEqual(len(self.sent), 1)
        self.p.receive({"@type": "error", "@extra": self.sent[0]["@extra"]})
        self.assertEqual([x["@type"] for x in self.sent], ["setAuthenticationPhoneNumber", "checkAuthenticationCode"])
        self.assertTrue(self.p.status()["pending"])
        self.assertIsNone(self.p.status()["lastAuthError"])

    def test_stale_response_and_duplicate_state_do_not_unlock(self):
        report(self.p, "WaitCode")
        first = form("checkAuthenticationCode", code="fixture")
        self.offer(first)
        report(self.p, "WaitCode")
        report(self.p, "WaitPassword")
        report(self.p, "WaitCode")
        second = form("checkAuthenticationCode", code="other")
        self.offer(second)
        self.p.receive({"@type": "error", "@extra": self.sent[0]["@extra"]})
        self.assertEqual(self.p.status()["pendingAuth"], second["@extra"]["auth"])
        self.assertEqual(len(self.sent), 2)

    def test_error_is_fixed_and_correlated_and_retry_possible(self):
        report(self.p, "WaitPassword")
        attempted = form("checkAuthenticationPassword", password="fixture-sensitive")
        self.offer(attempted)
        self.p.receive({"@type": "error", "message": attempted["password"], "@extra": self.sent[0]["@extra"]})
        self.assertFalse(self.p.status()["pending"])
        self.assertNotIn("fixture-sensitive", repr(self.p.events))
        self.assertNotIn("fixture-sensitive", repr(self.p.status()))
        error = [e for e in self.p.events if e["event"] == "td" and e["payload"]["payload"]["@type"] == "error"][0]
        self.assertEqual(error["payload"]["payload"]["@extra"], {**attempted["@extra"], "authStep": "WaitPassword"})
        self.offer(form("checkAuthenticationPassword", password="other"))
        self.assertIsNone(self.p.status()["lastAuthError"])

    def test_filters_all_unsolicited_updates_and_auth_details(self):
        report(self.p, "WaitCode", code_info={"phone_number": "secret-field"})
        report(self.p, "Ready")
        for kind in ("updateNewChat", "updateNewMessage", "updateFile", "updateUser", "error"):
            self.p.receive({"@type": kind, "data": "secret-field"})
        self.assertTrue(self.p.status()["ready"])
        self.assertFalse(self.p.status()["readsEnabled"])
        self.assertNotIn("secret-field", repr(self.p.events))
        self.assertNotIn("authorizationStateReady", repr(self.p.events))
        self.assertEqual(self.sent, [])
        for kind in ("getMe", "getChats", "viewMessages", "sendMessage", "downloadFile", "logOut", "setOption"):
            with self.assertRaises(Reject):
                self.offer({"@type": kind})
        with self.assertRaises(Reject):
            self.p.invoke("web_enable_read", self.args)

    def test_read_probe_requires_both_gates_and_sanitizes_replies(self):
        p = Protocol(self.sent.append, Path("/unused"), allow_read=True)
        args = {"session": p.session}
        with self.assertRaises(Reject):
            p.invoke("web_enable_read", args)
        report(p, "Ready")
        with self.assertRaises(Reject):
            p.invoke("web_read_self_summary", args)
        p.invoke("web_enable_read", args)
        self.assertEqual(self.sent, [])
        p.invoke("web_read_self_summary", args)
        with self.assertRaises(Reject):
            p.invoke("web_read_self_summary", args)
        p.receive({"@type": "user", "name": "fixture-sensitive", "@extra": self.sent[-1]["@extra"]})
        self.assertNotIn("fixture-sensitive", repr(p.events))
        self.assertEqual(p.events[-1]["payload"], {"matchedUser": True})
        with self.assertRaises(Reject):
            p.invoke("request", {**args, "q": {"@type": "sendMessage"}})

    def test_manual_params_forced_private_and_db_encrypted(self):
        report(self.p, "WaitTdlibParameters")
        self.offer(form("params", id=123, hash="0" * 32))
        q = self.sent[-1]
        self.assertEqual(q["database_directory"], "/unused/db")
        self.assertGreaterEqual(len(q["database_encryption_key"]), 40)
        self.assertFalse(any(q[k] for k in ("use_file_database", "use_secret_chats", "use_message_database", "use_chat_info_database")))

    def test_stale_session_cannot_submit_and_start_is_idempotent(self):
        for _ in range(3):
            self.assertEqual(self.p.invoke("start", self.args), {})
        self.assertEqual(self.sent, [])
        with self.assertRaises(Reject):
            self.p.invoke("start", {"session": {"slot": 1, "generation": "old"}})
        with self.assertRaises(Reject):
            self.p.invoke("start", {"session": {**self.p.session, "slot": True}})


class RealOfflineNativeTest(unittest.TestCase):
    def test_initial_state_from_actual_bundled_tdlib(self):
        with tempfile.TemporaryDirectory(prefix="negrgram-offline-test-") as td:
            root = Path(td)
            self.assertEqual(root.stat().st_mode & 0o777, 0o700)
            worker = Worker(ROOT / "src-tauri/tdjson.bin", root)
            try:
                until = time.monotonic() + 4
                status = worker.call("status")
                while not status["authState"] and time.monotonic() < until:
                    time.sleep(0.02)
                    status = worker.call("status")
                self.assertEqual(status["authState"], "WaitTdlibParameters")
                self.assertFalse(status["ready"] or status["pending"] or status["readsEnabled"])
                self.assertEqual(os.listdir(root), [])
            finally:
                worker.close()


if __name__ == "__main__":
    unittest.main()
