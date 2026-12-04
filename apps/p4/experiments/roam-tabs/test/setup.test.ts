// `TabsSetup` (`setup.ts`): who reads and who configures a session's setup (the server and the session's own agent
// both; a person by their ticks on the session's agent thing, live; another session's worker nobody), what a configure
// writes (the title through the session's parent, chat or work, the report target, configured from the first call on)
// and what it refuses (a report target that is no other session).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	type Reference,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/p4/v1";
import { type SessionsServer, sessionsServer } from "../../../plugins/sessions/test/sessions.ts";
import { refused } from "../../../plugins/things/test/kind-server.ts";
import { within } from "../../../test/until.ts";
import { TabsSetup } from "../contract.ts";
import roamTabsServer from "../server.ts";

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context, [{ name: "@earendil-works/p4-roam-tabs", facet: roamTabsServer }]);
});

afterEach(() => s.close());

/** Runs `fn` with `principal` holding session `session`'s setup. */
function holding<T>(
	principal: P4Principal,
	session: string,
	fn: (setup: Reference<typeof TabsSetup>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	return s.n.host.root(async (ctx) => fn(await ctx.get(TabsSetup, { session }), ctx), context, { principal });
}

describe("who may", () => {
	it("lets the server and the session's own worker configure, and refuses another session's worker", async () => {
		const session = await s.session("Robot");
		const other = await s.session("Other");
		await holding({ kind: "server" }, session, async (setup) => assert.ok(withTicks(setup, "edit")));
		await holding({ kind: "worker", session }, session, async (setup) => assert.ok(withTicks(setup, "edit")));
		await assert.rejects(holding({ kind: "worker", session: other }, session, async () => {}));
	});

	it("lets a person read with Read and configure with Configure on the agent thing, following a grant live", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		await holding(ann, session, async (setup, ctx) => {
			assert.ok(withTicks(setup, "read"), "Everyone here reads");
			assert.equal(withTicks(setup, "edit"), undefined);
			await s.n.tick(session, agent, { kind: "person", person: ann.id }, "configure", true);
			await until(setup.state, () => withTicks(setup, "edit") !== undefined, within("Configure given", ctx));
		});
		await s.n.tick(session, agent, { kind: "everyone" }, "read", false);
		await s.n.tick(session, agent, { kind: "everyone" }, "send", false);
		await s.n.tick(session, agent, { kind: "person", person: ann.id }, "configure", false);
		await assert.rejects(holding(ann, session, async () => {}));
	});
});

describe("configure", () => {
	it("is unconfigured until the first call, then writes the title, the use and the report target", async () => {
		const session = await s.session("Robot");
		const boss = await s.session("Boss");
		await holding({ kind: "worker", session }, session, async (setup, ctx) => {
			const before = await until(withTicks(setup, "read")!.setup, (value) => value.agent !== "", ctx);
			assert.deepEqual(before, { configured: false, use: "chat", reportTo: null, agent: await s.agentOf(session) });
			const answer = await withTicks(setup, "edit")!.configure(
				{ title: "Fix CI", use: "work", reportTo: boss },
				ctx,
			);
			assert.deepEqual(answer.changes, [
				{ field: "title", from: "Robot", to: "Fix CI" },
				{ field: "use", from: "chat", to: "work" },
				{ field: "reportTo", from: "none", to: boss },
			]);
			await until(
				withTicks(setup, "read")!.setup,
				(value) => value.configured && value.reportTo === boss,
				within("configured", ctx),
			);
			const info = (await ctx.get(Workspace, { workspace: session })).info;
			await until(info, (value) => value.name === "Fix CI", within("renamed", ctx));
		});
	});

	it("marks the session configured by a call that changes nothing", async () => {
		const session = await s.session("Robot");
		await holding({ kind: "worker", session }, session, async (setup, ctx) => {
			const answer = await withTicks(setup, "edit")!.configure({}, ctx);
			assert.deepEqual(answer.changes, []);
			await until(withTicks(setup, "read")!.setup, (value) => value.configured, within("configured", ctx));
		});
	});

	it("refuses a report target that is the session itself or no session", async () => {
		const session = await s.session("Robot");
		await holding({ kind: "worker", session }, session, async (setup, ctx) => {
			const editor = withTicks(setup, "edit")!;
			await refused(editor.configure({ reportTo: session }, ctx), "invalid");
			await refused(editor.configure({ reportTo: s.n.pi }, ctx), "invalid");
		});
	});
});
