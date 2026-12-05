#!/usr/bin/env python3
"""Start the dedicated Firefox profile and relay its local WebDriver endpoint."""
import json
from pathlib import Path
import re
import select
import shutil
import socket
import socketserver
import subprocess
from threading import Lock
import time

ROOT = Path.home() / ".local/share/veyrun/firefox"
DEBUG = ("127.0.0.1", 9222)
BROWSER = shutil.which("firefox-esr") or shutil.which("firefox")
browser_lock = Lock()
browser_process = None
PREFS = {
    "network.proxy.type": 1,
    "network.proxy.http": "10.0.2.100",
    "network.proxy.http_port": 3128,
    "network.proxy.ssl": "10.0.2.100",
    "network.proxy.ssl_port": 3128,
    "network.proxy.no_proxies_on": "",
    "network.trr.mode": 5,
    "browser.shell.checkDefaultBrowser": False,
    "browser.startup.homepage_override.mstone": "ignore",
    "browser.aboutwelcome.enabled": False,
    "browser.sessionstore.resume_from_crash": False,
    "browser.startup.page": 0,
    "browser.tabs.warnOnClose": False,
}


def firefox_socket():
    return socket.create_connection(DEBUG, timeout=0.3)


def start_browser(restart=False):
    global browser_process
    if restart and browser_process and browser_process.poll() is None:
        browser_process.terminate()
        try:
            browser_process.wait(timeout=4)
        except subprocess.TimeoutExpired:
            return False
    try:
        with firefox_socket():
            return True
    except OSError:
        pass
    if not BROWSER:
        return False
    ROOT.mkdir(mode=0o700, parents=True, exist_ok=True)
    (ROOT / "user.js").write_text("".join(
        f"user_pref({json.dumps(k)}, {json.dumps(v)});\n" for k, v in PREFS.items()
    ))
    with (ROOT / "launch.log").open("ab") as log:
        browser_process = subprocess.Popen([BROWSER, "--no-remote", "--profile", str(ROOT),
                                            "--remote-debugging-port", str(DEBUG[1]), "about:blank"],
                                           stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                                           start_new_session=True)
    until = time.monotonic() + 10
    while time.monotonic() < until:
        try:
            with firefox_socket():
                return True
        except OSError:
            time.sleep(0.15)
    return False


class Bridge(socketserver.BaseRequestHandler):
    def handle(self):
        self.request.settimeout(4)
        try:
            with self.request.makefile("rb", buffering=0) as f:
                line = f.readline(256)
            if re.fullmatch(rb"GET /session(?:/[a-f0-9-]{36})? HTTP/1\.1\r\n", line):
                with firefox_socket() as upstream:
                    upstream.settimeout(4)
                    upstream.sendall(line)
                    while True:
                        readable, _, _ = select.select([upstream, self.request], [], [], 45)
                        if not readable:
                            return
                        for source in readable:
                            data = source.recv(65536)
                            if not data:
                                return
                            (self.request if source is upstream else upstream).sendall(data)
            elif line in (b"GET /health HTTP/1.1\r\n", b"POST /start HTTP/1.1\r\n", b"POST /restart HTTP/1.1\r\n"):
                # Consume the header up to its terminator before responding.
                with self.request.makefile("rb", buffering=0) as f:
                    for _ in range(60):
                        header = f.readline(4096)
                        if header == b"\r\n":
                            break
                        if not header.endswith(b"\r\n"):
                            return
                    else:
                        return
                if line.startswith(b"GET"):
                    status = bool(BROWSER)
                else:
                    with browser_lock:
                        status = start_browser(line.startswith(b"POST /restart"))
                self.request.sendall(b"HTTP/1.1 " + (b"204 No Content" if status else b"503 Service Unavailable") +
                                     b"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
        except (OSError, ValueError):
            return


if __name__ == "__main__":
    # QEMU forwards this port from a per-VM host loopback socket.
    class BrowserServer(socketserver.ThreadingTCPServer):
        allow_reuse_address = True
        daemon_threads = True

    with BrowserServer(("0.0.0.0", 19221), Bridge) as server:
        server.serve_forever()
