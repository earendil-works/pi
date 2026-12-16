import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Connection, isConnectionLost, RemoteError, type Transport, type TransportEvents } from "../src/connection.ts";
import { daemon } from "./daemon.ts";

const connections: Connection[] = [];
afterAll(() => {
	for (const connection of connections) connection.close();
});

/** A connection whose "daemon" is a Node script; the script receives `serve --token <hex>` as its arguments. */
function connect(script: string | (() => string), onLog?: (text: string) => void): Connection {
	const connection = new Connection({
		command: async () => [process.execPath, "-e", typeof script === "string" ? script : script()],
		...(onLog === undefined ? {} : { onLog }),
	});
	connections.push(connection);
	return connection;
}

/** A script that writes `stderr` and exits with `code` once the write is flushed. */
function failing(stderr: string, code = 1): string {
	return `process.stderr.write(${JSON.stringify(stderr)}, () => process.exit(${code}));`;
}

/** Whether a process with this pid exists (signal 0 only checks, on every platform). */
function isRunning(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

async function startError(connection: Connection): Promise<Error> {
	try {
		await connection.info();
	} catch (error) {
		if (error instanceof Error) return error;
		throw error;
	}
	throw new Error("The start did not fail");
}

/**
 * Speaks the daemon's sync line and framing. `hello` gets `helloReply` (a result, or an error frame). The next request
 * makes it exit while a process it started keeps stdout and stderr open for a few seconds.
 */
function fakeDaemon(helloReply: "result" | "error"): string {
	return `
const { spawn } = require("node:child_process");
const token = process.argv[process.argv.indexOf("--token") + 1];
process.stdout.write("PI-ENV " + token + "\\n");
function frame(type, id, json) {
	const body = Buffer.from(JSON.stringify(json));
	const header = Buffer.alloc(13);
	header.writeUInt32BE(9 + body.length, 0);
	header.writeUInt8(type, 4);
	header.writeUInt32BE(id, 5);
	header.writeUInt32BE(body.length, 9);
	return Buffer.concat([header, body]);
}
let buffered = Buffer.alloc(0);
let requests = 0;
process.stdin.on("data", (chunk) => {
	buffered = Buffer.concat([buffered, chunk]);
	while (buffered.length >= 4 && buffered.length >= 4 + buffered.readUInt32BE(0)) {
		const length = buffered.readUInt32BE(0);
		const type = buffered.readUInt8(4);
		const id = buffered.readUInt32BE(5);
		buffered = buffered.subarray(4 + length);
		if (type !== 1) continue;
		if (++requests === 1) {
			const info = { protocol: 1, version: "test", os: "linux", arch: "x86_64", home: "/", tmpdir: "/tmp",
				separator: "/", cwd: "/", driveCwds: {}, pid: process.pid };
			const refusal = { code: "EINVAL", message: "hello refused", path: "/daemon", extra: 1 };
			process.stdout.write(${JSON.stringify(helloReply)} === "result" ? frame(2, id, info) : frame(3, id, refusal));
			continue;
		}
		spawn(process.execPath, ["-e", "setTimeout(() => {}, 3000)"], { stdio: ["ignore", "inherit", "inherit"] }).unref();
		process.exit(0);
	}
});
`;
}

describe("Connection start failures", () => {
	it("includes the end of stderr when the daemon exits before it is ready", async () => {
		const error = await startError(connect(failing("ssh: Permission denied (publickey).\n", 255)));
		expect(isConnectionLost(error)).toBe(true);
		expect(error.message).toBe(
			"pi-env exited with code 255 before it was ready\nremote stderr:\nssh: Permission denied (publickey).",
		);
	});

	it("keeps the message unchanged when the daemon wrote nothing printable to stderr", async () => {
		expect((await startError(connect("process.exit(3);"))).message).toBe(
			"pi-env exited with code 3 before it was ready",
		);
		expect((await startError(connect(failing(" \n\u0007\u001b[0m\n", 3)))).message).toBe(
			"pi-env exited with code 3 before it was ready",
		);
	});

	it("drops terminal escapes and C0 and C1 control characters, keeping other text", async () => {
		const stderr =
			"\u001b[31mred\u001b[0m\r\nbell\u0007 del\u007f\tc1:\u0085\u009d end\nÜberprüfung fehlgeschlagen ✗\n\n";
		const error = await startError(connect(failing(stderr)));
		expect(error.message).toBe(
			"pi-env exited with code 1 before it was ready\nremote stderr:\nred\nbell del\tc1: end\nÜberprüfung fehlgeschlagen ✗",
		);
	});

	it("keeps only the last 20 lines of stderr", async () => {
		const lines = Array.from({ length: 30 }, (_, index) => `line ${index}`);
		const error = await startError(connect(failing(`${lines.join("\n")}\n`)));
		expect(error.message).toBe(
			`pi-env exited with code 1 before it was ready\nremote stderr:\n${lines.slice(10).join("\n")}`,
		);
	});

	it("keeps only the last 2000 characters of stderr", async () => {
		const error = await startError(connect(failing(`first\n${"x".repeat(5000)}\n`)));
		const tail = error.message.split("\nremote stderr:\n")[1] ?? "";
		expect(tail).toBe("x".repeat(1999));
	});

	it("passes stderr to onLog unchanged", async () => {
		const logged: string[] = [];
		await startError(connect(failing("\u001b[31mred\u001b[0m\n"), (text) => logged.push(text)));
		expect(logged.join("")).toBe("\u001b[31mred\u001b[0m\n");
	});

	// #10716: acknowledge the first stderr read before writing the remaining UTF-8 bytes.
	it.each(["\u00e9", "\u9519", "\u{1f600}"])("decodes %s split across stderr chunks", async (character) => {
		const directory = mkdtempSync(join(tmpdir(), "pi-env-stderr-"));
		const acknowledged = join(directory, "logged");
		const stderr = `prefix ${character} suffix\n`;
		const bytes = Buffer.from(stderr);
		const split = Buffer.byteLength("prefix ") + 1;
		const logged: string[] = [];
		const connection = connect(
			`
const { existsSync } = require("node:fs");
const bytes = Buffer.from(${JSON.stringify([...bytes])});
const timeout = setTimeout(() => process.exit(99), 3000);
process.stderr.write(bytes.subarray(0, ${split}));
const poll = setInterval(() => {
	if (!existsSync(${JSON.stringify(acknowledged)})) return;
	clearInterval(poll);
	clearTimeout(timeout);
	process.stderr.write(bytes.subarray(${split}), () => process.exit(7));
}, 5);
`,
			(text) => {
				logged.push(text);
				if (!existsSync(acknowledged)) writeFileSync(acknowledged, "");
			},
		);
		try {
			const error = await startError(connection);
			expect(logged.length).toBeGreaterThanOrEqual(2);
			expect(logged.join("")).toBe(stderr);
			expect(error.message).toBe(
				`pi-env exited with code 7 before it was ready\nremote stderr:\n${stderr.trimEnd()}`,
			);
		} finally {
			connection.close();
			rmSync(directory, { recursive: true, force: true });
		}
	});

	it("flushes an incomplete UTF-8 character when stderr ends", async () => {
		const logged: string[] = [];
		const error = await startError(
			connect("process.stderr.write(Buffer.from([0x78, 0xf0, 0x9f]), () => process.exit(7));", (text) =>
				logged.push(text),
			),
		);
		expect(logged.join("")).toBe("x\uFFFD");
		expect(error.message).toBe("pi-env exited with code 7 before it was ready\nremote stderr:\nx\uFFFD");
	});

	it("reports only the stderr of the attempt that failed", async () => {
		let attempt = 0;
		const connection = connect(() => failing(`failure ${++attempt}\n`));
		expect((await startError(connection)).message).toContain("failure 1");
		const second = await startError(connection);
		expect(second.message).toContain("failure 2");
		expect(second.message).not.toContain("failure 1");
	});

	it("keeps the fields of a hello the daemon refused", async () => {
		const connection = connect(fakeDaemon("error"));
		for (let attempt = 0; attempt < 2; attempt++) {
			const error = await startError(connection);
			if (!(error instanceof RemoteError)) throw error;
			expect(error.code).toBe("EINVAL");
			expect(error.path).toBe("/daemon");
			expect(error.fields.extra).toBe(1);
			expect(error.message.startsWith("hello refused")).toBe(true);
			expect(isConnectionLost(error)).toBe(false);
		}
	});

	it("reports a daemon that cannot be started as a spawn error", async () => {
		const connection = new Connection({ command: ["/nonexistent/pi-env"] });
		connections.push(connection);
		const error = await startError(connection);
		if (!(error instanceof RemoteError)) throw error;
		expect(error.code).toBe("spawn_error");
		expect(isConnectionLost(error)).toBe(true);
	});
});

describe("Connection of a ready daemon", () => {
	it("fails pending requests as soon as the daemon exits, even while its pipes stay open", async () => {
		const connection = connect(fakeDaemon("result"));
		await connection.info();
		const started = Date.now();
		const outcome = await connection.request("lstat", { path: "/" }).then(
			() => undefined,
			(error: unknown) => error,
		);
		if (!(outcome instanceof Error)) throw new Error("The request did not fail");
		expect(isConnectionLost(outcome)).toBe(true);
		expect(outcome.message).toBe("pi-env connection lost");
		// The process the daemon started holds its pipes for 3 s; the request must not wait for them.
		expect(Date.now() - started).toBeLessThan(2000);
	});
});

describe("Connection timeouts", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	function replyFrame(type: number, id: number, json: Record<string, unknown>): Buffer {
		const body = Buffer.from(JSON.stringify(json));
		const header = Buffer.alloc(13);
		header.writeUInt32BE(9 + body.length, 0);
		header.writeUInt8(type, 4);
		header.writeUInt32BE(id, 5);
		header.writeUInt32BE(body.length, 9);
		return Buffer.concat([header, body]);
	}

	/** A transport whose daemon answers `hello` only when `answer` is called. */
	function slowDaemon(): { connection: Connection; answer: () => void } {
		let answer = () => {};
		const connection = new Connection({
			transport: async (token, events) => {
				let hello: number | undefined;
				answer = () => {
					events.data(Buffer.from(`PI-ENV ${token}\n`));
					const info = { protocol: 1, version: "test", os: "linux", arch: "x86_64", home: "/", tmpdir: "/tmp" };
					events.data(replyFrame(2, hello!, info));
				};
				return {
					write: (data) => {
						const bytes = Buffer.from(data);
						if (bytes.readUInt8(4) === 1) hello ??= bytes.readUInt32BE(5);
					},
					close: () => {},
				};
			},
		});
		connections.push(connection);
		return { connection, answer: () => answer() };
	}

	// #12648: the silence limit (30 s) applied before hello and cut the 60 s start short.
	it("lets the daemon take longer than the silence limit to answer hello", async () => {
		const { connection, answer } = slowDaemon();
		const info = connection.info();
		await vi.advanceTimersByTimeAsync(40_000);
		answer();
		expect((await info).protocol).toBe(1);
	});

	it("fails the start after 60 s without hello", async () => {
		const { connection } = slowDaemon();
		const info = connection.info().catch((error: unknown) => error);
		await vi.advanceTimersByTimeAsync(60_000);
		const error = await info;
		expect(isConnectionLost(error)).toBe(true);
		expect((error as Error).message).toBe("pi-env did not answer within 60 s");
	});

	it("counts a ready daemon silent for over 30 s as lost", async () => {
		const { connection, answer } = slowDaemon();
		const info = connection.info();
		await vi.advanceTimersByTimeAsync(40_000);
		answer();
		await info;
		const pending = connection.request("lstat", { path: "/" }).catch((error: unknown) => error);
		await vi.advanceTimersByTimeAsync(35_000);
		const error = await pending;
		expect(isConnectionLost(error)).toBe(true);
		expect((error as Error).message).toBe("pi-env connection timed out");
	});
});

describe("Connection close", () => {
	it("resolves once the daemon's process exited", async () => {
		const directory = mkdtempSync(join(tmpdir(), "pi-env-close-"));
		const started = join(directory, "started");
		try {
			// A daemon that never says hello and takes a moment to exit when stopped. Windows has no SIGTERM handlers
			// (`kill` terminates at once), so there the delay is not exercised, but the process must still be gone.
			const connection = connect(`
const { renameSync, writeFileSync } = require("node:fs");
process.on("SIGTERM", () => setTimeout(() => process.exit(0), 300));
writeFileSync(${JSON.stringify(`${started}.tmp`)}, String(process.pid));
renameSync(${JSON.stringify(`${started}.tmp`)}, ${JSON.stringify(started)});
setInterval(() => {}, 1000);
`);
			const starting = connection.info().catch((error: unknown) => error);
			while (!existsSync(started)) await new Promise((resolve) => setTimeout(resolve, 10));
			const pid = Number(readFileSync(started, "utf8"));
			await connection.close();
			expect(isRunning(pid)).toBe(false);
			expect((await starting) instanceof RemoteError).toBe(true);
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	});

	it("lets the daemon clean up before it exits", async () => {
		const directory = mkdtempSync(join(tmpdir(), "pi-env-close-"));
		const cleaned = join(directory, "cleaned");
		try {
			// A daemon that cleans up when its input ends or `SIGTERM` arrives, as pi-env's ends what its commands started.
			// On Windows `kill` terminates at once, so the daemon must get to its input's end first.
			const connection = connect(`
const { writeFileSync } = require("node:fs");
const cleanUp = () => setTimeout(() => {
	writeFileSync(${JSON.stringify(cleaned)}, "");
	process.exit(0);
}, 100);
process.stdin.on("end", cleanUp).resume();
process.on("SIGTERM", cleanUp);
setInterval(() => {}, 1000);
`);
			const starting = connection.info().catch((error: unknown) => error);
			await new Promise((resolve) => setTimeout(resolve, 500));
			await connection.close();
			expect(existsSync(cleaned)).toBe(true);
			await starting;
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	});

	it("stops a start in flight through its signal and waits for it", async () => {
		let stopped = false;
		const connection = new Connection({
			command: (signal) =>
				new Promise((_resolve, reject) =>
					signal.addEventListener("abort", () =>
						setTimeout(() => {
							stopped = true;
							reject(new Error("stopped"));
						}, 50),
					),
				),
		});
		connections.push(connection);
		const starting = connection.info().catch((error: unknown) => error);
		await connection.close();
		expect(stopped).toBe(true);
		expect((await starting) as Error).toMatchObject({ message: "Connection closed" });
	});
});

describe("Connection over a transport", () => {
	/**
	 * A transport to the real daemon over its pipes, as a relay would carry them: noise before the sync line, every
	 * chunk split into single bytes, so chunk boundaries carry no meaning.
	 */
	function pipeTransport(opened: Array<{ closed: boolean; end: (reason: string) => void }>) {
		return async (token: string, events: TransportEvents): Promise<Transport> => {
			const child = spawn(daemon, ["serve", "--token", token], { stdio: ["pipe", "pipe", "pipe"] });
			const state = { closed: false, end: (reason: string) => events.end(reason) };
			opened.push(state);
			events.data(Buffer.from("relay banner\n"));
			child.stdout.on("data", (chunk: Buffer) => {
				for (const byte of chunk) events.data(Uint8Array.of(byte));
			});
			child.stderr.setEncoding("utf8").on("data", (text: string) => events.log(text));
			child.on("close", () => events.end("pipe closed"));
			return {
				write: (data) => child.stdin.write(data),
				close: () => {
					state.closed = true;
					child.kill();
				},
			};
		};
	}

	it("speaks the daemon's protocol over the transport's byte stream", async () => {
		const opened: Array<{ closed: boolean; end: (reason: string) => void }> = [];
		const logged: string[] = [];
		const connection = new Connection({ transport: pipeTransport(opened), onLog: (text) => logged.push(text) });
		connections.push(connection);
		const info = await connection.info();
		expect(info.protocol).toBe(1);
		const { json } = await connection.request("lstat", { path: info.home });
		expect(json.kind).toBe("directory");
		expect(logged).toContain("relay banner");
		connection.close();
		expect(opened.map((state) => state.closed)).toEqual([true]);
	});

	it("fails requests as lost with the transport's reason when it ends, and opens a new one at the next", async () => {
		const opened: Array<{ closed: boolean; end: (reason: string) => void }> = [];
		const connection = new Connection({ transport: pipeTransport(opened) });
		connections.push(connection);
		const first = await connection.session();
		const pending = connection.request("exec", { command: "sleep 5", cwd: "/" }).catch((error: unknown) => error);
		await new Promise((resolve) => setTimeout(resolve, 100));
		opened[0]?.end("the relay went away");
		const error = await pending;
		expect(isConnectionLost(error)).toBe(true);
		expect((error as Error).message).toBe("the relay went away");
		expect(await connection.session()).not.toBe(first);
		expect(opened.length).toBe(2);
	});

	it("reports a failing transport as a lost spawn error and tries again; its own errors stand", async () => {
		let attempts = 0;
		const connection = new Connection({
			transport: async () => {
				attempts++;
				throw new Error("Radius refused the channel (503)");
			},
		});
		connections.push(connection);
		const error = await startError(connection);
		if (!(error instanceof RemoteError)) throw error;
		expect(error.code).toBe("spawn_error");
		expect(isConnectionLost(error)).toBe(true);
		expect(error.message).toBe("Radius refused the channel (503)");
		await startError(connection);
		expect(attempts).toBe(2);
		const refusing = new Connection({
			transport: async () => {
				throw new RemoteError({ code: "EACCES", message: "not yours" });
			},
		});
		connections.push(refusing);
		const refusal = await startError(refusing);
		expect(refusal instanceof RemoteError && refusal.code).toBe("EACCES");
		expect(isConnectionLost(refusal)).toBe(false);
	});

	it("fails the start with the end's reason and the logged text when the stream ends before hello", async () => {
		const connection = new Connection({
			transport: async (_token, events) => {
				setTimeout(() => {
					events.log("machine is offline\n");
					events.end("channel closed (1011)");
				}, 10);
				return { write: () => {}, close: () => {} };
			},
		});
		connections.push(connection);
		const error = await startError(connection);
		expect(isConnectionLost(error)).toBe(true);
		expect(error.message).toBe("channel closed (1011)\nremote stderr:\nmachine is offline");
	});
});
