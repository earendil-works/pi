// The agent thing's store (`AgentStore`, target §9): its tables' rows as named queries and every write: A's row made
// before the session's commit (`insert`, the session's own folder made on disk first), the choices people and agents
// make (`setModel`, `moveLocation`, `setCompaction`), the worker's reports through the fence (`report`), A's removal
// with the worker's data (`remove`), and the reads a move's report counts the stored choices naming things by
// (`choiceCount`, `choicesNaming`, `choicesOf`; `references.ts`). Each write is one transaction; the store object
// holds its line from a body through its commit, so a body's reads are at its commit's turn. Every write but `insert`
// changes only rows that exist: after A went, a late report or choice writes nothing. Server code of this plugin only:
// it checks no caller (A's admission gives the methods; the checks a method makes beyond its tick are made before it
// is called).

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
	arr,
	ConversationKey,
	type Ctx,
	eq,
	type FacetHost,
	inArray,
	int,
	invalid,
	local,
	MAIN_CONVERSATION,
	method,
	obj,
	oneOf,
	opt,
	type P4Principal,
	queries,
	query,
	type Static,
	str,
	type Tx,
} from "@earendil-works/p4/v1";
import { ServerRuntime, Things } from "@earendil-works/p4/v1/server";
import { SessionIndexRow } from "./contract.server.ts";
import {
	CompactionOrNull,
	ConversationInfo,
	ConversationSetting,
	LocationOrNull,
	ModelChoiceOrNull,
	Report,
	ReportAnswer,
	RunState,
	StartLocation,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { type AgentLine, Agents, type Choice, Conversations, type SettingLine, Settings } from "./tables.ts";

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
	lastMessage: int(),
	answeredAt: int(),
	wakeAt: int(),
});

/** An agent thing's row (see `AgentRow`). */
export type AgentRow = Static<typeof AgentRow>;

/** What kind of stored choice names a thing: a location (its machine) or a model (its provider). */
const ChoiceWhat = oneOf("location", "model");

/** One stored choice naming a thing: the session it is the choice of, the thing, and what kind of choice. */
export const ChoiceNaming = obj({ session: str(), thing: str(), what: ChoiceWhat });

/** One stored choice naming a thing (see `ChoiceNaming`). */
export type ChoiceNaming = Static<typeof ChoiceNaming>;

/** How many stored choices of one kind name a thing. */
export const ChoiceTally = obj({ thing: str(), what: ChoiceWhat, count: int() });

/** How many stored choices of one kind name a thing (see `ChoiceTally`). */
export type ChoiceTally = Static<typeof ChoiceTally>;

/** The agent thing's store: its rows as named queries (each a key or index search), and every write. */
export const AgentStore = local("sessions.store", {
	version: 1,
	params: {},
	members: {
		/**
		 * The agent things' rows: one by id; all in key order (the facts' start pass); a session's; those the start pass
		 * starts, with work in the foreground or a wake set, in key order (every row: a session left out would never
		 * resume).
		 */
		agents: queries(AgentRow, {
			one: obj({ agent: str() }),
			all: obj({}),
			ofSession: obj({ session: str() }),
			pending: obj({}),
		}),
		/**
		 * The sessions there are, by their agent things' rows (`SessionIndex`'s, `contract.server.ts`): one by id; every
		 * one in id order (index `by_session`).
		 */
		index: queries(SessionIndexRow, { one: obj({ session: str() }), all: obj({}) }),
		/** An agent thing's conversations with a choice of their own. */
		settings: queries(ConversationSetting, { of: obj({ agent: str() }) }),
		/** An agent thing's reported conversations, newest first. */
		conversations: queries(ConversationInfo, { of: obj({ agent: str() }) }),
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
		 * through the fence (see `fence`), and answers what it did.
		 */
		report: method(obj({ session: str(), incarnation: str(), report: Report }), ReportAnswer),
		/**
		 * How many stored choices name one of `things`: the sessions' defaults and the conversations' own choices, a
		 * location by its machine, a model by its provider (counted in the indexes `by_machine` and `by_provider`).
		 */
		choiceCount: method(obj({ things: arr(str()) }), int()),
		/**
		 * The stored choices naming one of `things`, each with its session (read by the indexes `by_machine` and
		 * `by_provider`). Server code only: it has no bound of its own; a move's report reads it only when
		 * `choiceCount` is below the number of workspaces it counts in.
		 */
		choicesNaming: method(obj({ things: arr(str()) }), arr(ChoiceNaming)),
		/** How many stored choices of sessions `sessions` name each of `things`, by kind (read by each session's key). */
		choicesOf: method(obj({ sessions: arr(str()), things: arr(str()) }), arr(ChoiceTally)),
	},
});

/** Serves `AgentStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(AgentStore, (_params, self) => {
		const agents = self.table(Agents);
		const settings = self.table(Settings);
		const conversations = self.table(Conversations);
		const runtime = self.registry(ServerRuntime);
		const things = self.get(Things, {});
		/**
		 * Where session `session` starting at `start` works: its location; its own folder, `<workRoot>/<Pi's id>/<session>`
		 * (Pis on one machine never share one; one keyed read of Pi's id per make, a rare write), made on disk first, mode
		 * 0700 (an empty folder a refused make leaves is harmless; a session without its folder is not); or nowhere.
		 */
		const located = async (session: string, start: StartLocation, ctx: Ctx<P4Principal>) => {
			switch (start.kind) {
				case "at":
					return start.location;
				case "ownFolder": {
					const folder = join(runtime.value.workRoot, await things.pi({}, ctx), session);
					await mkdir(folder, { recursive: true, mode: 0o700 });
					return { machine: start.machine, folder };
				}
				case "nowhere":
					return null;
			}
		};
		/** Runs `change` over agent thing `agent`'s row while it is there (it went: nothing written). */
		const onRow = (agent: string, change: (tx: Tx, row: AgentLine) => Promise<void>, ctx: Ctx<P4Principal>) =>
			self.tx(async (tx) => {
				const row = await tx.get(agents, { agent });
				if (row === undefined) return null;
				await change(tx, row);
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
					// Index `pending`.
					pending: (_args: Record<never, never>) =>
						query(Agents)
							.where((row) => eq(row.pending, 1))
							.orderBy((row) => row.agent),
				},
			),
			index: self.queries(
				agents,
				{ map: ({ session }) => ({ session }), reads: ["session"] },
				{
					// Index `by_session`.
					one: ({ session }: { session: string }) => query(Agents).where((row) => eq(row.session, session)),
					// Index `by_session`.
					all: (_args: Record<never, never>) => query(Agents).orderBy((row) => row.session),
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
				const resolved = await located(session, location, ctx);
				return self.tx(async (tx) => {
					tx.put(agents, {
						agent,
						session,
						createdAt: Date.now(),
						model,
						location: resolved,
						machine: machineOf(resolved),
						provider: providerOf(model),
						incarnation: "",
						seq: 0,
						run: { kind: "idle" },
						busy: 0,
						pending: 0,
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
				// session. The runner the route uses (its wraps: one running the worker elsewhere removes its own); none now
				// (its plugin reloading): the sweep at the next runner finds the data.
				await (await runtime.value.runner(ctx))?.remove(row.session, ctx);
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
					async (tx, row) => {
						if (conversation === undefined) tx.update(agents, { agent }, { model, provider: providerOf(model) });
						else await choose(tx, row, conversation, { model: { kind: "set", value: model } });
					},
					ctx,
				),
			moveLocation: ({ agent, conversation, location }, ctx) =>
				onRow(
					agent,
					async (tx, row) => {
						if (conversation === undefined)
							tx.update(agents, { agent }, { location, machine: machineOf(location) });
						// A dropped move: the conversation follows its owner again.
						else
							await choose(tx, row, conversation, {
								location: location === null ? UNSET : { kind: "set", value: location },
							});
					},
					ctx,
				),
			setCompaction: ({ agent, conversation, compaction }, ctx) =>
				onRow(
					agent,
					(tx, row) => choose(tx, row, conversation, { compaction: { kind: "set", value: compaction } }),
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
						if (row === undefined) return GONE;
						const current = () => runtime.value.currentWorker(session) === incarnation;
						switch (fence(row, incarnation, report, current())) {
							case "sendWhole":
								return SEND_WHOLE;
							case "behind":
								return { kind: "behind" as const, seq: row.seq };
							case "stale":
								return STALE;
							case "apply":
								break;
						}
						// Decided again in the commit's step: the base's record of the session's worker may change in between.
						tx.check(() => {
							if (!current()) throw new StaleReport();
						});
						await apply(tx, row, incarnation, report);
						return APPLIED;
					}, ctx)
					.catch((error: unknown) => {
						if (error instanceof StaleReport) return STALE;
						throw error;
					}),
			choiceCount: async ({ things }, ctx) => {
				let count = 0;
				for (const { column } of NAMING) {
					count += await agents.count(
						query(Agents).where((r) => inArray(r[column], things)),
						ctx,
					);
					count += await settings.count(
						query(Settings).where((r) => inArray(r[column], things)),
						ctx,
					);
				}
				return count;
			},
			choicesNaming: async ({ things }, ctx) => {
				const found: ChoiceNaming[] = [];
				for (const { column, what } of NAMING) {
					for await (const row of agents.rows(
						query(Agents).where((r) => inArray(r[column], things)),
						ctx,
					)) {
						found.push({ session: row.session, thing: row[column], what });
					}
					for await (const row of settings.rows(
						query(Settings).where((r) => inArray(r[column], things)),
						ctx,
					)) {
						found.push({ session: row.session, thing: row[column], what });
					}
				}
				return found;
			},
			choicesOf: async ({ sessions, things }, ctx) => {
				const named = new Set(things);
				const tally = choiceTally();
				const add = (row: AgentLine | SettingLine) => {
					for (const { column, what } of NAMING) if (named.has(row[column])) tally.add(what, row[column]);
				};
				// A's rows by the index `by_session`, then their conversations' choices by the key's prefix.
				const agentIds: string[] = [];
				for await (const row of agents.rows(
					query(Agents).where((r) => inArray(r.session, sessions)),
					ctx,
				)) {
					add(row);
					agentIds.push(row.agent);
				}
				for await (const row of settings.rows(
					query(Settings).where((r) => inArray(r.agent, agentIds)),
					ctx,
				)) {
					add(row);
				}
				return tally.tallies();
			},
		};

		/**
		 * Writes conversation `conversation`'s choices `chosen` (the others kept; none left: no row): `MAIN_CONVERSATION`,
		 * or one the worker reported; any other is refused.
		 */
		async function choose(
			tx: Tx,
			{ agent, session }: AgentLine,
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
			} else {
				const machine = location.kind === "set" ? machineOf(location.value) : "";
				const provider = model.kind === "set" ? providerOf(model.value) : "";
				tx.put(settings, { agent, conversation, session, model, location, compaction, machine, provider });
			}
		}

		/**
		 * Applies `report` (the fence let it through) over `row`: a whole one replaces the observed state, its unnamed
		 * conversations removed with their choices; changes set what they carry, upsert the conversations they name and
		 * remove the ended ones with their choices. The newest message's and answer's times only move forward. Writes the
		 * fence and the observed columns only, never a choice.
		 */
		async function apply(tx: Tx, row: AgentLine, incarnation: string, report: Report): Promise<void> {
			const { agent } = row;
			if (report.kind === "whole") {
				const kept = new Set(report.conversations.map(({ conversation }) => conversation));
				for await (const old of tx.rows(
					conversations,
					query(Conversations).where((r) => eq(r.agent, agent)),
				)) {
					if (!kept.has(old.conversation)) ended(tx, agent, old.conversation);
				}
			} else for (const conversation of report.ended ?? []) ended(tx, agent, conversation);
			for (const reported of report.conversations ?? []) tx.put(conversations, { agent, ...reported });
			const busy = report.busy ?? row.busy;
			const wakeAt = report.wakeAt === undefined ? row.wakeAt : (report.wakeAt ?? 0);
			tx.update(
				agents,
				{ agent },
				{
					incarnation,
					seq: report.seq,
					run: report.run ?? row.run,
					busy,
					pending: busy > 0 || wakeAt > 0 ? 1 : 0,
					lastMessage: Math.max(row.lastMessage, report.lastMessage ?? 0),
					answeredAt: Math.max(row.answeredAt, report.answeredAt ?? 0),
					wakeAt,
				},
			);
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

/** The thing a location names: its machine (`""`: none). */
export function machineOf(location: Static<typeof LocationOrNull>): string {
	return location?.machine ?? "";
}

/** The thing a model choice names: its provider (`""`: none). */
export function providerOf(model: Static<typeof ModelChoiceOrNull>): string {
	return model?.provider ?? "";
}

/** The columns naming things, on A's rows and the conversations' choices alike, and what kind of choice each is. */
const NAMING = [
	{ column: "machine", what: "location" },
	{ column: "provider", what: "model" },
] as const;

/** Counts stored choices naming things, by kind and thing (`choicesOf` here, the report's read by the thing). */
export function choiceTally() {
	const counts = { location: new Map<string, number>(), model: new Map<string, number>() };
	return {
		add(what: ChoiceTally["what"], thing: string): void {
			counts[what].set(thing, (counts[what].get(thing) ?? 0) + 1);
		},
		tallies(): ChoiceTally[] {
			return NAMING.flatMap(({ what }) => [...counts[what]].map(([thing, count]) => ({ thing, what, count })));
		},
	};
}

/** A conversation's own choices as stored (see `Settings`). */
type StoredChoices = {
	readonly model: Choice<Static<typeof ModelChoiceOrNull>>;
	readonly location: Choice<Static<typeof LocationOrNull>>;
	readonly compaction: Choice<Static<typeof CompactionOrNull>>;
};

/** The answers that carry nothing but their kind. */
const APPLIED = { kind: "applied" } as const;
const SEND_WHOLE = { kind: "sendWhole" } as const;
const STALE = { kind: "stale" } as const;
const GONE = { kind: "gone" } as const;

/** A report the commit's step found from a worker that is no longer the session's current one. */
class StaleReport extends Error {}

/**
 * What the fence decides for `report` from the worker of incarnation `incarnation` over A's row `row`, `current`
 * whether that worker is the one the base records as the session's now: an older worker's is `stale` (Chord's
 * incarnation is an identity: it can't order two workers, so only the base's record tells); a new incarnation's first
 * report must be whole (`sendWhole` otherwise); the same one's applies only a `seq` above the last, a change only right
 * after it (a gap: `sendWhole`).
 *
 * The `seq` is the server's, kept in A's row; a worker's reporter doesn't keep it across its own restart. One at or
 * below the last from the current worker is `behind`: that worker's reporter restarted (a reload of the sessions
 * facet on the same worker: same incarnation, `seq` from 1 again) or lost the answer to a report the server applied,
 * and it goes on after the row's `seq` with a whole report (it can't know what was applied). A report the old reporter
 * still had under way carries a `seq` at or below the one it got last, so whichever of the two arrives second is
 * behind, and the restarted reporter's whole report is the last applied.
 */
export function fence(
	row: { readonly incarnation: string; readonly seq: number },
	incarnation: string,
	report: { readonly kind: "whole" | "changes"; readonly seq: number },
	current: boolean,
): "apply" | "sendWhole" | "behind" | "stale" {
	if (!current) return "stale";
	if (row.incarnation !== incarnation) return report.kind === "whole" ? "apply" : "sendWhole";
	if (report.seq <= row.seq) return "behind";
	return report.kind === "whole" || report.seq === row.seq + 1 ? "apply" : "sendWhole";
}

/**
 * An agent thing's row as the queries answer it (the index columns: `pending` is `busy`'s and `wakeAt`'s, `machine`
 * and `provider` the location's and the model's).
 */
function agentRowOf({ pending: _pending, machine: _machine, provider: _provider, ...row }: AgentLine): AgentRow {
	return row;
}

/** A conversation's choices as the queries answer them: each never set left out. */
function settingRowOf({ conversation, model, location, compaction }: SettingLine): ConversationSetting {
	return {
		conversation,
		...(model.kind === "set" ? { model: model.value } : {}),
		...(location.kind === "set" ? { location: location.value } : {}),
		...(compaction.kind === "set" ? { compaction: compaction.value } : {}),
	};
}
