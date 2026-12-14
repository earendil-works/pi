// The terminals host on the server (`TerminalHost`, one per Pi, held for the plugin's life): every terminal of every
// session as a `RunningTerminal`, each attached to its machine's kept terminal (pi-env keeps the program, not the
// connection: `MachineHost.terminals`, reached through the keeper). At its start (the server's, or a reload of this
// plugin) it reads the stored terminals and reattaches each from offset 0, replaying the machine's kept output into a
// fresh headless terminal; one whose kept terminal is gone is marked ended. A lost attachment (a dropped connection, a
// machine offline) is tried again, continuing where the output stopped, backing off while the machine can't be
// reached. It follows each session holding terminals: archived or removed (the server gets nothing there any more,
// confirmed by `Things.archivedOf`), the session's programs are killed and its rows deleted. Its own objects reach it
// through the plugin's registry `RunningTerminals`; each session's screens (title, reachability, last output) are
// watched on the host itself (`watchScreens`), every held terminal's until its row goes, an ended one's title kept.

import {
	BACKGROUND_CONTEXT,
	type Caller,
	ChordError,
	type ComposeContext,
	type Ctx,
	contribute,
	epochNow,
	type FacetHost,
	type FolderPath,
	invalid,
	type P4Principal,
	type Reference,
	type RegistryTable,
	type RegistryValue,
	reportError,
	type SessionId,
	until,
	untilAborted,
	uuidv7,
	type Writable,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { LocationInput } from "@earendil-works/p4/v1/harness";
import {
	callerKey,
	type FileError,
	placedFolder,
	type RemoteTerminal,
	SessionAccess,
	Things,
} from "@earendil-works/p4/v1/server";
import {
	type KeptTerminals,
	MachineConnections,
	type MachineHost,
	type MachineKeep,
	reachMachine,
} from "@earendil-works/p4/v1/server/environments";
import type { TerminalId } from "./contract.ts";
import type { Ghostty } from "./ghostty.ts";
import { loadGhostty } from "./ghostty-wasm.ts";
import { type KeptTag, tagOf } from "./kept-tag.ts";
import { messages } from "./messages.ts";
import type { TerminalScreen } from "./own.ts";
import { terminalsPlugin } from "./plugin.ts";
import { RunningTerminal } from "./running.ts";
import { type CallResult, noTerminal, type StoredTerminal, TerminalsStore } from "./store.ts";

/** A terminal to open: where, its name (`""`: none), who opens it, its first size and the opener's light or dark. */
export type Opening = {
	readonly session: SessionId;
	/** Where it opens, as asked: placed on its machine before its row is written (the machine's spelling is stored). */
	readonly location: LocationInput;
	readonly name: string;
	readonly opener: Caller;
	readonly cols: number;
	readonly rows: number;
	readonly scheme: "light" | "dark";
};

/** The host as the plugin's objects reach it: live, or restarting (a reload). */
export type RunningTerminals = { readonly kind: "live"; readonly host: TerminalHost } | { readonly kind: "restarting" };

/** The host's one contribution: a new value once it is live (a session's screens are watched on the host itself). */
export const RunningTerminalsRegistry = terminalsPlugin.registry<RunningTerminals, RunningTerminals>("running", {
	version: 1,
});

/** The host's object: it holds the terminals for its life (no members: the plugin reaches it through the registry). */
export const TerminalHostObject = terminalsPlugin.local("host", { version: 1, params: {}, members: {} });

/** Serves the host on `host`, the registry with it, and holds the host for the plugin's life. */
export function serveHost(host: FacetHost<P4Principal>): void {
	host.serve(RunningTerminalsRegistry, { compose: theHost });
	host.serve(TerminalHostObject, (_params, self) => {
		const terminals = new TerminalHost(
			self.get(TerminalsStore, {}),
			self.get(Things, {}),
			self.registry(MachineConnections),
			self.writable<RunningTerminals>(RESTARTING),
		);
		self.contribute(RunningTerminalsRegistry, terminals.published);
		// The host's work runs under this call's ctx for the object's life: its holds go with it.
		self.onLive(async (ctx) => {
			// Its end stops the host at once: its holds and the writable end with the attempt, before the native's close.
			ctx.abortSignal?.addEventListener("abort", () => terminals.stop(), { once: true });
			await terminals.start(ctx);
			// Until the attempt ends (also one that ended while the host started: its abort is already in).
			await untilAborted(ctx);
		});
		self.open(
			async () => terminals,
			(opened) => opened.stop(),
		);
		return {};
	});
	contribute(host, terminalsPlugin.id("host-held"), (self) => void self.get(TerminalHostObject, {}));
}

const RESTARTING: RunningTerminals = { kind: "restarting" };

/** The registry's value: the host's one contribution, or `RESTARTING` while it is not live (a reload). */
function theHost(table: RegistryTable<RunningTerminals>, { report }: ComposeContext): RunningTerminals {
	const [first, ...more] = table;
	if (more.length > 0) {
		report({ message: "only the terminals plugin's host gives this", plugins: table.map(({ plugin }) => plugin) });
	}
	return first?.value ?? RESTARTING;
}

/**
 * The host while live, else the refusal of a call made while it restarts: `unavailable`, a passing state the caller
 * tries again after (a terminal's view reconnects), never a refusal for good (`invalid`, `forbidden`, `gone`).
 */
export function liveHost(running: RunningTerminals): TerminalHost {
	if (running.kind === "live") return running.host;
	throw new ChordError({
		code: "unavailable",
		message: "terminals: the terminals restart; try again",
		details: { message: messages.message("restarting") },
	});
}

/** How long a reattach waits after a failure at first; it doubles up to `RETRY_MAX_MS`. */
const RETRY_FIRST_MS = 1000;

/** The longest a reattach waits between tries: a machine back online is found within it. */
const RETRY_MAX_MS = 30_000;

/** A session the host follows: its terminals' ids, and the end of its archive watch. */
type FollowedSession = { readonly terminals: Set<TerminalId>; readonly watch: AbortController };

/** Every terminal the server holds, for one life of the host object. */
export class TerminalHost {
	readonly #store: Reference<typeof TerminalsStore>;
	readonly #things: Reference<typeof Things>;
	readonly #keep: RegistryValue<MachineKeep>;
	readonly published: Writable<RunningTerminals>;
	readonly #terminals = new Map<TerminalId, RunningTerminal>();
	readonly #sessions = new Map<SessionId, FollowedSession>();
	readonly #retries = new Map<TerminalId, { timer: ReturnType<typeof setTimeout>; delay: number }>();
	/**
	 * Keep the last connection even after exit: once the session is archived, we can no longer look up its machine
	 * to close the holder that keeps the output.
	 */
	readonly #through = new Map<TerminalId, KeptTerminals>();
	/** The agents' keyed calls running now, by session and key: a rerun meanwhile waits for the first. */
	readonly #calls = new Map<SessionId, Map<string, Promise<CallResult>>>();
	/** Who watches each session's screens (`watchScreens`). */
	readonly #screenWatchers = new Map<SessionId, Set<() => void>>();
	#ghostty: Promise<Ghostty> | undefined;
	#scope: string | undefined;
	#ctx: Ctx | undefined;
	#stopped = false;

	constructor(
		store: Reference<typeof TerminalsStore>,
		things: Reference<typeof Things>,
		keep: RegistryValue<MachineKeep>,
		published: Writable<RunningTerminals>,
	) {
		this.#store = store;
		this.#things = things;
		this.#keep = keep;
		this.published = published;
	}

	/** Starts under `ctx` (the object's life): reads the stored terminals, reattaches each, and goes live. */
	async start(ctx: Ctx): Promise<void> {
		this.#ctx = ctx;
		this.#scope = `${terminalsPlugin.id("kept")}:${await this.#things.pi({}, ctx)}`;
		const rows: StoredTerminal[] = [];
		let after: string | undefined;
		do {
			const page = await this.#store.stored.all.page({}, 100, ctx, after === undefined ? {} : { after });
			rows.push(...page.items);
			after = page.next;
		} while (after !== undefined);
		// The wasm is loaded at the first terminal: a Pi without any never loads it.
		const ghostty = rows.length === 0 ? undefined : await this.#vtModule();
		// Ended while it read: nothing is held, nothing published.
		if (this.#stopped) return;
		for (const row of rows) {
			if (ghostty !== undefined) this.#background("reattaching", this.#reattach(this.#hold(row, ghostty), "fresh"));
		}
		this.published.set({ kind: "live", host: this });
	}

	/**
	 * Lets every terminal go (the object's end): attachments end, programs run on; nothing is published after it. Once:
	 * a second call does nothing.
	 */
	stop(): void {
		if (this.#stopped) return;
		this.#stopped = true;
		for (const { timer } of this.#retries.values()) clearTimeout(timer);
		this.#retries.clear();
		for (const { watch } of this.#sessions.values()) watch.abort();
		this.#sessions.clear();
		for (const running of this.#terminals.values()) {
			running.attachment?.detach();
			running.release();
		}
		this.#terminals.clear();
		this.#through.clear();
	}

	/** The kept terminals' scope of this Pi on every machine. */
	get scope(): string {
		return this.#scopeOf();
	}

	/** Terminal `terminal` of any session, while a row holds it. */
	held(terminal: TerminalId): RunningTerminal | undefined {
		return this.#terminals.get(terminal);
	}

	/** Session `session`'s terminal `terminal`; none when it has no such terminal. */
	find(session: SessionId, terminal: TerminalId): RunningTerminal | undefined {
		const running = this.#terminals.get(terminal);
		return running?.row.session === session ? running : undefined;
	}

	/**
	 * Session `session`'s screens as `Terminals.screens` lists them: every terminal a row holds, an ended one with the
	 * title it had last, by terminal id.
	 */
	screensOf(session: SessionId): TerminalScreen[] {
		return this.ofSession(session)
			.map((running) => running.screen())
			.sort((a, b) => (a.terminal < b.terminal ? -1 : a.terminal > b.terminal ? 1 : 0));
	}

	/** Calls `changed` at each change of session `session`'s screens until the answer is called. */
	watchScreens(session: SessionId, changed: () => void): () => void {
		let watchers = this.#screenWatchers.get(session);
		if (watchers === undefined) {
			watchers = new Set();
			this.#screenWatchers.set(session, watchers);
		}
		const own = watchers;
		own.add(changed);
		return () => {
			own.delete(changed);
			if (own.size === 0 && this.#screenWatchers.get(session) === own) this.#screenWatchers.delete(session);
		};
	}

	/** Session `session`'s terminals, oldest first. */
	ofSession(session: SessionId): readonly RunningTerminal[] {
		const ids = this.#sessions.get(session)?.terminals;
		if (ids === undefined) return [];
		return [...ids]
			.map((terminal) => this.#terminals.get(terminal))
			.filter((running) => running !== undefined)
			.sort((a, b) => a.row.openedAt - b.row.openedAt);
	}

	/**
	 * Opens a terminal as `opening` says: its row first (numbered), then its program on the machine, kept; refused,
	 * and its row removed, when the machine can't be reached or can't keep terminals. Under the host's own context: a
	 * caller giving up halfway (a worker's restart) leaves no half-opened terminal.
	 */
	async open(opening: Opening): Promise<RunningTerminal> {
		const ctx = this.#own();
		const { session, name, opener, cols, rows, scheme } = opening;
		const at = await this.#terminalHost(session, opening.location.machine, ctx);
		const { terminals } = at;
		const placed = await placedFolder(at.env, opening.location.folder, ctx);
		if (!placed.ok) throw unplaced(opening.location.folder, placed.error);
		const location = { machine: opening.location.machine, folder: placed.value };
		const ghostty = await this.#vtModule();
		// A terminal's id is made here.
		const terminal = uuidv7() as TerminalId;
		const row = await this.#store.insert({ session, terminal, name, location, opener }, ctx);
		ctx.abortSignal?.throwIfAborted();
		const running = this.#hold(row, ghostty, { cols, rows });
		this.#tell(session);
		let remote: RemoteTerminal | undefined;
		try {
			const early = new Early(running);
			remote = await terminals.open({
				cwd: location.folder,
				env: {
					TERM: "xterm-256color",
					COLORTERM: "truecolor",
					// Light or dark for programs that only read their environment.
					COLORFGBG: scheme === "dark" ? "15;0" : "0;15",
				},
				cols,
				rows,
				keep: { scope: this.#scopeOf(), tag: tagFor(row) },
				onData: early.onData,
			});
			// The kept id comes with every started kept terminal.
			await this.#recordKept(running, terminals, remote.kept as string, ctx);
			if (running.closed) throw noTerminal(session, terminal);
			running.attached(remote, { kind: "continued", from: 0, liveFrom: 0, cols, rows });
			early.flush();
			this.#follow(running, remote);
			return running;
		} catch (error) {
			// Until attached, even a failed store write leaves the machine sending output to Early.
			remote?.detach();
			if (!running.closed) {
				await this.#dispose(running, ctx);
				await this.#store.remove({ session, terminal }, ctx);
			}
			throw refusalOf(error);
		}
	}

	/**
	 * Closes `running` (a person's Kill, an agent's close): its program killed first, then its row removed; under the
	 * host's own context, as `open`. A kill the machine refuses or can't be reached for refuses the close: the program
	 * may still run, so the terminal and its row stay for another try. A program already gone (`ENOENT`) is closed. One
	 * not started yet (no kept id: its open still under way) is let go first, and its open kills it on arrival.
	 */
	async close(running: RunningTerminal): Promise<void> {
		const ctx = this.#own();
		if (running.row.kept === "") await this.#dispose(running, ctx);
		else {
			await this.#killFor(running.row, this.#through.get(running.row.terminal), ctx);
			this.#let(running);
		}
		const { session, terminal } = running.row;
		await this.#store.remove({ session, terminal }, ctx);
	}

	/**
	 * The agents' call `key` in `session` done once: `effect`'s result, stored. A call with a key seen before answers
	 * the stored result, or waits for the first while it runs (a worker's restart reruns its tool calls while the server
	 * goes on); one begun by an earlier host whose effect never finished (a restart of the server or a reload of this
	 * plugin cut it off) is refused. `effect` runs under the host's own context: its caller giving up doesn't cut it.
	 */
	once(session: SessionId, key: string, effect: (ctx: Ctx) => Promise<CallResult>): Promise<CallResult> {
		let calls = this.#calls.get(session);
		if (calls === undefined) {
			calls = new Map();
			this.#calls.set(session, calls);
		}
		const first = calls.get(key);
		if (first !== undefined) return first;
		const ctx = this.#own();
		const call = (async (): Promise<CallResult> => {
			const begun = await this.#store.beginCall({ session, key }, ctx);
			if (begun.kind === "done") return begun.result;
			if (begun.kind === "begun") throw interrupted();
			try {
				const result = await effect(ctx);
				await this.#store.endCall({ session, key, result }, ctx);
				return result;
			} catch (error) {
				await this.#store.dropCall({ session, key }, ctx);
				throw error;
			}
		})();
		const own = calls;
		own.set(key, call);
		const forget = () => {
			own.delete(key);
			if (own.size === 0 && this.#calls.get(session) === own) this.#calls.delete(session);
		};
		void call.then(forget, forget);
		return call;
	}

	/** Renames `running` (`""`: no name). */
	async rename(running: RunningTerminal, name: string, ctx: Ctx): Promise<void> {
		const { session, terminal } = running.row;
		await this.#store.rename({ session, terminal, name }, ctx);
		running.row = { ...running.row, name };
	}

	/** Machine `machine`'s home folder as the server reaches it from `session`; refused when it can't be reached. */
	async homeOf(session: SessionId, machine: MachineId, ctx: Ctx): Promise<FolderPath> {
		return (await this.#reach(session, machine, ctx)).home;
	}

	/** Moves the agents' read cursor of `running` to `readAt`. */
	async readTo(running: RunningTerminal, readAt: number, ctx: Ctx): Promise<void> {
		if (readAt <= running.row.readAt) return;
		running.row = { ...running.row, readAt };
		const { session, terminal } = running.row;
		await this.#store.setReadAt({ session, terminal, readAt }, ctx);
	}

	/** The name of the job in front of `running`'s shell while one runs (`process <pid>` when unnamed). */
	async foreground(running: RunningTerminal): Promise<string | undefined> {
		const remote = running.attachment;
		if (remote === undefined || running.ended) return undefined;
		// A machine that can't tell (or a terminal that just ended): no job.
		const job = await remote.foreground().catch(() => undefined);
		return job === undefined ? undefined : (job.name ?? `process ${job.pid}`);
	}

	/** Holds `row` as a running terminal, at `size` until its machine says its own; follows its session. */
	#hold(row: StoredTerminal, ghostty: Ghostty, size = DEFAULT_SIZE): RunningTerminal {
		const running = new RunningTerminal(row, size, ghostty, { screenChanged: (changed) => this.#changed(changed) });
		this.#terminals.set(row.terminal, running);
		let followed = this.#sessions.get(row.session);
		if (followed === undefined) {
			followed = { terminals: new Set(), watch: new AbortController() };
			this.#sessions.set(row.session, followed);
			this.#background("following a session", this.#watchSession(row.session, followed.watch.signal));
		}
		followed.terminals.add(row.terminal);
		return running;
	}

	/** Lets `running` go: it closes, and its session is no longer followed once it has no terminal. */
	#let(running: RunningTerminal): void {
		const { session, terminal } = running.row;
		running.attachment?.detach();
		running.close();
		this.#terminals.delete(terminal);
		this.#through.delete(terminal);
		const retry = this.#retries.get(terminal);
		if (retry !== undefined) clearTimeout(retry.timer);
		this.#retries.delete(terminal);
		const followed = this.#sessions.get(session);
		followed?.terminals.delete(terminal);
		if (followed !== undefined && followed.terminals.size === 0) {
			followed.watch.abort();
			this.#sessions.delete(session);
		}
		this.#tell(session);
	}

	/**
	 * Give close the kept id before the store write can yield. A restart leaves the program for adoption;
	 * a close or archive that already removed its row leaves us responsible for closing it.
	 */
	async #recordKept(running: RunningTerminal, terminals: KeptTerminals, kept: string, ctx: Ctx): Promise<void> {
		const { session, terminal } = running.row;
		running.row = { ...running.row, kept };
		if (running.closed) {
			if (!this.#stopped) await this.#kill(running.row, terminals, ctx);
			return;
		}
		this.#through.set(terminal, terminals);
		await this.#store.setKept({ session, terminal, kept }, ctx);
	}

	/** Mark closed before yielding to a pending open, then close the holder even if its program has ended. */
	async #dispose(running: RunningTerminal, ctx: Ctx): Promise<void> {
		const through = this.#through.get(running.row.terminal);
		this.#let(running);
		if (running.row.kept !== "") await this.#kill(running.row, through, ctx);
	}

	/** Kills `row`'s program as best it can (an archive's cleanup): a failure is reported, never thrown. */
	async #kill(row: StoredTerminal, through: KeptTerminals | undefined, ctx: Ctx): Promise<void> {
		try {
			await this.#killFor(row, through, ctx);
		} catch (error) {
			reportError(`terminals: killing ${row.terminal}`, error, ctx);
		}
	}

	/**
	 * Kills `row`'s program, trying the last attachment's connection first (an archived session no longer reaches its
	 * machine); resolves once the machine closed it or said it is gone (`ENOENT`), else refuses: the machine can't be
	 * reached (`unreachable`'s words), keeps no terminals, or refused the close.
	 */
	async #killFor(row: StoredTerminal, through: KeptTerminals | undefined, ctx: Ctx): Promise<void> {
		const { kept } = row;
		if (through !== undefined) {
			try {
				await through.close(this.#scopeOf(), kept);
				return;
			} catch (error) {
				if (codeOf(error) === "ENOENT") return;
				// The keeper may have replaced this connection since the last attachment.
			}
		}
		const { terminals } = await this.#terminalHost(row.session, row.location.machine, ctx);
		try {
			await terminals.close(this.#scopeOf(), kept);
		} catch (error) {
			if (codeOf(error) !== "ENOENT") throw killRefused(row.location.machine, error);
		}
	}

	/**
	 * Attaches `running` to its machine's kept terminal: `fresh` from offset 0 into a new headless terminal, `continued`
	 * from where its output stopped. Its kept terminal gone, it ends; a machine that can't be reached is tried again
	 * later.
	 */
	async #reattach(running: RunningTerminal, kind: "fresh" | "continued"): Promise<void> {
		const ctx = this.#ctx;
		if (ctx === undefined || this.#stopped || running.closed) return;
		const { session, location, terminal } = running.row;
		let remote: RemoteTerminal;
		const early = new Early(running);
		try {
			const { terminals } = await this.#terminalHost(session, location.machine, ctx);
			const kept = running.row.kept === "" ? await this.#adopt(running, terminals, ctx) : running.row.kept;
			if (running.closed) return;
			if (kept === undefined) {
				if (!running.ended) await this.#ended(running, null);
				else running.settle();
				return;
			}
			const from = kind === "fresh" ? 0 : running.next;
			remote = await terminals.attach({ scope: this.#scopeOf(), id: kept, from, onData: early.onData });
			if (running.closed) {
				remote.detach();
				return;
			}
			// An attachment of `attachTerminal` says where it started.
			const attached = remote.attached as NonNullable<RemoteTerminal["attached"]>;
			const fresh = kind === "fresh" || attached.skipped > 0;
			this.#through.set(terminal, terminals);
			running.attached(remote, {
				kind: fresh ? "fresh" : "continued",
				from: attached.from,
				liveFrom: attached.end,
				cols: attached.cols,
				rows: attached.rows,
			});
		} catch (error) {
			if (running.closed || this.#stopped) return;
			if (codeOf(error) === "ENOENT") {
				if (!running.ended) await this.#ended(running, null);
				else running.settle();
				return;
			}
			this.#retry(running, kind);
			return;
		}
		this.#retries.delete(terminal);
		early.flush();
		this.#follow(running, remote);
	}

	/**
	 * The kept id of `running`, whose program started but whose id was never stored (the server stopped in between):
	 * the machine's kept terminal tagged with it, recorded now; none when there is none.
	 */
	async #adopt(running: RunningTerminal, terminals: KeptTerminals, ctx: Ctx): Promise<string | undefined> {
		const { terminal } = running.row;
		const found = (await terminals.list(this.#scopeOf())).find(({ tag }) => tagOf(tag)?.terminal === terminal);
		if (found === undefined) return undefined;
		await this.#recordKept(running, terminals, found.id, ctx);
		return found.id;
	}

	/** Tries `running`'s attachment again after a backoff (1 s doubling up to 30 s). */
	#retry(running: RunningTerminal, kind: "fresh" | "continued"): void {
		const { terminal } = running.row;
		const delay = Math.min(RETRY_MAX_MS, (this.#retries.get(terminal)?.delay ?? RETRY_FIRST_MS / 2) * 2);
		const timer = setTimeout(() => this.#background("reattaching", this.#reattach(running, kind)), delay);
		this.#retries.set(terminal, { timer, delay });
	}

	/**
	 * Follows `remote`, `running`'s attachment: its program's end (its output delivered), the holder's death before its
	 * program (`ECONNRESET`: the kept terminal is gone, so it ends with no code), or a lost attachment (attached again,
	 * from where its output stopped). The server's own `detach` ends the attachment it no longer follows.
	 */
	#follow(running: RunningTerminal, remote: RemoteTerminal): void {
		remote.exited.then(
			(exitCode) => {
				if (running.attachment === remote) this.#background("recording an end", this.#ended(running, exitCode));
			},
			(error: unknown) => {
				if (running.attachment !== remote || this.#stopped) return;
				if (codeOf(error) === "ECONNRESET") {
					this.#background("recording an end", this.#ended(running, null));
					return;
				}
				running.detached();
				this.#retry(running, "continued");
			},
		);
	}

	/** Records `running`'s program as ended with `exitCode` (`null`: unknown). */
	async #ended(running: RunningTerminal, exitCode: number | null): Promise<void> {
		const ctx = this.#ctx;
		if (ctx === undefined) return;
		const { session, terminal } = running.row;
		if (!running.closed) running.end(exitCode, { ...running.row, run: endedRun(exitCode) });
		await this.#store.setEnded({ session, terminal, exitCode }, ctx);
	}

	/**
	 * Follows session `session` until `signal` (its terminals all gone, or the host's end): once the server gets
	 * nothing there any more (archived or removed, confirmed by the store's lines), its terminals close.
	 */
	async #watchSession(session: SessionId, signal: AbortSignal): Promise<void> {
		const ctx = this.#ctx;
		if (ctx === undefined) return;
		const scope = withAbortSignal(signal, ctx);
		const access = await ctx.get(SessionAccess, { session, callerKey: callerKey({ kind: "server" }) });
		if (signal.aborted) return access.release();
		signal.addEventListener("abort", () => access.release(), { once: true });
		try {
			for (;;) {
				await until(access.answer, (answer) => answer === null, scope);
				// A reload or a link still loading may say nothing for a moment: only a live answer, which the store's
				// lines confirm, ends the session's terminals.
				await until(access.state, (state) => state.kind === "live", scope);
				if (access.answer.value === null && (await this.#gone(session, ctx))) break;
				await until(access.answer, (answer) => answer !== null, scope);
			}
		} catch (error) {
			// Not followed any more (its last terminal closed): the waits end, no failure.
			if (signal.aborted) return;
			throw error;
		}
		await this.#closeSession(session, ctx);
	}

	/**
	 * Runs `work` without a caller: its failure is reported (`what` names it), unless the host ended meanwhile (a
	 * reload, the server closing: its holds and its context end, and what it was doing with them fails).
	 */
	#background(what: string, work: Promise<void>): void {
		work.catch((error: unknown) => {
			if (this.#stopped || this.#ctx?.abortSignal?.aborted === true) return;
			reportError(`terminals: ${what}`, error, BACKGROUND_CONTEXT);
		});
	}

	/** Whether `session` is archived or removed now, as the store's lines say. */
	async #gone(session: SessionId, ctx: Ctx): Promise<boolean> {
		const [line] = await this.#things.archivedOf({ workspaces: [session] }, ctx);
		return line === undefined || line.archived;
	}

	/** Closes every terminal of `session` (archived or removed): programs killed, rows deleted. */
	async #closeSession(session: SessionId, ctx: Ctx): Promise<void> {
		for (const running of this.ofSession(session)) await this.#dispose(running, ctx);
		await this.#store.clear({ session }, ctx);
	}

	/**
	 * Machine `machine` as the server reaches it from `session`, with its kept terminals; refused when it can't, and on
	 * Windows, where pi-env's daemon has no terminal (its PTY is Unix only) and would answer only `not_supported`.
	 */
	async #terminalHost(
		session: SessionId,
		machine: MachineId,
		ctx: Ctx,
	): Promise<MachineHost & { readonly terminals: KeptTerminals }> {
		const at = await this.#reach(session, machine, ctx);
		if (at.platform === "windows") throw noWindowsTerminals(machine);
		if (at.terminals === undefined) throw noKeptTerminals(machine);
		return { ...at, terminals: at.terminals };
	}

	/** Machine `machine` as the server reaches it from `session` now; refused when it isn't there or can't be reached. */
	async #reach(session: SessionId, machine: MachineId, ctx: Ctx): Promise<MachineHost> {
		let at: MachineHost | undefined;
		try {
			at = await reachMachine(this.#things, this.#keep.value, session, machine, ctx);
		} catch (error) {
			ctx.abortSignal?.throwIfAborted();
			throw unreachable(machine, error);
		}
		if (at === undefined) throw unreachable(machine, undefined);
		return at;
	}

	#changed(running: RunningTerminal): void {
		if (this.#terminals.get(running.row.terminal) === running) this.#tell(running.row.session);
	}

	/** Tells the watchers of `session`'s screens that they changed. */
	#tell(session: SessionId): void {
		if (this.#stopped) return;
		for (const changed of this.#screenWatchers.get(session) ?? []) changed();
	}

	/** The host's own context, for work its caller can't cut. */
	#own(): Ctx {
		// Set at the start, before any call reaches the host (it is published live only after).
		return this.#ctx as Ctx;
	}

	#scopeOf(): string {
		// Set at the start, before any call reaches the host (it is published live only after).
		return this.#scope as string;
	}

	/** libghostty-vt, loaded once; a load that failed is tried again by the next caller. */
	#vtModule(): Promise<Ghostty> {
		if (this.#ghostty === undefined) {
			const loading = loadGhostty();
			loading.catch(() => {
				if (this.#ghostty === loading) this.#ghostty = undefined;
			});
			this.#ghostty = loading;
		}
		return this.#ghostty;
	}
}

/** The size a terminal held before its machine says its own. */
const DEFAULT_SIZE = { cols: 80, rows: 24 };

/**
 * Output that arrives before its attachment is set up (the machine replays at once): held, then handed on in order,
 * after which output goes straight through.
 */
class Early {
	readonly #running: RunningTerminal;
	#held: { bytes: Uint8Array; offset: number }[] | undefined = [];

	constructor(running: RunningTerminal) {
		this.#running = running;
	}

	readonly onData = (bytes: Uint8Array, offset: number): void => {
		if (this.#held === undefined) this.#running.output(bytes, offset);
		else this.#held.push({ bytes, offset });
	};

	/** Hands the held output on; output goes straight through from now. */
	flush(): void {
		const held = this.#held ?? [];
		this.#held = undefined;
		for (const { bytes, offset } of held) this.#running.output(bytes, offset);
	}
}

/** An ended run as the store records it, now. */
function endedRun(exitCode: number | null): StoredTerminal["run"] {
	return { kind: "ended", at: epochNow(), exitCode };
}

/** The tag the machine keeps with `row`'s kept terminal: its owner, id, number, name and folder at the open. */
function tagFor({ session, terminal, number, name, location }: StoredTerminal): KeptTag {
	return { owner: { kind: "session", session }, terminal, number, name, folder: location.folder };
}

/** The code of a machine's failure (pi-env's `RemoteError`, a trust boundary: another process's answer). */
export function codeOf(error: unknown): string | undefined {
	if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
	return typeof error.code === "string" ? error.code : undefined;
}

/** A failure opening a terminal as its caller reads it: the machine's refusal in words, else as it is. */
function refusalOf(error: unknown): unknown {
	if (codeOf(error) === "not_supported") return noKeptTerminalsOf(error);
	return error;
}

/** The refusal of a machine that can't be reached (`error`: why its connect failed). */
export function unreachable(machine: MachineId, error: unknown) {
	const why = error instanceof Error ? `: ${error.message}` : "";
	return invalid("args", `terminals: machine ${machine} can't be reached${why}`, {
		message: messages.message("unreachable"),
	});
}

/** The refusal of a keyed call an earlier host began and never finished: its effect is unknown. */
function interrupted() {
	return invalid(
		"args",
		"terminals: a restart of the server or of the terminals plugin cut this call off; list or read to see its effect",
		{ message: messages.message("interrupted") },
	);
}

/** The refusal of a machine without kept terminals (no pi-env daemon, or one too old). */
export function noKeptTerminals(machine: MachineId) {
	return invalid("args", `terminals: machine ${machine} can't keep terminals (no pi-env daemon)`, {
		message: messages.message("noKeptTerminals"),
	});
}

/** The refusal of folder `path`, which its machine couldn't place (`error`: what it answered), in words. */
function unplaced(path: string, error: FileError) {
	const message =
		error.code === "not_found"
			? messages.message("folderMissing", path)
			: error.code === "not_directory"
				? messages.message("notAFolder", path)
				: messages.message("folderUnreadable", path, error.message);
	return invalid("args", `terminals: the folder ${path} can't be placed: ${error.message}`, { message });
}

/** The refusal of a Windows machine: pi-env's daemon keeps no terminals there yet. */
function noWindowsTerminals(machine: MachineId) {
	return invalid("args", `terminals: machine ${machine} runs Windows, where terminals aren't available yet`, {
		message: messages.message("noWindowsTerminals"),
	});
}

/** The refusal of a daemon too old to keep terminals. */
function noKeptTerminalsOf(error: unknown) {
	const why = error instanceof Error ? error.message : "";
	return invalid("args", `terminals: the machine's pi-env daemon can't keep terminals: ${why}`, {
		message: messages.message("noKeptTerminals"),
	});
}

/**
 * The refusal of a kill the machine refused (`error`: its answer, not `ENOENT`): the program may still run, so whoever
 * asked keeps the terminal and may try again.
 */
export function killRefused(machine: MachineId, error: unknown) {
	const why = error instanceof Error ? `: ${error.message}` : "";
	return new ChordError({
		code: "unavailable",
		message: `terminals: machine ${machine} did not end the program${why}`,
		details: { message: messages.message("killRefused") },
	});
}
