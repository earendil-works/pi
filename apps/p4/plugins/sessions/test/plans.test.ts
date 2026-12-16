// The plans of the agent thing's store's reads (testing.md rule 6; ERNDL-1250 test 19), as SQLite runs them: each named
// query searches its index or the key (first page and the page after a bookmark), `agents.all` walks the key in its
// order (the facts' start pass), none sorts in a temporary B-tree (the subagents' both ranges by `by_subagents`, the
// archived keys by `by_archived`, the narrow and keyed reads by their key or `by_session`); the report reads A's row by
// `by_session` and the rows it names by key. The stored choices a move's report reads (A's and the conversations' by
// machine, by provider, by session or agent; the session defaults' by machine, by provider, by id) search their indexes
// in their order too, and choosing between the read by the thing and the read by key visits no more index entries than
// the subtree holds (Astra, ERNDL-1343 round 1: counting the matches first visited every one).

import assert from "node:assert/strict";
import type { StatementSync } from "node:sqlite";
import { describe, it } from "node:test";
import { NodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	openStore,
	type P4Principal,
	Server,
	type SessionId,
	sqliteBackend,
	type ThingId,
} from "@earendil-works/p4/v1";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import { ModelProviderV2 } from "@earendil-works/p4/v1/providers";
import { callerKey, ServerRuntime, WorkerRunners } from "@earendil-works/p4/v1/server";
import { ids, standInConfig } from "@earendil-works/p4/v1/testing";
import { assertPlans, first, pages, recorded } from "../../../test/things/plans.ts";
import { THINGS } from "../../../test/things/world.ts";
import { AgentKind, SessionDefaultsKind } from "../contract.ts";
import { DefaultsStore } from "../defaults.ts";
import { sessionChoices } from "../references.ts";
import sessionsFacet from "../server.ts";
import { AgentStore } from "../store.ts";
import { SESSIONS } from "./sessions.ts";

const A = "pi.sessions.store:pi.sessions.agents";
const C = "pi.sessions.store:pi.sessions.conversations";
const S = "pi.sessions.store:pi.sessions.settings";
const R = "pi.sessions.store:pi.sessions.recent";
const D = "pi.sessions.defaults-store:pi.sessions.defaults";

/** The seeded agent things, their sessions, their conversations and the session defaults. */
const A1 = ids.thing("a1", AgentKind);
const A2 = ids.thing("a2", AgentKind);
const S1 = ids.session("s1");
const S2 = ids.session("s2");
const ARCHIVED = [ids.conversation("3"), ids.conversation("4")];
const CONVERSATIONS = [ids.conversation("1"), ids.conversation("2"), ...ARCHIVED];
const D1 = ids.thing("d1", SessionDefaultsKind);
const D2 = ids.thing("d2", SessionDefaultsKind);

/** A machine and a model's provider every seeded choice names. */
const AT = { machine: ids.thing("m1", MachineV1), folder: ids.folder("/w") } as const;
/** The person whose recent folders the seeded makes and moves write. */
const ANN = ids.person("ann");
const MODEL = { provider: ids.thing("p1", ModelProviderV2), model: ids.model("m"), thinking: "off" } as const;

describe("the plans of the agent thing's store's reads", () => {
	it("search their index or the key, and never sort", async () => {
		const recording = recorded(/pi\.sessions\.(store|defaults-store):/);
		const { plansOf, reads } = recording;
		const store = await openStore(sqliteBackend(new NodeSqliteDatabase(recording.database)), context);
		const host = createHost<P4Principal>({
			address: Server(),
			principal: { kind: "server" },
			principalKey: callerKey,
			store,
			onError: (error) => assert.fail(error.kind),
		});
		const current = new Map<SessionId, string>();
		const base = defineFacet((facet) => {
			facet.serve(ServerRuntime, {
				compose: () =>
					({
						machine: { user: "ann", hostname: "test" },
						config: standInConfig(),
						currentWorker: (session: SessionId) => current.get(session),
					}) as unknown as ServerRuntime,
			});
			// No runner: the start pass waits for one.
			facet.serve(WorkerRunners, { compose: () => undefined });
		});
		try {
			await host.load(
				[THINGS, { name: "pi.server", facet: base }, { name: SESSIONS, facet: sessionsFacet }],
				context,
			);
			const agents = await host.get(AgentStore, {}, context);
			for (const [agentThing, session] of [
				[A1, S1],
				[A2, S2],
			] as const) {
				await agents.insert({ agentThing, session, model: MODEL, location: AT, standIn: "" }, context);
				await agents.remember({ agentThing, person: ANN, location: AT }, context);
				current.set(session, "w1");
				// Registered subagents (every conversation but the main one, and one more): both ranges of `subagents.of`.
				for (const conversation of [...CONVERSATIONS.slice(1), ids.conversation("5")])
					await agents.addAgent({ agentThing, agent: { conversation, name: conversation } }, context);
				await agents.report(
					{
						session,
						incarnation: "w1",
						report: {
							kind: "whole",
							seq: 1,
							run: { kind: "busy" },
							busy: 1,
							conversations: CONVERSATIONS.map((conversation) => ({
								conversation,
								name: conversation,
								model: null,
								location: null,
								run: { kind: "idle" },
								lastActivityAt: ids.epochMs(Number(conversation)),
							})),
							lastMessageAt: ids.epochMs(0),
							answeredAt: ids.epochMs(0),
							wakeAt: ids.epochMs(100),
						},
					},
					context,
				);
				for (const conversation of CONVERSATIONS) {
					await agents.setModel({ agentThing, conversation, model: MODEL }, context);
					await agents.moveLocation({ agentThing, conversation, location: AT, person: ANN }, context);
				}
				// Two archived subagents: the fold's pages.
				for (const conversation of ARCHIVED)
					await agents.archive({ agentThing, conversation, archived: true }, context);
			}
			// A second recent folder of Ann's there.
			await agents.moveLocation(
				{ agentThing: A1, location: { ...AT, folder: ids.folder("/w2") }, person: ANN },
				context,
			);
			const defaults = await host.get(DefaultsStore, {}, context);
			for (const sessionDefaults of [D1, D2]) {
				await defaults.set(
					{ sessionDefaults, defaults: { model: MODEL, location: AT, shared: true, opensWith: null } },
					context,
				);
			}
			const things = { things: [ids.thing("m1"), ids.thing("p1")] };
			await assertPlans(recording, [
				["agents.one", [() => agents.agents.one.page({ agentThing: A1 }, 1, context)], undefined],
				[
					"agents.ofSession",
					[() => agents.agents.ofSession.page({ session: ids.session("s1") }, 1, context)],
					`${A}:by_session`,
				],
				["agents.pending", pages(agents.agents.pending, {}), `${A}:pending`],
				["settings.ofAgentThing", pages(agents.settings.ofAgentThing, { agentThing: A1 }), undefined],
				[
					"conversations.ofAgentThing",
					pages(agents.conversations.ofAgentThing, { agentThing: A1 }),
					`${C}:by_archived`,
				],
				["desired.one", first(agents.desired.one, { agentThing: A1 }), undefined],
				["desired.ofSession", first(agents.desired.ofSession, { session: S1 }), `${A}:by_session`],
				["settings.one", first(agents.settings.one, { agentThing: A1, conversation: ARCHIVED[0]! }), undefined],
				["observed.one", first(agents.observed.one, { agentThing: A1, conversation: ARCHIVED[0]! }), undefined],
				["archivedKeys.of", pages(agents.archivedKeys.of, { agentThing: A1 }), `${C}:by_archived`],
				[
					"subagents.of archived",
					pages(agents.subagents.of, { agentThing: A1, archived: true }),
					`${C}:by_subagents`,
				],
				[
					"subagents.of not archived",
					pages(agents.subagents.of, { agentThing: A1, archived: false }),
					`${C}:by_subagents`,
				],
				["recent.ofMachine", pages(agents.recent.ofMachine, { person: ANN, machine: AT.machine }), `${R}:by_used`],
				["agentChoices.byMachine", pages(agents.agentChoices.byMachine, things), `${A}:by_machine`],
				["agentChoices.byProvider", pages(agents.agentChoices.byProvider, things), `${A}:by_provider`],
				[
					"agentChoices.ofWorkspaces",
					pages(agents.agentChoices.ofWorkspaces, { workspaces: [S1, S2] }),
					`${A}:by_session`,
				],
				["settingChoices.byMachine", pages(agents.settingChoices.byMachine, things), `${S}:by_machine`],
				["settingChoices.byProvider", pages(agents.settingChoices.byProvider, things), `${S}:by_provider`],
				[
					"settingChoices.ofAgentThings",
					pages(agents.settingChoices.ofAgentThings, { agentThings: [A1, A2] }),
					undefined,
				],
				["names.byMachine", pages(defaults.names.byMachine, things), `${D}:by_machine`],
				["names.byProvider", pages(defaults.names.byProvider, things), `${D}:by_provider`],
				[
					"names.ofSessionDefaults",
					pages(defaults.names.ofSessionDefaults, { sessionDefaults: [D1, D2] }),
					undefined,
				],
			]);
			// Every agent thing in the key's order: a walk of the key from the bookmark on, never a sort.
			for (const read of pages(agents.agents.all, {})) {
				for (const plan of await plansOf(read)) {
					assert.ok(
						plan.every((step) => /^(SCAN t|SEARCH t USING PRIMARY KEY )/.test(step)),
						`agents.all: ${plan.join(" | ")}`,
					);
				}
			}
			// The report: A's row by `by_session`, the rows it names by key, nothing whole, nothing sorted.
			const report = () =>
				agents.report(
					{
						session: ids.session("s1"),
						incarnation: "w1",
						report: { kind: "changes", seq: 2, ended: [ids.conversation("2")], busy: 0 },
					},
					context,
				);
			for (const plan of await plansOf(report)) {
				const shown = `report: ${plan.join(" | ")}`;
				assert.ok(
					plan.every((step) => /^SEARCH \S+ USING /.test(step) && !step.includes("TEMP B-TREE")),
					shown,
				);
			}
			// A person's made session: A's row and the folder's recent row by key, their recent folders by `by_used` (one
			// page), nothing sorted.
			await agents.insert(
				{
					agentThing: ids.thing("a3", AgentKind),
					session: ids.session("s3"),
					model: null,
					location: { ...AT, folder: ids.folder("/w3") },
					standIn: "",
				},
				context,
			);
			const made = () =>
				agents.remember(
					{ agentThing: ids.thing("a3", AgentKind), person: ANN, location: { ...AT, folder: ids.folder("/w3") } },
					context,
				);
			for (const plan of await plansOf(made)) {
				const shown = `remember: ${plan.join(" | ")}`;
				assert.ok(
					plan.every((step) => /^SEARCH \S+ USING /.test(step) && !step.includes("TEMP B-TREE")),
					shown,
				);
			}
			assert.ok(reads.size > 0);
		} finally {
			await host.close(context);
			await store.close(context);
		}
	});

	it("choose the cheaper read for a move's report without visiting every remote use", async () => {
		const recording = recorded(/pi\.sessions\.store:/);
		const store = await openStore(sqliteBackend(new NodeSqliteDatabase(recording.database)), context);
		const host = createHost<P4Principal>({
			address: Server(),
			principal: { kind: "server" },
			principalKey: callerKey,
			store,
			onError: (error) => assert.fail(error.kind),
		});
		const base = defineFacet((facet) => {
			facet.serve(ServerRuntime, {
				compose: () =>
					({
						machine: { user: "ann", hostname: "test" },
						config: standInConfig(),
						currentWorker: () => undefined,
					}) as unknown as ServerRuntime,
			});
			facet.serve(WorkerRunners, { compose: () => undefined });
		});
		try {
			await host.load(
				[THINGS, { name: "pi.server", facet: base }, { name: SESSIONS, facet: sessionsFacet }],
				context,
			);
			const agents = await host.get(AgentStore, {}, context);
			// Every statement of the store's prepared from here, by SQLite's count of virtual machine steps: what a read
			// visits, not how long it takes.
			const prepare = recording.database.prepare.bind(recording.database);
			const statements = new Set<StatementSync>();
			recording.database.prepare = (sql) => {
				const statement = prepare(sql);
				if (/^(SELECT|WITH)/.test(sql) && sql.includes("pi.sessions.store:")) statements.add(statement);
				return statement;
			};
			// `StatementSync.stat` is Node 26's; the types this repository pins don't declare it yet.
			const steps = () =>
				[...statements].reduce(
					(sum, statement) => sum + (statement as unknown as { stat(name: "vmStep"): number }).stat("vmStep"),
					0,
				);
			// The moved subtree: one session.
			const under = {
				workspaces: new Set([ids.workspace("s0")]),
				things: new Set<ThingId>(),
				thingsOfKind: new Map(),
			};
			const read = async () => {
				const before = steps();
				const rows = await host.root((ctx) => sessionChoices([ids.thing("m1")], under, ctx), context);
				assert.deepEqual(
					rows.map(({ thing, what, count }) => `${what.key} ${thing} ${count}`),
					["choiceLocation m1 1"],
				);
				return steps() - before;
			};
			const insert = (i: number) =>
				agents.insert(
					{
						agentThing: ids.thing(`a${i}`, AgentKind),
						session: ids.session(`s${i}`),
						model: null,
						location: AT,
						standIn: "",
					},
					context,
				);
			for (let i = 0; i < 8; i++) await insert(i);
			// The first read prepares the statements; the second is the one measured.
			await read();
			const few = await read();
			for (let i = 8; i < 128; i++) await insert(i);
			const many = await read();
			assert.ok(many <= few + 30, `120 more remote uses of the machine cost ${many - few} steps more`);
		} finally {
			await host.close(context);
			await store.close(context);
		}
	});
});
