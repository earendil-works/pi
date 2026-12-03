// The home plugin's server (`server.ts`): at its first start the home app becomes the install's default where none is
// set; it starts on a Pi whose owner chose a default before, the choice kept.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, DefaultApp, type P4Principal, withTicks } from "@earendil-works/p4/v1";
import { eventually } from "../../../test/until.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { type World, world } from "../../things/test/world.ts";
import { HOME_APP } from "../app-id.ts";
import homeServer from "../server.ts";

/** The home plugin. */
const HOME = { name: "@earendil-works/p4-home", facet: homeServer };

let w: World | undefined;

afterEach(() => w?.close(context));

/** The machine's owner as a principal. */
async function ownerOf(at: World): Promise<P4Principal> {
	const { person, name } = await (await at.host.get(ThingsStore, {}, context)).machineOwner({}, context);
	return { kind: "person", id: person, name };
}

/** The install's default app, as the owner reads it. */
async function defaultApp(at: World): Promise<string | null> {
	const principal = await ownerOf(at);
	return at.host.root(async (ctx) => (await ctx.get(DefaultApp, {})).app.value, context, { principal });
}

describe("the home plugin's server", () => {
	it("makes the home app the install's default at its first start", async () => {
		w = await world(context, [HOME]);
		const at = w;
		assert.equal(
			await eventually(
				() => defaultApp(at),
				(app) => app !== null,
			),
			HOME_APP,
		);
		assert.deepEqual(at.errors, []);
	});

	it("starts on a Pi whose owner chose a default before the plugin's first start, the choice kept", async (t) => {
		// A Pi without the home plugin, where the owner chose a default; then the plugin's first start on the same store.
		const before = await world(context);
		const principal = await ownerOf(before);
		await before.host.root(
			async (ctx) => withTicks(await ctx.get(DefaultApp, {}), "set")!.setApp({ app: "test.launcher" }, ctx),
			context,
			{ principal },
		);
		await before.stop(context);
		w = await world(context, [HOME], { at: before.path });
		const at = w;
		t.after(() => before.close(context));
		// The start pass leaves no trace on a set default, so this case shows only that the plugin starts on such a store
		// without an error and the choice reads as it was; that the pass never replaces it is the store's one conditional
		// write, pinned in `default-app-object.test.ts`.
		assert.equal(await defaultApp(at), "test.launcher");
		assert.deepEqual(at.errors, []);
	});
});
