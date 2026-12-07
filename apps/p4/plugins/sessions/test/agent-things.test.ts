// `AgentThings` (target §9; ERNDL-1250 test 15's server side): what a session's agent party is given there, for that
// session's worker only: each thing once with its kind, the interface it implements and how far above it is linked,
// nearest last (by depth, then id), the session's own row left out; a thing hidden there is taken away live.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { DEVICES, Device, Local } from "../../things/test/devices.ts";
import { AgentThings } from "../contract.ts";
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
					(things) => things.some(({ kind }) => kind === Local.name),
					within("the device", ctx),
				);
				const device = local.find(({ kind }) => kind === Local.name)!;
				const defaults = local.find(({ kind }) => kind === "p4.sessions.defaults")!;
				// Pi's (depth 1, by id), then the session's own agent thing (depth 0).
				assert.deepEqual(
					local.map(({ thing, kind, implements: face, depth }) => [thing, kind, face, depth]),
					[
						...[
							[device.thing, Local.name, Device.name, 1],
							[defaults.thing, "p4.sessions.defaults", "", 1],
						].sort(([a], [b]) => (String(a) < String(b) ? -1 : 1)),
						[agent, "p4.sessions.agent", "", 0],
					],
				);
				// Hidden in the session: the device is no longer there for its agents.
				await s.n.things.setSwitch(
					{ workspace: session, item: { kind: "thing", thing: device.thing }, shown: false },
					context,
				);
				await until(
					given.things,
					(things) => !things.some(({ kind }) => kind === Local.name),
					within("the hiding", ctx),
				);
			},
			context,
			{ principal: { kind: "worker", session } },
		);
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
