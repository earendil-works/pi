// The data directory's sockets (`src/local-socket.ts`): one holder at a time, also when several take a killed holder's
// file at once; a release removes only its own file; a take that waits for its guard ends with its context and leaves
// nothing behind; `exchange` gets the holder's answer, nothing when nobody holds it, and `silent` once its deadline
// passed; a running server of an earlier build, its status without the fields added since, is read as running; neither
// end fails on what is no JSON or on a character split between reads; a path too long for a socket is bound and asked
// through a short link to its directory, made again when missing or wrong, and refused where no link can be made or its
// folder is not the user's alone. On Windows (those cases run there only), a channel is its pipe: held by its first
// taker, which proves itself and answers, with a new key at each take that only its own release removes; unproven while
// another process holds the name, which then receives nonces only, never a request; and a connection whose first line
// is no nonce is ended unanswered.

import assert from "node:assert/strict";
import {
	chmod,
	lstat,
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	readlink,
	realpath,
	rename,
	rm,
	symlink,
	writeFile,
} from "node:fs/promises";
import { connect, createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, withCancel } from "@earendil-works/chord/context";
import { processLock } from "@earendil-works/chord/workers";
import { pipeOf } from "../src/local-pipe.ts";
import {
	askServer,
	askSupervisor,
	checkSocketPaths,
	exchange,
	MAX_SOCKET_PATH_BYTES,
	shortLink,
	type Taken,
	takeSocket,
} from "../src/local-socket.ts";

let dir: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "pi-roam-sock-"));
});

/** What a case opened, closed after it also when it failed: a holder left open would keep the runner from ending. */
const opened: (() => unknown)[] = [];

afterEach(async () => {
	for (const close of opened.splice(0)) await close();
	await rm(dir, { recursive: true, force: true });
});

/** The answer of the holder at `path` (`undefined`: none); a holder that did not answer in `ms` fails the case. */
async function answerOf(path: string, request: unknown, ms?: number): Promise<unknown> {
	const reply = await exchange(path, request, ms);
	assert.notEqual(reply.kind, "silent", `${path} did not answer`);
	return reply.kind === "answered" ? reply.answer : undefined;
}

describe("a local socket", () => {
	it("has one holder at a time, answers its requests, and is free once released", async () => {
		const path = join(dir, "server.sock");
		const first = releasedAfter(await takeSocket(path, context, async (request) => ({ echo: request })));
		assert.equal(first.kind, "taken");
		if (first.kind !== "taken") return;
		assert.deepEqual(await takeSocket(path, context), { kind: "held" });
		assert.deepEqual(await answerOf(path, { kind: "status" }), { echo: { kind: "status" } });
		await first.socket.release();
		assert.equal(await answerOf(path, { kind: "status" }), undefined);
		const second = releasedAfter(await takeSocket(path, context));
		assert.equal(second.kind, "taken");
		if (second.kind === "taken") await second.socket.release();
		// No temporary name is left beside it.
		assert.deepEqual(await readdir(dir), []);
	});

	// Sol, Astra and Opus, review round 2 (D8): two takers both found the killed holder's file dead, one replaced it,
	// and the other removed the new holder's file and listened too: two servers on one store.
	it("has exactly one holder when several take a killed holder's file at once, round after round", async (t) => {
		const path = join(dir, "server.sock");
		for (let round = 0; round < 30; round++) {
			await staleAt(path);
			const taken = await Promise.all([1, 2, 3, 4].map((n) => takeSocket(path, context, async () => n)));
			const winners = taken.flatMap((one) => (one.kind === "taken" ? [one.socket] : []));
			// Released also when an assertion below fails.
			t.after(() => Promise.all(winners.map((winner) => winner.release())));
			assert.equal(winners.length, 1, `round ${round}`);
			// The one that answers is the winner, and nobody else's file replaced its own.
			assert.equal(typeof (await answerOf(path, {})), "number");
			for (const winner of winners) await winner.release();
		}
	});

	it("removes only its own file at its release: a file another holder placed there stays", async () => {
		const path = join(dir, "server.sock");
		const first = releasedAfter(await takeSocket(path, context, async () => "first"));
		assert.equal(first.kind, "taken");
		// Someone removed the file by hand, and a second holder took the path.
		await rm(path);
		const second = releasedAfter(await takeSocket(path, context, async () => "second"));
		assert.equal(second.kind, "taken");
		if (first.kind === "taken") await first.socket.release();
		assert.equal(await answerOf(path, {}), "second");
		if (second.kind === "taken") await second.socket.release();
		await assert.rejects(lstat(path), { code: "ENOENT" });
	});

	it("refuses a path that holds a file that is no socket, and leaves the file", async () => {
		const path = join(dir, "server.sock");
		await writeFile(path, "mine");
		await assert.rejects(takeSocket(path, context), /is not a socket/);
		assert.deepEqual(await readdir(dir), ["server.sock"]);
	});

	// Astra, review round 3 (S3): the take waited for its guard without its context, and a guard that failed left the
	// temporary socket listening in the private directory.
	it("ends a take waiting for its guard when its context aborts, leaving nothing behind", async () => {
		const path = join(dir, "server.sock");
		const guard = await processLock(`pi-roam-socket:${path}`, context);
		try {
			const { context: cancellable, cancel } = withCancel(context);
			const taking = takeSocket(path, cancellable);
			// The take listens on its temporary name, then waits for the guard.
			while ((await readdir(dir)).length === 0) await new Promise((resolve) => setImmediate(resolve));
			cancel(new Error("gave up"));
			await assert.rejects(taking, /gave up/);
			assert.deepEqual(await readdir(dir), []);
		} finally {
			await guard.release();
		}
		// A take cancelled before it began takes nothing either, also on a free path.
		const { context: cancelled, cancel } = withCancel(context);
		cancel(new Error("never"));
		await assert.rejects(takeSocket(path, cancelled), /never/);
		assert.deepEqual(await readdir(dir), []);
	});
});

describe("asking a holder", () => {
	// Opus, review round 2 (N3): a command's answer that is no JSON threw past the socket and crashed the server.
	it("gets a `failed` answer when the holder's answer is no JSON, and the holder goes on", async () => {
		const path = join(dir, "server.sock");
		const cyclic: { self?: unknown } = {};
		cyclic.self = cyclic;
		const answers = [{ big: 1n }, cyclic, "fine"];
		const taken = releasedAfter(await takeSocket(path, context, async () => answers.shift()));
		for (const _ of [1, 2]) {
			const answer = (await answerOf(path, {})) as { readonly kind: string; readonly error: string };
			assert.equal(answer.kind, "failed");
			assert.match(answer.error, /no JSON/);
		}
		assert.equal(await answerOf(path, {}), "fine");
		if (taken.kind === "taken") await taken.socket.release();
	});

	// Opus, review round 2 (N3): `JSON.parse` of an answer threw in the socket's event handler, uncaught.
	it("rejects an answer that is no JSON, instead of throwing in an event handler", async () => {
		const path = join(dir, "server.sock");
		await rawHolder(path, (socket) => socket.end("not json\n"));
		await assert.rejects(exchange(path, {}), /answered no JSON/);
	});

	// Astra, review round 3 (nit): each chunk was decoded on its own, so a character split between two reads broke.
	it("keeps a character whole that is split between two reads, both ways", async () => {
		const path = join(dir, "server.sock");
		const line = Buffer.from(`${JSON.stringify("Grüße")}\n`);
		// "ü" is two bytes: the first chunk ends inside it.
		const split = line.indexOf(0xc3) + 1;
		await rawHolder(path, (socket) => {
			socket.write(line.subarray(0, split));
			setTimeout(() => socket.end(line.subarray(split)), 20);
		});
		assert.equal(await answerOf(path, {}), "Grüße");
		const echoing = join(dir, "echo.sock");
		const taken = releasedAfter(await takeSocket(echoing, context, async (request) => request));
		const answer = await new Promise<string>((resolve) => {
			const socket = connect(echoing);
			let text = "";
			socket.on("data", (chunk) => {
				text += chunk.toString();
			});
			socket.once("close", () => resolve(text));
			socket.write(line.subarray(0, split));
			setTimeout(() => socket.write(line.subarray(split)), 20);
		});
		assert.equal(JSON.parse(answer), "Grüße");
		if (taken.kind === "taken") await taken.socket.release();
	});

	// Astra, review round 2 (S1): `--wait 0` passed 0 to `setTimeout`, which disables it: a hung holder held the
	// command for ever.
	it("tells a holder that does not answer from no holder, also with a timeout of 0 ms", async () => {
		const path = join(dir, "server.sock");
		const silent = releasedAfter(await takeSocket(path, context));
		for (const ms of [0, 50]) {
			assert.deepEqual(await askServer(dir, { kind: "status" }, ms), { kind: "silent" });
		}
		if (silent.kind === "taken") await silent.socket.release();
		assert.deepEqual(await askServer(dir, { kind: "status" }, 50), { kind: "none" });
	});

	// Astra, review round 3 (nit): the socket's own timeout restarted with each chunk, so a holder that kept sending
	// without ending its line held the ask for ever.
	it("gives up at its deadline also on a holder that keeps sending", async () => {
		const path = join(dir, "server.sock");
		await rawHolder(path, (socket) => {
			socket.on("error", () => {});
			const timer = setInterval(() => socket.write(" "), 10);
			socket.once("close", () => clearInterval(timer));
		});
		const reply = await Promise.race([
			exchange(path, {}, 100),
			new Promise((resolve) => setTimeout(resolve, 2000, "still asking")),
		]);
		assert.deepEqual(reply, { kind: "silent" });
	});

	// Astra, review round 2 (S6): the command signalled whatever pid an answer named.
	it("refuses an answer of a shape Pi Roam does not know, and pids that name no single process", async () => {
		const shapes = [
			{ kind: "running", pid: 1, workers: [], port: 1, version: "v", startedAt: 0 },
			{ kind: "running", pid: 0, workers: [], port: 1, version: "v", startedAt: 0 },
			{ kind: "running", pid: 1234, workers: [-1], port: 1, version: "v", startedAt: 0 },
			{ kind: "running", pid: 1234, port: 1, version: "v", startedAt: 0 },
			{ kind: "running", pid: 1234, workers: [], port: 1, version: "v", startedAt: 0, failing: [5] },
			{ kind: "running", pid: 1234, workers: [], port: 1, version: "v", startedAt: 0, failing: "pi.ssh" },
			{ kind: "starting", pid: -1, workers: [] },
			{ kind: "starting", pid: "12", workers: [] },
			{ kind: "starting", pid: 1234, workers: [1] },
			{ kind: "starting", pid: 1234, workers: [], step: 5 },
			{ kind: "running", pid: 1234, workers: [], port: 70_000, version: "v", startedAt: 0 },
			{ kind: "running", pid: 1234, workers: [], port: 1, version: "v", startedAt: 0, host: "192.168.1.5" },
			{ kind: "running", pid: 1234, workers: [], port: 1, version: "v", startedAt: 0, publicHosts: "pi.example" },
			{ kind: "running", pid: 1234, workers: [], port: 1, version: "v", startedAt: 0, publicHosts: [1] },
			{ kind: "running", pid: 1234, workers: [], port: 1, version: "v", startedAt: 0, build: 202612211633 },
			{ kind: "stopping" },
			"running",
			null,
		];
		for (const shape of shapes) {
			const taken = releasedAfter(await takeSocket(join(dir, "server.sock"), context, async () => shape));
			await assert.rejects(askServer(dir, { kind: "status" }, 1000), /answered/, JSON.stringify(shape));
			if (taken.kind === "taken") await taken.socket.release();
		}
		const supervisor = [
			{ kind: "supervising", pid: 1234, server: 1 },
			{ kind: "running", pid: 1234 },
			{ kind: "supervising", pid: 1234, server: null, command: "server" },
			{ kind: "handed-over", pid: 1 },
		];
		for (const shape of supervisor) {
			const taken = releasedAfter(await takeSocket(join(dir, "supervisor.sock"), context, async () => shape));
			await assert.rejects(askSupervisor(dir, { kind: "status" }, 1000), /answered/, JSON.stringify(shape));
			if (taken.kind === "taken") await taken.socket.release();
		}
		const running = {
			kind: "running",
			pid: 1234,
			workers: [4321],
			port: 8799,
			host: "0.0.0.0",
			publicHosts: ["pi.example.com"],
			version: "v",
			build: "202612211633",
			startedAt: 0,
			applying: null,
			failedStarts: [],
			failing: ["pi.ssh"],
		};
		const taken = releasedAfter(await takeSocket(join(dir, "server.sock"), context, async () => running));
		assert.deepEqual(await askServer(dir, { kind: "status" }, 1000), { kind: "answered", answer: running });
		if (taken.kind === "taken") await taken.socket.release();
	});

	it("reads a running server of an earlier build, its status without the fields added since, as running with nothing failing, on loopback", async () => {
		const earlier = { kind: "running", pid: 1234, workers: [4321], port: 8799, version: "v", startedAt: 0 };
		const taken = releasedAfter(await takeSocket(join(dir, "server.sock"), context, async () => earlier));
		assert.deepEqual(
			await askServer(dir, { kind: "status" }, 1000),
			{
				kind: "answered",
				answer: {
					...earlier,
					applying: null,
					build: null,
					failedStarts: [],
					failing: [],
					host: "127.0.0.1",
					publicHosts: [],
				},
			},
			"running, waiting on no apply, with no failed start and nothing failing, on loopback with no start's host name",
		);
		if (taken.kind === "taken") await taken.socket.release();
	});
});

describe("a data directory's socket paths", () => {
	/** XDG_RUNTIME_DIR as it was: a case that sets it puts it back. */
	const runtime = process.env.XDG_RUNTIME_DIR;

	afterEach(() => {
		if (runtime === undefined) delete process.env.XDG_RUNTIME_DIR;
		else process.env.XDG_RUNTIME_DIR = runtime;
	});

	/**
	 * A directory `bytes` too long for its supervisor's socket, made, and its short link in a link folder: on macOS the
	 * user's own (the link removed after the case), elsewhere a private one of the case's.
	 */
	async function tooLong(bytes: number): Promise<string> {
		if (process.platform !== "darwin") {
			// A short name: a short link's temporary name under it must fit a socket path too.
			process.env.XDG_RUNTIME_DIR = join(dir, "r");
			await mkdir(process.env.XDG_RUNTIME_DIR, { mode: 0o700 });
		}
		// `<dataDir>/supervisor.sock`: 16 bytes after the directory, the longest of a Pi's socket paths.
		const long = join(dir, "d".repeat(MAX_SOCKET_PATH_BYTES - 16 - dir.length - 1 + bytes));
		await mkdir(long);
		const real = await realpath(long);
		const link = await shortLink(real);
		opened.push(() => rm(link, { force: true }));
		return real;
	}

	// Sol, Astra, Opus and Fable, review round 2: a long data directory failed with `listen EINVAL`, or started a
	// server whose every worker failed.
	it(
		"are refused, naming the limit, when the supervisor's socket would not fit and there is no folder for a short link; a directory one byte shorter fits",
		{ skip: process.platform === "darwin" && "macOS always has its link folder" },
		async () => {
			delete process.env.XDG_RUNTIME_DIR;
			const fits = `/${"d".repeat(MAX_SOCKET_PATH_BYTES - 16 - 1)}`;
			await checkSocketPaths(fits);
			await assert.rejects(
				checkSocketPaths(`${fits}x`),
				new RegExp(`longer than the ${MAX_SOCKET_PATH_BYTES} this system allows, and XDG_RUNTIME_DIR`),
			);
			// Bytes, not characters.
			await assert.rejects(checkSocketPaths(`${fits.slice(0, -1)}ä`), /bytes, longer/);
		},
	);

	it("are bound and asked through a short link to their directory when too long, the socket file staying in it", async () => {
		// `server.sock` is 4 bytes shorter than `supervisor.sock`: here it is 1 byte too long itself.
		const long = await tooLong(5);
		await assert.doesNotReject(checkSocketPaths(long), "a path too long fits through its short link");
		const path = join(long, "server.sock");
		const taken = await takeSocket(path, context, async (request) => ({ echo: request })).catch(String);
		assert.ok(typeof taken !== "string", `a socket too long is bound through its short link: ${taken}`);
		releasedAfter(taken);
		assert.equal(taken.kind, "taken");
		assert.ok((await lstat(path)).isSocket(), "the socket file is in the data directory");
		assert.deepEqual(await readdir(long), ["server.sock"], "no temporary name is left beside it");
		const reply = await exchange(path, 1).catch(String);
		assert.deepEqual(
			reply,
			{ kind: "answered", answer: { echo: 1 } },
			"a socket too long is asked through its short link",
		);
		const link = await shortLink(long);
		assert.equal(await readlink(link), long, "the short link leads to the data directory");
		assert.ok(Buffer.byteLength(join(link, "supervisor.sock")) <= MAX_SOCKET_PATH_BYTES, link);
		if (taken.kind === "taken") await taken.socket.release();
		assert.deepEqual(await readdir(long), [], "a release removes the file");
	});

	it("make a short link again that is missing or leads elsewhere, also while its socket is held", async () => {
		const long = await tooLong(40);
		const path = join(long, "server.sock");
		const taken = releasedAfter(await takeSocket(path, context, async () => "here"));
		assert.equal(taken.kind, "taken");
		const link = await shortLink(long);
		await rm(link);
		assert.equal(await answerOf(path, {}), "here", "a missing link is made again");
		await rm(link);
		await symlink(dir, link);
		assert.equal(await answerOf(path, {}), "here", "a link leading elsewhere is set back");
		assert.equal(await readlink(link), long);
	});

	for (const { what, spoil, error } of [
		{
			what: "in a folder others may change",
			spoil: (runtime: string) => chmod(runtime, 0o755),
			error: /\/r is not private to this user \(mode 755\)/,
		},
		{
			what: "that is no directory",
			spoil: async (runtime: string) => {
				await rm(join(runtime, "pi"), { recursive: true });
				await writeFile(join(runtime, "pi"), "");
			},
			error: /is not a directory of this user's/,
		},
	]) {
		it(
			`refuse a link folder ${what}`,
			{ skip: process.platform === "darwin" && "the case would change the user's own link folder" },
			async () => {
				const long = await tooLong(40);
				opened.splice(0);
				await spoil(process.env.XDG_RUNTIME_DIR!);
				await assert.rejects(exchange(join(long, "server.sock"), {}), error);
			},
		);
	}
});

/** Leaves a socket file at `path` that nobody listens on, as a holder killed without its exit hooks does. */
async function staleAt(path: string): Promise<void> {
	const temporary = join(dir, "t");
	const server = createServer();
	await new Promise<void>((resolve) => server.listen(temporary, resolve));
	// The bound file moves; libuv removes only the name it listened on (gone) when the server closes.
	await rename(temporary, path);
	await new Promise((resolve) => server.close(resolve));
	assert.ok((await lstat(path)).isSocket());
}

describe("a channel on Windows", { skip: process.platform !== "win32" }, () => {
	it("is held by its first taker, which proves itself and answers; the name is free again once it is released", async () => {
		const path = join(dir, "server.sock");
		const first = await takeSocket(path, context, async (request) => ({ echo: request }));
		assert.equal(first.kind, "taken");
		assert.deepEqual(await takeSocket(path, context), { kind: "held" });
		assert.deepEqual(await answerOf(path, { kind: "status" }), { echo: { kind: "status" } });
		if (first.kind === "taken") await first.socket.release();
		assert.deepEqual(await exchange(path, {}), { kind: "none" }, "nobody holds the pipe once released");
		const second = releasedAfter(await takeSocket(path, context, async () => "second"));
		assert.equal(second.kind, "taken");
		assert.equal(await answerOf(path, {}), "second");
	});

	it("writes a new key at each take, and its release removes only its own", async () => {
		const path = join(dir, "server.sock");
		const first = await takeSocket(path, context);
		const key = await readFile(join(dir, "server.key"), "utf8");
		if (first.kind === "taken") await first.socket.release();
		await assert.rejects(readFile(join(dir, "server.key"), "utf8"), { code: "ENOENT" });
		releasedAfter(await takeSocket(path, context));
		assert.notEqual(await readFile(join(dir, "server.key"), "utf8"), key);
	});

	it("is unproven when another process holds its name: the take is held, and no request reaches that process", async () => {
		const path = join(dir, "server.sock");
		const lines: string[] = [];
		await rawHolder(pipeOf(path), (socket) => {
			socket.setEncoding("utf8");
			socket.on("data", (chunk: string) => {
				lines.push(...chunk.split("\n").filter((line) => line !== ""));
				socket.write(`${"0".repeat(64)}\n`);
			});
		});
		await writeFile(join(dir, "server.key"), "a".repeat(64));
		assert.deepEqual(await takeSocket(path, context), { kind: "held" });
		assert.deepEqual(await exchange(path, { kind: "command", name: "owner-link" }), { kind: "unproven" });
		assert.equal(lines.length, 2, "a nonce for the first try and one for the try after reading the key again");
		for (const line of lines) assert.match(line, /^[0-9a-f]{32}$/, "only nonces: the request was never sent");
	});

	it("ends a connection whose first line is no nonce, unanswered", async () => {
		const path = join(dir, "server.sock");
		releasedAfter(await takeSocket(path, context, async () => "answer"));
		const said = await new Promise<string>((resolve) => {
			const socket = connect(pipeOf(path));
			let text = "";
			socket.setEncoding("utf8");
			socket.on("data", (chunk: string) => {
				text += chunk;
			});
			socket.once("connect", () => socket.write(`${JSON.stringify({ kind: "status" })}\n`));
			socket.on("error", () => {});
			socket.once("close", () => resolve(text));
		});
		assert.equal(said, "");
	});
});

/** `taken`, released after the case. */
function releasedAfter(taken: Taken): Taken {
	if (taken.kind === "taken") opened.push(() => taken.socket.release());
	return taken;
}

/** A server at `path` that answers each connection with `answer`, closed after the case with its connections. */
async function rawHolder(path: string, answer: (socket: Socket) => void): Promise<Server> {
	const sockets = new Set<Socket>();
	const server = createServer((socket) => {
		sockets.add(socket);
		answer(socket);
	});
	await new Promise<void>((resolve) => server.listen(path, resolve));
	opened.push(() => {
		for (const socket of sockets) socket.destroy();
		return new Promise((resolve) => server.close(resolve));
	});
	return server;
}
