"""One thread owns every native call and mutation; HTTP never handles a TDLib pointer."""
import queue
import threading

from .native import NativeClient
from .protocol import INVALID, Protocol, Reject


class Worker:
    def __init__(self, binary, profile, allow_read=False, api=None):
        self.work = queue.Queue(maxsize=16)
        self.done = threading.Event()
        self.online = threading.Event()
        self.failed = threading.Event()
        self.thread = threading.Thread(target=self._run, args=(binary, profile, allow_read, api))
        self.thread.start()
        if not self.online.wait(8) or self.failed.is_set():
            self.close()
            raise RuntimeError("Unable to start bundled TDLib")

    def _run(self, binary, profile, allow_read, api):
        client = None
        try:
            client = NativeClient(binary)
            p = Protocol(client.send, profile, allow_read, api)
            client.send({"@type": "getAuthorizationState", "@extra": "initial"})
            self.online.set()
            while not self.done.is_set():
                # Fairness under bursts: drain at most one HTTP op between native receives.
                try:
                    op, data, reply = self.work.get_nowait()
                except queue.Empty:
                    pass
                else:
                    try:
                        if op == "invoke":
                            value = p.invoke(data["command"], data["args"])
                        elif op == "status":
                            value = p.status()
                        elif op == "events":
                            value = {"events": [e for e in p.events if e["seq"] > data], "next": p.cursor}
                        else:
                            raise Reject(INVALID)
                        reply.put((True, value))
                    except Reject as e:
                        reply.put((False, str(e)))
                v = client.receive(0.015)
                if v is not None:
                    p.receive(v)
        except Exception:
            # Native exceptions might contain raw TDLib values. Never stringify/log them.
            self.failed.set()
        finally:
            self.online.set()
            if client is not None:
                client.close()

    def call(self, op, data=None):
        if self.failed.is_set():
            raise RuntimeError("TDLib unavailable")
        reply = queue.Queue(maxsize=1)
        try:
            self.work.put_nowait((op, data, reply))
            ok, result = reply.get(timeout=4)
        except (queue.Full, queue.Empty):
            raise RuntimeError("TDLib unavailable") from None
        if not ok:
            raise Reject(result)
        return result

    def close(self):
        self.done.set()
        self.thread.join()
