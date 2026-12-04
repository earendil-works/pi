// The roam-tabs plugin on p4's real server, loaded as a Pi's own plugin: its setup thing is made once in Pi, and every session's agent below gets
// Configure on it, which gives it `configure_session` and the setup hint (`worker.ts`).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, SessionWorkspace, until } from "@earendil-works/p4/v1";
import { callerKey, makeWorkspace, OneThing, Things } from "@earendil-works/p4/v1/server";
import { type TestServer, testServer } from "@earendil-works/p4/v1/testing";
import { SetupKind } from "../contract.ts";

/** The plugin's directory: loaded beside the built-in plugins, as a Pi's own plugins are. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;

beforeEach(async () => {
	t = await testServer({ plugins: [ROOT] }, context);
});

afterEach(() => t?.close(context));

describe("the setup thing", () => {
	it("is in Pi once, and a session's agent gets Configure on it", async () => {
		await t.host.root(async (ctx) => {
			const thing = await until((await ctx.get(OneThing, { kind: SetupKind.name })).thing, (id) => id !== "", ctx);
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const { workspace: session } = await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace: pi, name: "Robot", input: {}, by: { kind: "plugin", plugin: "test" } },
				ctx,
			);
			const answer = await things.answerOf(
				{ workspace: session, thing, caller: callerKey({ kind: "worker", session }) },
				ctx,
			);
			assert.deepEqual(answer?.ticks, ["configure"]);
		}, context);
	});
});
