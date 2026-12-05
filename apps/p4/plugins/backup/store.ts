// The backup plugin's store, once per server, and the only writer of its data: whether the Pi is backed up, where
// backups go, and each session's backup state with how many sessions are in each state. The backup thing and the
// plugin's remotes (`server.ts`) are doors to it. Version 1 in p4's own data directory; until p4's first lasting deploy
// its tables change in place (decision 144).

import { randomUUID } from "node:crypto";
import {
	and,
	bool,
	type Ctx,
	defineDocument,
	defineTable,
	EpochMs,
	eq,
	evolveTable,
	type FacetHost,
	invalid,
	type JsonValue,
	json,
	local,
	method,
	ne,
	nul,
	obj,
	opt,
	type P4Principal,
	queries,
	query,
	SessionId,
	str,
	type TableItem,
	union,
	unknown,
} from "@earendil-works/p4/v1";
import { SessionIndex, Things } from "@earendil-works/p4/v1/server";
import {
	BackupState,
	BackupStatus,
	BackupTargetId,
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
	version: 1,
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
			one: obj({ session: SessionId }),
			/** The sessions in state `state`, the longest in it first. */
			inState: obj({ state: StateKind }),
		}),
		/** How many sessions are in each state. */
		counts: Counts,
		/** Keeps session `session`'s reported state: written only when it differs from the stored one. */
		report: method(obj({ session: SessionId, status: BackupStatus })),
		/** Whether session `session` has a row here: this Pi began backing it up (`track` made the row). */
		has: method(obj({ session: SessionId }), bool()),
		/**
		 * Records that session `session`'s upload begins: a row with no state yet, when it has none. Before anything of
		 * it reaches the target, so its deletion always finds its backup (its first report may come after).
		 */
		track: method(obj({ session: SessionId })),
		/** Forgets session `session`, gone: its row and its count. Safe to repeat. */
		forget: method(obj({ session: SessionId })),
	},
});

/** Whether the Pi is backed up: off until the owner turns it on. */
const Settings = defineDocument("backup.settings", {
	schema: obj({ enabled: bool() }),
	version: 1,
	initial: () => ({ enabled: false }),
	persist: true,
	// One small value that rarely changes: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

/** Version 1 of `Targets`: the one row's key was `id`. */
export const TargetsV1 = defineTable("backup.target", {
	version: 1,
	columns: { id: str(), target: BackupTargetId, type: str(), settings: json(unknown(), { version: 1 }) },
	key: ["id"],
});

/**
 * Where backups go: one row (`slot` is `pi`) once the owner chose, none before. A target type's name and its settings,
 * opaque here (each target type checks its own with its schema), so a new target type changes nothing here. A table,
 * not a document: settings are any JSON value, and a document's schema cannot say so. `target` is the target's own id,
 * made when the owner chooses a target of another type, kept while they edit its settings: sessions keep their upload
 * bookmark per target id.
 */
export const Targets = evolveTable(TargetsV1, (t) => t.rename("id", "slot"));

/** The key of the one row of `Targets`. */
const PI = { slot: "pi" };

/** Version 1 of `Sessions`: when a session's state's kind last changed was `since`. */
export const SessionsV1 = defineTable("backup.sessions", {
	version: 1,
	columns: { session: SessionId, kind: str(), state: opt(json(BackupState, { version: 1 })), since: EpochMs },
	key: ["session"],
	indexes: { by_state: ["kind", "since"] },
});

/**
 * One row per session whose upload began here, keyed by the session: its state, missing until its first report, and
 * `changedAt`, when its kind last changed. Written only when the state changes, never per report. `kind` is `state`'s kind
 * as text, `none` without one, because the owner's list reads it through the index `by_state`, and a `json(...)` column
 * has no index.
 */
export const Sessions = evolveTable(SessionsV1, (t) => t.rename("since", "changedAt"));

/**
 * How many sessions are in each state, kept as the rows change: in the same commit as the row whose state changes.
 * Why not count the rows: a count reads every row in the state each time a row changes state, so an outage that turns
 * every session to `retrying` and back would read the whole table once per session.
 */
const StateCounts = defineDocument("backup.counts", {
	schema: Counts,
	version: 1,
	initial: () => ({ synced: 0, retrying: 0, paused: 0, stopped: 0 }),
	persist: true,
	// One small value: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

/** A tracked session's `changedAt` before its first report (no state yet): the epoch, made here. */
const NEVER = 0 as EpochMs;

/** Serves `BackupStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(BackupStore, (_params, self) => {
		const settings = self.document(Settings);
		const targetRows = self.table(Targets);
		// The key. Its one row, live: run again only by a commit that writes it (`setTarget`), never by a report.
		const targetRow = self.query(
			targetRows,
			query(Targets).where((c) => eq(c.slot, PI.slot)),
			1,
		);
		const targets = self.registry(BackupTargets);
		const rows = self.table(Sessions);
		const counts = self.document(StateCounts);
		const things = self.get(Things, {});
		/** Forgets session `session`: its row and its count. */
		const forget = (session: SessionId, ctx: Ctx<P4Principal>) =>
			self.tx(async (tx) => {
				const row = await tx.get(rows, { session });
				if (row === undefined) return null;
				tx.delete(rows, { session });
				if (row.state !== undefined) (await tx.draft(counts))[row.state.kind] -= 1;
				return null;
			}, ctx);
		return {
			enabled: self.derive([settings], ([value]) => value.enabled),
			setEnabled: async (on, ctx) => {
				await settings.change((draft) => {
					draft.enabled = on;
				}, ctx);
				return null;
			},
			target: self.derive([targetRow], ([found]) => {
				const row = found[0];
				// A json column holds JSON.
				return row === undefined
					? null
					: { target: row.target, type: row.type, settings: row.settings as JsonValue };
			}),
			setTarget: async (choice, ctx) => {
				if (choice !== null) await checkTarget(targets.value, choice, ctx);
				// Checked: installed, its settings of its schema.
				const type = choice === null ? undefined : targets.value.get(choice.type)?.value;
				await self.tx(async (tx) => {
					if (choice === null) {
						tx.delete(targetRows, PI);
						return null;
					}
					// The same place saved again is the same target: its sessions resume where they were. Another place
					// (another folder, another machine) is another target, even of the same type: nothing says it holds the
					// sessions' histories, so each is uploaded to it whole (the catch-up wakes every session).
					const row = await tx.get(targetRows, PI);
					const target =
						row !== undefined && row.type === choice.type && type!.samePlace(row.settings, choice.settings)
							? row.target
							: // A target's id is made here.
								(randomUUID() as BackupTargetId);
					tx.put(targetRows, { ...PI, ...choice, target });
					return null;
				}, ctx);
				return null;
			},
			states: self.queries(
				rows,
				// Neither query reads a row without a state: `one` leaves out `none`, and `inState` takes a stored kind
				// only.
				{
					map: ({ session, state, changedAt }) => ({ session, state: state!, changedAt }),
					reads: ["session", "state", "changedAt"],
				},
				{
					// The key; a row without a reported state is left out.
					one: ({ session }: { session: SessionId }) =>
						query(Sessions).where((c) => and(eq(c.session, session), ne(c.kind, "none"))),
					// Index `by_state`.
					inState: ({ state }: { state: StateKind }) =>
						query(Sessions)
							.where((c) => eq(c.kind, state))
							.orderBy((c) => c.changedAt, "asc"),
				},
			),
			counts,
			report: async ({ session, status }, ctx) => {
				const state = status.state;
				// `uploading` and the last commit change on every upload: they are never stored.
				if (state.kind === "uploading") return null;
				/** Stores the state; `false` when the session has no row and `exists` is not known. */
				const store = (exists: boolean) =>
					self.tx(async (tx) => {
						const row = await tx.get(rows, { session });
						if (row === undefined && !exists) return false;
						const from = row?.state;
						if (from !== undefined && sameState(from, state)) return true;
						// Another reason or error in the same kind: `changedAt` stays, so the list keeps the longest first.
						if (from?.kind === state.kind) {
							tx.update(rows, { session }, { state });
							return true;
						}
						tx.put(rows, { session, kind: state.kind, state, changedAt: status.reportedAt });
						recount(await tx.draft(counts), from?.kind, state.kind);
						return true;
					}, ctx);
				// A late report of a deleted session would make its row again: a session's first report checks it exists.
				if (!(await store(false))) {
					await mustExist(session, ctx);
					await store(true);
					// The session removed meanwhile (its agent thing's row goes after its workspace, and its `workspaceGone`
					// may have run between the check and the write): the row made is taken back. Read after the write: the
					// removal's commit comes before its hook.
					if ((await things.archivedOf({ workspaces: [session] }, ctx)).length === 0) await forget(session, ctx);
				}
				return null;
			},
			has: ({ session }, ctx) => self.tx(async (tx) => (await tx.get(rows, { session })) !== undefined, ctx),
			track: ({ session }, ctx) =>
				self.tx(async (tx) => {
					// A row with no state: no list or count reads it until the session's first report fills it.
					if ((await tx.get(rows, { session })) === undefined) {
						tx.put(rows, { session, kind: "none", changedAt: NEVER });
					}
					return null;
				}, ctx),
			forget: ({ session }, ctx) => forget(session, ctx),
		};
	});
}

/** Refuses `choice` unless it opens now with the target types `types`; the target opened is closed again. */
async function checkTarget(
	types: ReadonlyMap<string, TableItem<BackupTargetType>>,
	choice: TargetChoice,
	ctx: Ctx<P4Principal>,
): Promise<void> {
	const opened = await openChoice(types, choice, ctx);
	if (opened.kind !== "open") {
		throw invalid("args", `backup: target ${choice.type} did not open (${opened.kind})`, { message: opened.message });
	}
	await opened.target.close(ctx);
}

/** Refuses session `session` when the sessions plugin has none of that id. */
async function mustExist(session: SessionId, ctx: Ctx<P4Principal>): Promise<void> {
	// Held for this call only: the sessions plugin may be left out (a Pi without sessions has no reports to check).
	const sessions = await ctx.get(SessionIndex, {});
	const found = await sessions.sessions.one.page({ session }, 1, ctx);
	if (found.items.length === 0) {
		throw invalid("args", `backup: no session ${session}`, { message: messages.message("noSession") });
	}
}

/** Whether `a` and `b` are the same state: the same kind, reason and error. */
function sameState(a: BackupState, b: BackupState): boolean {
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

/** Moves one session from state `from` (`undefined`: not counted yet) to state `to` in `counts`. */
function recount(counts: Counts, from: keyof Counts | undefined, to: keyof Counts): void {
	if (from !== undefined) counts[from] -= 1;
	counts[to] += 1;
}
