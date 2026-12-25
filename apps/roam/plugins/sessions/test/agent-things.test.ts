// `AgentThings` (target §9; ERNDL-1250 test 15's server side): what a session's agent party is given there, for that
// session's worker only: each thing once with its kind, the interface it implements and how far above it lives,
// nearest last (by depth, then id), the session's own row left out; a thing hidden there is taken away live, the other
// rows the same instances; a failure of the answers reaches the list, and the next answers heal it, the same rows too.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type PiRoamPrincipal,
	Server,
	until,
} from "@earendil-works/pi-roam/v1";
import { AgentTools } from "@earendil-works/pi-roam/v1/harness";
import { callerKey, Gives } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { DEVICES, Device, Local } from "../../../test/things/devices.ts";
import { serveAgentThings } from "../agent-things.ts";
import { AgentKind, SessionToolsKind } from "../contract.ts";
import { AgentThings, type GivenRow } from "../own.ts";
import { type SessionsServer, sessionsServer } from "./sessions.ts";

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context, [DEVICES]);
});

afterEach(() => s.close());

describe("AgentThings", () => {
	it("lists what the session's agent party is given, nearest last, live", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		await s.n.host.root(
			async (ctx) => {
				const given = await ctx.get(AgentThings, { session });
				const local = await until(
					given.things,
					(things) => things.rows.some(({ kind }) => kind === Local.name),
					within("the device", ctx),
				).then((things) => things.rows);
				const device = local.find(({ kind }) => kind === Local.name)!;
				const defaults = local.find(({ kind }) => kind === "pi.sessions.defaults")!;
				const tools = local.find(({ kind }) => kind === SessionToolsKind.name)!;
				// Pi's (depth 1, by id), then the session's own agent thing (depth 0).
				assert.deepEqual(
					local.map(({ thing, kind, implements: face, depth }) => [thing, kind, face, depth]),
					[
						...[
							[device.thing, Local.name, Device.name, 1],
							[defaults.thing, "pi.sessions.defaults", "", 1],
							[tools.thing, SessionToolsKind.name, AgentTools.name, 1],
						].sort(([a], [b]) => (String(a) < String(b) ? -1 : 1)),
						[agent, "pi.sessions.agent", "", 0],
					],
				);
				// Hidden in the session: the device is no longer there for its agents.
				await s.n.things.setSwitch(
					{ workspace: session, item: { kind: "thing", thing: device.thing }, shown: false },
					context,
				);
				await until(
					given.things,
					(things) => !things.rows.some(({ kind }) => kind === Local.name),
					within("the hiding", ctx),
				);
			},
			context,
			{ principal: { kind: "worker", session } },
		);
	});

	// A change tells its rows alone: the worker's holding keeps every other thing's hold as it is.
	it("keeps the other rows' instances when a thing is hidden", async () => {
		const session = await s.session("Robot");
		await s.n.host.root(
			async (ctx) => {
				const given = await ctx.get(AgentThings, { session });
				// Followed: a list has its rows only while watched.
				const watch = await given.things.watch(ctx);
				const before = await until(
					given.things,
					(things) => things.rows.some(({ kind }) => kind === Local.name),
					within("the device", ctx),
				);
				const device = before.rows.find(({ kind }) => kind === Local.name)!;
				await s.n.things.setSwitch(
					{ workspace: session, item: { kind: "thing", thing: device.thing }, shown: false },
					context,
				);
				const after = await until(
					given.things,
					(things) => things.rows.length === before.rows.length - 1,
					within("the hiding", ctx),
				);
				assert.ok(
					after.rows.every((row) => before.rows.includes(row)),
					"the rows left the same instances",
				);
				await watch.stop();
			},
			context,
			{ principal: { kind: "worker", session } },
		);
	});

	it("passes a failure of the answers on, and heals at the next answers, the same rows too", async () => {
		const session = ids.session("robot");
		const agent = ids.thing("agent", AgentKind);
		let fail = (_failed: boolean) => {};
		const host = createHost<PiRoamPrincipal>({
			address: Server(),
			principal: { kind: "server" },
			principalKey: callerKey,
			onError: () => {},
		});
		try {
			await host.load(
				[
					{
						name: "answers",
						facet: defineFacet((h) => {
							// The answers the World gives the worker: the session's agent thing, until the case fails them.
							h.serve(Gives, (_params, self) => {
								const failed = self.writable(false);
								fail = (value) => failed.set(value);
								return {
									answers: self.derive([failed], ([bad]) => {
										if (bad) throw new Error("the answers failed");
										return { [agent]: ANSWER };
									}),
								};
							});
							serveAgentThings(h);
						}),
					},
				],
				context,
			);
			await host.root(
				async (ctx) => {
					const given = await ctx.get(AgentThings, { session });
					const watch = await given.things.watch(ctx);
					assert.deepEqual(
						watch.value.rows.map((row) => row.thing),
						[agent],
					);
					const told: string[] = [];
					const lost = Promise.withResolvers<void>();
					const healed = Promise.withResolvers<readonly GivenRow[]>();
					watch.start(async (call) => {
						told.push(call.kind);
						if (call.kind === "failed") lost.resolve();
						else healed.resolve(call.value.rows);
					});
					fail(true);
					await lost.promise;
					fail(false);
					assert.deepEqual(
						(await healed.promise).map((row) => row.thing),
						[agent],
					);
					assert.deepEqual(told, ["failed", "value"], "the failure, then the rows again");
					await watch.stop();
				},
				context,
				{ principal: { kind: "worker", session } },
			);
		} finally {
			await host.close(context);
		}
	});

	it("is for the session's own worker only", async () => {
		const session = await s.session("Robot");
		const ann = await s.n.person("Ann");
		for (const principal of [
			ann,
			{ kind: "worker", session: ids.session("other") } as const,
			{ kind: "server" } as const,
		]) {
			await assert.rejects(
				s.n.host.root(async (ctx) => ctx.get(AgentThings, { session }, { readyTimeout: 300 }), context, {
					principal,
				}),
			);
		}
	});
});

/** The session's agent thing as the World answers its worker. */
const ANSWER = {
	kind: AgentKind.name,
	version: 1,
	ticks: [],
	depth: 0,
	name: "Agents",
	implements: AgentKind.name,
};
