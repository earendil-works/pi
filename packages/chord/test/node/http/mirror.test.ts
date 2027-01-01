// Tests of the mirror (`HttpOptions.mirror`, decision "HTTP: a second address for some paths"): a covered path under its
// prefix read as the path after it, once, by everything behind it (routes, wraps, authenticators, relays, sockets); a
// path it does not cover, however it is spelled, reaching no route there, nor an upgrade the links endpoint; a request's
// body, method and headers kept; a redirect to a covered path answered under the prefix, every other unchanged; the same
// for a mounted `fetch`; nothing of it without the option.

import { describe, expect, it } from "vitest";
import type { HttpContribution, Mirror } from "../../../src/node/http/index.ts";
import { context, contributing, nextMessage, send, served, socketTo } from "./support.ts";

/** The mirror of these tests: the root and four first segments; `/_own`, `/who` in capitals and all else are not. */
const MIRROR: Mirror = { prefix: "/pwa", covers: ["", "who", "n", "echo", "to"] };

/** What each part behind the mirror was asked for. */
const seen: string[] = [];

/** Routes telling what they read, and redirects to `to`. */
const pages = contributing({
	routes: {
		"GET /who": {
			public: true,
			handler: async (request) => ({ kind: "json", value: request.path + request.query.size }),
		},
		"GET /n/:name": { public: true, handler: async (request) => ({ kind: "json", value: request.params }) },
		"GET /": { public: true, handler: async () => ({ kind: "json", value: "root" }) },
		"POST /echo": {
			public: true,
			handler: async (request) => {
				const url = `${request.path} ${request.headers.get("content-type")}`;
				return { kind: "json", value: [url, await request.json()] };
			},
		},
		"GET /_own/:name": { public: true, handler: async () => ({ kind: "json", value: "own" }) },
		"POST /_own/:name": { public: true, handler: async () => ({ kind: "json", value: "own" }) },
		"GET /to": {
			public: true,
			handler: async (request) => ({ kind: "redirect", to: request.query.get("to")! }),
		},
	},
	wraps: [
		{
			name: "seen",
			phase: "observe",
			scope: "all",
			wrap: async (request, next) => {
				seen.push(`wrap ${request.path}`);
				return next(request);
			},
		},
	],
	sockets: {
		"/echo/:room": {
			public: true,
			handler: (socket, request) => socket.send(`${request.path} ${request.params.room}`),
		},
	},
} satisfies HttpContribution);

/** A server with that mirror. */
const mirrored = (more: HttpContribution = {}) =>
	served(
		{ "@app/pages": pages, "@app/more": contributing(more) },
		{
			config: { listen: { host: "127.0.0.1", port: 0 }, mirror: MIRROR },
			authenticate: (request) => {
				seen.push(`authenticate ${request.path}`);
				return undefined;
			},
		},
	);

describe("a path under the mirror", () => {
	it("is the path after it for the route, the wraps and the authenticators", async () => {
		const server = await mirrored();
		seen.length = 0;
		expect((await send(server.port, "GET", "/pwa/who?a=1")).body.toString()).toBe('"/who1"');
		expect(seen).toEqual(["authenticate /who", "wrap /who"]);
		expect((await send(server.port, "GET", "/pwa/")).body.toString()).toBe('"root"');
		expect((await send(server.port, "GET", "/pwa")).body.toString()).toBe('"root"');
		expect((await send(server.port, "GET", "/pwa?a=1")).body.toString()).toBe('"root"');
		await server.close();
	});

	it("is taken off once, and only as a whole segment", async () => {
		const server = await mirrored();
		for (const path of ["/pwa/pwa/who", "/pwax/who", "/PWA/who", "/%70wa/who"])
			expect((await send(server.port, "GET", path)).status, path).toBe(404);
		await server.close();
	});

	it("answers what its routes refuse as without the prefix", async () => {
		const server = await mirrored();
		for (const path of ["/n/..%2Fwho", "/n/a%5Cb", "/n/%00", "/n/%zz", "/n/"]) {
			const plain = await send(server.port, "GET", path);
			const under = await send(server.port, "GET", `/pwa${path}`);
			expect([under.status, under.body.toString()], path).toEqual([plain.status, plain.body.toString()]);
		}
		// A dot segment leaving the prefix leaves it before it is looked for.
		expect((await send(server.port, "GET", "/pwa/%2e%2e/who")).body.toString()).toBe('"/who0"');
		expect((await send(server.port, "GET", "/who/../pwa/who")).body.toString()).toBe('"/who0"');
		await server.close();
	});

	it("reaches no route there unless the mirror covers it, however its path is spelled", async () => {
		const server = await mirrored();
		expect((await send(server.port, "GET", "/_own/a")).body.toString()).toBe('"own"');
		for (const [trick, plain, path] of [
			["as it is", 200, "/_own/a"],
			["an encoded character, which the router decodes", 200, "/%5Fown/a"],
			["encoded twice", 404, "/%255Fown/a"],
			["in capitals", 404, "/_OWN/a"],
			["an empty segment before it", 404, "//_own/a"],
			["a dot segment before it", 200, "/./_own/a"],
			["after a covered segment left again", 200, "/n/../_own/a"],
			["the same encoded", 200, "/n/%2e%2E/_own/a"],
			["a covered segment left by an encoded separator", 404, "/n/..%2F_own/a"],
			["a backslash, which the URL parser reads as a slash", 200, "/n\\..\\_own/a"],
			["a covered segment, encoded", 200, "/%77ho"],
			["the links endpoint", 404, "/chord"],
		] as const) {
			expect((await send(server.port, "GET", path)).status, `${trick}, its one address`).toBe(plain);
			for (const method of ["GET", "POST"])
				expect((await send(server.port, method, `/pwa${path}`)).status, `${trick}, under the prefix`).toBe(404);
		}
		await server.close();
	});

	it("refuses the links endpoint's upgrade under the prefix", async () => {
		const server = await served(
			{},
			{ config: { listen: { host: "127.0.0.1", port: 0 }, links: { path: "/chord" }, mirror: MIRROR } },
		);
		const owner = { "x-principal": "owner" };
		(await socketTo(server.port, "/chord", owner)).terminate();
		await expect(socketTo(server.port, "/pwa/chord", owner)).rejects.toThrow("refused 404");
		await server.close();
	});

	it("keeps the method, the headers and the body", async () => {
		const server = await mirrored();
		const body = JSON.stringify({ text: "x".repeat(100_000) });
		const answer = await send(server.port, "POST", "/pwa/echo", { headers: { "content-type": "text/plain" }, body });
		expect(JSON.parse(answer.body.toString())).toEqual(["/echo text/plain", JSON.parse(body)]);
		await server.close();
	});

	it("is the path after it for a plugin's socket and the relay verifying a forwarded request", async () => {
		const urls: string[] = [];
		const verify = (request: Request) => {
			urls.push(new URL(request.url).pathname);
			return { origin: "https://pi.example" };
		};
		const server = await mirrored({ relays: [{ name: "relay", verify }] });
		const socket = await socketTo(server.port, "/pwa/echo/a");
		expect(await nextMessage(socket)).toBe("/echo/a a");
		socket.terminate();
		await send(server.port, "GET", "/pwa/who", { headers: { "x-forwarded-for": "10.0.0.1" } });
		expect(urls).toEqual(["/who"]);
		await server.close();
	});

	it("is a path like any other without the option", async () => {
		const server = await served({ "@app/pages": pages });
		expect((await send(server.port, "GET", "/pwa/who")).status).toBe(404);
		await server.close();
	});
});

describe("a redirect answered to a request under the prefix", () => {
	it("leads under it for a path it covers, unchanged for everything else", async () => {
		const server = await mirrored({ hosts: ["pi.example"] });
		const location = async (from: string, to: string, host = `127.0.0.1:${server.port}`) =>
			(await send(server.port, "GET", `${from}?to=${encodeURIComponent(to)}`, { headers: { host } })).headers
				.location;
		expect(await location("/pwa/to", "/n/a?b=1#c")).toBe("/pwa/n/a?b=1#c");
		expect(await location("/pwa/to", `http://127.0.0.1:${server.port}/n/a`)).toBe("/pwa/n/a");
		expect(await location("/pwa/to", "https://pi.example/n/a", "pi.example")).toBe("/pwa/n/a");
		for (const to of [
			"/pwa/n/a",
			"/pwa",
			"/_own/a",
			"/%6E/a",
			"next",
			"?b=1",
			"//evil.example/n",
			"/\\evil.example/n",
		])
			expect(await location("/pwa/to", to), to).toBe(to);
		for (const to of ["https://evil.example/n", "http://pi.example/n", "mailto:a@b.example"])
			expect(await location("/pwa/to", to, "pi.example"), to).toBe(to);
		expect(await location("/to", "/n/a"), "a request not under it").toBe("/n/a");
		await server.close();
	});
});

describe("a mounted handler", () => {
	it("reads the mirror as the listener does", async () => {
		const server = await served({ "@app/pages": pages }, { config: { listen: undefined, mirror: MIRROR } });
		const connection = { localAddress: "127.0.0.1", localPort: 8788 };
		const ask = (path: string, init: RequestInit = {}) => {
			const headers = { host: "127.0.0.1:8788", ...(init.headers as Record<string, string>) };
			return server.http.fetch(new Request(`http://127.0.0.1:8788${path}`, { ...init, headers }), connection);
		};
		expect(await (await ask("/pwa/who")).json()).toBe("/who0");
		expect((await ask("/pwa/to?to=/who")).headers.get("location")).toBe("/pwa/who");
		const posted = await ask("/pwa/echo", { method: "POST", body: "[1]", headers: { "content-type": "a/b" } });
		expect(await posted.json()).toEqual(["/echo a/b", [1]]);
		await server.host.close(context);
	});
});
