// A stand-in Pi for measuring the app with the stand-in page (scripts/measure.sh; owner, 2026-11-28: the app's memory
// is measured with a blank page, p4's page apart; since ERNDL-1474 the host bridge's shared stand-in). It answers the
// command channel at `<dir>/server.sock` as p4 does (`status`: running on its page server's port; the command
// `owner-link`: a link with a fresh token, which makes the one before used up), takes the owner link's post as p4 does
// (a sign-in token for the current link's token only, 403 otherwise), answers `/_p4/signed-in` as p4 does (200 for a
// sign-in it issued, as `Bearer`; 401 without one: the app checks and keeps its sign-in in that document), and serves
// the host bridge's shared stand-in page at its root (`apps/p4/plugins/host-bridge/test/fixture/stand-in.html` and its
// script: p4's real page bridge in a small page), to anyone, as p4 serves its page. The data directory must not exist
// yet. Runs until stopped.
//
//   node stand-in-pi.mjs <new data directory>
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createSocketServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const [dir] = process.argv.slice(2);
if (dir === undefined) {
	console.error("usage: node stand-in-pi.mjs <new data directory>");
	process.exit(2);
}
// Never another Pi's directory: its command channel would be taken over.
if (existsSync(dir)) {
	console.error(`stand-in-pi: ${dir} exists; give a new directory`);
	process.exit(1);
}
mkdirSync(dir, { recursive: true, mode: 0o700 });
const socket = join(dir, "server.sock");
const startedAt = Date.now();
/** The token of the link handed out last, until it is redeemed. */
let token;
/** The sign-ins issued, by token. */
const signIns = new Set();

/**
 * The bridge's shared stand-in page (ERNDL-1474, section 8): p4's real page bridge in a small page, read once. The
 * page is served at the root, its script beside it.
 */
const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), "../../p4/plugins/host-bridge/test/fixture");
const FILES = {
	"/": { body: readFileSync(join(FIXTURE, "stand-in.html")), type: "text/html; charset=utf-8" },
	"/stand-in.js": { body: readFileSync(join(FIXTURE, "stand-in.js")), type: "text/javascript; charset=utf-8" },
};

const http = createServer((request, response) => {
	const path = new URL(request.url ?? "/", "http://stand-in").pathname;
	if (request.method === "POST" && path === "/_p4/sign-in/owner/") {
		let body = "";
		request.on("data", (chunk) => {
			body += chunk;
		});
		request.on("end", () => {
			let posted;
			try {
				posted = JSON.parse(body).token;
			} catch {
				posted = undefined;
			}
			if (posted === undefined || posted !== token) {
				response.writeHead(403).end();
				return;
			}
			token = undefined;
			const signIn = randomUUID();
			signIns.add(signIn);
			response.writeHead(200, { "content-type": "application/json" });
			response.end(JSON.stringify({ token: signIn, open: "/" }));
		});
		return;
	}
	if (path === "/_p4/signed-in") {
		const bearer = /^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1];
		if (bearer !== undefined && signIns.has(bearer)) {
			response.writeHead(200, { "content-type": "application/json" }).end("null");
			return;
		}
		response.writeHead(401, { "content-type": "text/plain; charset=utf-8" }).end("Unauthorized");
		return;
	}
	const file = FILES[path];
	if (file !== undefined) {
		response.writeHead(200, { "content-type": file.type }).end(file.body);
		return;
	}
	response.writeHead(404).end();
});

http.listen(0, "127.0.0.1", () => {
	const { port } = http.address();
	createSocketServer((connection) => {
		let received = "";
		connection.on("data", (chunk) => {
			received += chunk;
			const end = received.indexOf("\n");
			if (end < 0) return;
			let question;
			try {
				question = JSON.parse(received.slice(0, end));
			} catch {
				question = {};
			}
			let answer;
			if (question.kind === "status") {
				answer = { kind: "running", pid: process.pid, workers: [], port, version: "0.0.0", startedAt };
			} else if (question.kind === "command" && question.name === "owner-link") {
				token = randomUUID();
				answer = { kind: "answer", value: `http://127.0.0.1:${port}/_p4/sign-in/owner/#${token}` };
			} else {
				answer = { kind: "failed", error: "not a question the stand-in answers" };
			}
			connection.end(`${JSON.stringify(answer)}\n`);
		});
	}).listen(socket, () => {
		chmodSync(socket, 0o700);
		console.log(`stand-in Pi on ${dir}, port ${port}`);
	});
});
