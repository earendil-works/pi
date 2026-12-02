// The agent thing's store (`AgentStore`, target §9): its tables' rows as named queries and every write: A's row made
// before the session's commit (`insert`, the session's own folder made on disk first), the choices people and agents
// make (`setModel`, `moveLocation`, `setCompaction`), the worker's reports through the fence (`report`), and A's
// removal with the worker's data (`remove`). Each write is one transaction; the store object holds its line from a
// body through its commit, so a body's reads are at its commit's turn. Every write but `insert` changes only rows that
// exist: after A went, a late report or choice writes nothing. Server code of this plugin only: it checks no caller
// (A's admission gives the methods; the checks a method makes beyond its tick are made before it is called).

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
	ConversationKey,
	type Ctx,
	eq,
	type FacetHost,
	gt,
	int,
	invalid,
	local,
	MAIN_CONVERSATION,
	method,
	nul,
	obj,
	opt,
	type P4Principal,
	queries,
	query,
	type Static,
	str,
	type Tx,
	union,
} from "@earendil-works/p4/v1";
import { ServerRuntime, Things, WorkerRunners } from "@earendil-works/p4/v1/server";
import {
	AgentInfo,
	CompactionOrNull,
	LocationOrNull,
	ModelChoiceOrNull,
	Report,
	ReportAnswer,
	RunState,
	StartLocation,
} from "./contract.ts";
import { factsOf, SessionFacts, sameFacts } from "./facts.ts";
import { messages } from "./messages.ts";
import { type AgentLine, Agents, type Choice, Conversations, type SettingLine, Settings } from "./tables.ts";

/**
 * A live query or list read whole: an agent thing's rows of one kind are tens (its conversations, their choices), so
 * they come whole and live, never paged. Until Chord reads a list whole ([ERNDL-1411 Chord: a list read
 * whole](https://linear.app/earendil/issue/ERNDL-1411)), the largest first page stands for "no end".
 */
export const WHOLE = { first: Number.MAX_SAFE_INTEGER } as const;

/** An agent thing's row as the store's queries answer it: its session, desired values, fence and observed state. */
export const AgentRow = obj({
	agent: str(),
	session: str(),
	createdAt: int(),
	model: ModelChoiceOrNull,
	location: LocationOrNull,
	incarnation: str(),
	seq: int(),
	run: RunState,
	busy: int(),
	waiting: int(),
	lastMessage: int(),
	answeredAt: int(),
	wakeAt: int(),
});

/** An agent thing's row (see `AgentRow`). */
export type AgentRow = Static<typeof AgentRow>;

/** A conversation's own choices as stored: each never set (absent) or set (its `null`: cleared). */
export const SettingRow = obj({
	conversation: ConversationKey,
	model: opt(ModelChoiceOrNull),
	location: opt(LocationOrNull),
	compaction: opt(CompactionOrNull),
});

/** What `report` did, and the session's facts when the report changed them (to publish after its commit). */
export const Reported = obj({ answer: ReportAnswer, facts: union([SessionFacts, nul()]) });

/** What `report` did (see `Reported`). */
export type Reported = Static<typeof Reported>;

/** The agent thing's store: its rows as named queries (each a key or index search), and every write. */
export const AgentStore = local("sessions.store", {
	version: 1,
	params: {},
	members: {
		/**
		 * The agent things' rows: one by id; all in key order (the start pass); a session's; those with work in the
		 * foreground (every row: a session left out would never resume); those whose wake comes after `after`, earliest
		 * first.
		 */
		agents: queries(AgentRow, {
			one: obj({ agent: str() }),
			all: obj({}),
			ofSession: obj({ session: str() }),
			working: obj({}),
			wakes: obj({ after: int() }),
		}),
		/** An agent thing's conversations with a choice of their own. */
		settings: queries(SettingRow, { of: obj({ agent: str() }) }),
		/** An agent thing's reported conversations, newest first. */
		conversations: queries(AgentInfo, { of: obj({ agent: str() }) }),
		/**
		 * Writes agent thing `agent`'s row for session `session` (before the commit that makes it): the start location
		 * resolved (`ownFolder`: `<workRoot>/<Pi's id>/<session>` on that machine, made on disk first, mode 0700).
		 */
		insert: method(obj({ agent: str(), session: str(), model: ModelChoiceOrNull, location: StartLocation })),
		/**
		 * Removes agent thing `agent`'s rows, after its session's worker stopped and its data was deleted (a failure
		 * rejects, its rows kept, so a retry finds the session again; no runner now: the sweep finds the data later).
		 * Safe to repeat.
		 */
		remove: method(obj({ agent: str() })),
		/** Sets the session's default model (no `conversation`) or a conversation's own. */
		setModel: method(obj({ agent: str(), conversation: opt(ConversationKey), model: ModelChoiceOrNull })),
		/** Sets the session's default location (no `conversation`) or moves a conversation (`null`: its move dropped). */
		moveLocation: method(obj({ agent: str(), conversation: opt(ConversationKey), location: LocationOrNull })),
		/** Sets a conversation's own compaction (`null`: cleared). */
		setCompaction: method(obj({ agent: str(), conversation: ConversationKey, compaction: CompactionOrNull })),
		/**
		 * Applies session `session`'s report from its worker of incarnation `incarnation` (Chord's, never the report's)
		 * through the fence (see `fence`), and answers what it did with the session's facts when they changed.
		 */
		report: method(obj({ session: str(), incarnation: str(), report: Report }), Reported),
	},
});

/** Serves `AgentStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(AgentStore, (_params, self) => {
		const agents = self.table(Agents);
		const settings = self.table(Settings);
		const conversations = self.table(Conversations);
		const runtime = self.registry(ServerRuntime);
		const runners = self.registry(WorkerRunners);
		const things = self.get(Things, {});
		// Pi stays for the server's life: its id is read once.
		let pi: Promise<string> | undefined;
		/** Where session `session` gets its own folder: `<workRoot>/<Pi's id>/<session>`, so Pis never share one. */
		const ownFolder = async (session: string, ctx: Ctx<P4Principal>) => {
			pi ??= things.pi({}, ctx);
			return join(runtime.value.workRoot, await pi, session);
		};
		/** Runs `change` while agent thing `agent`'s row is there (it went: nothing written). */
		const onRow = (agent: string, change: (tx: Tx) => Promise<void>, ctx: Ctx<P4Principal>) =>
			self.tx(async (tx) => {
				if ((await tx.get(agents, { agent })) === undefined) return null;
				await change(tx);
				return null;
			}, ctx);
		return {
			agents: self.queries(
				agents,
				{ map: agentRowOf },
				{
					// The key.
					one: ({ agent }: { agent: string }) => query(Agents).where((row) => eq(row.agent, agent)),
					all: (_args: Record<never, never>) => query(Agents).orderBy((row) => row.agent),
					// Index `by_session`.
					ofSession: ({ session }: { session: string }) => query(Agents).where((row) => eq(row.session, session)),
					// Index `working`.
					working: (_args: Record<never, never>) =>
						query(Agents)
							.where((row) => eq(row.working, 1))
							.orderBy((row) => row.agent),
					// Index `by_wake`.
					wakes: ({ after }: { after: number }) =>
						query(Agents)
							.where((row) => gt(row.wakeAt, after))
							.orderBy((row) => row.wakeAt)
							.orderBy((row) => row.agent),
				},
			),
			settings: self.queries(
				settings,
				{ map: settingRowOf },
				{
					// The key's prefix.
					of: ({ agent }: { agent: string }) => query(Settings).where((row) => eq(row.agent, agent)),
				},
			),
			conversations: self.queries(
				conversations,
				{
					map: ({ conversation, name, model, location, run, lastActivity }) => ({
						conversation,
						name,
						model,
						location,
						run,
						lastActivity,
					}),
				},
				{
					// Index `by_activity`, newest first.
					of: ({ agent }: { agent: string }) =>
						query(Conversations)
							.where((row) => eq(row.agent, agent))
							.orderBy((row) => row.lastActivity, "desc")
							.orderBy((row) => row.conversation, "desc"),
				},
			),
			insert: async ({ agent, session, model, location }, ctx) => {
				const resolved = await resolveLocation(location, () => ownFolder(session, ctx));
				// An empty folder a refused make leaves is harmless; a session without its folder is not.
				if (location.kind === "ownFolder") await mkdir(resolved!.folder, { recursive: true, mode: 0o700 });
				return self.tx(async (tx) => {
					tx.put(agents, {
						agent,
						session,
						createdAt: Date.now(),
						model,
						location: resolved,
						incarnation: "",
						seq: 0,
						run: { kind: "idle" },
						busy: 0,
						working: 0,
						waiting: 0,
						lastMessage: 0,
						answeredAt: 0,
						wakeAt: 0,
					});
					return null;
				}, ctx);
			},
			remove: async ({ agent }, ctx) => {
				const row = await agents.get({ agent }, ctx);
				if (row === undefined) return null;
				// The worker stopped and its data deleted before the rows go: a failure keeps them, so a retry knows the
				// session. No runner now (its plugin reloading): the sweep at the next runner finds the data.
				await runners.value?.remove(row.session);
				return self.tx(async (tx) => {
					tx.delete(agents, { agent });
					// The keys' prefix: one statement each.
					tx.deleteWhere(settings, (r) => eq(r.agent, agent));
					tx.deleteWhere(conversations, (r) => eq(r.agent, agent));
					return null;
				}, ctx);
			},
			setModel: ({ agent, conversation, model }, ctx) =>
				onRow(
					agent,
					async (tx) => {
						if (conversation === undefined) tx.update(agents, { agent }, { model });
						else await choose(tx, agent, conversation, { model: { kind: "set", value: model } });
					},
					ctx,
				),
			moveLocation: ({ agent, conversation, location }, ctx) =>
				onRow(
					agent,
					async (tx) => {
						if (conversation === undefined) tx.update(agents, { agent }, { location });
						// A dropped move: the conversation follows its owner again.
						else
							await choose(tx, agent, conversation, {
								location: location === null ? UNSET : { kind: "set", value: location },
							});
					},
					ctx,
				),
			setCompaction: ({ agent, conversation, compaction }, ctx) =>
				onRow(
					agent,
					(tx) => choose(tx, agent, conversation, { compaction: { kind: "set", value: compaction } }),
					ctx,
				),
			report: ({ session, incarnation, report }, ctx) =>
				self
					.tx(async (tx) => {
						const [row] = (
							await tx.page(
								agents,
								query(Agents).where((r) => eq(r.session, session)),
								1,
							)
						).items;
						if (row === undefined) return { answer: "gone", facts: null } as const;
						const current = () => runtime.value.currentWorker(session) === incarnation;
						const decided = fence(row, incarnation, report, current());
						if (decided !== "apply") return { answer: decided, facts: null };
						// Decided again in the commit's step: the base's record of the session's worker may change in between.
						tx.check(() => {
							if (!current()) throw new StaleReport();
						});
						const after = await apply(tx, row, incarnation, report);
						const facts = factsOf(after);
						return { answer: "applied", facts: sameFacts(factsOf(row), facts) ? null : facts } as const;
					}, ctx)
					.catch((error: unknown) => {
						if (error instanceof StaleReport) return { answer: "stale", facts: null } as const;
						throw error;
					}),
		};

		/**
		 * Writes conversation `conversation`'s choices `chosen` (the others kept; none left: no row): `MAIN_CONVERSATION`,
		 * or one the worker reported; any other is refused.
		 */
		async function choose(
			tx: Tx,
			agent: string,
			conversation: string,
			chosen: Partial<StoredChoices>,
		): Promise<void> {
			if (
				conversation !== MAIN_CONVERSATION &&
				(await tx.get(conversations, { agent, conversation })) === undefined
			) {
				throw invalid("args", `sessions: ${agent} has no conversation ${conversation}`, {
					message: messages.message("noConversation"),
				});
			}
			const before = await tx.get(settings, { agent, conversation });
			const model = chosen.model ?? before?.model ?? UNSET;
			const location = chosen.location ?? before?.location ?? UNSET;
			const compaction = chosen.compaction ?? before?.compaction ?? UNSET;
			// A conversation with no choice of its own left (a dropped move) has no row.
			if (model.kind === "unset" && location.kind === "unset" && compaction.kind === "unset") {
				tx.delete(settings, { agent, conversation });
			} else tx.put(settings, { agent, conversation, model, location, compaction });
		}

		/**
		 * Applies `report` (the fence let it through) over `row`: a whole one replaces the observed state, its unnamed
		 * conversations removed with their choices; changes set what they carry, upsert the conversations they name and
		 * remove the ended ones with their choices. The newest message's and answer's times only move forward. Answers the
		 * row as written.
		 */
		async function apply(tx: Tx, row: AgentLine, incarnation: string, report: Report): Promise<AgentLine> {
			const { agent } = row;
			let waiting = row.waiting;
			const named = report.agents ?? [];
			if (report.kind === "whole") {
				const kept = new Set(named.map(({ conversation }) => conversation));
				for await (const old of tx.rows(
					conversations,
					query(Conversations).where((r) => eq(r.agent, agent)),
				)) {
					if (!kept.has(old.conversation)) ended(tx, agent, old.conversation);
				}
				waiting = named.filter(({ run }) => run.kind === "waiting").length;
			} else {
				for (const conversation of report.ended ?? []) {
					const old = await tx.get(conversations, { agent, conversation });
					if (old === undefined) continue;
					if (old.run.kind === "waiting") waiting--;
					ended(tx, agent, conversation);
				}
				for (const { conversation, run } of named) {
					const old = await tx.get(conversations, { agent, conversation });
					waiting += (run.kind === "waiting" ? 1 : 0) - (old?.run.kind === "waiting" ? 1 : 0);
				}
			}
			for (const reported of named) tx.put(conversations, { agent, ...reported });
			const busy = report.busy ?? row.busy;
			const wakeAt = report.wakeAt === undefined ? row.wakeAt : (report.wakeAt ?? 0);
			const after = {
				...row,
				incarnation,
				seq: report.seq,
				run: report.run ?? row.run,
				busy,
				working: busy > 0 ? 1 : 0,
				waiting,
				lastMessage: Math.max(row.lastMessage, report.lastMessage ?? 0),
				answeredAt: Math.max(row.answeredAt, report.answeredAt ?? 0),
				wakeAt,
			};
			const { agent: _key, ...set } = after;
			tx.update(agents, { agent }, set);
			return after;
		}

		/** Removes an ended conversation's row and its choices (decision 127). */
		function ended(tx: Tx, agent: string, conversation: string): void {
			tx.delete(conversations, { agent, conversation });
			tx.delete(settings, { agent, conversation });
		}
	});
}

/** A choice never set. */
const UNSET = { kind: "unset" } as const;

/** A conversation's own choices as stored (see `Settings`). */
type StoredChoices = {
	readonly model: Choice<Static<typeof ModelChoiceOrNull>>;
	readonly location: Choice<Static<typeof LocationOrNull>>;
	readonly compaction: Choice<Static<typeof CompactionOrNull>>;
};

/** A report the commit's step found from a worker that is no longer the session's current one. */
class StaleReport extends Error {}

/**
 * What the fence decides for `report` from the worker of incarnation `incarnation` over A's row `row`, `current`
 * whether that worker is the one the base records as the session's now: an older worker's is `stale` (Chord's
 * incarnation is an identity: it can't order two workers, so only the base's record tells); a new incarnation's first
 * report must be whole (`sendWhole` otherwise); the same one's applies only a `seq` above the last (at or below:
 * `stale`), a change only right after it (a gap: `sendWhole`).
 */
export function fence(
	row: { readonly incarnation: string; readonly seq: number },
	incarnation: string,
	report: { readonly kind: "whole" | "changes"; readonly seq: number },
	current: boolean,
): "apply" | "sendWhole" | "stale" {
	if (!current) return "stale";
	if (row.incarnation !== incarnation) return report.kind === "whole" ? "apply" : "sendWhole";
	if (report.seq <= row.seq) return "stale";
	return report.kind === "whole" || report.seq === row.seq + 1 ? "apply" : "sendWhole";
}

/**
 * Where a session starting at `start` works: its location; its own folder (`ownFolder()`) on the machine named; or
 * nowhere.
 */
async function resolveLocation(
	start: StartLocation,
	ownFolder: () => Promise<string>,
): Promise<Static<typeof LocationOrNull>> {
	switch (start.kind) {
		case "at":
			return start.location;
		case "ownFolder":
			return { machine: start.machine, folder: await ownFolder() };
		case "nowhere":
			return null;
	}
}

/** An agent thing's row as the queries answer it (the index column `working` is `busy`'s). */
function agentRowOf({ working: _working, ...row }: AgentLine): AgentRow {
	return row;
}

/** A conversation's choices as the queries answer them: each never set left out. */
function settingRowOf({ conversation, model, location, compaction }: SettingLine) {
	return {
		conversation,
		...(model.kind === "set" ? { model: model.value } : {}),
		...(location.kind === "set" ? { location: location.value } : {}),
		...(compaction.kind === "set" ? { compaction: compaction.value } : {}),
	};
}
