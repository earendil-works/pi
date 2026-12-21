// The backup plugin's store, once per server, and the only writer of its data: the Pi's backup and sessions' states.
// A session's state belongs to one target: a state reported for another target, or before another one was chosen, says
// nothing of this one (a new target's sessions are not backed up there yet), so it is neither counted nor listed, and a
// late report of the target before is dropped. The Pi's switch and target may be locked by the config files: each write
// of them is checked at its commit (`checkLocks`).

import {
	and,
	bool,
	type Ctx,
	checkValue,
	EpochMs,
	eq,
	evolveTable,
	type FacetHost,
	int,
	invalid,
	type JsonValue,
	json,
	lit,
	method,
	NO_TIME,
	ne,
	nul,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	type Problem,
	queries,
	query,
	SessionId,
	type Static,
	str,
	type TableItem,
	type Tx,
	union,
	unknown,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { checkLocks, OneThing, policySnapshot, Things } from "@earendil-works/pi-roam/v1/server";
import {
	BackupKind,
	BackupState,
	BackupStatus,
	BackupTargetId,
	ChosenTarget,
	Counts,
	TargetChoice,
} from "./contract.ts";
import { messages, stoppedMessage } from "./messages.ts";
import { SessionBackupRow, StateKind } from "./own.ts";
import { backupPlugin } from "./plugin.ts";
import { BackupTargets, type BackupTargetType, openChoice } from "./targets.ts";

/**
 * The backup's store, once per server: whether the Pi is backed up, where backups go, and each session's backup
 * state at the chosen target.
 */
export const BackupStore = backupPlugin.local("store", {
	// 2: a state is a target's (`report`'s `target`, the queries' `target`), and says why as a problem.
	version: 2,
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
		/** Each session's backup state at a target, for sessions that reported one for it. */
		states: queries(SessionBackupRow, {
			/** Session `session`'s state at target `target`, if it reported one for it. */
			one: obj({ session: SessionId, target: BackupTargetId }),
			/** The sessions in state `state` at target `target`, the longest in it first. */
			inState: obj({ target: BackupTargetId, state: StateKind }),
		}),
		/** How many sessions are in each state at the chosen target. */
		counts: Counts,
		/**
		 * Keeps session `session`'s reported state at the chosen target: written only when it differs from the stored
		 * one. `target` is the target an uploader's status is for (missing for a paused store, which uploads to none):
		 * one that is no longer the chosen target is dropped. Nothing is kept while no target is chosen.
		 */
		report: method(obj({ session: SessionId, status: BackupStatus, target: opt(BackupTargetId) })),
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
const Settings = backupPlugin.document("settings", {
	schema: obj({ enabled: bool() }),
	version: 1,
	initial: () => ({ enabled: false }),
	persist: true,
	// One small value that rarely changes: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

/**
 * The newest where-backups-go pick committed, by its number (`setTarget` numbers picks as they come in): in memory, the
 * object's while it lives, so it moves only with a transaction that commits. A pick checked after a newer one was saved
 * (its target opened slower) is refused at its commit, so the place stored is the latest pick's.
 */
const TargetPicks = backupPlugin.document("target-picks", {
	schema: obj({ saved: int() }),
	version: 1,
	initial: () => ({ saved: 0 }),
});

/**
 * Where backups go: one row (`slot` is `pi`) once the owner chose, none before. A target type's name and its settings,
 * opaque here (each target type checks its own with its schema), so a new target type changes nothing here. A table,
 * not a document: settings are any JSON value, and a document's schema cannot say so. `target` is the target's own id,
 * made when the owner chooses another place, kept only when a choice is the same place again (the same type, and the
 * type's `samePlace`): sessions keep their upload bookmark and their state per target id.
 */
const Targets = backupPlugin.table("target", {
	version: 1,
	columns: { slot: str(), target: BackupTargetId, type: str(), settings: json(unknown(), { version: 1 }) },
	key: ["slot"],
});

/** The key of the one row of `Targets`. */
const PI = { slot: "pi" };

/**
 * Where a store's backup stood, as version 1 of the sessions table stored it: why it retries or stopped as an English
 * sentence (`error`). Kept for the table's history and its migration (`stateOfV1`).
 */
const BackupStateV1 = union([
	obj({ kind: lit("synced") }),
	obj({ kind: lit("retrying"), error: str() }),
	obj({ kind: lit("paused"), reason: oneOf("off", "no_target") }),
	obj({
		kind: lit("stopped"),
		reason: oneOf("diverged", "behind", "refused", "invalid_target", "catch_up_failed"),
		error: str(),
	}),
]);

/** Where a store's backup stood, as version 1 stored it. */
type BackupStateV1 = Static<typeof BackupStateV1>;

/**
 * One row per session whose upload began here, keyed by the session: its state, missing until its first report, and
 * `changedAt`, when its kind last changed. Written only when the state changes, never per report. `kind` is `state`'s
 * kind as text, `none` without one, because the owner's list reads it through the index `by_state`, and a `json(...)`
 * column has no index. Version 1, kept as the history's base (and for the test that opens a store it wrote).
 */
export const SessionsV1 = backupPlugin.table("sessions", {
	version: 1,
	columns: { session: SessionId, kind: str(), state: opt(json(BackupStateV1, { version: 1 })), changedAt: EpochMs },
	key: ["session"],
	indexes: { by_state: ["kind", "changedAt"] },
});

/**
 * The sessions' rows (see version 1 above), version 2: each state is a target's (`target`, the chosen target's id when
 * it was stored; `""` for a row with no state, and for the rows version 1 left, whose target nobody knows), listed by
 * target, state and time (`by_target`); and a state says why as a problem (`BackupState` version 2: a version 1 cell's
 * sentence becomes its details). A row of another target is no state at the chosen one: not counted, not listed.
 */
export const Sessions = evolveTable(SessionsV1, (t) =>
	t
		.add("target", str({ default: "" }))
		.json("state", json(BackupState, { version: 2, migrate: (old) => stateOfV1(old as BackupStateV1) }))
		.dropIndex("by_state")
		.index("by_target", ["target", "kind", "changedAt"]),
);

/**
 * How many sessions are in each state, kept as the rows change: in the same commit as the row whose state changes.
 * Why not count the rows: a count reads every row in the state each time a row changes state, so an outage that turns
 * every session to `retrying` and back would read the whole table once per session.
 */
export const StateCounts = backupPlugin.document("counts", {
	schema: Counts,
	// 2: the chosen target's sessions only. Version 1's counts (every row whatever its target) migrate to none: its
	// rows are no target's at the sessions table's version 2.
	version: 2,
	migrate: () => ({ ...NONE_COUNTED }),
	initial: () => ({ ...NONE_COUNTED }),
	persist: true,
	// One small value: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

/** No session counted in any state. */
const NONE_COUNTED: Counts = { synced: 0, retrying: 0, paused: 0, stopped: 0 };

/** Serves `BackupStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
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
		// Where-backups-go picks, numbered as they come in; the newest committed is `TargetPicks`'. The count starts from
		// the saved number at the first pick, not here: a live reload keeps the document, and Chord fills it in only
		// after this factory ran.
		const picksSaved = self.document(TargetPicks);
		let picksAsked: number | undefined;
		// The files may lock the Pi's backup (`enabled`, `target`): each write is checked at its commit against the
		// installed policy, on the Pi's backup thing (the kind's seeded one).
		const policy = policySnapshot(self);
		const seed = self.get(OneThing, { kind: BackupKind.name });
		/**
		 * Refuses, at the commit, a change of `field` from `from` to `to` that a lock forbids, or one whose call `ctx` was
		 * cancelled by then.
		 */
		const checkLock = (
			tx: Tx,
			field: "enabled" | "target",
			from: JsonValue,
			to: JsonValue,
			ctx: Ctx<PiRoamPrincipal>,
		) => tx.check(() => checkLocks(policy, BackupKind.name, seed.thing.value, [{ field, from, to }], ctx));
		/**
		 * Whether a workspace of session `session`'s id exists, live or archived (a report comes from that session's own
		 * worker, so its kind needs no check).
		 */
		const exists = async (session: SessionId, ctx: Ctx<PiRoamPrincipal>) =>
			(await things.archivedOf({ workspaces: [session] }, ctx)).length > 0;
		/** Forgets session `session`: its row, and its count when the row is the chosen target's. */
		const forget = (session: SessionId, ctx: Ctx<PiRoamPrincipal>) =>
			self.tx(async (tx) => {
				const row = await tx.get(rows, { session });
				if (row === undefined) return null;
				tx.delete(rows, { session });
				const chosen = (await tx.get(targetRows, PI))?.target;
				if (row.state !== undefined && row.target === chosen) (await tx.draft(counts))[row.state.kind] -= 1;
				return null;
			}, ctx);
		return {
			enabled: self.derive([settings], ([value]) => value.enabled),
			setEnabled: (on, ctx) =>
				self.tx(async (tx) => {
					const draft = await tx.draft(settings);
					checkLock(tx, "enabled", draft.enabled, on, ctx);
					draft.enabled = on;
					return null;
				}, ctx),
			target: self.derive([targetRow], ([found]) => {
				const row = found[0];
				// A json column holds JSON.
				return row === undefined
					? null
					: { target: row.target, type: row.type, settings: row.settings as JsonValue };
			}),
			setTarget: async (asked, ctx) => {
				picksAsked ??= picksSaved.value.saved;
				const pick = ++picksAsked;
				// Stored as one open answered it (a folder placed), never as asked: a failed open refuses.
				const choice = asked === null ? null : await checkedChoice(targets.value, asked, ctx);
				// Checked: installed, its settings of its schema.
				const type = choice === null ? undefined : targets.value.get(choice.type)?.value;
				await self.tx(async (tx) => {
					const picks = await tx.draft(picksSaved);
					if (pick < picks.saved)
						throw invalid("args", "backup: a newer pick of where backups go was saved first", {
							message: messages.message("targetSuperseded"),
						});
					picks.saved = pick;
					const stored = await tx.get(targetRows, PI);
					// As `read` answers it: the type and settings, without the target's own id.
					checkLock(
						tx,
						"target",
						stored === undefined ? null : placeOf(stored),
						choice === null ? null : placeOf(choice),
						ctx,
					);
					if (choice === null) {
						// No target: no session has a state anywhere.
						if ((await tx.get(targetRows, PI)) !== undefined) Object.assign(await tx.draft(counts), NONE_COUNTED);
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
								(uuidv7() as BackupTargetId);
					tx.put(targetRows, { ...PI, ...choice, target });
					// Another target: no session has a state there yet (the rows of the one before count no more).
					if (target !== row?.target) Object.assign(await tx.draft(counts), NONE_COUNTED);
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
					// The key; a row without a reported state, or another target's, is left out.
					one: ({ session, target }: { session: SessionId; target: BackupTargetId }) =>
						query(Sessions).where((c) => and(eq(c.session, session), eq(c.target, target), ne(c.kind, "none"))),
					// Index `by_target`.
					inState: ({ target, state }: { target: BackupTargetId; state: StateKind }) =>
						query(Sessions)
							.where((c) => and(eq(c.target, target), eq(c.kind, state)))
							.orderBy((c) => c.changedAt, "asc"),
				},
			),
			counts,
			report: async ({ session, status, target }, ctx) => {
				const state = status.state;
				// `uploading` and the last commit change on every upload: they are never stored.
				if (state.kind === "uploading") return null;
				/** Stores the state; `false` when the session has no row and `exists` is not known. */
				const store = (exists: boolean) =>
					self.tx(async (tx) => {
						const row = await tx.get(rows, { session });
						if (row === undefined && !exists) return false;
						// The chosen target at this write's turn: a report for another (late, the one before) says nothing of
						// it, and with none chosen there is nothing to keep a state at.
						const chosen = (await tx.get(targetRows, PI))?.target;
						if (chosen === undefined || (target !== undefined && target !== chosen)) return true;
						// A state of another target is none at this one.
						const from = row?.target === chosen ? row.state : undefined;
						if (from !== undefined && sameState(from, state)) return true;
						// Another reason or problem in the same kind: `changedAt` stays, so the list keeps the longest first.
						if (from?.kind === state.kind) {
							tx.update(rows, { session }, { state });
							return true;
						}
						tx.put(rows, { session, target: chosen, kind: state.kind, state, changedAt: status.reportedAt });
						recount(await tx.draft(counts), from?.kind, state.kind);
						return true;
					}, ctx);
				// A late report of a deleted session would make its row again: a session's first report checks it exists.
				if (!(await store(false))) {
					if (!(await exists(session, ctx))) {
						throw invalid("args", `backup: no session ${session}`, { message: messages.message("noSession") });
					}
					await store(true);
					// The session removed meanwhile (its removal and its `workspaceGone` may have run between the check and
					// the write): the row made is taken back. Read after the write: the removal's commit comes before its
					// hook.
					if (!(await exists(session, ctx))) await forget(session, ctx);
				}
				return null;
			},
			has: ({ session }, ctx) => self.tx(async (tx) => (await tx.get(rows, { session })) !== undefined, ctx),
			track: ({ session }, ctx) =>
				self.tx(async (tx) => {
					// A row with no state: no list or count reads it until the session's first report fills it.
					if ((await tx.get(rows, { session })) === undefined) {
						tx.put(rows, { session, target: "", kind: "none", changedAt: NO_TIME });
					}
					return null;
				}, ctx),
			forget: ({ session }, ctx) => forget(session, ctx),
		};
	});
}

/**
 * `choice` as it is stored: refused unless it opens now with the target types `types` and the settings that open
 * answered fit the type's schema; those settings (the target opened is closed again).
 */
async function checkedChoice(
	types: ReadonlyMap<string, TableItem<BackupTargetType>>,
	choice: TargetChoice,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<TargetChoice> {
	const opened = await openChoice(types, choice, ctx);
	if (opened.kind !== "open") {
		throw invalid("args", `backup: target ${choice.type} did not open (${opened.kind})`, { message: opened.message });
	}
	await opened.target.close(ctx);
	// What the open added (an organization, a placed folder) came from outside the ask: the next open checks it against
	// the type's schema, so a choice it would refuse is never stored over the one in force.
	const wrong = checkValue(types.get(choice.type)!.value.settings, opened.settings);
	if (wrong !== undefined) {
		throw invalid("args", `backup: target ${choice.type} answered settings it can't open with: ${wrong}`, {
			message: messages.message("badTargetSettings", wrong),
		});
	}
	// Checked against the type's schema just now.
	return { ...choice, settings: opened.settings as TargetChoice["settings"] };
}

/** Where backups go as a lock compares it: the type and its settings (a JSON column holds JSON). */
function placeOf({ type, settings }: { readonly type: string; readonly settings: unknown }): JsonValue {
	return { type, settings: settings as JsonValue };
}

/** Whether `a` and `b` are the same state: the same kind, reason and problem. */
function sameState(a: BackupState, b: BackupState): boolean {
	switch (a.kind) {
		case "synced":
			return b.kind === "synced";
		case "retrying":
			return b.kind === "retrying" && sameProblem(a.problem, b.problem);
		case "paused":
			return b.kind === "paused" && b.reason === a.reason;
		case "stopped":
			return b.kind === "stopped" && b.reason === a.reason && sameProblem(a.problem, b.problem);
	}
}

/** Whether problems `a` and `b` say the same: the same message (namespace, key, each parameter) and details. */
function sameProblem(a: Problem, b: Problem): boolean {
	const [x, y] = [a.message, b.message];
	return (
		a.details === b.details &&
		x.namespace === y.namespace &&
		x.key === y.key &&
		x.params.length === y.params.length &&
		x.params.every((param, at) => param === y.params[at])
	);
}

/**
 * A version 1 state as version 2 says it: its sentence becomes the details of the plugin's message for its kind and
 * reason (the target's own reason it lost is not recovered).
 */
function stateOfV1(old: BackupStateV1): BackupState {
	switch (old.kind) {
		case "synced":
		case "paused":
			return old;
		case "retrying":
			return { kind: "retrying", problem: { message: messages.message("uploadFailed"), details: old.error } };
		case "stopped":
			return {
				kind: "stopped",
				reason: old.reason,
				problem: { message: stoppedMessage(old.reason), details: old.error },
			};
	}
}

/** Moves one session from state `from` (`undefined`: not counted yet) to state `to` in `counts`. */
function recount(counts: Counts, from: keyof Counts | undefined, to: keyof Counts): void {
	if (from !== undefined) counts[from] -= 1;
	counts[to] += 1;
}
