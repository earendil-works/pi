// The model tools on the server (`server.ts`, target §3, §4): a made one's switches come from its input,
// in the kind's order (`manage` last), each once; `switchTool` flips one in its commit for an Editor, the others as stored then (two at
// once both hold), and a Viewer only reads them; a name the kind doesn't know is refused; the row goes with its thing.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, withTicks } from "@earendil-works/pi-roam/v1";
import { ids, refused } from "@earendil-works/pi-roam/v1/testing";
import { kindServerOn } from "../../../test/things/kind-server.ts";
import { type ModelSwitch, type ModelToolsId, ModelToolsKind } from "../contract.ts";
import modelToolsServer, { ModelToolsStore } from "../server.ts";

/** The model tools plugin's server facet and the things plugin's on a test host. */
type World = Awaited<ReturnType<typeof world>>;

/** Starts the model tools plugin's world. */
function world() {
	const root = fileURLToPath(new URL("../", import.meta.url));
	return kindServerOn(
		{ name: "pi.model-tools", root, server: modelToolsServer },
		ModelToolsKind,
		context,
		[],
		"recorded",
	);
}

/** Model tools `thing`'s switches off as stored in `n` (`undefined`: no row). */
async function stored(n: World, thing: ModelToolsId): Promise<readonly ModelSwitch[] | undefined> {
	const store = await n.host.get(ModelToolsStore, {}, context);
	return (await store.disabled.ofModelTools.page({ modelTools: thing }, 1, context)).items[0];
}

let n: World;
/** Where the tests make their own model tools: Pi has the seeded ones, one per place. */
let s1: Awaited<ReturnType<World["workspace"]>>;

beforeEach(async () => {
	n = await world();
	s1 = await n.workspace(ids.session("s1"));
});

afterEach(async () => {
	await n.close();
});

describe("the model tools on the server", () => {
	it("stores a made one's switches come from its input, in the kind's order, `manage` last, each once", async () => {
		const made = await n.thingIn(s1, "Tools", { disabled: ["manage", "images", "classifiers", "images"] });
		assert.deepEqual(await stored(n, made), ["classifiers", "images", "manage"]);
	});

	it("flips one switch in its commit for an Editor, the rest as stored; a Viewer reads them and can't switch", async () => {
		const tools = await n.thingIn(s1, "Tools", { disabled: [] });
		const kim = await n.person("Kim");
		const answers = await n.holding(kim, s1, tools, (ref, ctx) => {
			const edit = withTicks(ref, "edit")!;
			return Promise.all([
				edit.switchTool({ tool: "images", on: false }, ctx),
				edit.switchTool({ tool: "classifiers", on: false }, ctx),
			]);
		});
		assert.deepEqual(
			[await stored(n, tools), answers.some((disabled) => disabled.length === 2)],
			[["classifiers", "images"], true],
		);
		const leo = await n.person("Leo");
		await n.role(n.pi, n.pi, { kind: "person", person: leo.person }, "viewer");
		await n.holding(leo, s1, tools, async (ref) => {
			assert.deepEqual(withTicks(ref, "read")?.disabled.value, ["classifiers", "images"]);
			assert.equal(withTicks(ref, "edit"), undefined);
		});
	});

	it("refuses a switch the kind doesn't know", async () => {
		const tools = await n.thingIn(s1, "Tools", { disabled: [] });
		const kim = await n.person("Kim");
		await refused(
			n.holding(kim, s1, tools, (ref, ctx) =>
				withTicks(ref, "edit")!.switchTool({ tool: "transcribe" as never, on: false }, ctx),
			),
			"invalid",
		);
		assert.deepEqual(await stored(n, tools), []);
	});

	it("removes the row with its thing", async () => {
		const tools = await n.thingIn(s1, "Tools", { disabled: ["images"] });
		const store = await n.host.get(ModelToolsStore, {}, context);
		await store.remove({ modelTools: tools }, context);
		assert.equal(await stored(n, tools), undefined);
		await store.remove({ modelTools: tools }, context);
	});
});
