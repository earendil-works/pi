// The terminals store on the server (`TerminalsStore`): every session's terminals, keyed by (session, terminal), with
// their number in the session, name, location, opener, opening time, the machine's id of their kept terminal, their
// program's run and the agents' read cursor; and the agents' keyed calls, so a replayed tool call is done once. Hot
// details (a screen's title and size, output) never reach it. Server code of this plugin only: it checks no caller
// (`Terminals` and `TerminalTools` admit and check the machine rule). The terminals' table's version 2 stores a location
// without pattern or bounds (a Windows folder too), where version 1 stored a POSIX folder only.

import {
	and,
	Caller,
	EpochMs,
	epochNow,
	epochPlus,
	eq,
	evolveTable,
	type FacetHost,
	type FolderPath,
	int,
	invalid,
	json,
	lit,
	lt,
	method,
	nul,
	obj,
	opt,
	type P4Principal,
	queries,
	query,
	SessionId,
	type Static,
	str,
	type Tx,
	union,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { Location } from "@earendil-works/p4/v1/harness";
import { TerminalId } from "./contract.ts";
import { messages } from "./messages.ts";
import { CallKey, TerminalName, TerminalRow, TerminalRun } from "./own.ts";
import { terminalsPlugin } from "./plugin.ts";

/** A terminal as the host reads it: its row and what only the server needs (its kept id, the agents' read cursor). */
export const StoredTerminal = obj({
	session: SessionId,
	terminal: TerminalId,
	number: int(),
	name: str(),
	location: Location,
	opener: Caller,
	openedAt: EpochMs,
	run: TerminalRun,
	/** The machine's id of its kept terminal; `""` until its program started. */
	kept: str(),
	/** The output offset the agents' next read starts at. */
	readAt: int(),
});

/** A terminal as the host reads it (see `StoredTerminal`). */
export type StoredTerminal = Static<typeof StoredTerminal>;

/**
 * What a keyed call of the agents did, done once: a terminal opened, keys sent to one (the output after them starts at
 * `from`), or a terminal closed. The read after an open or a send (its wait) is no effect: a rerun reads again.
 */
export const CallResult = union([
	obj({ kind: lit("opened"), terminal: TerminalId }),
	obj({ kind: lit("sent"), terminal: TerminalId, from: int({ min: 0 }) }),
	obj({ kind: lit("closed"), window: int(), terminal: TerminalId }),
]);

/** What a keyed call answered (see `CallResult`). */
export type CallResult = Static<typeof CallResult>;

/** A keyed call as the store finds it: new (now begun), begun before and not done, or done with its result. */
export const CallBegun = union([
	obj({ kind: lit("new") }),
	obj({ kind: lit("begun") }),
	obj({ kind: lit("done"), result: CallResult }),
]);

/** A keyed call as the store finds it (see `CallBegun`). */
export type CallBegun = Static<typeof CallBegun>;

/** Every session's terminals and the agents' keyed calls; their named queries and every write. */
export const TerminalsStore = terminalsPlugin.local("store", {
	// 2: a folder or path in either system's spelling (`FolderPath`: a Windows one too).
	version: 2,
	params: {},
	members: {
		/** Session `session`'s terminals as its list shows them, oldest first. */
		terminals: queries(TerminalRow, { ofSession: obj({ session: SessionId }) }),
		/** The terminals as the host reads them: one session's, oldest first, or every session's. */
		stored: queries(StoredTerminal, { ofSession: obj({ session: SessionId }), all: obj({}) }),
		/**
		 * Adds terminal `terminal` to `session`, running, opened now by `opener`, numbered the lowest number free in the
		 * session from 1; answers the row.
		 */
		insert: method(
			obj({ session: SessionId, terminal: TerminalId, name: str(), location: Location, opener: Caller }),
			StoredTerminal,
		),
		/** Records the machine's id of `terminal`'s kept terminal. */
		setKept: method(obj({ session: SessionId, terminal: TerminalId, kept: str() })),
		/** Records `terminal`'s program as ended with `exitCode` (`null`: unknown); one already ended stays as it is. */
		setEnded: method(obj({ session: SessionId, terminal: TerminalId, exitCode: union([int(), nul()]) })),
		/** Renames `terminal` (`""`: no name). Refused for a terminal the session doesn't have. */
		rename: method(obj({ session: SessionId, terminal: TerminalId, name: union([TerminalName, lit("")]) })),
		/** Moves the agents' read cursor of `terminal` to `readAt` (never back). */
		setReadAt: method(obj({ session: SessionId, terminal: TerminalId, readAt: int({ min: 0 }) })),
		/** Removes `terminal`. Safe to repeat. */
		remove: method(obj({ session: SessionId, terminal: TerminalId })),
		/** Removes every terminal of `session` and its keyed calls. Safe to repeat. */
		clear: method(obj({ session: SessionId })),
		/**
		 * Begins the agents' call `key` in `session`: new (recorded as begun now), begun before, or done; calls older
		 * than a day are forgotten first.
		 */
		beginCall: method(obj({ session: SessionId, key: CallKey }), CallBegun),
		/** Records the result of the agents' call `key`. */
		endCall: method(obj({ session: SessionId, key: CallKey, result: CallResult })),
		/** Forgets the agents' call `key` (it failed: it may be tried again). */
		dropCall: method(obj({ session: SessionId, key: CallKey })),
	},
});

/** A terminal's id as a column (columns carry no bounds: the arguments' schemas check them). */
const TerminalColumn = str<TerminalId>();

/** One row per terminal. Index `by_opened`: a session's terminals in the order they opened. */
export const TerminalsV1 = terminalsPlugin.table("terminals", {
	version: 1,
	columns: {
		session: SessionId,
		terminal: TerminalColumn,
		number: int(),
		name: str(),
		// As version 1 stored it, frozen: the harness's `Location` then, a POSIX folder only.
		location: json(
			obj({
				machine: str<MachineId>({ min: 1, max: 200 }),
				folder: str<FolderPath>({ min: 1, max: 4096, pattern: "^/" }),
			}),
			{ version: 1 },
		),
		opener: json(Caller, { version: 1 }),
		openedAt: EpochMs,
		run: json(TerminalRun, { version: 1 }),
		kept: str(),
		readAt: int(),
	},
	key: ["session", "terminal"],
	indexes: { by_opened: ["session", "openedAt"] },
});

/**
 * One row per terminal (see `TerminalsV1`), version 2: its location stored without pattern or bounds (a column takes
 * none: the wire's `Location` checks them), so a folder in either system's spelling; a version 1 cell is one already.
 */
const Terminals = evolveTable(TerminalsV1, (t) =>
	t.json(
		"location",
		// A version 1 cell passed its stricter schema when it was written: a value of this one too.
		json(obj({ machine: str<MachineId>(), folder: str<FolderPath>() }), {
			version: 2,
			migrate: (old) => old as Location,
		}),
	),
);

/** One row per keyed call of the agents. Index `by_time`: a session's calls by when they began. */
const Calls = terminalsPlugin.table("calls", {
	version: 1,
	columns: { session: SessionId, key: str(), at: EpochMs, result: opt(json(CallResult, { version: 1 })) },
	key: ["session", "key"],
	indexes: { by_time: ["session", "at"] },
});

/** How long the agents' keyed calls are remembered: a replay comes within a worker's restart, never a day later. */
const CALLS_KEPT_MS = 24 * 60 * 60 * 1000;

/** Serves `TerminalsStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(TerminalsStore, (_params, self) => {
		const terminals = self.table(Terminals);
		const calls = self.table(Calls);
		// Index `by_opened`: the session fixed, then `openedAt`.
		const ofSession = ({ session }: { session: SessionId }) =>
			query(Terminals)
				.where((t) => eq(t.session, session))
				.orderBy((t) => t.openedAt, "asc");
		/** The lowest number from 1 no terminal of `session` has (index `by_opened`: the session's few terminals). */
		const freeNumber = async (tx: Tx, session: SessionId): Promise<number> => {
			const taken = new Set<number>();
			for await (const { number } of tx.rows(terminals, ofSession({ session }))) taken.add(number);
			let number = 1;
			while (taken.has(number)) number++;
			return number;
		};
		/**
		 * When a terminal of `session` opened now opened: now, or just after its newest terminal, so `openedAt` stays
		 * unique in a session and the list's order is the order they opened (index `by_opened`, one row).
		 */
		const nextAt = async (tx: Tx, session: SessionId): Promise<EpochMs> => {
			const last = query(Terminals)
				.where((t) => eq(t.session, session))
				.orderBy((t) => t.openedAt, "desc");
			const [newest] = (await tx.page(terminals, last, 1)).items;
			const now = epochNow();
			return newest === undefined || now > newest.openedAt ? now : epochPlus(newest.openedAt, 1);
		};
		return {
			terminals: self.queries(
				terminals,
				{
					map: ({ terminal, number, name, location, opener, openedAt, run }) => ({
						terminal,
						number,
						name,
						location,
						opener,
						openedAt,
						run,
					}),
					reads: ["terminal", "number", "name", "location", "opener", "openedAt", "run"],
				},
				{ ofSession },
			),
			stored: self.queries(
				terminals,
				{ map: (row) => row },
				{
					ofSession,
					// The key: every terminal of every session (a Pi has a few running).
					all: (_args: Record<never, never>) => query(Terminals),
				},
			),
			insert: ({ session, terminal, name, location, opener }, ctx) =>
				self.tx(async (tx) => {
					const row: StoredTerminal = {
						session,
						terminal,
						number: await freeNumber(tx, session),
						name,
						location,
						opener,
						openedAt: await nextAt(tx, session),
						run: RUNNING,
						kept: "",
						readAt: 0,
					};
					tx.put(terminals, row);
					return row;
				}, ctx),
			setKept: ({ session, terminal, kept }, ctx) =>
				self.tx(async (tx) => {
					tx.update(terminals, { session, terminal }, { kept });
					return null;
				}, ctx),
			setEnded: ({ session, terminal, exitCode }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(terminals, { session, terminal });
					if (row?.run.kind === "running") {
						tx.update(terminals, { session, terminal }, { run: { kind: "ended", at: epochNow(), exitCode } });
					}
					return null;
				}, ctx),
			rename: ({ session, terminal, name }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(terminals, { session, terminal })) === undefined) throw noTerminal(session, terminal);
					tx.update(terminals, { session, terminal }, { name });
					return null;
				}, ctx),
			setReadAt: ({ session, terminal, readAt }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(terminals, { session, terminal });
					if (row !== undefined && row.readAt < readAt) tx.update(terminals, { session, terminal }, { readAt });
					return null;
				}, ctx),
			remove: ({ session, terminal }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(terminals, { session, terminal });
					return null;
				}, ctx),
			clear: ({ session }, ctx) =>
				self.tx(async (tx) => {
					// The keys' prefix: one statement each.
					tx.deleteWhere(terminals, (t) => eq(t.session, session));
					tx.deleteWhere(calls, (c) => eq(c.session, session));
					return null;
				}, ctx),
			beginCall: ({ session, key }, ctx) =>
				self.tx(async (tx): Promise<CallBegun> => {
					const found = await tx.get(calls, { session, key });
					if (found !== undefined) {
						return found.result === undefined ? BEGUN : { kind: "done", result: found.result };
					}
					const now = epochNow();
					// Index `by_time`: the session fixed, then `at`.
					const old = epochPlus(now, -CALLS_KEPT_MS);
					tx.deleteWhere(calls, (c) => and(eq(c.session, session), lt(c.at, old)));
					tx.put(calls, { session, key, at: now });
					return NEW;
				}, ctx),
			endCall: ({ session, key, result }, ctx) =>
				self.tx(async (tx) => {
					tx.update(calls, { session, key }, { result });
					return null;
				}, ctx),
			dropCall: ({ session, key }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(calls, { session, key });
					return null;
				}, ctx),
		};
	});
}

/** A running program's run: one value. */
const RUNNING: TerminalRun = { kind: "running" };

const NEW: CallBegun = { kind: "new" };

const BEGUN: CallBegun = { kind: "begun" };

/** The refusal of a terminal the session doesn't have. */
export function noTerminal(session: SessionId, terminal: TerminalId) {
	return invalid("args", `terminals: session ${session} has no terminal ${terminal}`, {
		message: messages.message("noTerminal"),
	});
}
