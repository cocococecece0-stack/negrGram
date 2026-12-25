"""Serve only the local production build, then stop even on test failure."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
import subprocess
from pathlib import Path
from shutil import copytree, copy2
from tempfile import TemporaryDirectory
from threading import Thread


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def run(snapshot):
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=snapshot)) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        env = dict(os.environ, UI_URL="http://127.0.0.1:%d/" % server.server_port)
        commands = ["tests/smoke.cjs"]
        if env.get("UI_SUITE") == "optics":
            commands = ["tests/optics-ui.cjs"]
        elif not env.get("UI_SUITE") and env.get("AUTH_ONLY") != "1":
            commands.append("tests/optics-ui.cjs")
        try:
            for script in commands:
                code = subprocess.call(["node", script], env=env)
                if code:
                    return code
            return 0
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    # Other worktrees or parallel rebuilds cannot change what a running test sees.
    with TemporaryDirectory(prefix="negrgram-ui-") as tmp:
        snapshot = copytree("dist", Path(tmp) / "dist")
        copy2("logo.png", snapshot / "logo.png")
        copy2("src-tauri/icons/icon.ico", snapshot / "favicon.ico")
        raise SystemExit(run(snapshot))
