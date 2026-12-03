// The backup plugin's store, once per server, and the only writer of its data: whether the Pi is backed up, where
// backups go, and each session's backup state with how many sessions are in each state. The plugin's remotes
// (`server.ts`) are doors to it.

import { randomUUID } from "node:crypto";
import {
	and,
	bool,
	type Ctx,
	defineDocument,
	defineTable,
	eq,
	evolveTable,
	type FacetHost,
	host as hostColumn,
	int,
	invalid,
	type JsonValue,
	json,
	lit,
	local,
	method,
	ne,
	nul,
	num,
	obj,
	oneOf,
	opt,
	type P3Principal,
	queries,
	query,
	type Reference,
	Session,
	type Static,
	str,
	type TableItem,
	union,
	unknown,
} from "@earendil-works/p3/v1";
import { SessionsStore } from "@earendil-works/p3/v1/server";
import {
	type BackupState,
	BackupStatus,
	ChosenTarget,
	Counts,
	SessionBackupRow,
	StateKind,
	TargetChoice,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { BackupTargets, type BackupTargetType, openChoice } from "./targets.ts";

/**
 * The backup's store, once per server: whether the Pi is backed up, where backups go, and each session's backup
 * state.
 */
export const BackupStore = local("backup.store", {
	// Version 2: where backups go (`target`, `setTarget`). Version 3: `target` carries its id. Version 4: `anyBackedUp`.
	// Version 5: no session's own choice (`choices`, `setSession`, `anyBackedUp` gone); `enabled`, `setEnabled`.
	// Version 6: `has` and `forget`, for a deleted session's backup (`deletions.ts`). Version 7: `track`.
	version: 7,
	params: {},
	members: {
		/** Whether the Pi is backed up: every session and the server's own store. */
		enabled: bool(),
		/** Turns the Pi's backup on or off. */
		setEnabled: method(bool()),
		/** Where backups go, with its id; `null` until the owner chose. */
		target: union([ChosenTarget, nul()]),
		/** Sets where backups go (checked and opened once, refused with why), or `null` for nowhere. */
		setTarget: method(union([TargetChoice, nul()])),
		/** Each session's backup state, for sessions that reported one. */
		states: queries(SessionBackupRow, {
			/** Session `session`'s state, if it reported one. */
			one: obj({ session: str() }),
			/** The sessions in state `state`, the longest in it first. */
			inState: obj({ state: StateKind }),
		}),
		/** How many sessions are in each state. */
		counts: Counts,
		/** Keeps session `session`'s reported state: written only when it differs from the stored one. */
		report: method(obj({ session: str(), status: BackupStatus })),
		/** Whether session `session` has a row here: this Pi began backing it up (`track` made the row). */
		has: method(obj({ session: str() }), bool()),
		/**
		 * Records that session `session`'s upload begins: a row with no state yet, when it has none. Before anything of
		 * it reaches the target, so its deletion always finds its backup (its first report may come after).
		 */
		track: method(obj({ session: str() })),
		/** Forgets session `session` (deleted on this Pi): its row goes, and its count with it. */
		forget: method(obj({ session: str() })),
	},
});

/**
 * Whether the Pi is backed up (`defaultEnabled`: its name from when each session could choose for itself, kept as stored).
 * Off until the owner turns it on.
 */
const Settings = defineDocument("backup.settings", {
	schema: obj({ defaultEnabled: bool() }),
	version: 1,
	initial: () => ({ defaultEnabled: false }),
	persist: true,
	// One small value that rarely changes: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

/**
 * Where backups go, version 1: one row (`id` is `pi`) once the owner chose, none before. A target type's name and its
 * settings, opaque here (each target type checks its own with its schema), so a new target type needs no migration. A
 * table, not a document: settings are any JSON value, and a document's schema cannot say so.
 */
const TargetsV1 = defineTable("backup.target", {
	version: 1,
	columns: { id: str(), type: str(), settings: json(unknown(), { version: 1 }) },
	key: ["id"],
});

/**
 * Version 2: the target's own id (`target`; the key `id` stays the one row's `pi`), made when the owner chooses a target
 * of another type, kept while they edit its settings: sessions keep their upload bookmark per target id. The row of
 * version 1 gets the id `first`: no session uploaded before this version, so no bookmark names another.
 */
const Targets = evolveTable(TargetsV1, (t) => t.add("target", opt(str())).rows(() => ({ target: "first" })));

/** The key of the one row of `Targets`. */
const PI = { id: "pi" };

/**
 * Version 1 (596540d43): each session's own choice, one row per session that has one: `on` or `off`. Kept as it was
 * deployed: a history is never edited in place (decision 125).
 */
const SessionsV1 = defineTable("backup.sessions", {
	version: 1,
	columns: { session: hostColumn(Session), choice: str() },
	key: ["session"],
});

/**
 * Version 2 (d725b9d53): the state as text columns: `state` (`BackupState`'s kind, `none` before the first report),
 * its `reason` and `error` (empty when it has none), `since`, and the index `by_state`. A row of version 1 holds a
 * choice only, so it gets no state. Kept as it was deployed (decision 125).
 */
const SessionsV2 = evolveTable(SessionsV1, (t) =>
	t
		.add("state", str({ default: "none" }))
		.add("reason", str({ default: "" }))
		.add("error", str({ default: "" }))
		.add("since", int({ default: 0 }))
		.index("by_state", ["state", "since"]),
);

/**
 * A session's backup state as version 3 of `backup.sessions` stored it (its cells' version 1): `BackupState` as it was
 * then, frozen. Kept as it was deployed (decision 125).
 */
const StoredStateV1 = union([
	obj({ kind: lit("synced") }),
	obj({ kind: lit("retrying"), error: str() }),
	obj({ kind: lit("paused"), reason: oneOf("off") }),
	obj({ kind: lit("stopped"), reason: oneOf("diverged", "behind", "refused"), error: str() }),
]);

/**
 * A session's backup state as version 4 of `backup.sessions` stored it (its cells' version 2): with `paused`'s
 * `no_target` and `stopped`'s `invalid_target`. Kept as it was deployed (decision 125).
 */
const StoredStateV2 = union([
	obj({ kind: lit("synced") }),
	obj({ kind: lit("retrying"), error: str() }),
	obj({ kind: lit("paused"), reason: oneOf("off", "no_target") }),
	obj({ kind: lit("stopped"), reason: oneOf("diverged", "behind", "refused", "invalid_target"), error: str() }),
]);

/**
 * A session's backup state as `backup.sessions` stores it, version 3: `BackupState` frozen here, with `stopped`'s
 * `catch_up_failed`. The contract's `BackupState` may change (a new reason); this may not, as Chord records its
 * fingerprint with the table: a change is a new version in a new table version, with its test (decision 125). The two
 * are the same shape today, so a state passes from one to the other as it is, and a contract edit fails the type check
 * here.
 */
const StoredState = union([
	obj({ kind: lit("synced") }),
	obj({ kind: lit("retrying"), error: str() }),
	obj({ kind: lit("paused"), reason: oneOf("off", "no_target") }),
	obj({
		kind: lit("stopped"),
		reason: oneOf("diverged", "behind", "refused", "invalid_target", "catch_up_failed"),
		error: str(),
	}),
]);

/** A session's backup state as `backup.sessions` stores it. */
type StoredState = Static<typeof StoredState>;

/**
 * One row per session that has a choice of its own or reported a state. Keyed by the session.
 * - `enabled`: the session's own choice, on or off; missing, it follows the default.
 * - `state`: its backup state, missing before the first report; `since`, when its kind last changed. Written only
 *   when the state changes, never per report.
 * - `kind`: `state`'s kind, or `none` without one: text, because the owner's list reads it through the index
 *   `by_state`, and a `json(...)` column has no index.
 *
 * Version 3 stores the choice and the state as typed values; version 2 kept them as text, read back with casts. The
 * data step converts each version 2 row (`enabledOfText`, `stateOfText`). Both new columns are `opt(...)`, as Chord's
 * `add` needs for rows already there, and both are missing for a reason: `enabled` for a session that follows the
 * default, `state` for one that never reported (`kind` is then `none`).
 */
const SessionsV3 = evolveTable(SessionsV2, (t) =>
	t
		.rename("state", "kind")
		.add("enabled", opt(bool()))
		.add("state", opt(json(StoredStateV1, { version: 1 })))
		.rows((row) => ({ enabled: enabledOfText(row.choice), state: stateOfText(row.kind, row.reason, row.error) }))
		.drop("choice")
		.drop("reason")
		.drop("error"),
);

/**
 * Version 4: the state's cells at version 2 (`StoredStateV2`: `no_target`, `invalid_target`). A cell of version 1 reads
 * as it is: every state version 1 can hold, version 2 holds too.
 */
const SessionsV4 = evolveTable(SessionsV3, (t) =>
	t.json("state", json(StoredStateV2, { version: 2, migrate: (old) => old as Static<typeof StoredStateV2> })),
);

/**
 * Version 5: the state's cells at version 3 (`StoredState`: `catch_up_failed`). A cell of version 2 reads as it is:
 * every state version 2 can hold, version 3 holds too.
 */
const SessionsV5 = evolveTable(SessionsV4, (t) =>
	t.json("state", json(StoredState, { version: 3, migrate: (old) => old as StoredState })),
);

/**
 * Version 6: no session's own choice (`enabled` dropped): the Pi is backed up whole or not at all. A row that held only
 * a choice keeps no state (`kind` `none`): no list or count reads it, and the session's first report fills it.
 */
const Sessions = evolveTable(SessionsV5, (t) => t.drop("enabled"));

/** Version 2's choice text as `enabled`: `on` and `off`; `default` follows the default (missing). */
function enabledOfText(text: string): boolean | undefined {
	return text === "on" ? true : text === "off" ? false : undefined;
}

/**
 * Version 2's state columns as a `StoredStateV1`, none for `none`. Only this plugin wrote them, always one of the
 * kinds with its own reasons; a reason it never wrote reads as the first of its kind.
 */
function stateOfText(kind: string, reason: string, error: string): Static<typeof StoredStateV1> | undefined {
	switch (kind) {
		case "synced":
			return { kind: "synced" };
		case "retrying":
			return { kind: "retrying", error };
		case "paused":
			return { kind: "paused", reason: "off" };
		case "stopped":
			return { kind: "stopped", reason: reason === "behind" || reason === "refused" ? reason : "diverged", error };
		default:
			return undefined;
	}
}

/**
 * How many sessions are in each state as `backup.counts` stores it, version 1: the contract's `Counts`, frozen here for
 * the reason `StoredState` is (a new state in the contract is a new version of this state, with its migration).
 */
const StoredCounts = obj({ synced: num(), retrying: num(), paused: num(), stopped: num() });

/**
 * How many sessions are in each state, kept as the rows change: in the same commit as the row whose state changes.
 * Why not count the rows: a count reads every row in the state each time a row changes state, so an outage that turns
 * every session to `retrying` and back would read the whole table once per session.
 */
const StateCounts = defineDocument("backup.counts", {
	schema: StoredCounts,
	version: 1,
	initial: () => ({ synced: 0, retrying: 0, paused: 0, stopped: 0 }),
	persist: true,
	// One small value: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

/** Serves `BackupStore` on `host`. */
export function serveStore(host: FacetHost<P3Principal>): void {
	host.serve(BackupStore, (_params, self) => {
		const settings = self.document(Settings);
		const targetRows = self.table(Targets);
		// The key. Its one row, live: run again only by a commit that writes it (`setTarget`), never by a report.
		const targetRow = self.query(
			targetRows,
			query(Targets).where((c) => eq(c.id, PI.id)),
			1,
		);
		const targets = self.registry(BackupTargets);
		const rows = self.table(Sessions);
		const counts = self.document(StateCounts);
		const sessions = self.get(SessionsStore, {});
		return {
			enabled: self.derive([settings], ([value]) => value.defaultEnabled),
			setEnabled: async (on, ctx) => {
				await settings.change((draft) => {
					draft.defaultEnabled = on;
				}, ctx);
				return null;
			},
			target: self.derive([targetRow], ([rows]) => {
				const row = rows[0];
				if (row === undefined) return null;
				// Every row has its id: version 2's data step gave the old one its id, and every write sets it. A json
				// column holds JSON.
				return { id: row.target!, type: row.type, settings: row.settings as JsonValue };
			}),
			setTarget: async (choice, ctx) => {
				if (choice !== null) await checkTarget(targets.value, choice, ctx);
				await self.tx(async (tx) => {
					if (choice === null) {
						tx.delete(targetRows, PI);
						return null;
					}
					// The same target type is the same target edited: its sessions resume where they were.
					const row = await tx.get(targetRows, PI);
					const target = row?.type === choice.type && row.target !== undefined ? row.target : randomUUID();
					tx.put(targetRows, { ...PI, ...choice, target });
					return null;
				}, ctx);
				return null;
			},
			states: self.queries(
				rows,
				// Neither query reads a row without a state: `one` leaves out `none`, and `inState` takes a stored kind only.
				{
					map: (row) => ({ session: row.session.params.id, state: row.state!, since: row.since }),
					reads: ["session", "state", "since"],
				},
				{
					// The key; a row without a reported state is left out.
					one: ({ session }: { session: string }) =>
						query(Sessions).where((c) => and(eq(c.session, Session({ id: session })), ne(c.kind, "none"))),
					// Index `by_state`.
					inState: ({ state }: { state: StateKind }) =>
						query(Sessions)
							.where((c) => eq(c.kind, state))
							.orderBy((c) => c.since, "asc"),
				},
			),
			counts,
			report: async ({ session, status }, ctx) => {
				const state = status.state;
				// `uploading` and the last commit change on every upload: they are never stored.
				if (state.kind === "uploading") return null;
				const key = { session: Session({ id: session }) };
				/** Stores the state; `false` when the session has no row and `exists` is not known. */
				const store = (exists: boolean) =>
					self.tx(async (tx) => {
						const row = await tx.get(rows, key);
						if (row === undefined && !exists) return false;
						const from = row?.state;
						if (from !== undefined && sameState(from, state)) return true;
						// Another reason or error in the same kind: `since` stays, so the list keeps the longest first.
						if (from?.kind === state.kind) {
							tx.update(rows, key, { state });
							return true;
						}
						const written = { kind: state.kind, state, since: status.at };
						if (row === undefined) tx.put(rows, { ...key, ...written });
						else tx.update(rows, key, written);
						recount(await tx.draft(counts), from?.kind, state.kind);
						return true;
					}, ctx);
				// A late report of a deleted session would make its row again: a session's first report checks it exists.
				if (!(await store(false))) {
					await mustExist(sessions, session, ctx);
					await store(true);
				}
				return null;
			},
			track: async ({ session }, ctx) => {
				await self.tx(async (tx) => {
					const key = { session: Session({ id: session }) };
					// A row with no state: no list or count reads it until the session's first report fills it.
					if ((await tx.get(rows, key)) === undefined) tx.put(rows, { ...key, kind: "none", since: 0 });
					return null;
				}, ctx);
				return null;
			},
			has: ({ session }, ctx) =>
				self.tx(async (tx) => (await tx.get(rows, { session: Session({ id: session }) })) !== undefined, ctx),
			forget: async ({ session }, ctx) => {
				await self.tx(async (tx) => {
					const key = { session: Session({ id: session }) };
					const row = await tx.get(rows, key);
					if (row === undefined) return null;
					tx.delete(rows, key);
					if (row.state !== undefined) recount(await tx.draft(counts), row.state.kind, undefined);
					return null;
				}, ctx);
				return null;
			},
		};
	});
}

/** Refuses `choice` unless it opens now with the target types `types`; the target opened is closed again. */
async function checkTarget(
	types: ReadonlyMap<string, TableItem<BackupTargetType>>,
	choice: TargetChoice,
	ctx: Ctx<P3Principal>,
): Promise<void> {
	const opened = await openChoice(types, choice, ctx);
	if (opened.kind !== "open") {
		throw invalid("args", `backup: target ${choice.type} did not open (${opened.kind})`, { message: opened.message });
	}
	await opened.target.close(ctx);
}

/** Refuses session `session` when the sessions plugin has none of that id. */
async function mustExist(
	sessions: Reference<typeof SessionsStore>,
	session: string,
	ctx: Ctx<P3Principal>,
): Promise<void> {
	const found = await sessions.sessions.one.page({ id: session }, 1, ctx);
	if (found.items.length === 0) {
		throw invalid("args", `backup: no session ${session}`, { message: messages.message("noSession") });
	}
}

/** Whether `a` and `b` are the same state: the same kind, reason and error. */
function sameState(a: StoredState, b: BackupState): boolean {
	switch (a.kind) {
		case "synced":
			return b.kind === "synced";
		case "retrying":
			return b.kind === "retrying" && b.error === a.error;
		case "paused":
			return b.kind === "paused" && b.reason === a.reason;
		case "stopped":
			return b.kind === "stopped" && b.reason === a.reason && b.error === a.error;
	}
}

/**
 * Moves one session from state `from` (`undefined`: not counted yet) to state `to` (`undefined`: no longer counted) in
 * `counts`.
 */
function recount(counts: Counts, from: keyof Counts | undefined, to: keyof Counts | undefined): void {
	if (from !== undefined) counts[from] -= 1;
	if (to !== undefined) counts[to] += 1;
}
