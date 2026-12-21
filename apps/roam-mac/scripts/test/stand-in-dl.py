#!/usr/bin/python3 -I
# A stand-in of dl.earendil.com and of GitHub's OIDC token endpoint on the loopback, for the publishing scripts' tests
# (scripts/test/appcast.sh, publish-app.sh, publish-cli.sh, contents.sh and channel.sh; ERNDL-1384). It serves the
# folder <root> and writes its port to <port file> once it listens; it ends when the shell that started it does.
#
#   GET /token?…&audience=<origin>   {"value": "token-<n>"}, a new token each time
#   GET <path>                       <root>/<path>.serve if there is one, else <root>/<path>; for no file 404 with
#                                    <root>/<path>.404 if there is one, else {"error": "Not found"}
#   PUT <path>?sha=<commit>          stores the body at <root>/<path>; 400 when the body is not its x-content-sha256; a
#                                    feed (.xml, .json) answers {"sha", "version"} from <root>/winner (else the PUT's
#                                    commit) and <root>/version, a file 201
#   POST <path>?uploads&size=&sha=   starts an upload of the file in parts of <root>/part-size bytes (else 64 MiB):
#                                    201 {"uploadId", "partSize", "parts", "existing": false}, an uploadId a URL must
#                                    encode; 200 {"existing": true} when <root>/listed names the file (a line each)
#                                    and <root>/<path> has this x-content-sha256
#   PUT <path>?uploadId=&partNumber= a part: {"partNumber", "etag"}, the etag its md5
#   POST <path>?uploadId=            {"parts": [{"partNumber", "etag"}]}: stores the parts listed, in order, at
#                                    <root>/<path>, 201; 404 for an unknown upload, 400 for an unknown etag or another
#                                    x-content-sha256 than the upload's, 409 unless they make up its size and sha256
#
# A request answers a status that <root>/failures.json names for it still to answer instead (then once): by the file's
# name for a PUT of the file, and `<file>?uploads`, `<file>?partNumber=<n>`, `<file>?uploadId` for those of its upload
# in parts.
# Every request is logged to <root>/log, one line each: `token <audience>`, `<method> <path> <authorization>`, the path
# of an upload in parts' requests followed by `?uploads`, `?partNumber=<n>` or `?uploadId`.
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
            return self.answer(404, read(name + ".404", {"error": "Not found"}))
        self.answer(200, body)

    # The request's URL, query and body, logged as `<method> <path><kind> <authorization>`; a status failures.json
    # names for `<file><kind>` still to answer, else None.
    def start(self, method, kind):
        url = urllib.parse.urlparse(self.path)
        query = urllib.parse.parse_qs(url.query, keep_blank_values=True)
        body = self.rfile.read(int(self.headers.get("content-length") or 0))
        self.log("%s %s%s %s" % (method, url.path, kind(query), self.headers["authorization"]))
        failures = json.loads(read("failures.json", b"{}"))
        key = os.path.basename(url.path) + kind(query)
        if not failures.get(key):
            return url, query, body, None
        status = failures[key].pop(0)
        open(os.path.join(ROOT, "failures.json"), "w").write(json.dumps(failures))
        return url, query, body, status

    def do_POST(self):
        kind = lambda query: "?uploads" if "uploads" in query else "?uploadId"
        url, query, body, failure = self.start("POST", kind)
        if failure:
            return self.answer(failure, b"unavailable")
        name = url.path.lstrip("/")
        sha256 = self.headers["x-content-sha256"]
        if "uploads" in query:
            listed = (read("listed") or b"").decode().split()
            stored = read(name)
            if os.path.basename(name) in listed and stored and hashlib.sha256(stored).hexdigest() == sha256:
                return self.answer(200, {"existing": True})
            size = int(query["size"][0])
            part_size = int(read("part-size", b"67108864"))
            upload_id = "up+%d/=" % len(os.listdir(uploads()))
            os.makedirs(upload_folder(upload_id))
            declared = {"name": name, "size": size, "sha256": sha256}
            open(os.path.join(upload_folder(upload_id), "declared.json"), "w").write(json.dumps(declared))
            parts = -(-size // part_size)
            return self.answer(201, {"uploadId": upload_id, "partSize": part_size, "parts": parts, "existing": False})
        folder = upload_folder(query["uploadId"][0])
        if not os.path.isdir(folder):
            return self.answer(404, {"error": "no such upload"})
        declared = json.loads(open(os.path.join(folder, "declared.json")).read())
        if sha256 != declared["sha256"]:
            return self.answer(400, {"error": "another sha256"})
        joined = b""
        for part in json.loads(body)["parts"]:
            path = os.path.join(folder, str(part["partNumber"]))
            data = open(path, "rb").read() if os.path.exists(path) else b""
            if hashlib.md5(data).hexdigest() != part["etag"]:
                return self.answer(400, {"error": "no part %d with etag %s" % (part["partNumber"], part["etag"])})
            joined += data
        if len(joined) != declared["size"] or hashlib.sha256(joined).hexdigest() != sha256:
            return self.answer(409, {"error": "the parts do not make up the file"})
        os.makedirs(os.path.dirname(os.path.join(ROOT, name)), exist_ok=True)
        open(os.path.join(ROOT, name), "wb").write(joined)
        self.answer(201, {"file": os.path.basename(name), "existing": False})

    def do_PUT(self):
        kind = lambda query: "?partNumber=" + query["partNumber"][0] if "uploadId" in query else ""
        url, query, body, failure = self.start("PUT", kind)
        if failure:
            return self.answer(failure, b"unavailable")
        name = url.path.lstrip("/")
        file = os.path.basename(name)
        if "uploadId" in query:
            folder = upload_folder(query["uploadId"][0])
            if not os.path.isdir(folder):
                return self.answer(404, {"error": "no such upload"})
            number = int(query["partNumber"][0])
            open(os.path.join(folder, str(number)), "wb").write(body)
            return self.answer(200, {"partNumber": number, "etag": hashlib.md5(body).hexdigest()})
        if hashlib.sha256(body).hexdigest() != self.headers["x-content-sha256"]:
            return self.answer(400, {"error": "sha256"})
        os.makedirs(os.path.dirname(os.path.join(ROOT, name)), exist_ok=True)
        open(os.path.join(ROOT, name), "wb").write(body)
        if not name.endswith((".xml", ".json")):
            return self.answer(201, {"file": file})
        sha = (read("winner") or urllib.parse.parse_qs(url.query)["sha"][0].encode()).decode().strip()
        self.answer(200, {"sha": sha, "version": read("version", b"").decode().strip()})


# Where uploads in parts are kept, apart from the files served.
def uploads():
    path = os.path.join(ROOT, ".uploads")
    os.makedirs(path, exist_ok=True)
    return path


def upload_folder(upload_id):
    return os.path.join(uploads(), urllib.parse.quote(upload_id, safe=""))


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
