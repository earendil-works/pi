// The plans of the agent thing's store's reads (testing.md rule 5; ERNDL-1250 test 19), as SQLite runs them: each named
// query searches its index or the key (first page and the page after a bookmark; `agents.due` the wake index bounded
// on both sides), `agents.all` walks the key in its order (the start pass), none sorts in a temporary B-tree; the
// report reads A's row by `by_session` and the rows it names by key.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { NodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	openStore,
	type P4Principal,
	Server,
	sqliteBackend,
} from "@earendil-works/p4/v1";
import { callerKey, ServerRuntime, WorkerRunners } from "@earendil-works/p4/v1/server";
import { assertPlans, pages, recorded } from "../../things/test/plans.ts";
import { THINGS } from "../../things/test/world.ts";
import sessionsFacet from "../server.ts";
import { AgentStore } from "../store.ts";
import { SESSIONS } from "./sessions.ts";

const A = "sessions.store:sessions.agents";
const C = "sessions.store:sessions.conversations";

describe("the plans of the agent thing's store's reads", () => {
	it("search their index or the key, and never sort", async () => {
		const workRoot = await mkdtemp(join(tmpdir(), "p4-sessions-plans-"));
		const recording = recorded(/sessions\.store:/);
		const { plansOf, reads } = recording;
		const store = await openStore(sqliteBackend(new NodeSqliteDatabase(recording.database)), context);
		const host = createHost<P4Principal>({
			address: Server(),
			principal: { kind: "server" },
			principalKey: callerKey,
			store,
			onError: (error) => assert.fail(error.kind),
		});
		const current = new Map<string, string>();
		const base = defineFacet((facet) => {
			facet.serve(ServerRuntime, {
				compose: () =>
					({
						machine: { user: "ann", hostname: "test" },
						workRoot,
						currentWorker: (session: string) => current.get(session),
					}) as unknown as ServerRuntime,
			});
			// No runner: the waker waits for one.
			facet.serve(WorkerRunners, { compose: () => undefined });
		});
		try {
			await host.load(
				[THINGS, { name: "p4.server", facet: base }, { name: SESSIONS, facet: sessionsFacet }],
				context,
			);
			const agents = await host.get(AgentStore, {}, context);
			for (const [agent, session] of [
				["a1", "s1"],
				["a2", "s2"],
			] as const) {
				await agents.insert({ agent, session, model: null, location: { kind: "nowhere" } }, context);
				current.set(session, "w1");
				await agents.report(
					{
						session,
						incarnation: "w1",
						report: {
							kind: "whole",
							seq: 1,
							run: { kind: "busy" },
							busy: 1,
							waiting: 0,
							agents: ["1", "2"].map((conversation) => ({
								conversation,
								name: conversation,
								model: null,
								location: null,
								run: { kind: "idle" },
								lastActivity: Number(conversation),
							})),
							lastMessage: 0,
							answeredAt: 0,
							wakeAt: 100,
						},
					},
					context,
				);
				for (const conversation of ["1", "2"]) {
					await agents.setModel({ agent, conversation, model: null }, context);
				}
			}
			await assertPlans(recording, [
				["agents.one", [() => agents.agents.one.page({ agent: "a1" }, 1, context)], undefined],
				[
					"agents.ofSession",
					[() => agents.agents.ofSession.page({ session: "s1" }, 1, context)],
					`${A}:by_session`,
				],
				["agents.working", pages(agents.agents.working, {}), `${A}:working`],
				["agents.wakes", pages(agents.agents.wakes, { after: 0 }), `${A}:by_wake`],
				["agents.due", pages(agents.agents.due, { from: 0, to: 200 }), `${A}:by_wake`],
				["settings.of", pages(agents.settings.of, { agent: "a1" }), undefined],
				["conversations.of", pages(agents.conversations.of, { agent: "a1" }), `${C}:by_activity`],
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
					{ session: "s1", incarnation: "w1", report: { kind: "changes", seq: 2, ended: ["2"], busy: 0 } },
					context,
				);
			for (const plan of await plansOf(report)) {
				const shown = `report: ${plan.join(" | ")}`;
				assert.ok(
					plan.every((step) => /^SEARCH \S+ USING /.test(step) && !step.includes("TEMP B-TREE")),
					shown,
				);
			}
			assert.ok(reads.size > 0);
		} finally {
			await host.close(context);
			await store.close(context);
			await rm(workRoot, { recursive: true, force: true });
		}
	});
});
