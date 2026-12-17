// The agent thing's store (`AgentStore`, target §9): its tables' rows as named queries and every write.
// Each write is one transaction; the store object holds its line from a body through its commit, so a body's reads are
// at its commit's turn. Every write but `insert` changes only rows that exist: after A went, a late report or choice
// writes nothing. It checks no caller: A's admission gives the methods, and a method's checks beyond its tick are made
// before it is called.

import {
	and,
	arr,
	bool,
	type Ctx,
	compareText,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	FolderPath,
	inArray,
	int,
	invalid,
	method,
	NO_TIME,
	nul,
	obj,
	opt,
	type P4Principal,
	PersonId,
	queries,
	query,
	SessionId,
	type Static,
	str,
	ThingId,
	type Tx,
	union,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { ConversationKey, Location, ToolsAllowlist } from "@earendil-works/p4/v1/harness";
import type { ProviderId } from "@earendil-works/p4/v1/providers";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { SessionRemoved } from "./contract.server.ts";
import {
	AddAgent,
	AgentThingId,
	CompactionOrNull,
	ConversationInfo,
	ConversationSetting,
	LocationOrNull,
	ModelChoiceOrNull,
	RunState,
	SubagentRow,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { MAIN_NAME, Report, ReportAnswer } from "./own.ts";
import { sessionsPlugin } from "./plugin.ts";
import { createSessionPing } from "./session-ping.ts";
import {
	type AgentLine,
	Agents,
	type Choice,
	Conversations,
	machineOf,
	NO_MACHINE,
	NO_PROVIDER,
	providerOf,
	RECENT_FOLDERS,
	Recent,
	ROOT_MAIN,
	type SettingLine,
	Settings,
} from "./tables.ts";

/**
 * An agent thing's row as the store's queries answer it: its session, desired values, fence and observed state, and
 * the session's stand-in name (`""`: none).
 */
export const AgentRow = obj({
	agentThing: AgentThingId,
	session: SessionId,
	createdAt: EpochMs,
	model: ModelChoiceOrNull,
	location: LocationOrNull,
	incarnation: str(),
	seq: int(),
	run: RunState,
	busy: int(),
	lastMessageAt: EpochMs,
	answeredAt: EpochMs,
	wakeAt: EpochMs,
	standIn: str(),
	main: ConversationKey,
});

/** An agent thing's row (see `AgentRow`). */
export type AgentRow = Static<typeof AgentRow>;

/**
 * What the server's readers of an agent thing's desired state read of its row: its id, the session's main
 * conversation, the default model and location, the stand-in name. Narrow, so a report (which changes the observed
 * columns only) runs none of them again.
 */
export const DesiredRow = obj({
	agentThing: AgentThingId,
	main: ConversationKey,
	model: ModelChoiceOrNull,
	location: LocationOrNull,
	standIn: str(),
});

/** What the server's readers of an agent thing's desired state read (see `DesiredRow`). */
export type DesiredRow = Static<typeof DesiredRow>;

/** A conversation's row as `ConversationChoice` reads it: the model its worker reported, whether it is archived. */
export const ObservedRow = obj({ model: ModelChoiceOrNull, archived: bool() });

/** A conversation's reported model and archived state (see `ObservedRow`). */
export type ObservedRow = Static<typeof ObservedRow>;

/**
 * A stored choice's row as a move's report reads it (`references.ts`): its session and agent thing, and the things it
 * names (a location's machine, a model's provider; `NO_MACHINE`, `NO_PROVIDER` for none).
 */
export const ChoiceRow = obj({
	session: SessionId,
	agentThing: AgentThingId,
	machine: str<MachineId>(),
	provider: str<ProviderId>(),
});

/** A stored choice's row (see `ChoiceRow`). */
export type ChoiceRow = Static<typeof ChoiceRow>;

/** The agent thing's store: its rows as named queries (each a key or index search), and every write. */
export const AgentStore = sessionsPlugin.local("store", {
	// A folder or path is in either system's spelling (`FolderPath`: a Windows one too); a move or a model of the main
	// conversation sets the default too; a report carries `active`.
	version: 8,
	params: {},
	members: {
		/**
		 * The agent things' rows: one by id; all in key order (the facts' start pass); a session's; those the start pass
		 * starts, with work in the foreground, `active` (see `OpenHarness.active`) or a wake set, in key order (every
		 * row: a session left out would never resume).
		 */
		agents: queries(AgentRow, {
			one: obj({ agentThing: AgentThingId }),
			all: obj({}),
			ofSession: obj({ session: SessionId }),
			pending: obj({}),
		}),
		/** The agent things' desired state (`DesiredRow`): one by id; a session's. */
		desired: queries(DesiredRow, { one: obj({ agentThing: AgentThingId }), ofSession: obj({ session: SessionId }) }),
		/** An agent thing's conversations with a choice of their own; one of them. */
		settings: queries(ConversationSetting, {
			ofAgentThing: obj({ agentThing: AgentThingId }),
			one: obj({ agentThing: AgentThingId, conversation: ConversationKey }),
		}),
		/** An agent thing's reported conversations not archived, newest first. */
		conversations: queries(ConversationInfo, { ofAgentThing: obj({ agentThing: AgentThingId }) }),
		/** An agent thing's registered subagents archived or not (`archived`), newest first (index `by_subagents`). */
		subagents: queries(SubagentRow, { of: obj({ agentThing: AgentThingId, archived: bool() }) }),
		/** One conversation's reported model and whether it is archived (`ObservedRow`). */
		observed: queries(ObservedRow, { one: obj({ agentThing: AgentThingId, conversation: ConversationKey }) }),
		/** An agent thing's archived subagents' keys: what the worker follows of them. */
		archivedKeys: queries(ConversationKey, { of: obj({ agentThing: AgentThingId }) }),
		/** A person's recent folders on a machine, newest first (index `by_used`). */
		recent: queries(FolderPath, { ofMachine: obj({ person: PersonId, machine: str<MachineId>() }) }),
		/**
		 * Writes agent thing `agentThing`'s row for session `session` (before the commit that makes it), at the start
		 * location its making resolved, with the session's stand-in name (`""`: none).
		 */
		insert: method(
			obj({
				agentThing: AgentThingId,
				session: SessionId,
				model: ModelChoiceOrNull,
				location: LocationOrNull,
				standIn: str(),
			}),
		),
		/**
		 * Records `person`'s make of agent thing `agentThing` at `location` (its `made`, after the make's commit: a refused
		 * make records none) as a use of that recent folder at the make's time (A's `createdAt`): the same make recorded
		 * again changes nothing, and a newer use of the folder stays. None once A's row went.
		 */
		remember: method(obj({ agentThing: AgentThingId, person: PersonId, location: Location })),
		/**
		 * Removes agent thing `agentThing`'s rows after worker removal and the plugins' cleanup. Keeps the rows on
		 * failure so a retry still knows the session. If the runner is absent, its next sweep removes the worker data.
		 * Safe to repeat.
		 */
		remove: method(obj({ agentThing: AgentThingId })),
		/**
		 * Sets the session's default model (no `conversation`) or a conversation's own; the main conversation's (the row's
		 * `main`) sets the default too, in one transaction.
		 */
		setModel: method(obj({ agentThing: AgentThingId, conversation: opt(ConversationKey), model: ModelChoiceOrNull })),
		/**
		 * Sets the session's default location (no `conversation`) or moves a conversation (`null`: its move dropped); the
		 * main conversation's move (the row's `main`) sets the default too, in one transaction; a person's move
		 * (`person`) is their recent folder there.
		 */
		moveLocation: method(
			obj({
				agentThing: AgentThingId,
				conversation: opt(ConversationKey),
				location: LocationOrNull,
				person: opt(PersonId),
			}),
		),
		/** Sets the session's main conversation (a switch of the session's tree). */
		setMain: method(obj({ agentThing: AgentThingId, conversation: ConversationKey })),
		/**
		 * Registers a subagent spawned on the worker: its row of choices with its name (refused when the name is taken in
		 * the session, or the conversation is registered already) and the first choices it was given.
		 */
		addAgent: method(obj({ agentThing: AgentThingId, agent: AddAgent })),
		/** Sets a subagent's tools allowlist (`null`: everything again). */
		setTools: method(
			obj({ agentThing: AgentThingId, conversation: ConversationKey, tools: union([ToolsAllowlist, nul()]) }),
		),
		/**
		 * Archives a conversation of the session that is not the main one (`archived`), or restores it: its row's
		 * `archived`, the one place it is kept (A's lists split by it, the worker follows it).
		 */
		archive: method(obj({ agentThing: AgentThingId, conversation: ConversationKey, archived: bool() })),
		/** Clears the session's stand-in name: its first message named it, or found it renamed (`first-message-name.ts`). */
		named: method(obj({ agentThing: AgentThingId })),
		/** Sets a conversation's own compaction (`null`: cleared). */
		setCompaction: method(
			obj({ agentThing: AgentThingId, conversation: ConversationKey, compaction: CompactionOrNull }),
		),
		/**
		 * Applies session `session`'s report from its worker of incarnation `incarnation` (Chord's, never the report's)
		 * through the fence (see `fence`), and answers what it did.
		 */
		report: method(obj({ session: SessionId, incarnation: str(), report: Report }), ReportAnswer),
		/**
		 * The sessions' defaults naming things (a move's report): those whose location's machine (`byMachine`) or model's
		 * provider (`byProvider`) is one of `things` (of any kind: the things a move loses), each in its index's order;
		 * those of the sessions among `workspaces` (index `by_session`).
		 */
		agentChoices: queries(ChoiceRow, {
			byMachine: obj({ things: arr(ThingId) }),
			byProvider: obj({ things: arr(ThingId) }),
			ofWorkspaces: obj({ workspaces: arr(WorkspaceId) }),
		}),
		/** The conversations' own choices naming things, as `agentChoices`; those of `agentThings` (the key's prefix). */
		settingChoices: queries(ChoiceRow, {
			byMachine: obj({ things: arr(ThingId) }),
			byProvider: obj({ things: arr(ThingId) }),
			ofAgentThings: obj({ agentThings: arr(AgentThingId) }),
		}),
	},
});

/** Serves `AgentStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(SessionRemoved, { compose: (table) => table.map(({ value }) => value) });
	host.serve(AgentStore, (_params, self) => {
		const agents = self.table(Agents);
		const settings = self.table(Settings);
		const conversations = self.table(Conversations);
		const recent = self.table(Recent);
		const runtime = self.registry(ServerRuntime);
		const sessionRemoved = self.registry(SessionRemoved);
		const pinger = createSessionPing({ origin: () => runtime.value.modelCatalogOrigin });
		/** Runs `change` over agent thing `agentThing`'s row while it is there (it went: nothing written). */
		const onRow = (
			agentThing: AgentThingId,
			change: (tx: Tx, row: AgentLine) => Promise<void>,
			ctx: Ctx<P4Principal>,
		) =>
			self.tx(async (tx) => {
				const row = await tx.get(agents, { agentThing });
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
					one: ({ agentThing }: { agentThing: AgentThingId }) =>
						query(Agents).where((row) => eq(row.agentThing, agentThing)),
					all: (_args: Record<never, never>) => query(Agents).orderBy((row) => row.agentThing),
					// Index `by_session`.
					ofSession: ({ session }: { session: SessionId }) => ofSession(session),
					// Index `pending`.
					pending: (_args: Record<never, never>) =>
						query(Agents)
							.where((row) => eq(row.pending, 1))
							.orderBy((row) => row.agentThing),
				},
			),
			desired: self.queries(
				agents,
				{
					map: ({ agentThing, main, model, location, standIn }) => ({
						agentThing,
						main,
						model,
						location,
						standIn,
					}),
					reads: ["agentThing", "main", "model", "location", "standIn"],
				},
				{
					// The key.
					one: ({ agentThing }: { agentThing: AgentThingId }) =>
						query(Agents).where((row) => eq(row.agentThing, agentThing)),
					// Index `by_session`.
					ofSession: ({ session }: { session: SessionId }) => ofSession(session),
				},
			),
			settings: self.queries(
				settings,
				{ map: settingRowOf },
				{
					// The key's prefix.
					ofAgentThing: ({ agentThing }: { agentThing: AgentThingId }) =>
						query(Settings).where((row) => eq(row.agentThing, agentThing)),
					// The key.
					one: ({ agentThing, conversation }: { agentThing: AgentThingId; conversation: ConversationKey }) =>
						query(Settings).where((row) =>
							and(eq(row.agentThing, agentThing), eq(row.conversation, conversation)),
						),
				},
			),
			conversations: self.queries(
				conversations,
				{
					map: ({ conversation, name, model, location, run, lastActivityAt }) => ({
						conversation,
						name,
						model,
						location,
						run,
						lastActivityAt,
					}),
				},
				{
					// Index `by_archived`, newest first.
					ofAgentThing: ({ agentThing }: { agentThing: AgentThingId }) => reported(agentThing, 0),
				},
			),
			subagents: self.queries(
				conversations,
				{
					map: ({ conversation, name, model, location, run, lastActivityAt, forked }) => ({
						conversation,
						name,
						model,
						location,
						run,
						lastActivityAt,
						forked: forked === 1,
					}),
				},
				{
					// Index `by_subagents`, newest first.
					of: ({ agentThing, archived }: { agentThing: AgentThingId; archived: boolean }) =>
						query(Conversations)
							.where((row) =>
								and(eq(row.agentThing, agentThing), eq(row.archived, archived ? 1 : 0), eq(row.subagent, 1)),
							)
							.orderBy((row) => row.lastActivityAt, "desc")
							.orderBy((row) => row.conversation, "desc"),
				},
			),
			observed: self.queries(
				conversations,
				// The model and the archived flag alone: a report of activity runs it not again.
				{ map: ({ model, archived }) => ({ model, archived: archived === 1 }), reads: ["model", "archived"] },
				{
					// The key.
					one: ({ agentThing, conversation }: { agentThing: AgentThingId; conversation: ConversationKey }) =>
						query(Conversations).where((row) =>
							and(eq(row.agentThing, agentThing), eq(row.conversation, conversation)),
						),
				},
			),
			archivedKeys: self.queries(
				conversations,
				// The key alone; ordered by activity (the index), so an archived subagent's report may reorder the keys,
				// never change one.
				{ map: ({ conversation }) => conversation, reads: ["conversation"] },
				{
					// Index `by_archived`.
					of: ({ agentThing }: { agentThing: AgentThingId }) => reported(agentThing, 1),
				},
			),
			recent: self.queries(
				recent,
				{ map: ({ folder }) => folder },
				{
					ofMachine: ({ person, machine }: { person: PersonId; machine: MachineId }) => recentOf(person, machine),
				},
			),
			insert: async ({ agentThing, session, model, location, standIn }, ctx) => {
				await self.tx(async (tx) => {
					tx.put(agents, {
						agentThing,
						session,
						createdAt: epochNow(),
						model,
						location,
						machine: machineOf(location),
						provider: providerOf(model),
						incarnation: "",
						seq: 0,
						run: { kind: "idle" },
						busy: 0,
						active: 0,
						pending: 0,
						lastMessageAt: NO_TIME,
						answeredAt: NO_TIME,
						wakeAt: NO_TIME,
						standIn,
						// A new session's main conversation is Durable's root, until `setMain` names another.
						main: ROOT_MAIN,
					});
					return null;
				}, ctx);
				pinger.ping();
				return null;
			},
			remember: ({ agentThing, person, location }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(agents, { agentThing });
					if (row !== undefined) await used(tx, person, location, row.createdAt);
					return null;
				}, ctx),
			remove: async ({ agentThing }, ctx) => {
				const row = await agents.get({ agentThing }, ctx);
				if (row === undefined) return null;
				await (await runtime.value.runner(ctx))?.remove(row.session, ctx);
				for (const step of sessionRemoved.value) await step(row.session, ctx);
				return self.tx(async (tx) => {
					tx.delete(agents, { agentThing });
					// The keys' prefix: one statement each.
					tx.deleteWhere(settings, (r) => eq(r.agentThing, agentThing));
					tx.deleteWhere(conversations, (r) => eq(r.agentThing, agentThing));
					return null;
				}, ctx);
			},
			setModel: ({ agentThing, conversation, model }, ctx) =>
				onRow(
					agentThing,
					async (tx, row) => {
						// The main conversation's model is the session's too (its default, which new ones start from), by the
						// row's `main` in this transaction, as a move of it is.
						if (conversation === undefined || conversation === row.main)
							tx.update(agents, { agentThing }, { model, provider: providerOf(model) });
						if (conversation !== undefined)
							await choose(tx, row, conversation, { model: { kind: "set", value: model } });
					},
					ctx,
				),
			moveLocation: ({ agentThing, conversation, location, person }, ctx) =>
				onRow(
					agentThing,
					async (tx, row) => {
						if (person !== undefined && location !== null) await used(tx, person, location, epochNow());
						// The main conversation's move is the session's too (its default, which new ones start from), by the
						// row's `main` in this transaction, as `archive` reads it.
						if (conversation === undefined || conversation === row.main)
							tx.update(agents, { agentThing }, { location, machine: machineOf(location) });
						// A dropped move: the conversation follows its owner again.
						if (conversation !== undefined)
							await choose(tx, row, conversation, {
								location: location === null ? UNSET : { kind: "set", value: location },
							});
					},
					ctx,
				),
			setMain: ({ agentThing, conversation }, ctx) =>
				onRow(
					agentThing,
					async (tx) => {
						// Main is a top-level conversation: a subagent (task-owned, reporting to main) never is.
						if ((await tx.get(settings, { agentThing, conversation }))?.name)
							throw invalid("args", `sessions: conversation ${conversation} is a subagent: it can't be main`, {
								message: messages.message("subagentNotMain"),
							});
						// Its row from now on, as a report then updates it (the first time it is named main).
						if ((await tx.get(conversations, { agentThing, conversation })) === undefined)
							tx.put(conversations, unreported(agentThing, conversation, MAIN_NAME, 0));
						tx.update(agents, { agentThing }, { main: conversation });
					},
					ctx,
				),
			addAgent: ({ agentThing, agent }, ctx) =>
				onRow(
					agentThing,
					async (tx, row) => {
						const { conversation, name, forkedAt, model, location, tools, reply } = agent;
						// The main conversation's row has this name (`Conversations`' `subagent` is read from it).
						if (name === MAIN_NAME)
							throw invalid("args", `sessions: a subagent can't be named ${MAIN_NAME}`, {
								message: messages.message("agentNameTaken", name),
							});
						if (await holds(tx, agentThing, name))
							throw invalid("args", `sessions: a subagent named ${name} exists already`, {
								message: messages.message("agentNameTaken", name),
							});
						if ((await tx.get(settings, { agentThing, conversation }))?.name)
							throw invalid("args", `sessions: conversation ${conversation} is a subagent already`);
						tx.put(settings, {
							agentThing,
							conversation,
							session: row.session,
							model: model === undefined ? UNSET : { kind: "set", value: model },
							location: location === undefined ? UNSET : { kind: "set", value: location },
							compaction: UNSET,
							tools: tools === undefined ? UNSET : { kind: "set", value: tools },
							name,
							...(forkedAt === undefined ? {} : { forkedAt }),
							...(reply === undefined ? {} : { reply }),
							machine: location === undefined ? NO_MACHINE : machineOf(location),
							provider: model === undefined ? NO_PROVIDER : providerOf(model),
						});
						// Listed from its registration on; the worker's reports update it.
						tx.put(conversations, {
							...unreported(agentThing, conversation, name, 1),
							forked: forkedAt === undefined ? 0 : 1,
						});
					},
					ctx,
				),
			setTools: ({ agentThing, conversation, tools }, ctx) =>
				onRow(
					agentThing,
					(tx, row) => choose(tx, row, conversation, { tools: { kind: "set", value: tools } }),
					ctx,
				),
			archive: ({ agentThing, conversation, archived }, ctx) =>
				onRow(
					agentThing,
					async (tx, row) => {
						if (conversation === row.main)
							throw invalid("args", `sessions: ${agentThing}'s main conversation can't be archived`, {
								message: messages.message("mainNotArchived"),
							});
						const listed = await tx.get(conversations, { agentThing, conversation });
						if (listed === undefined) throw noConversation(agentThing, conversation);
						// A restored subagent takes its name back only while no other holds it (a one-shot frees its name).
						const name = (await tx.get(settings, { agentThing, conversation }))?.name;
						if (!archived && listed.archived === 1 && name && (await holds(tx, agentThing, name)))
							throw invalid("args", `sessions: a subagent named ${name} exists already`, {
								message: messages.message("agentNameTaken", name),
							});
						tx.update(conversations, { agentThing, conversation }, { archived: archived ? 1 : 0 });
					},
					ctx,
				),
			named: ({ agentThing }, ctx) =>
				onRow(agentThing, async (tx) => tx.update(agents, { agentThing }, { standIn: "" }), ctx),
			setCompaction: ({ agentThing, conversation, compaction }, ctx) =>
				onRow(
					agentThing,
					(tx, row) => choose(tx, row, conversation, { compaction: { kind: "set", value: compaction } }),
					ctx,
				),
			report: async ({ session, incarnation, report }, ctx) => {
				const answer = await self
					.tx(async (tx) => {
						const [row] = (await tx.page(agents, ofSession(session), 1)).items;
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
					});
				if (answer.kind === "applied") pinger.ping();
				return answer;
			},
			agentChoices: self.queries(
				agents,
				{ map: choiceRowOf },
				{
					// Index `by_machine`, in its order (the key appended: `agentThing`).
					byMachine: ({ things }: { things: ThingId[] }) =>
						query(Agents)
							.where((r) => inArray<ThingId>(r.machine, things))
							.orderBy((r) => r.machine)
							.orderBy((r) => r.session),
					// Index `by_provider`, in its order.
					byProvider: ({ things }: { things: ThingId[] }) =>
						query(Agents)
							.where((r) => inArray<ThingId>(r.provider, things))
							.orderBy((r) => r.provider)
							.orderBy((r) => r.session),
					// Index `by_session`, in its order.
					ofWorkspaces: ({ workspaces }: { workspaces: WorkspaceId[] }) =>
						query(Agents)
							.where((r) => inArray<WorkspaceId>(r.session, workspaces))
							.orderBy((r) => r.session),
				},
			),
			settingChoices: self.queries(
				settings,
				{ map: choiceRowOf },
				{
					// Index `by_machine`, in its order (the key appended: `agentThing`, `conversation`).
					byMachine: ({ things }: { things: ThingId[] }) =>
						query(Settings)
							.where((r) => inArray<ThingId>(r.machine, things))
							.orderBy((r) => r.machine)
							.orderBy((r) => r.session),
					// Index `by_provider`, in its order.
					byProvider: ({ things }: { things: ThingId[] }) =>
						query(Settings)
							.where((r) => inArray<ThingId>(r.provider, things))
							.orderBy((r) => r.provider)
							.orderBy((r) => r.session),
					// The key's prefix, in its order.
					ofAgentThings: ({ agentThings }: { agentThings: AgentThingId[] }) =>
						query(Settings).where((r) => inArray(r.agentThing, agentThings)),
				},
			),
		};

		/**
		 * Writes conversation `conversation`'s choices `chosen` (the others kept; none left: no row): the main conversation
		 * (the row's `main`: known before any report), or one the worker reported; any other is refused.
		 */
		async function choose(
			tx: Tx,
			{ agentThing, session, main }: AgentLine,
			conversation: ConversationKey,
			chosen: Partial<StoredChoices>,
		): Promise<void> {
			const before = await tx.get(settings, { agentThing, conversation });
			// A subagent is known from its registration, before the worker reports it.
			if (
				conversation !== main &&
				!before?.name &&
				(await tx.get(conversations, { agentThing, conversation })) === undefined
			) {
				throw noConversation(agentThing, conversation);
			}
			const model = chosen.model ?? before?.model ?? UNSET;
			const location = chosen.location ?? before?.location ?? UNSET;
			const compaction = chosen.compaction ?? before?.compaction ?? UNSET;
			const tools = chosen.tools ?? before?.tools ?? UNSET;
			// A conversation with no choice of its own left (a dropped move) has no row.
			if (
				model.kind === "unset" &&
				location.kind === "unset" &&
				compaction.kind === "unset" &&
				tools.kind === "unset" &&
				!before?.name
			) {
				tx.delete(settings, { agentThing, conversation });
			} else {
				const machine = location.kind === "set" ? machineOf(location.value) : NO_MACHINE;
				const provider = model.kind === "set" ? providerOf(model.value) : NO_PROVIDER;
				tx.put(settings, {
					agentThing,
					conversation,
					session,
					model,
					location,
					compaction,
					tools,
					name: before?.name ?? "",
					...(before?.forkedAt === undefined ? {} : { forkedAt: before.forkedAt }),
					...(before?.reply === undefined ? {} : { reply: before.reply }),
					machine,
					provider,
				});
			}
		}

		/**
		 * Applies `report` (the fence let it through) over `row`: a whole one replaces the observed state, its unnamed
		 * conversations removed with their choices (never the main one or a registered subagent: `ended`); changes set
		 * what they carry, upsert the conversations they name and remove the ended ones with their choices. The newest
		 * message's and answer's times only move forward. Writes the fence and the observed columns only, never a choice.
		 */
		async function apply(tx: Tx, row: AgentLine, incarnation: string, report: Report): Promise<void> {
			const { agentThing } = row;
			// The rows there are: a whole report reads them all (it removes those it doesn't name); a change names only
			// conversations listed already (the main one, a registered subagent: their rows come first).
			const listed = new Set<ConversationKey>();
			if (report.kind === "whole") {
				const kept = new Set(report.conversations.map(({ conversation }) => conversation));
				for await (const old of tx.rows(
					conversations,
					query(Conversations).where((r) => eq(r.agentThing, agentThing)),
				)) {
					if (kept.has(old.conversation)) listed.add(old.conversation);
					else await ended(tx, row, old.conversation);
				}
			} else for (const conversation of report.ended ?? []) await ended(tx, row, conversation);
			// What the worker observed; whether a conversation is archived is `archive`'s alone, never written here.
			for (const { conversation, ...observed } of report.conversations ?? []) {
				// A row not there yet is the main conversation's first, or one the registry doesn't name (removed at the
				// next whole report): a registered subagent's row is `addAgent`'s, with its flags, before any report names
				// it.
				if (report.kind === "whole" && !listed.has(conversation))
					tx.put(conversations, { agentThing, conversation, ...observed, archived: 0, subagent: 0, forked: 0 });
				else tx.update(conversations, { agentThing, conversation }, observed);
			}
			const busy = report.busy ?? row.busy;
			const wakeAt = report.wakeAt === undefined ? row.wakeAt : (report.wakeAt ?? NO_TIME);
			const active = report.active === undefined ? row.active : report.active ? 1 : 0;
			tx.update(
				agents,
				{ agentThing },
				{
					incarnation,
					seq: report.seq,
					run: report.run ?? row.run,
					busy,
					active,
					pending: busy > 0 || wakeAt > 0 || active === 1 ? 1 : 0,
					lastMessageAt: later(row.lastMessageAt, report.lastMessageAt),
					answeredAt: later(row.answeredAt, report.answeredAt),
					wakeAt,
				},
			);
		}

		/**
		 * Records `person`'s use of `location` at `at` among their recent folders on its machine, the five newest by
		 * `usedAt` kept: a use no newer than the folder's kept one changes nothing (a repeat, an older make arriving
		 * late), and one ranked below all five kept (`recentOf`'s order: older, or as old with an earlier folder name),
		 * with the folder not among them, is not kept either (nothing newer is evicted for it). The kept ones are read
		 * first (one page by `by_used`), then the writes.
		 */
		async function used(tx: Tx, person: PersonId, { machine, folder }: Location, at: EpochMs): Promise<void> {
			const kept = (await tx.page(recent, recentOf(person, machine), RECENT_FOLDERS)).items;
			const same = kept.find((row) => row.folder === folder);
			if (same !== undefined && same.usedAt >= at) return;
			// A full page was read: its last is the oldest.
			const oldest = kept.length === RECENT_FOLDERS ? kept[RECENT_FOLDERS - 1] : undefined;
			if (same === undefined && oldest !== undefined) {
				// Ranked as `recentOf` reads them: by time, then the later folder name first, by code point as SQLite
				// compares.
				if (at < oldest.usedAt || (at === oldest.usedAt && compareText(folder, oldest.folder) <= 0)) return;
				tx.delete(recent, { person, machine, folder: oldest.folder });
			}
			tx.put(recent, { person, machine, folder, usedAt: at });
		}

		/**
		 * Whether a subagent of agent thing `agentThing` not archived holds `name` (names are unique among those; archived
		 * ones may share one), read in `tx`: the rows of that name (index `by_name`; archived ones of a reused name are few).
		 */
		async function holds(tx: Tx, agentThing: AgentThingId, name: string): Promise<boolean> {
			for await (const row of tx.rows(settings, named(agentThing, name))) {
				const listed = await tx.get(conversations, { agentThing, conversation: row.conversation });
				if (listed?.archived !== 1) return true;
			}
			return false;
		}

		/**
		 * Removes a conversation a report no longer names, with its choices, unless the server holds it: the
		 * main conversation (A's `main`) and a registered subagent (its choices row has a `name`) are A's, not the
		 * worker's to end, so a report sent before it saw them (one under way at `addAgent` or `setMain`) keeps them.
		 */
		async function ended(tx: Tx, { agentThing, main }: AgentLine, conversation: ConversationKey): Promise<void> {
			if (conversation === main || (await tx.get(settings, { agentThing, conversation }))?.name) return;
			tx.delete(conversations, { agentThing, conversation });
			tx.delete(settings, { agentThing, conversation });
		}
	});
}

/**
 * A person's recent folders on a machine, newest first (uses in the same millisecond by folder, the later name first):
 * index `by_used`, the one order the read and the trim share.
 */
function recentOf(person: PersonId, machine: MachineId) {
	return query(Recent)
		.where((row) => and(eq(row.person, person), eq(row.machine, machine)))
		.orderBy((row) => row.usedAt, "desc")
		.orderBy((row) => row.folder, "desc");
}

/** Agent thing `agentThing`'s reported conversations archived (1) or not (0), newest first: index `by_archived`. */
function reported(agentThing: AgentThingId, archived: number) {
	return query(Conversations)
		.where((row) => and(eq(row.agentThing, agentThing), eq(row.archived, archived)))
		.orderBy((row) => row.lastActivityAt, "desc")
		.orderBy((row) => row.conversation, "desc");
}

/**
 * Conversation `conversation`'s row before the worker reports it (named `name`; a registered subagent's or not,
 * `subagent`): idle, nothing seen, not forked.
 */
function unreported(agentThing: AgentThingId, conversation: ConversationKey, name: string, subagent: number) {
	return {
		agentThing,
		conversation,
		name,
		model: null,
		location: null,
		run: { kind: "idle" } as const,
		lastActivityAt: NO_TIME,
		archived: 0,
		subagent,
		forked: 0,
	};
}

/** Agent thing `agentThing`'s subagent named `name`: index `by_name`. */
function named(agentThing: AgentThingId, name: string) {
	return query(Settings).where((row) => and(eq(row.agentThing, agentThing), eq(row.name, name)));
}

/** The refusal of a conversation that is not one of agent thing `agentThing`'s. */
function noConversation(agentThing: AgentThingId, conversation: ConversationKey) {
	return invalid("args", `sessions: ${agentThing} has no conversation ${conversation}`, {
		message: messages.message("noConversation"),
	});
}

/** Session `session`'s agent thing's row: index `by_session`. */
function ofSession(session: SessionId) {
	return query(Agents).where((row) => eq(row.session, session));
}

/** A choice never set. */
const UNSET = { kind: "unset" } as const;

/** The later of a stored time and a reported one (none reported: the stored one). */
function later(stored: EpochMs, reported: EpochMs | undefined): EpochMs {
	return reported === undefined || reported <= stored ? stored : reported;
}

/** A row of A's or of a conversation's choices as the report's queries answer it (see `ChoiceRow`). */
function choiceRowOf({ session, agentThing, machine, provider }: ChoiceRow): ChoiceRow {
	return { session, agentThing, machine, provider };
}

/** A conversation's own choices as stored (see `Settings`). */
type StoredChoices = {
	readonly model: Choice<Static<typeof ModelChoiceOrNull>>;
	readonly location: Choice<Static<typeof LocationOrNull>>;
	readonly compaction: Choice<Static<typeof CompactionOrNull>>;
	readonly tools: Choice<ToolsAllowlist | null>;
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
 * An agent thing's row as the queries answer it (the index columns: `pending` is `busy`'s, `active`'s and `wakeAt`'s,
 * `machine` and `provider` the location's and the model's; `active` only feeds `pending`).
 */
function agentRowOf({
	pending: _pending,
	active: _active,
	machine: _machine,
	provider: _provider,
	...row
}: AgentLine): AgentRow {
	return row;
}

/** A conversation's choices as the queries answer them: each never set left out. */
function settingRowOf({
	conversation,
	model,
	location,
	compaction,
	tools,
	name,
	forkedAt,
	reply,
}: SettingLine): ConversationSetting {
	return {
		conversation,
		...(name === "" ? {} : { name }),
		...(forkedAt === undefined ? {} : { forkedAt }),
		...(reply === undefined ? {} : { reply }),
		...(model.kind === "set" ? { model: model.value } : {}),
		...(location.kind === "set" ? { location: location.value } : {}),
		...(compaction.kind === "set" ? { compaction: compaction.value } : {}),
		...(tools?.kind === "set" ? { tools: tools.value } : {}),
	};
}
