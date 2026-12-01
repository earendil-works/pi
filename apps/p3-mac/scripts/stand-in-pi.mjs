// A stand-in Pi for measuring the app with a blank page (scripts/measure.sh; owner, 2026-11-28: the app's memory is
// measured with a blank page, p3's page apart). It answers the command channel at `<dir>/server.sock` as p3 does
// (`status`: running on its page server's port; the command `owner-link`: a link with a fresh token, which makes the
// one before used up), takes the owner link's post with a sign-in cookie for the current token only (403 otherwise),
// and serves, to a request with that cookie, a blank page whose script speaks the host bridge's page side: `hello` in
// version 1, then `ready` at its start and for each `show`, with the number of the values applied last, once the first
// contentful paint was reported and the frame with those values is on screen: a copy of the rule of
// `apps/p3/plugins/host-bridge/page-bridge.ts`, to keep in step with it. The data directory must not exist yet. Runs
// until stopped.
//
//   node stand-in-pi.mjs <new data directory>
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createSocketServer } from "node:net";
import { join } from "node:path";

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
/** The cookies of the sign-ins made. */
const signedIn = new Set();

/** The blank page, with the bridge's page side in one script. */
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Pi</title></head>
<body style="margin:0;background:#f8f8f8"><div id="root"><p style="font:13px -apple-system;padding:60px 20px">Blank page.</p></div>
<script>
const send = (message) => window.webkit?.messageHandlers?.piHost?.postMessage(message);
// The bridge's rule, a copy of page-bridge.ts's (keep it in step): ready at the start and for each show, with the
// number of the values applied last, once the first frame with content and the frame with those values are on screen.
// afterFrames is page-bridge.ts's: a frame begun, then a task after it (after that frame's paint), count times.
let sequence = window.piHost?.sequence ?? 0;
let owed = true;
let shown = false;
let settled = false;
let cancelSettle = () => {};
const afterFrames = (count, done) => {
	let frame = 0;
	let timer;
	const step = (left) => {
		frame = requestAnimationFrame(() => {
			timer = setTimeout(() => (left > 1 ? step(left - 1) : done()), 0);
		});
	};
	step(count);
	return () => {
		cancelAnimationFrame(frame);
		clearTimeout(timer);
	};
};
const answer = () => {
	if (!shown || !settled) return;
	owed = false;
	send({ kind: "ready", version: 1, sequence });
};
const settle = () => {
	settled = false;
	cancelSettle();
	cancelSettle = afterFrames(2, () => {
		settled = true;
		answer();
	});
};
send({ kind: "hello", version: 1 });
settle();
addEventListener("pi-host", (event) => {
	if (event.detail.kind === "show") owed = true;
	if (event.detail.sequence > sequence) sequence = event.detail.sequence;
	else if (event.detail.kind !== "show") return;
	if (owed) settle();
});
new PerformanceObserver((list, observer) => {
	if (list.getEntriesByName("first-contentful-paint").length === 0) return;
	observer.disconnect();
	afterFrames(1, () => {
		shown = true;
		answer();
	});
}).observe({ type: "paint", buffered: true });
</script></body></html>`;

/** The stand-in's sign-in cookie a request came with, if it is one it gave. */
function cookieOf(request) {
	const found = (request.headers.cookie ?? "").split(";").map((pair) => pair.trim().split("="));
	const value = found.find(([name]) => name === "p3-stand-in")?.[1];
	return value !== undefined && signedIn.has(value) ? value : undefined;
}

const http = createServer((request, response) => {
	const path = new URL(request.url ?? "/", "http://stand-in").pathname;
	if (request.method === "POST" && path === "/_p3/owner") {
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
			const cookie = randomUUID();
			signedIn.add(cookie);
			response.writeHead(200, { "content-type": "application/json", "set-cookie": `p3-stand-in=${cookie}; Path=/; HttpOnly` });
			response.end('"signed in"');
		});
		return;
	}
	if (path === "/" && cookieOf(request) !== undefined) {
		response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(PAGE);
		return;
	}
	response.writeHead(path === "/" ? 403 : 404).end();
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
				answer = { kind: "answer", value: `http://127.0.0.1:${port}/_p3/owner#${token}` };
			} else {
				answer = { kind: "failed", message: "not a question the stand-in answers" };
			}
			connection.end(`${JSON.stringify(answer)}\n`);
		});
	}).listen(socket, () => {
		chmodSync(socket, 0o700);
		console.log(`stand-in Pi on ${dir}, port ${port}`);
	});
});
