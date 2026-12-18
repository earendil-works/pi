import { type Connection, type Json, RemoteError } from "./connection.ts";
import { requireProfile } from "./terminal-profiles.ts";

/** Input larger than this goes to the daemon in several writes; frames are at most 16 MiB. */
const WRITE_CHUNK = 1024 * 1024;

/** Keeps a terminal's program running on the machine when the connection ends, for a later `attachTerminal`. */
export interface TerminalKeep {
	/** Who sees the terminal: `listTerminals`, `attachTerminal` and `closeTerminal` of the same scope. */
	scope: string;
	/** Any JSON value, reported by `listTerminals`. */
	tag?: unknown;
}

export interface TerminalOptions {
	/** Working directory of the program; it must exist. */
	cwd: string;
	/**
	 * Program and arguments, run as they are. Without `argv`, the terminal starts `profile`'s shell, else the machine's
	 * default profile (`TerminalProfiles.interactive`): on Unix `SHELL` (in `env` or the daemon's environment); on Windows
	 * PowerShell 7, else Windows PowerShell, else `ComSpec`.
	 */
	argv?: readonly string[];
	/**
	 * The id of the terminal profile to start (`TerminalProfile.id`), as a person starts it there: on Unix a login shell;
	 * Git Bash and other bash builds for Windows with `--login -i`. Not with `argv`; daemons with feature
	 * `terminalProfiles`. An id the machine lacks fails with `shell_unavailable`.
	 */
	profile?: string;
	/** Added to the daemon's environment, or the whole environment with `inheritEnv: false`. Set `TERM` here. */
	env?: Record<string, string>;
	inheritEnv?: boolean;
	cols: number;
	rows: number;
	/**
	 * Keep the program running when the connection ends (daemons with feature `keptPty`); the terminal's `kept` is
	 * its id.
	 */
	keep?: TerminalKeep;
	/** The terminal's raw output, in order, with the offset of its first byte in the terminal's output since start. */
	onData: (bytes: Uint8Array, offset: number) => void;
}

/** Where an attachment to a kept terminal starts. */
export interface TerminalAttached {
	/** The offset of the first byte it delivers: the requested one, or the oldest kept if that is later. */
	from: number;
	/** Bytes after the requested offset that are no longer kept. */
	skipped: number;
	/** The output's end when it attached: output before this offset is replay, from this offset on it is live. */
	end: number;
	cols: number;
	rows: number;
}

export interface AttachTerminalOptions {
	scope: string;
	/** The kept terminal's id (`RemoteTerminal.kept`, `KeptTerminal.id`). */
	id: string;
	/** Deliver output from this offset on (default 0: all that is kept). */
	from?: number;
	/** Output from `from` on, as for `openTerminal`. */
	onData: (bytes: Uint8Array, offset: number) => void;
}

/** A kept terminal as `listTerminals` reports it. */
export interface KeptTerminal {
	id: string;
	pid: number;
	/** The `tag` it was opened with; `null` without one. */
	tag: unknown;
	cols: number;
	rows: number;
	/** When it started, in milliseconds since the epoch. */
	startedAt: number;
	/** The offset after its last output byte. */
	end: number;
	/** The program's exit code; `null` while it runs. */
	exitCode: number | null;
}

/**
 * What is in front of a terminal: its program itself (a shell at its prompt), a job the program started (its process
 * group id, and its leader's name if the system tells), or `unknown` where the system can't tell (Windows, which has no
 * process groups): a job may be running there.
 */
export type TerminalForeground =
	| { kind: "program" }
	| { kind: "job"; pid: number; name?: string }
	| { kind: "unknown" };

/** Where a terminal's request runs, for its follow-up requests. */
interface TerminalRequest {
	connection: Connection;
	id: number;
	session: number;
	abort: AbortController;
	/** The kept terminal's scope and id. */
	kept?: { scope: string; id: string };
}

/**
 * A program running in a pseudo-terminal of a pi-env daemon. An unkept terminal ends when the program exits, `close()`
 * kills it, or the connection is lost (the daemon then kills it). A kept terminal's program keeps running when the
 * attachment ends (`detach()`, a lost connection); `close()` kills it.
 */
export class RemoteTerminal {
	readonly pid: number;
	/** A kept terminal's id. */
	readonly kept?: string;
	/** Where an attachment of `attachTerminal` started. */
	readonly attached?: TerminalAttached;
	/**
	 * The exit code, once the program ended and its output was delivered; rejects with the daemon's error: code
	 * `aborted` after `detach()` (and after `close()` of an unkept terminal), `ECONNRESET` when a kept terminal's holder
	 * died before its program.
	 */
	readonly exited: Promise<number>;
	readonly #request: TerminalRequest;

	constructor(request: TerminalRequest, pid: number, exited: Promise<number>, attached?: TerminalAttached) {
		this.#request = request;
		this.pid = pid;
		this.exited = exited;
		if (request.kept) this.kept = request.kept.id;
		if (attached) this.attached = attached;
	}

	/** Send input; once the terminal has ended, input is dropped. */
	write(data: Uint8Array | string): void {
		const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
		for (let offset = 0; offset < bytes.length; offset += WRITE_CHUNK) {
			this.#send("ptyWrite", {}, bytes.subarray(offset, offset + WRITE_CHUNK));
		}
	}

	/** Change the size; the program receives `SIGWINCH` (on Windows, a console buffer size event). */
	resize(cols: number, rows: number): void {
		this.#send("ptyResize", { cols, rows });
	}

	/**
	 * Kill the program and everything in its session. A kept terminal is closed for good (`closeTerminal`): `exited`
	 * then resolves with the killed program's exit code once its output was delivered. This call does not wait for
	 * confirmation. For teardown, `await closeTerminal(connection, scope, id)` before closing the connection.
	 */
	close(): void {
		const { connection, kept, abort } = this.#request;
		if (kept === undefined) abort.abort();
		else void closeTerminal(connection, kept.scope, kept.id).catch(() => {});
	}

	/** End this attachment; a kept terminal's program keeps running. An unkept terminal is killed, as by `close()`. */
	detach(): void {
		this.#request.abort.abort();
	}

	/**
	 * What is in the terminal's foreground: the program itself, a job it started (what a shell runs, such as an
	 * editor), or `unknown` (Windows). Rejects once the terminal has ended.
	 */
	async foreground(): Promise<TerminalForeground> {
		const { connection, id, session } = this.#request;
		const reply = await connection.request("ptyForeground", { target: id }, { session });
		// Wire input, as docs/protocol.md has it.
		const front = reply.json as { kind: "program" | "unknown" } | { kind: "job"; pid: number; name: string | null };
		if (front.kind !== "job") return { kind: front.kind };
		return { kind: "job", pid: front.pid, ...(front.name ? { name: front.name } : {}) };
	}

	#send(op: string, json: Json, payload?: Uint8Array): void {
		const { connection, id, session } = this.#request;
		connection
			.request(op, { ...json, target: id }, { session, ...(payload ? { payload } : {}) })
			// A terminal that ended or a lost connection: `exited` reports it.
			.catch(() => {});
	}
}

/**
 * Fails with `not_supported` when the daemon cannot run terminals: a Windows daemon released before them (feature
 * `pty`; Unix daemons always could).
 */
async function requireTerminals(connection: Connection): Promise<void> {
	const info = await connection.info();
	if (info.os === "windows" && !info.features?.includes("pty")) {
		throw new RemoteError({
			code: "not_supported",
			message: "The pi-env daemon cannot run terminals on Windows; update it",
		});
	}
}

/** Fails with `not_supported` when the daemon was released before kept terminals (on Windows, before Windows' ones). */
async function requireKept(connection: Connection): Promise<void> {
	if (!(await connection.info()).features?.includes("keptPty")) {
		throw new RemoteError({
			code: "not_supported",
			message: "The pi-env daemon cannot keep terminals; update it",
		});
	}
}

/**
 * Run `op` (`pty` or `ptyAttach`) and resolve with its terminal once `started` or `attached` arrives. Output offsets of
 * unkept terminals are counted here; kept terminals' come from the daemon.
 */
function follow(
	connection: Connection,
	op: string,
	json: Json,
	onData: (bytes: Uint8Array, offset: number) => void,
	scope: string | undefined,
): Promise<RemoteTerminal> {
	const abort = new AbortController();
	const started = Promise.withResolvers<RemoteTerminal>();
	let request: { id: number; session: number } | undefined;
	let counted = 0;
	const exited = connection
		.request(op, json, {
			signal: abort.signal,
			onStart: (id, session) => {
				request = { id, session };
			},
			onEvent: (event, payload) => {
				if (event.kind === "output") {
					const offset = typeof event.offset === "number" ? event.offset : counted;
					counted = offset + payload.length;
					onData(payload, offset);
					return;
				}
				if ((event.kind !== "started" && event.kind !== "attached") || request === undefined) return;
				const id = typeof event.kept === "string" ? event.kept : json.id;
				const terminal: TerminalRequest = {
					connection,
					...request,
					abort,
					...(scope !== undefined && typeof id === "string" ? { kept: { scope, id } } : {}),
				};
				const attached =
					event.kind === "attached"
						? {
								from: Number(event.from),
								skipped: Number(event.skipped),
								end: Number(event.end),
								cols: Number(event.cols),
								rows: Number(event.rows),
							}
						: undefined;
				started.resolve(new RemoteTerminal(terminal, Number(event.pid), exited, attached));
			},
		})
		.then((reply) => Number(reply.json.exitCode));
	// Failing before it started rejects the open; afterwards, `exited` carries it.
	exited.catch(started.reject);
	return started.promise;
}

/**
 * Start a program in a new pseudo-terminal of the daemon behind `connection`. Fails with `not_supported` when the
 * daemon cannot run terminals (a Windows daemon released before them), with `keep` cannot keep them, or with `profile`
 * has no terminal profiles.
 */
export async function openTerminal(connection: Connection, options: TerminalOptions): Promise<RemoteTerminal> {
	if (options.keep) await requireKept(connection);
	else await requireTerminals(connection);
	if (options.profile !== undefined) await requireProfile(connection, options.profile);
	const json: Json = {
		cwd: options.cwd,
		...(options.argv === undefined ? {} : { argv: options.argv }),
		...(options.profile === undefined ? {} : { profile: options.profile }),
		...(options.env === undefined ? {} : { env: options.env }),
		...(options.inheritEnv === undefined ? {} : { inheritEnv: options.inheritEnv }),
		cols: options.cols,
		rows: options.rows,
		...(options.keep
			? { keep: { scope: options.keep.scope, ...(options.keep.tag === undefined ? {} : { tag: options.keep.tag }) } }
			: {}),
	};
	return follow(connection, "pty", json, options.onData, options.keep?.scope);
}

/**
 * Attach to a kept terminal: the kept output from `from` on, then live output, until the program ended and its output
 * was delivered. Fails with `ENOENT` for an unknown id, `not_supported` when the daemon cannot keep terminals.
 */
export async function attachTerminal(connection: Connection, options: AttachTerminalOptions): Promise<RemoteTerminal> {
	await requireKept(connection);
	const json: Json = { scope: options.scope, id: options.id, from: options.from ?? 0 };
	return follow(connection, "ptyAttach", json, options.onData, options.scope);
}

/** The kept terminals of `scope`, oldest first, ended ones included until they are closed. */
export async function listTerminals(connection: Connection, scope: string): Promise<KeptTerminal[]> {
	await requireKept(connection);
	const reply = await connection.request("ptyList", { scope });
	return reply.json.terminals as KeptTerminal[];
}

/** Kill a kept terminal's program and everything in its session, and forget its output; `ENOENT` for an unknown id. */
export async function closeTerminal(connection: Connection, scope: string, id: string): Promise<void> {
	await requireKept(connection);
	await connection.request("ptyClose", { scope, id });
}
