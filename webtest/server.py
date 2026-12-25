"""Private native-TDLib test bridge; run as python3 -m webtest.server."""
import argparse
import hmac
import json
import mimetypes
import os
from pathlib import Path
import re
import secrets
import signal
import sys
import tempfile
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

from .protocol import Reject, exact
from .worker import Worker

ROOT = Path(__file__).resolve().parent.parent
STATIC = re.compile(r"/assets/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:js|css|svg|png|ico|webp|woff2?)")
CSP = ("default-src 'none'; script-src 'self'; style-src 'self'; "
       "img-src 'self'; font-src 'self'; connect-src 'self'; "
       "frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'")


class Handler(BaseHTTPRequestHandler):
    server_version = "negrGram"
    sys_version = ""
    timeout = 2

    def log_message(self, *_args):
        pass  # even request paths and network errors are private

    def reply(self, code, body, mime="application/json; charset=utf-8"):
        if not isinstance(body, bytes):
            body = json.dumps(body, separators=(",", ":"), allow_nan=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Permissions-Policy", "camera=(),microphone=(),geolocation=()")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def send_error(self, code, message=None, explain=None):
        self.reply(code, {"ok": False, "error": "Request not accepted"})

    def dispatch(self, post):
        try:
            if (self.client_address[0] != "127.0.0.1"
                    or self.headers.get_all("Host") != [self.server.hostport]
                    or self.headers.get("Sec-Fetch-Site") == "cross-site"):
                return self.send_error(403)
            origins = self.headers.get_all("Origin") or []
            if (origins or post) and origins != [self.server.origin]:
                return self.send_error(403)
            path = self.path
            if not path.startswith("/api/"):
                if post:
                    return self.send_error(404)
                if path in ("/", "/index.html"):
                    name = "index.html"
                elif STATIC.fullmatch(path):
                    name = path[1:]
                else:
                    return self.send_error(404)
                dist = self.server.dist
                target = dist / name
                if target.resolve() != target or not target.is_file():
                    return self.send_error(404)
                return self.reply(200, target.read_bytes(), mimetypes.guess_type(target.name)[0] or "application/octet-stream")

            auth = self.headers.get_all("Authorization") or []
            if len(auth) != 1 or not hmac.compare_digest(auth[0].encode("latin-1"), self.server.auth):
                return self.send_error(401)
            if not post:
                if path == "/api/status":
                    value = self.server.worker.call("status")
                elif match := re.fullmatch(r"/api/events\?after=([0-9]{1,16})", path):
                    value = self.server.worker.call("events", int(match.group(1)))
                else:
                    return self.send_error(404)
                return self.reply(200, {"ok": True, **value})

            if path != "/api/invoke":
                return self.send_error(404)
            ct = self.headers.get_all("Content-Type") or []
            if len(ct) != 1 or ct[0].split(";")[0].strip().lower() != "application/json":
                return self.send_error(415)
            lengths = self.headers.get_all("Content-Length") or []
            if self.headers.get_all("Transfer-Encoding") or len(lengths) != 1 or not re.fullmatch(r"[0-9]{1,5}", lengths[0]):
                return self.send_error(400)
            n = int(lengths[0])
            if not 1 <= n <= 8192:
                return self.send_error(413)
            data = json.loads(self.rfile.read(n).decode("utf-8"))
            exact(data, ["command", "args"])
            if not isinstance(data["command"], str) or not isinstance(data["args"], dict):
                return self.send_error(400)
            value = self.server.worker.call("invoke", data)
            return self.reply(200, {"ok": True, "value": value})
        except Reject as e:
            return self.reply(400, {"ok": False, "error": str(e)})
        except (UnicodeError, ValueError, RecursionError):
            return self.send_error(400)
        except RuntimeError:
            return self.send_error(503)
        except (ConnectionError, TimeoutError):
            return
        except Exception:
            return self.send_error(500)

    def do_POST(self):
        self.dispatch(True)

    def do_GET(self):
        self.dispatch(False)


class LoopbackHTTP(HTTPServer):
    allow_reuse_address = False

    def __init__(self, port, dist, worker, token):
        super().__init__(("127.0.0.1", port), Handler)
        self.hostport = f"127.0.0.1:{self.server_port}"
        self.origin = "http://" + self.hostport
        self.auth = ("Bearer " + token).encode("ascii")
        self.dist = dist.resolve()
        self.worker = worker
        self.timeout = 0.5

    def handle_error(self, request, client_address):
        pass  # never dump a traceback or request value


def from_env():
    api_id = os.environ.pop("NEGRGRAM_WEB_API_ID", None)
    api_hash = os.environ.pop("NEGRGRAM_WEB_API_HASH", None)
    if api_id is None and api_hash is None:
        return None
    if (not api_id or not re.fullmatch(r"[0-9]{1,10}", api_id) or not 0 < int(api_id) <= 2147483647
            or not api_hash or not re.fullmatch(r"[A-Fa-f0-9]{32}", api_hash)):
        raise ValueError("Invalid private environment credentials")
    return {"id": int(api_id), "hash": api_hash}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--allow-read-probe", action="store_true", help="allow a separate explicit self-type test after login")
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("Invalid local port")
    dist, binary = ROOT / "dist-web", ROOT / "src-tauri/tdjson.bin"
    if not (dist / "index.html").is_file() or not binary.is_file():
        parser.exit(1, "Build dist-web and prepare the bundled TDLib first.\n")
    try:
        api = from_env()
    except ValueError:
        parser.exit(1, "Invalid private environment credentials.\n")
    # Suppress ordinary process core dumps (the client temporarily holds secrets).
    # Windows crash reporting is OS-managed and not covered by this Unix control.
    try:
        import resource
    except ImportError:
        pass
    else:
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    os.umask(0o077)
    stop = False

    def stopping(*_args):
        nonlocal stop
        stop = True

    signal.signal(signal.SIGTERM, stopping)
    signal.signal(signal.SIGINT, stopping)
    try:
        with tempfile.TemporaryDirectory(prefix="negrgram-private-") as private:
            profile = Path(private)
            profile.chmod(0o700)
            worker = Worker(binary, profile, args.allow_read_probe, api)
            del api
            try:
                token = secrets.token_urlsafe(32)
                with LoopbackHTTP(args.port, dist, worker, token) as server:
                    # The secret launch link is operator-local. Never redirect to a CI log.
                    print(f"{server.origin}/#token={token}", flush=True)
                    deadline = time.monotonic() + 1800
                    while not stop and time.monotonic() < deadline and not worker.failed.is_set():
                        server.handle_request()
                    if worker.failed.is_set():
                        raise RuntimeError("Native worker stopped")
            finally:
                worker.close()
    except Exception:
        print("Private test session stopped. Verify the local build and port.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
