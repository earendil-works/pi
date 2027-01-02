// The app itself with the bench's chat in it, for a film beside the bench: the same entries in the same order, the same answer going on at the same pace.
//   node accept/open-app.mjs <built checkout> [port 4960] ["chat=1000&answer=64000&mid=0.5"]
// Open http://127.0.0.1:<port>/go : a new session with the chat as asked, signed in; /go?<query> : another chat, by the bench's own words (chat, answer, mid, rate, mix, seed).
// Loopback only, as every server here: a Mac reaches it through an ssh tunnel to the same port.

import http from "node:http";
import net from "node:net";
import { appTarget } from "./targets.mjs";

const [checkout, port = "4960", usual = "chat=1000&answer=64000&mid=0.5"] = process.argv.slice(2);
const target = appTarget(checkout);
await target.start();
const { address, storage, token } = target.ready;
const behind = new URL(address);

/** A chat as the bench's address names it. */
function asked(query) {
	const words = new URLSearchParams(query);
	const number = (name, or) => (words.has(name) ? Number(words.get(name)) : or);
	return {
		seed: number("seed", 1),
		chat: number("chat", 1000),
		mix: words.get("mix") ?? "mixed",
		answer: words.get("answer") === "endless" ? 1_000_000 : number("answer", 8000),
		rate: number("rate", 150),
		mid: words.get("mid") === "off" ? undefined : number("mid", 0.3),
		stream: words.get("stream") !== "off",
	};
}

const proxy = http.createServer(async (request, response) => {
	const url = new URL(request.url, "http://x");
	if (url.pathname === "/go") {
		try {
			const { path } = await target.chat(asked(url.search === "" ? usual : url.search));
			response.writeHead(302, { location: path, "cache-control": "no-store" }).end();
		} catch (error) {
			response.writeHead(500).end(String(error));
		}
		return;
	}
	const headers = { ...request.headers, host: behind.host, "accept-encoding": "identity" };
	if (headers.origin !== undefined) headers.origin = behind.origin;
	const up = http.request({ host: behind.hostname, port: behind.port, method: request.method, path: request.url, headers }, (answer) => {
		const out = { ...answer.headers };
		if (!String(out["content-type"] ?? "").includes("text/html")) {
			response.writeHead(answer.statusCode, out);
			answer.pipe(response);
			return;
		}
		const parts = [];
		answer.on("data", (part) => parts.push(part));
		answer.on("end", () => {
			for (const name of ["content-security-policy", "content-length", "etag"]) delete out[name];
			out["cache-control"] = "no-store";
			const signIn = `<script>localStorage.setItem(${JSON.stringify(storage)}, ${JSON.stringify(token)})</script>`;
			response.writeHead(answer.statusCode, out).end(Buffer.concat(parts).toString().replace(/<head[^>]*>/, (head) => head + signIn));
		});
	});
	up.on("error", (error) => response.writeHead(502).end(String(error)));
	request.pipe(up);
});
proxy.on("upgrade", (request, socket, head) => {
	const up = net.connect(Number(behind.port), behind.hostname, () => {
		const lines = [`${request.method} ${request.url} HTTP/1.1`];
		for (let n = 0; n < request.rawHeaders.length; n += 2) {
			const name = request.rawHeaders[n];
			const value = { host: behind.host, origin: behind.origin }[name.toLowerCase()] ?? request.rawHeaders[n + 1];
			lines.push(`${name}: ${value}`);
		}
		up.write(`${lines.join("\r\n")}\r\n\r\n`);
		if (head.length > 0) up.write(head);
		socket.pipe(up).pipe(socket);
	});
	up.on("error", () => socket.destroy());
	socket.on("error", () => up.destroy());
});
proxy.listen(Number(port), "127.0.0.1", () => console.log(`${target.name}, with the bench's chat: http://127.0.0.1:${port}/go`));
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => void target.stop().finally(() => process.exit(0)));
