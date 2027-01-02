// Serves `out/` over plain http, nothing kept by the browser, and writes what the pages report into `reports/`.
// `PORT=4950 node serve.mjs`. On this machine alone (`HOST` for more): a tunnel or Pi's port forward brings it elsewhere.

import { appendFile, mkdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";

const OUT = resolve(process.env.OUT ?? join(import.meta.dirname, "out"));
const REPORTS = resolve(process.env.REPORTS ?? join(import.meta.dirname, "reports"));
const PORT = Number(process.env.PORT ?? 4950);
const MIME = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript",
	".css": "text/css",
	".map": "application/json",
	".woff2": "font/woff2",
	".woff": "font/woff",
	".ttf": "font/ttf",
	".png": "image/png",
	".svg": "image/svg+xml",
};
const LONGEST = 20_000_000;

await mkdir(REPORTS, { recursive: true });
createServer(async (request, response) => {
	const path = decodeURIComponent(new URL(request.url, "http://bench").pathname);
	if (request.method === "POST" && path === "/report") {
		const parts = [];
		let size = 0;
		for await (const part of request) {
			size += part.length;
			if (size > LONGEST) return void response.writeHead(413).end();
			parts.push(part);
		}
		try {
			const { run, lines } = JSON.parse(Buffer.concat(parts).toString());
			const name = String(run).replace(/[^\w.-]+/g, "_").slice(0, 100);
			await appendFile(join(REPORTS, `${name}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
			response.writeHead(204).end();
		} catch {
			response.writeHead(400).end();
		}
		return;
	}
	const file = join(OUT, normalize(path === "/" ? "/index.html" : path));
	try {
		const body = await readFile(file.startsWith(OUT) ? file : OUT);
		response.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" });
		response.end(body);
	} catch {
		response.writeHead(404).end("not here");
	}
}).listen(PORT, process.env.HOST ?? "127.0.0.1", () => console.log(`bench on http://127.0.0.1:${PORT}/`));
