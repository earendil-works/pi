#!/usr/bin/python3 -I
# A stand-in of dl.earendil.com and of GitHub's OIDC token endpoint on the loopback, for the publishing scripts' tests
# (scripts/test/appcast.sh, channel.sh, publish.sh; ERNDL-1384). It serves the folder <root> and writes its port to
# <port file> once it listens; it ends when the shell that started it does.
#
#   GET /token?…&audience=<origin>   {"value": "token-<n>"}, a new token each time
#   GET <path>                       <root>/<path>.serve if there is one, else <root>/<path>, with the status in
#                                    <root>/<path>.status (200 without one); 404 {"error": "Not found"} for no file
#   PUT <path>?sha=<commit>          stores the body at <root>/<path> unless <root>/failures.json names the file with a
#                                    status still to answer (then answers it, once); 400 when the body is not its
#                                    x-content-sha256; a feed (.xml) answers {"sha", "version"} from <root>/winner
#                                    (else the PUT's commit) and <root>/version, a file 201
#
# Every request is logged to <root>/log, one line each: `token <audience>`, `PUT <path> <authorization>`.
#
#   /usr/bin/python3 -I scripts/test/stand-in-dl.py <root> <port file> &
import hashlib
import http.server
import json
import os
import sys
import threading
import time
import urllib.parse

ROOT = sys.argv[1]


def read(name, default=None):
    path = os.path.join(ROOT, name)
    return open(path, "rb").read() if os.path.exists(path) else default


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
        url = urllib.parse.urlparse(self.path)
        if url.path == "/token":
            count = len((read("log") or b"").splitlines())
            self.log("token " + urllib.parse.parse_qs(url.query)["audience"][0])
            return self.answer(200, {"value": "token-%d" % count})
        name = url.path.lstrip("/")
        body = read(name + ".serve", read(name))
        if body is None or os.path.isdir(os.path.join(ROOT, name)):
            return self.answer(404, {"error": "Not found"})
        self.answer(int(read(name + ".status", b"200")), body)

    def do_PUT(self):
        url = urllib.parse.urlparse(self.path)
        name = url.path.lstrip("/")
        body = self.rfile.read(int(self.headers["content-length"]))
        self.log("PUT %s %s" % (url.path, self.headers["authorization"]))
        failures = json.loads(read("failures.json", b"{}"))
        file = os.path.basename(name)
        if failures.get(file):
            status = failures[file].pop(0)
            open(os.path.join(ROOT, "failures.json"), "w").write(json.dumps(failures))
            return self.answer(status, b"unavailable")
        if hashlib.sha256(body).hexdigest() != self.headers["x-content-sha256"]:
            return self.answer(400, {"error": "sha256"})
        os.makedirs(os.path.dirname(os.path.join(ROOT, name)), exist_ok=True)
        open(os.path.join(ROOT, name), "wb").write(body)
        if not name.endswith(".xml"):
            return self.answer(201, {"file": file})
        sha = (read("winner") or urllib.parse.parse_qs(url.query)["sha"][0].encode()).decode().strip()
        self.answer(200, {"sha": sha, "version": read("version", b"").decode().strip()})


def follow_parent():
    parent = os.getppid()
    while os.getppid() == parent:
        time.sleep(0.2)
    os._exit(0)


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
threading.Thread(target=follow_parent, daemon=True).start()
with open(sys.argv[2] + ".new", "w") as port:
    port.write(str(server.server_port))
os.rename(sys.argv[2] + ".new", sys.argv[2])
server.serve_forever()
