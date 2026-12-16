import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { type AddressInfo, createServer as createTcpServer, type Socket, type Server as TcpServer } from "node:net";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { afterAll, describe, expect, it } from "vitest";
import { Connection, isConnectionLost, RemoteError, type RemoteInfo } from "../src/connection.ts";
import { type ConnectionFetch, connectionFetch, type MachineHttp, openHttp } from "../src/http.ts";
import { daemon } from "./daemon.ts";

const connections: Connection[] = [];
const programs: MachineHttp[] = [];
const servers: Server[] = [];
const tcpServers: { server: TcpServer; sockets: Set<Socket> }[] = [];
const fetches: ConnectionFetch[] = [];
afterAll(async () => {
	for (const program of programs) program.close();
	for (const fetcher of fetches) fetcher.close();
	for (const { server, sockets } of tcpServers) {
		for (const socket of sockets) socket.destroy();
		server.close();
	}
	for (const server of servers) {
		server.closeAllConnections();
		server.close();
	}
	await Promise.all(connections.map((connection) => connection.close()));
});

async function open(): Promise<{ connection: Connection; http: MachineHttp }> {
	const connection = new Connection({ command: [daemon] });
	connections.push(connection);
	const http = await openHttp(connection);
	programs.push(http);
	return { connection, http };
}

/** A local server; resolves with its base URL. */
async function serve(handler: (request: IncomingMessage, response: ServerResponse) => void): Promise<string> {
	const server = createServer(handler);
	servers.push(server);
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** A raw TCP server that answers each request head with `answer(socket)`; resolves with its base URL. */
async function serveRaw(answer: (socket: Socket) => void): Promise<string> {
	const sockets = new Set<Socket>();
	const server = createTcpServer((socket) => {
		sockets.add(socket);
		socket.on("close", () => sockets.delete(socket));
		let head = "";
		socket.on("data", (chunk: Buffer) => {
			const first = !head.includes("\r\n\r\n");
			head += chunk.toString("latin1");
			if (first && head.includes("\r\n\r\n")) answer(socket);
		});
	});
	tcpServers.push({ server, sockets });
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** The pid of the `pi-env http` program the daemon behind `connection` runs; `ps`, so not on Windows. */
async function programPid(connection: Connection): Promise<number | undefined> {
	const { pid } = await connection.info();
	const program = execFileSync("ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8" })
		.split("\n")
		.map((line) => line.trim().split(/\s+/))
		.find(([, ppid, ...command]) => Number(ppid) === pid && command.join(" ").includes(" http --token "));
	return program === undefined ? undefined : Number(program[0]);
}

/** Resolves once `predicate` holds, polling; fails after `ms`. */
async function until(predicate: () => boolean, ms = 5000): Promise<void> {
	const deadline = Date.now() + ms;
	while (!predicate()) {
		if (Date.now() > deadline) throw new Error("timed out waiting");
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
}

/** Resolves with `promise`'s rejection; fails if it resolves or takes longer than `ms`. */
async function rejection(promise: Promise<unknown>, ms = 5000): Promise<unknown> {
	const timeout = new Promise<never>((_resolve, reject) =>
		setTimeout(() => reject(new Error("still pending")), ms).unref(),
	);
	return Promise.race([promise.then(() => Promise.reject(new Error("resolved"))), timeout]).catch((error: unknown) => {
		if (error instanceof Error && (error.message === "resolved" || error.message === "still pending")) throw error;
		return error;
	});
}

describe("openHttp", () => {
	it("starts the binary hello names as exe", async () => {
		const connection = new Connection({ command: [daemon] });
		connections.push(connection);
		const info = await connection.info();
		expect(realpathSync(info.exe!)).toBe(realpathSync(daemon));
	});

	it("sends requests from the machine and streams the response", async () => {
		let release = () => {};
		const base = await serve((request, response) => {
			if (request.url === "/echo") {
				const chunks: Buffer[] = [];
				request.on("data", (chunk: Buffer) => chunks.push(chunk));
				request.on("end", () => {
					response.setHeader("set-cookie", ["a=1", "b=2"]);
					response.end(
						JSON.stringify({
							method: request.method,
							type: request.headers["content-type"],
							length: request.headers["content-length"],
							body: Buffer.concat(chunks).toString("utf8"),
						}),
					);
				});
				return;
			}
			response.writeHead(200, { "content-type": "text/event-stream" });
			response.write("data: first\n\n");
			release = () => response.end("data: second\n\n");
		});
		const { http } = await open();
		const echo = await http.fetch(`${base}/echo`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: '{"jsonrpc":"2.0"}',
		});
		expect(echo.status).toBe(200);
		expect(echo.url).toBe(`${base}/echo`);
		expect(echo.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
		expect(await echo.json()).toEqual({
			method: "POST",
			type: "application/json",
			length: "17",
			body: '{"jsonrpc":"2.0"}',
		});

		const events = await http.fetch(`${base}/events`, { headers: { accept: "text/event-stream" } });
		expect(events.headers.get("content-type")).toBe("text/event-stream");
		const reader = events.body!.pipeThrough(new TextDecoderStream()).getReader();
		let text = "";
		// The first event arrives while the server holds the response open.
		while (!text.includes("first")) text += (await reader.read()).value ?? "";
		release();
		for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) text += chunk.value;
		expect(text).toBe("data: first\n\ndata: second\n\n");
	}, 20_000);

	it("follows redirects as init.redirect says", async () => {
		const base = await serve((request, response) => {
			if (request.url === "/moved") {
				response.writeHead(302, { location: "/target" });
				response.end();
			} else {
				response.end(`${request.method} ${request.url}`);
			}
		});
		const { http } = await open();
		const followed = await http.fetch(`${base}/moved`, { method: "POST", body: "x" });
		expect(await followed.text()).toBe("GET /target");
		expect(followed.redirected).toBe(true);
		expect(followed.url).toBe(`${base}/target`);
		const manual = await http.fetch(`${base}/moved`, { redirect: "manual" });
		expect(manual.status).toBe(302);
		expect(manual.headers.get("location")).toBe("/target");
		expect(await rejection(http.fetch(`${base}/moved`, { redirect: "error" }))).toBeInstanceOf(TypeError);
	}, 20_000);

	it("aborts before and during the response with the signal's reason", async () => {
		let requests = 0;
		const base = await serve((request, response) => {
			requests++;
			if (request.url === "/streaming") response.write("partial");
		});
		const { http } = await open();
		const before = new AbortController();
		const pending = http.fetch(`${base}/silent`, { signal: before.signal });
		await until(() => requests === 1);
		before.abort();
		expect(await rejection(pending)).toMatchObject({ name: "AbortError" });

		const during = new AbortController();
		const response = await http.fetch(`${base}/streaming`, { signal: during.signal });
		const reader = response.body!.getReader();
		expect(new TextDecoder().decode((await reader.read()).value)).toBe("partial");
		during.abort();
		expect(await rejection(reader.read())).toMatchObject({ name: "AbortError" });
		// The program serves on.
		const fine = await serve((_request, response) => response.end("ok"));
		expect(await (await http.fetch(fine)).text()).toBe("ok");
	}, 20_000);

	it("reports the machine's errors with Node's codes", async () => {
		const { http } = await open();
		const refused = await serve(() => {});
		servers.at(-1)!.close();
		const error = await rejection(http.fetch(refused));
		expect(error).toBeInstanceOf(RemoteError);
		expect((error as RemoteError).code).toBe("ECONNREFUSED");
	}, 20_000);

	it.skipIf(process.platform === "win32")(
		"fails requests as lost once the program died, and opens again",
		async () => {
			const base = await serve((request, response) => {
				if (request.url !== "/silent") response.end("ok");
			});
			const { connection, http } = await open();
			const pending = http.fetch(`${base}/silent`);
			const program = await programPid(connection);
			expect(program).toBeDefined();
			process.kill(program!, "SIGKILL");
			expect(isConnectionLost(await rejection(pending))).toBe(true);
			await http.ended;
			expect(isConnectionLost(await rejection(http.fetch(base)))).toBe(true);
			const again = await openHttp(connection);
			programs.push(again);
			expect(await (await again.fetch(base)).text()).toBe("ok");
		},
		20_000,
	);

	it("ends a response framed by the connection's end with the abort, not as complete", async () => {
		const base = await serveRaw((socket) => socket.write("HTTP/1.1 200 OK\r\n\r\nabc"));
		const { http } = await open();
		const abort = new AbortController();
		const response = await http.fetch(base, { signal: abort.signal });
		const reader = response.body!.getReader();
		expect(new TextDecoder().decode((await reader.read()).value)).toBe("abc");
		abort.abort();
		expect(await rejection(reader.read(), 2000)).toMatchObject({ name: "AbortError" });
	}, 20_000);

	it("rejects with the signal's reason while the request body is still being read", async () => {
		const base = await serve((_request, response) => response.end("never"));
		const { http } = await open();
		const abort = new AbortController();
		const body = new ReadableStream<Uint8Array>({ start: (controller) => controller.enqueue(new Uint8Array(3)) });
		const pending = http.fetch(base, { method: "POST", body, signal: abort.signal, duplex: "half" } as RequestInit);
		setTimeout(() => abort.abort(), 100);
		expect(await rejection(pending, 2000)).toMatchObject({ name: "AbortError" });
	}, 20_000);

	it("reads an unread response no further than its window", async () => {
		const SIZE = 48 * 1024 * 1024;
		let written = 0;
		const base = await serveRaw((socket) => {
			socket.write(`HTTP/1.1 200 OK\r\nContent-Length: ${SIZE}\r\n\r\n`);
			const chunk = Buffer.alloc(64 * 1024, 120);
			const more = () => {
				while (written < SIZE) {
					written += chunk.length;
					if (!socket.write(chunk)) return socket.once("drain", more);
				}
			};
			more();
		});
		const { http } = await open();
		const response = await http.fetch(base);
		await new Promise((resolve) => setTimeout(resolve, 1000));
		// The daemon's window, its socket buffers and the server's: far from all of it.
		expect(written).toBeLessThan(SIZE / 3);
		let read = 0;
		for await (const chunk of response.body!) read += chunk.length;
		expect(read).toBe(SIZE);
	}, 60_000);

	it("cancels a response dropped unread once it is collected", async () => {
		setFlagsFromString("--expose-gc");
		const gc = runInNewContext("gc") as () => void;
		let closed = false;
		const base = await serveRaw((socket) => {
			socket.on("close", () => {
				closed = true;
			});
			socket.write("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n");
		});
		const { http } = await open();
		let dropped: WeakRef<Response> | undefined;
		// Not kept: only the request's own machinery refers to the response's body.
		await (async () => {
			const response = await http.fetch(base);
			expect(response.status).toBe(200);
			dropped = new WeakRef(response);
		})();
		// Nothing of the running request keeps the response (V8 before Node 26 kept it through a settled promise's
		// resolvers), then collecting it cancels the request, which closes the socket.
		await until(() => {
			gc();
			return dropped!.deref() === undefined;
		}, 10_000);
		await until(() => closed, 10_000);
		// Its place is free: the program serves on.
		const fine = await serve((_request, response) => response.end("ok"));
		expect(await (await http.fetch(fine)).text()).toBe("ok");
	}, 20_000);

	it("refuses a daemon that does not name its binary", async () => {
		const info = { features: ["process"] } as RemoteInfo;
		// Only `info` is reached before the refusal.
		const old = { info: async () => info } as unknown as Connection;
		expect(await rejection(openHttp(old))).toMatchObject({ code: "not_supported" });
	});
});

describe("connectionFetch", () => {
	it.skipIf(process.platform === "win32")(
		"opens the program at the first request and again after it died, never resending",
		async () => {
			let silent = 0;
			const base = await serve((request, response) => {
				if (request.url === "/silent") silent++;
				else response.end("ok");
			});
			const connection = new Connection({ command: [daemon] });
			connections.push(connection);
			const fetcher = connectionFetch(connection);
			fetches.push(fetcher);
			expect(await programPid(connection)).toBeUndefined();
			expect(await (await fetcher.fetch(base)).text()).toBe("ok");
			const first = await programPid(connection);
			expect(first).toBeDefined();
			const pending = fetcher.fetch(`${base}/silent`);
			await until(() => silent === 1);
			process.kill(first!, "SIGKILL");
			expect(isConnectionLost(await rejection(pending))).toBe(true);
			expect(await (await fetcher.fetch(base)).text()).toBe("ok");
			const second = await programPid(connection);
			expect(second).toBeDefined();
			expect(second).not.toBe(first);
			expect(silent).toBe(1);
			fetcher.close();
			await until(() => {
				try {
					process.kill(second!, 0);
					return false;
				} catch {
					return true;
				}
			});
			expect(await rejection(fetcher.fetch(base))).toMatchObject({ code: "unknown" });
		},
		30_000,
	);
});
