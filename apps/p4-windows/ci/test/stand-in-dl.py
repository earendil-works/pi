#!/usr/bin/env python3
# A stand-in of dl.earendil.com and of GitHub's OIDC token endpoint on the loopback, for the publishing scripts' tests
# (ci/test/channel.sh, ci/test/publish.sh; ERNDL-1710). It serves the folder <root> and writes its port to
# <port file> once it listens; the test ends it.
#
#   GET /token?...&audience=<origin>   {"value": "token-<n>"}, a new token each time
#   GET <path>                         <root>/<path>.serve if there is one, else <root>/<path>, with the status in
#                                      <root>/<path>.status (200 without one); 404 {"error": "Not found"} for no file
#   PUT <path>?sha=<commit>            answers the status <root>/failures/<file name> holds, once (the file is removed);
#                                      else 400 when the body is not its x-content-sha256; else stores it at
#                                      <root>/<path> and answers a feed (.appinstaller) with {"sha", "version"}, the
#                                      commit <root>/winner holds (else the PUT's) and the version <root>/version holds,
#                                      a file with 201
#
# Every request is logged to <root>/log, one line each: `token <audience>`, `PUT <path> <authorization> <sha>`.
#
#   python3 ci/test/stand-in-dl.py <root> <port file> &
import hashlib
import http.server
import json
import os
import sys
import urllib.parse

ROOT = sys.argv[1]
tokens = 0


def read(name):
    path = os.path.join(ROOT, name)
    return open(path, "rb").read() if os.path.exists(path) else None


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def log(self, line):
        with open(os.path.join(ROOT, "log"), "a") as log:
            log.write(line + "\n")

    def answer(self, status, body):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        global tokens
        url = urllib.parse.urlparse(self.path)
        if url.path == "/token":
            tokens += 1
            self.log("token " + urllib.parse.parse_qs(url.query)["audience"][0])
            return self.answer(200, {"value": f"token-{tokens}"})
        body = read(url.path.lstrip("/") + ".serve") or read(url.path.lstrip("/"))
        if body is None:
            return self.answer(404, {"error": "Not found"})
        status = read(url.path.lstrip("/") + ".status")
        self.answer(int(status) if status else 200, body)

    def do_PUT(self):
        url = urllib.parse.urlparse(self.path)
        sha = urllib.parse.parse_qs(url.query)["sha"][0]
        body = self.rfile.read(int(self.headers["content-length"]))
        path = url.path.lstrip("/")
        self.log(f"PUT {path} {self.headers['authorization']} {sha}")
        failure = os.path.join(ROOT, "failures", os.path.basename(path))
        if os.path.exists(failure):
            status = int(open(failure).read())
            os.remove(failure)
            return self.answer(status, {"error": "a failure the test asked for"})
        if hashlib.sha256(body).hexdigest() != self.headers["x-content-sha256"]:
            return self.answer(400, {"error": "the body is not its x-content-sha256"})
        os.makedirs(os.path.dirname(os.path.join(ROOT, path)), exist_ok=True)
        open(os.path.join(ROOT, path), "wb").write(body)
        if path.endswith(".appinstaller"):
            winner = read("winner")
            version = read("version") or b""
            return self.answer(200, {"sha": winner.decode() if winner else sha, "version": version.decode()})
        self.answer(201, {"file": os.path.basename(path)})


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
with open(sys.argv[2] + ".tmp", "w") as port:
    port.write(str(server.server_address[1]))
os.rename(sys.argv[2] + ".tmp", sys.argv[2])
server.serve_forever()
