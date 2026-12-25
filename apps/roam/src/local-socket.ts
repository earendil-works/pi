// The data directory's sockets (`server.sock`, `supervisor.sock`): each a lock and the command's channel, and how one
// is taken.
//
// The trust boundary is the OS user: the directory is 0700, so only the owner's user can make or connect to a socket in
// it; every process of that user may ask, and no token travels. The start checks the directory and its immediate parent
// only, not every ancestor. On Windows a channel is a named pipe instead (`local-pipe.ts`); the rest is POSIX's.
//
// Taking a socket file: listen on a temporary name, then rename it into place under a short guard (Chord's
// `processLock`) unless a live holder answers: two takers of a killed holder's file cannot both win, and the path is
// never without a socket. A release removes the file only while it is still its own (same inode). On Linux and Android
// the guard is an abstract socket any local user can hold, so its wait has a deadline and never takes the socket (the
// file stays in the private directory); elsewhere a flock in a per-user directory. A taker killed before its rename
// leaves an inert temporary file, never swept by name: another starter's live one looks the same.
//
// A socket's path is short (`MAX_SOCKET_PATH_BYTES`) and a data directory on macOS is long, so a longer path goes
// through a symbolic link to the data directory in a folder private to the user (pi-env's `docs/paths.md`). The link
// holds no state (the socket file stays the lock) and is made again when missing or wrong. Its folder is trusted only
// in a parent no one else may change: whoever could swap the link could have the command trust a socket outside the
// data directory.

import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { lstatSync, unlinkSync } from "node:fs";
import { chmod, lstat, mkdir, readlink, rename, stat, symlink } from "node:fs/promises";
import { connect, createServer, type Server, type Socket } from "node:net";
import { basename, dirname, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { type Context, withAbortSignal } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import { processLock } from "@earendil-works/chord/workers";
import type { EpochMs } from "./api/v1/shared/ids.ts";
import { type FailedStart, isFailedStarts } from "./files.ts";
import type { HandOver } from "./hand-over.ts";
import { isListenHost, type ListenHost } from "./listen-hosts.ts";
import {
	dropKey,
	isNonce,
	isProof,
	listenPipe,
	newKey,
	newNonce,
	PI_ROAM_PIPES,
	type PipeNaming,
	PRE_RENAME_PIPES,
	pipeHeld,
	pipeOf,
	proofOf,
	readKey,
} from "./local-pipe.ts";

/** A held socket: `release` closes it and removes its file (the process's exit does too). */
export type HeldSocket = { release(): Promise<void> };

/** What a held socket answers a request with: one JSON value each way. */
export type Answer = (request: unknown) => Promise<unknown>;

/** The outcome of taking a socket: taken, or held by a live process. */
export type Taken = { readonly kind: "taken"; readonly socket: HeldSocket } | { readonly kind: "held" };

/** What the command asks the server: what it is, or to run one of the plugins' commands (`stop`, `apply`, ...). */
export type ServerRequest =
	| { readonly kind: "status" }
	| { readonly kind: "command"; readonly name: string; readonly args?: JsonValue };

/**
 * What the server answers its `status`: still starting (no port yet), or running. `workers`: the pids of its session
 * workers' processes, each the leader of a process group of its own (`pi-roam stop`'s kill ends them too).
 */
export type ServerStatus =
	| {
			readonly kind: "starting";
			readonly pid: number;
			readonly workers: readonly number[];
			/** What the start does now, value-free ("loading the plugins"): `pi-roam start` prints each new one. */
			readonly step?: string;
	  }
	| {
			readonly kind: "running";
			readonly pid: number;
			readonly workers: readonly number[];
			readonly port: number;
			/** The address it listens on: `0.0.0.0` reaches it on every IPv4 interface. */
			readonly host: ListenHost;
			/** The host names its start admitted (`--public-host`), besides the plugins'. */
			readonly publicHosts: readonly string[];
			readonly version: string;
			/** Which build it is (`build` in `install.ts`); `null` from a checkout or an earlier build, which has none. */
			readonly build: string | null;
			/** When it listened. */
			readonly startedAt: EpochMs;
			/** What an apply in flight waits on, and since when; `null` with none. */
			readonly applying: { readonly on: string; readonly since: EpochMs } | null;
			/** The starts that died before this one served (`ServerRuntime.failedStarts`). */
			readonly failedStarts: readonly FailedStart[];
			/** The plugins failing now on the server and in the page, by manifest name (a folder without one by its path). */
			readonly failing: readonly string[];
	  };

/** What the server answers a `command`, or a request it does not know. */
export type ServerAnswer =
	| ServerStatus
	| { readonly kind: "answer"; readonly value: unknown }
	| { readonly kind: "unknown"; readonly name: string }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "invalid" };

/** What the command asks the supervisor. */
export type SupervisorRequest =
	| { readonly kind: "status" }
	| { readonly kind: "stop" }
	/** Start a restart's helper (`hand-over.ts`), which stops this supervisor and starts the Pi again. */
	| { readonly kind: "hand-over"; readonly helper: HandOver };

/** What the supervisor answers. */
export type SupervisorAnswer =
	/**
	 * `server`: its server's pid while one runs. `command`: Node's arguments it starts its server with, the start's own
	 * flags among them; an earlier build's answers without.
	 */
	| {
			readonly kind: "supervising";
			readonly pid: number;
			readonly server: number | null;
			readonly command?: readonly string[];
	  }
	/** The helper runs: its pid. */
	| { readonly kind: "handed-over"; readonly pid: number }
	| { readonly kind: "stopping" }
	| { readonly kind: "invalid" };

/**
 * What asking a holder gave: no holder, a holder that did not answer in time (hung), on Windows a holder that could not
 * prove it is this Pi's (another process holds the pipe's name: `local-pipe.ts`), or its answer.
 */
export type Reply<A> =
	| { readonly kind: "none" }
	| { readonly kind: "silent" }
	| { readonly kind: "unproven" }
	| { readonly kind: "answered"; readonly answer: A };

/** A reply that is no answer: no holder, a hung one, or one that could not prove it is this Pi's. */
export type NoAnswer = Exclude<Reply<never>, { readonly kind: "answered" }>;

/**
 * Takes the socket at `path` (on Windows its pipe) and answers each request with `answer`; `held` when a live process
 * holds it (on Windows: any process). Rejects when `context` aborts, and when the take's guard stays held for
 * `GUARD_MS`.
 */
export async function takeSocket(path: string, context: Context, answer?: Answer): Promise<Taken> {
	return process.platform === "win32" ? takePipe(path, answer) : takeSocketFile(path, context, answer);
}

/** `takeSocket` on POSIX: the socket file, renamed into place under the guard (the header). */
async function takeSocketFile(path: string, context: Context, answer: Answer | undefined): Promise<Taken> {
	const open = new Set<Socket>();
	const server = holderOf(open, answer === undefined ? undefined : (socket) => answerOn(socket, answer));
	const own = await placed(server, open, path, context);
	if (own === undefined) return { kind: "held" };
	const removeOwn = (): void => {
		try {
			const now = lstatSync(path);
			if (now.ino === own.ino && now.dev === own.dev) unlinkSync(path);
		} catch {
			// Gone already.
		}
	};
	return { kind: "taken", socket: heldBy(server, open, removeOwn) };
}

/**
 * `takeSocket` on Windows: the channel's pipe, whose name is its lock, and the key written once it listens
 * (`local-pipe.ts`). A client that connects before the key is written gets its proof once it is.
 */
async function takePipe(path: string, answer: Answer | undefined): Promise<Taken> {
	const open = new Set<Socket>();
	const keyed = Promise.withResolvers<string>();
	// A connection waiting on a write that failed is ended, its rejection handled there.
	keyed.promise.catch(() => {});
	const server = holderOf(
		open,
		answer === undefined ? undefined : (socket) => provenOn(socket, keyed.promise, answer),
	);
	if (!(await listenPipe(server, path))) return { kind: "held" };
	// A pre-rename build's holder of this channel keeps the same key file: a key written over its own would cut it off
	// from every command, its own build's too (`pre-rename.ts` stops it first).
	if (await pipeHeld(path, PRE_RENAME_PIPES)) {
		await closed(server, open);
		return { kind: "held" };
	}
	let key: string;
	try {
		key = await newKey(path);
	} catch (error) {
		keyed.reject(error);
		await closed(server, open);
		throw error;
	}
	keyed.resolve(key);
	return { kind: "taken", socket: heldBy(server, open, () => dropKey(path, key)) };
}

/**
 * A holder's server: each connection kept in `open` until it closes (a holder that answers nothing keeps it until its
 * release) and handed to `serve`, if any.
 */
function holderOf(open: Set<Socket>, serve: ((socket: Socket) => void) | undefined): Server {
	return createServer((socket) => {
		open.add(socket);
		socket.on("error", () => {});
		socket.once("close", () => open.delete(socket));
		serve?.(socket);
	});
}

/**
 * The held socket of `server`: its release, once, runs `removeOwn` and closes `server` and its connections; the process's
 * exit runs `removeOwn` too (synchronous, as exit hooks are).
 */
function heldBy(server: Server, open: ReadonlySet<Socket>, removeOwn: () => void): HeldSocket {
	process.once("exit", removeOwn);
	let released: Promise<void> | undefined;
	return {
		release: () => {
			released ??= (async () => {
				process.removeListener("exit", removeOwn);
				removeOwn();
				await closed(server, open);
			})();
			return released;
		},
	};
}

/** How long a take waits for its guard, which is held only for a look and a rename. */
export const GUARD_MS = 10_000;

/** How long a holder gets to answer by default. */
export const ASK_MS = 5000;

/**
 * Asks the server on `dataDir`; an answer of a shape Pi Roam does not know rejects. A running server of an earlier
 * build answers its status without the fields added since (`applying`, `build`, `failedStarts`, `failing`, `host`,
 * `publicHosts`): it runs all the same, read as waiting on no apply, with no failed start and nothing failing, on
 * loopback with no host name of its start's, its build not known.
 */
export async function askServer(dataDir: string, request: ServerRequest, ms: number): Promise<Reply<ServerAnswer>> {
	const reply = await known(serverSocket(dataDir), request, ms, isServerAnswer);
	if (reply.kind !== "answered") return reply;
	const { answer } = reply;
	if (answer.kind !== "running") return { kind: "answered", answer };
	const {
		applying = null,
		build = null,
		failedStarts = [],
		failing = [],
		host = "127.0.0.1",
		publicHosts = [],
	} = answer;
	return { kind: "answered", answer: { ...answer, applying, build, failedStarts, failing, host, publicHosts } };
}

/** A running server's status as servers of earlier builds answer it too: without the fields added since. */
type AnsweredRunning = Omit<Running, AddedFields> & Partial<Pick<Running, AddedFields>>;

/** The fields of a running server's status added since the first build. */
type AddedFields = "applying" | "build" | "failedStarts" | "failing" | "host" | "publicHosts";

/** A running server's status. */
type Running = Extract<ServerStatus, { readonly kind: "running" }>;

/** What a server answers, a running one's status perhaps an earlier build's (`AnsweredRunning`). */
type AnsweredServer = Exclude<ServerAnswer, Running> | AnsweredRunning;

/** Asks the supervisor on `dataDir`; an answer of a shape Pi Roam does not know rejects. */
export function askSupervisor(
	dataDir: string,
	request: SupervisorRequest,
	ms: number,
): Promise<Reply<SupervisorAnswer>> {
	return known(supervisorSocket(dataDir), request, ms, isSupervisorAnswer);
}

/** The server's socket in `dataDir`. */
export function serverSocket(dataDir: string): string {
	return join(dataDir, "server.sock");
}

/** The supervisor's socket in `dataDir`. */
export function supervisorSocket(dataDir: string): string {
	return join(dataDir, "supervisor.sock");
}

/** The name a person reads for the channel at socket path `path`: the path, on Windows its pipe's name. */
export function channelName(path: string): string {
	return process.platform === "win32" ? pipeOf(path) : path;
}

/** The longest socket path this system binds, in bytes: 108 on Linux and Android (measured), 103 elsewhere. */
export const MAX_SOCKET_PATH_BYTES = process.platform === "linux" || process.platform === "android" ? 108 : 103;

/**
 * Throws unless the sockets of the data directory `dataDir` can be bound: their paths fit this system's, or they fit
 * through the short link this system has (`linkFolder`). POSIX only (`POSIX_DIRS` in `files.ts`): a pipe's name on
 * Windows is a hash of fixed length.
 */
export async function checkSocketPaths(dataDir: string): Promise<void> {
	// The longest of a Pi's socket names, a take's temporary names (13 bytes) included.
	const path = supervisorSocket(dataDir);
	const bytes = Buffer.byteLength(path);
	if (bytes <= MAX_SOCKET_PATH_BYTES) return;
	const folder = await linkFolder();
	const linked = folder === undefined ? undefined : join(linkIn(folder, dataDir), basename(path));
	if (linked !== undefined && Buffer.byteLength(linked) <= MAX_SOCKET_PATH_BYTES) return;
	const why =
		linked === undefined
			? "and XDG_RUNTIME_DIR names no folder for a short link to it"
			: `and so is its short link ${linked}`;
	throw new Error(
		`pi-roam: the socket path ${path} is ${bytes} bytes, longer than the ${MAX_SOCKET_PATH_BYTES} this system allows, ${why}; use a data directory with a shorter path`,
	);
}

/**
 * The address the socket file `path` is bound and connected by: `path` when it fits this system's socket paths, else
 * the same name through the short link to its directory (`shortLink`).
 */
export async function socketAddress(path: string): Promise<string> {
	if (Buffer.byteLength(path) <= MAX_SOCKET_PATH_BYTES) return path;
	return join(await shortLink(dirname(path)), basename(path));
}

/**
 * The short link to the directory `dir` (a real path), made or set to point there when it is missing or points
 * elsewhere: `<linkFolder>/<the first 16 hex digits of the SHA-256 of dir>`. Throws on a system without a link folder.
 */
export async function shortLink(dir: string): Promise<string> {
	const folder = await linkFolder();
	if (folder === undefined)
		throw new Error(`pi-roam: no folder for a short link to ${dir}: XDG_RUNTIME_DIR is not set`);
	await checkPrivate(dirname(folder));
	await mkdir(folder, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
		// Something else there by that name: refused below.
		if (error.code !== "EEXIST") throw error;
	});
	// Its parent is the user's alone: a folder there that is no directory of the user's was not made by Pi Roam.
	const found = await lstat(folder);
	if (!found.isDirectory() || found.uid !== process.getuid!()) {
		throw new Error(`pi-roam: ${folder} is not a directory of this user's; remove it`);
	}
	await chmod(folder, 0o700);
	const link = linkIn(folder, dir);
	const target = await readlink(link).catch((error: NodeJS.ErrnoException) => {
		// None there, or no link (`EINVAL`): replaced below.
		if (error.code === "ENOENT" || error.code === "EINVAL") return undefined;
		throw error;
	});
	if (target === dir) return link;
	// Made beside it, then renamed into place: another process never sees the link missing or half made.
	const temporary = join(folder, `.${randomBytes(9).toString("base64url")}`);
	await symlink(dir, temporary);
	await rename(temporary, link);
	return link;
}

/**
 * Throws unless `dir` (through links) is a directory of this user's that no other user may change: the per-user
 * temporary folder and `$XDG_RUNTIME_DIR` are 0700 by their systems' rules; a variable may still name another.
 */
async function checkPrivate(dir: string): Promise<void> {
	const { uid, mode } = await stat(dir);
	if (uid === process.getuid!() && (mode & 0o077) === 0) return;
	throw new Error(
		`pi-roam: ${dir} is not private to this user (mode ${(mode & 0o777).toString(8)}); it can hold no short link`,
	);
}

/** The short link to `dir` in the link folder `folder`. */
function linkIn(folder: string, dir: string): string {
	return join(folder, createHash("sha256").update(dir).digest("hex").slice(0, 16));
}

/**
 * The folder of this system's short links, `pi` in a folder private to the user: on macOS the per-user temporary
 * folder (`getconf DARWIN_USER_TEMP_DIR`: emptied at boot, its daily cleanup removes no links), elsewhere
 * `$XDG_RUNTIME_DIR` when it is an absolute path; else `undefined`.
 */
async function linkFolder(): Promise<string | undefined> {
	if (process.platform === "darwin") return join(await darwinUserTemp(), "pi");
	const runtime = process.env.XDG_RUNTIME_DIR;
	// A trust boundary: the environment.
	return runtime !== undefined && isAbsolute(runtime) ? join(runtime, "pi") : undefined;
}

/** A process value, not a cache an owner could drop: asked once, a failure kept (no fallback to `TMPDIR`). */
let userTemp: Promise<string> | undefined;

/** macOS's per-user temporary folder, private to the user whatever the environment says. */
function darwinUserTemp(): Promise<string> {
	userTemp ??= promisify(execFile)("/usr/bin/getconf", ["DARWIN_USER_TEMP_DIR"], { encoding: "utf8" }).then(
		({ stdout }) => {
			const said = stdout.trim();
			// A trust boundary: another program's output.
			if (!said.startsWith("/")) throw new Error(`pi-roam: getconf DARWIN_USER_TEMP_DIR said "${said}"`);
			return said;
		},
	);
	return userTemp;
}

/**
 * Sends `request` to the holder at `path` and reads its answer, within `ms` from now (at least 1 ms): `none` when
 * nobody holds it (also a holder that went away before it answered), `silent` when it did not answer in time; on
 * Windows `unproven` when the holder could not prove it is this Pi's (`local-pipe.ts`).
 */
export function exchange(path: string, request: unknown, ms = ASK_MS, naming = PI_ROAM_PIPES): Promise<Reply<unknown>> {
	return process.platform === "win32"
		? exchangePipe(path, request, ms, naming)
		: exchangeSocketFile(path, request, ms);
}

/** `exchange` on POSIX: the request, then the answer, on the socket file (through its short link when too long). */
async function exchangeSocketFile(path: string, request: unknown, ms: number): Promise<Reply<unknown>> {
	return conversation(await socketAddress(path), JSON.stringify(request), (line) => answered(line, path), ms);
}

/**
 * `exchange` on Windows (`local-pipe.ts`): `provenExchange`, and once more when its holder could not prove itself, both
 * within `ms`: a key read just before a restart wrote a new one, or before the holder wrote its first, is read again.
 */
async function exchangePipe(path: string, request: unknown, ms: number, naming: PipeNaming): Promise<Reply<unknown>> {
	const deadline = Date.now() + ms;
	const reply = await provenExchange(path, request, ms, naming);
	return reply.kind === "unproven" ? provenExchange(path, request, deadline - Date.now(), naming) : reply;
}

/**
 * One connection to the channel's pipe: the client's nonce, the holder's proof for it under the key the data directory
 * holds, and only then the request and its answer.
 */
async function provenExchange(path: string, request: unknown, ms: number, naming: PipeNaming): Promise<Reply<unknown>> {
	const key = await readKey(path);
	const nonce = newNonce();
	let proven = false;
	return conversation(
		pipeOf(path, naming),
		nonce,
		(line) => {
			if (proven) return answered(line, path);
			if (key === undefined || !isProof(line, key, nonce, naming))
				return { kind: "reply", reply: { kind: "unproven" } };
			proven = true;
			return { kind: "send", line: JSON.stringify(request) };
		},
		ms,
	);
}

/** What a client does with a holder's line: send the next line, or end with its reply. */
type Turn =
	| { readonly kind: "send"; readonly line: string }
	| { readonly kind: "reply"; readonly reply: Reply<unknown> };

/** The holder's answer line `line` as the reply it ends with; one that is no JSON rejects, naming `path`. */
function answered(line: string, path: string): Turn {
	// A trust boundary: the answer of a process of the owner's (the socket's directory is private; a pipe's holder proved
	// itself).
	try {
		return { kind: "reply", reply: { kind: "answered", answer: JSON.parse(line) } };
	} catch {
		throw new Error(`pi-roam: ${path} answered no JSON`);
	}
}

/**
 * Connects to `address`, writes `opening` as a line, and hands each line the holder writes to `turn` until it ends with
 * a reply, within `ms` from now (at least 1 ms): `none` when nobody holds it (also a holder that went away before it
 * answered), `silent` when it did not end in time. A throw of `turn` rejects.
 */
function conversation(
	address: string,
	opening: string,
	turn: (line: string) => Turn,
	ms: number,
): Promise<Reply<unknown>> {
	return new Promise((resolve, reject) => {
		const socket = connect(address);
		// One deadline for the whole answer: a socket's own timeout restarts with every chunk.
		const timer = setTimeout(
			() => {
				resolve({ kind: "silent" });
				socket.destroy();
			},
			Math.max(1, ms),
		);
		// Decoded across chunks: a character split between two reads stays whole.
		socket.setEncoding("utf8");
		let text = "";
		socket.once("connect", () => socket.write(`${opening}\n`));
		socket.on("data", (chunk: string) => {
			text += chunk;
			for (let end = text.indexOf("\n"); end >= 0; end = text.indexOf("\n")) {
				const line = text.slice(0, end);
				text = text.slice(end + 1);
				let next: Turn;
				try {
					next = turn(line);
				} catch (error) {
					socket.destroy();
					reject(error);
					return;
				}
				if (next.kind === "reply") {
					socket.destroy();
					resolve(next.reply);
					return;
				}
				socket.write(`${next.line}\n`);
			}
		});
		socket.once("error", (error: NodeJS.ErrnoException) => {
			if (NOBODY.has(error.code ?? "") || GONE.has(error.code ?? "")) resolve({ kind: "none" });
			else reject(error);
		});
		// After an answer or the deadline this settles nothing; before them, the holder went away.
		socket.once("close", () => {
			clearTimeout(timer);
			resolve({ kind: "none" });
		});
	});
}

/** A connect's errors that mean nobody holds the socket: no file, a file nobody listens on, or no socket there. */
const NOBODY = new Set(["ENOENT", "ECONNREFUSED", "ENOTSOCK"]);

/** A connection's errors that mean its holder went away before it answered. */
const GONE = new Set(["ECONNRESET", "EPIPE"]);

/**
 * `exchange`, its answer checked: a trust boundary, the answer of a process of the owner's whose pids are signalled.
 */
async function known<A>(
	path: string,
	request: unknown,
	ms: number,
	is: (answer: unknown) => answer is A,
): Promise<Reply<A>> {
	const reply = await exchange(path, request, ms);
	if (reply.kind !== "answered") return reply;
	if (is(reply.answer)) return { kind: "answered", answer: reply.answer };
	throw new Error(`pi-roam: ${path} answered ${JSON.stringify(reply.answer).slice(0, 200)}`);
}

/**
 * `server` listening on a temporary name beside `path`, renamed into place under the guard unless a live process
 * holds `path`: the identity of the file it placed, or `undefined` (held). `server` is closed again on every other way
 * out (held, a failure, the guard's deadline), ending `open`.
 */
async function placed(
	server: Server,
	open: ReadonlySet<Socket>,
	path: string,
	context: Context,
): Promise<{ readonly ino: number; readonly dev: number } | undefined> {
	const temporary = join(dirname(path), `.${randomBytes(9).toString("base64url")}`);
	await listen(server, await socketAddress(temporary));
	try {
		// A crash while it is held leaves the guard free (the kernel owns it) and at most the
		// temporary file, which nobody takes (left there: see the header).
		const guard = await guardOf(path, context);
		try {
			if (await heldAt(path)) {
				await closed(server, open);
				return undefined;
			}
			const own = await lstat(temporary);
			// Replaces a killed holder's file at once: no moment without a socket at the path, nobody else's removed.
			await rename(temporary, path);
			return own;
		} finally {
			await guard.release();
		}
	} catch (error) {
		await closed(server, open);
		throw error;
	}
}

/** The take guard of `path`, within `GUARD_MS`; `context`'s abort rejects. */
async function guardOf(path: string, context: Context) {
	const deadline = AbortSignal.timeout(GUARD_MS);
	try {
		return await processLock(`pi-roam-socket:${path}`, withAbortSignal(deadline, context));
	} catch (error) {
		if (!deadline.aborted || context.abortSignal?.aborted === true) throw error;
		throw new Error(
			`pi-roam: the take guard of ${path} stayed held for ${GUARD_MS / 1000} s: another process holds it (on Linux and Android any local user can)`,
		);
	}
}

/** Whether a live process holds the socket file at `path`; a file there that is no socket is refused, not removed. */
async function heldAt(path: string): Promise<boolean> {
	const found = await lstat(path).catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return undefined;
		throw error;
	});
	if (found === undefined) return false;
	if (!found.isSocket()) throw new Error(`pi-roam: ${path} is not a socket; remove it if no Pi runs there`);
	const address = await socketAddress(path);
	return new Promise<boolean>((resolve, reject) => {
		const socket = connect(address);
		socket.once("connect", () => {
			socket.destroy();
			resolve(true);
		});
		// On macOS and the BSDs a holder whose accept queue is full refuses too; Linux says `EAGAIN`.
		socket.once("error", (error: NodeJS.ErrnoException) => {
			if (error.code === "ECONNREFUSED" || error.code === "ENOENT") resolve(false);
			else reject(error);
		});
	});
}

/** Closes `server` (libuv removes the name it listened on) and ends its open connections. */
function closed(server: Server, open: ReadonlySet<Socket>): Promise<void> {
	return new Promise<void>((resolve) => {
		server.close(() => resolve());
		for (const socket of open) socket.destroy();
	});
}

/**
 * Reads one JSON line from `socket` (`text`: what was read of it already), writes `answer`'s answer as one line, and
 * ends it.
 */
function answerOn(socket: Socket, answer: Answer, text = ""): void {
	readLine(
		socket,
		(line) => {
			// A trust boundary: a request of a process of the owner's; `answer` checks its shape.
			let request: unknown;
			try {
				request = JSON.parse(line);
			} catch {
				socket.end(`${JSON.stringify({ kind: "invalid" })}\n`);
				return;
			}
			answer(request).then(
				(value) => socket.end(`${lineOf(value)}\n`),
				(error: unknown) => socket.end(`${lineOf({ kind: "failed", error: String(error) })}\n`),
			);
		},
		text,
	);
}

/**
 * Answers on a pipe (`local-pipe.ts`): the client's nonce first, the proof for it once `key` is written, then the
 * request as `answerOn` answers it. A first line that is no nonce, or a key that was never written, ends the
 * connection unanswered. The client writes its request only after the proof, so nothing comes while the key is awaited.
 */
function provenOn(socket: Socket, key: Promise<string>, answer: Answer): void {
	readLine(socket, (nonce, rest) => {
		if (!isNonce(nonce)) {
			socket.destroy();
			return;
		}
		key.then(
			(written) => {
				socket.write(`${proofOf(written, nonce)}\n`);
				answerOn(socket, answer, rest);
			},
			() => socket.destroy(),
		);
	});
}

/**
 * Hands `then` the next line of `socket` (after `text`, read of it already) and what was read past it, then stops
 * listening: the next reader takes over from there.
 */
function readLine(socket: Socket, then: (line: string, rest: string) => void, text = ""): void {
	// Decoded across chunks: a character split between two reads stays whole.
	socket.setEncoding("utf8");
	let read = text;
	const split = (): boolean => {
		const end = read.indexOf("\n");
		if (end < 0) return false;
		socket.removeListener("data", onData);
		then(read.slice(0, end), read.slice(end + 1));
		return true;
	};
	const onData = (chunk: string): void => {
		read += chunk;
		split();
	};
	if (!split()) socket.on("data", onData);
}

/**
 * `value` as one JSON line, or a `failed` answer when it is no JSON (a plugin's command answered a cycle, a BigInt).
 */
function lineOf(value: unknown): string {
	try {
		return JSON.stringify(value);
	} catch (error) {
		return JSON.stringify({ kind: "failed", error: `the answer is no JSON: ${String(error)}` });
	}
}

/** Makes `server` listen on `address`. */
function listen(server: Server, address: string): Promise<void> {
	return new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(address, () => {
			server.removeListener("error", reject);
			resolve();
		});
	});
}

/**
 * Whether `value` is one of the server's answers, its pids and port numbers ones that can be; a running one's `failing`
 * a list of names where it is there (an earlier build's has none).
 */
function isServerAnswer(value: unknown): value is AnsweredServer {
	const answer = value as Record<string, unknown> | null;
	if (typeof answer !== "object" || answer === null) return false;
	switch (answer.kind) {
		case "starting":
			return (
				isPid(answer.pid) &&
				isPids(answer.workers) &&
				(answer.step === undefined || typeof answer.step === "string")
			);
		case "running":
			return (
				isPid(answer.pid) &&
				isPids(answer.workers) &&
				Number.isInteger(answer.port) &&
				(answer.port as number) > 0 &&
				(answer.port as number) <= 65535 &&
				typeof answer.version === "string" &&
				(answer.build === undefined || answer.build === null || typeof answer.build === "string") &&
				typeof answer.startedAt === "number" &&
				(answer.host === undefined || isListenHost(answer.host)) &&
				(answer.publicHosts === undefined ||
					(Array.isArray(answer.publicHosts) &&
						answer.publicHosts.every((name: unknown) => typeof name === "string"))) &&
				(answer.failedStarts === undefined || isFailedStarts(answer.failedStarts)) &&
				(answer.failing === undefined ||
					(Array.isArray(answer.failing) && answer.failing.every((name: unknown) => typeof name === "string")))
			);
		case "answer":
			return Object.hasOwn(answer, "value");
		case "unknown":
			return typeof answer.name === "string";
		case "failed":
			return typeof answer.error === "string";
		case "invalid":
			return true;
		default:
			return false;
	}
}

/** Whether `value` is one of the supervisor's answers, its pids ones that can be. */
function isSupervisorAnswer(value: unknown): value is SupervisorAnswer {
	const answer = value as Record<string, unknown> | null;
	if (typeof answer !== "object" || answer === null) return false;
	switch (answer.kind) {
		case "supervising":
			return (
				isPid(answer.pid) &&
				(answer.server === null || isPid(answer.server)) &&
				(answer.command === undefined ||
					(Array.isArray(answer.command) && answer.command.every((word: unknown) => typeof word === "string")))
			);
		case "handed-over":
			return isPid(answer.pid);
		default:
			return answer.kind === "stopping" || answer.kind === "invalid";
	}
}

/** Whether `value` is a list of pids. */
function isPids(value: unknown): value is readonly number[] {
	return Array.isArray(value) && value.every(isPid);
}

/** Whether `value` can be another process's pid: an integer above 1 (never 0, -1 or init, which `kill` reads apart). */
function isPid(value: unknown): value is number {
	return Number.isInteger(value) && (value as number) > 1;
}

/**
 * Why an apply on `dataDir` gave no answer within `waited` ms (the command's line), from the server's `status` (if it
 * answered one): what the apply in flight waits on, since when.
 */
export function applyNotDone(dataDir: string, waited: number, status: ServerStatus | NoAnswer | undefined): string {
	const waiting = status?.kind === "running" ? status.applying : null;
	const what =
		waiting === null
			? "the server does not say what it waits on"
			: `it waits on ${waiting.on} since ${new Date(waiting.since).toISOString()}`;
	return `pi-roam: the apply on ${dataDir} did not finish within ${waited / 60_000} min; ${what}`;
}
