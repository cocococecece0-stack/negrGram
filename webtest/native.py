"""Small owner-thread-only binding for the same tdjson binary as the desktop client."""
import ctypes
import json


class NativeClient:
    def __init__(self, path):
        self.lib = lib = ctypes.CDLL(str(path))
        lib.td_set_log_verbosity_level.argtypes = [ctypes.c_int]
        lib.td_set_log_verbosity_level.restype = None
        lib.td_set_log_verbosity_level(0)
        lib.td_json_client_create.argtypes = []
        lib.td_json_client_create.restype = ctypes.c_void_p
        lib.td_json_client_send.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
        lib.td_json_client_send.restype = None
        lib.td_json_client_receive.argtypes = [ctypes.c_void_p, ctypes.c_double]
        lib.td_json_client_receive.restype = ctypes.c_char_p
        lib.td_json_client_destroy.argtypes = [ctypes.c_void_p]
        lib.td_json_client_destroy.restype = None
        self.client = lib.td_json_client_create()
        if not self.client:
            raise RuntimeError("TDLib client unavailable")

    def send(self, q):
        self.lib.td_json_client_send(self.client, json.dumps(q).encode("utf8"))

    def receive(self, timeout):
        value = self.lib.td_json_client_receive(self.client, timeout)
        return json.loads(value) if value else None

    def close(self):
        if self.client:
            self.lib.td_json_client_destroy(self.client)
            self.client = None
