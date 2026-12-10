// The facet's setup-scoped collector (`collect.ts`, target §19): several helper calls in one setup make one
// contribution per registry, every call's entries in it; the collector keeps nothing of a setup once its host is gone
// (testing.md rule 8: its cache is a `WeakMap` by setup); the registries compose the arrays by key, a key taken twice
// reported (by another plugin or the same setup) and the first kept; a workspace kind is served once.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	collectedByKey,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type FacetSelf,
	obj,
	type P4Principal,
	plugin,
} from "@earendil-works/p4/v1";
import { workspaceServer } from "@earendil-works/p4/v1/server";
import { ThingHarnessParts, thingHarness } from "@earendil-works/p4/v1/worker/harness";
import harnessParts from "../../plugins/harness/thing-parts.ts";
import { collected } from "../until.ts";
import { Board, Defaults } from "./kinds.ts";
import { world } from "./world.ts";

const testNames = plugin("test");

const Project = testNames.workspace("project", {
	leaf: false,
	make: { atLeast: "editor", for: "people" },
	input: obj({}),
});

describe("the collector", () => {
	it("makes one contribution of every call's entries, and keeps nothing of a setup once its host closed", async () => {
		let setup: WeakRef<FacetSelf> | undefined;
		const facet = defineFacet((_host, self) => {
			setup = new WeakRef(self);
			// Two calls in one setup: one contribution to the registry, both entries in it.
			thingHarness(self, Board, () => ({}));
			thingHarness(self, Defaults, () => ({}));
		});
		const host = createHost<P4Principal>({
			readyTimeout: 2000,
			onError: (error) => assert.fail(JSON.stringify(error)),
		});
		try {
			const loaded = await host.load(
				[
					{ name: "test.harness-parts", facet: harnessParts },
					{ name: "test-parts", facet },
				],
				context,
			);
			assert.deepEqual(loaded.failed, []);
			const parts = (await host.registry(ThingHarnessParts, context)).value;
			assert.deepEqual(
				[parts.get(Board.name)?.plugin, parts.get(Defaults.name)?.plugin],
				["test-parts", "test-parts"],
			);
		} finally {
			await host.close(context);
		}
		assert.ok(setup !== undefined && (await collected([setup])));
	});

	it("composes by key: a key taken twice, by the same setup or another plugin, is reported and the first kept", () => {
		const reported: { message: string; plugins?: readonly string[] }[] = [];
		const byKey = collectedByKey(
			[
				{
					plugin: "a",
					version: 1,
					value: [
						{ kind: "x", n: 1 },
						{ kind: "y", n: 2 },
						{ kind: "x", n: 3 },
					],
				},
				{
					plugin: "b",
					version: 1,
					value: [
						{ kind: "y", n: 4 },
						{ kind: "z", n: 5 },
					],
				},
			],
			(entry) => entry.kind,
			(conflict) => void reported.push(conflict),
		);
		assert.deepEqual(
			[...byKey].map(([key, { value, plugin }]) => [key, value.n, plugin]),
			[
				["x", 1, "a"],
				["y", 2, "a"],
				["z", 5, "b"],
			],
		);
		assert.deepEqual(reported, [
			{ message: '"x" is contributed twice', plugins: ["a", "a"] },
			{ message: '"y" is contributed twice', plugins: ["a", "b"] },
		]);
	});

	it("refuses one setup's second server part of a workspace kind at load: a kind is served once", async () => {
		const facet = defineFacet((host) => {
			workspaceServer(host, Project, {});
			workspaceServer(host, Project, {});
		});
		await assert.rejects(world(context, [{ name: "test-twice", facet }]), (error: Error) =>
			String(error.cause).includes(`${Project.name}.kind`),
		);
	});
});
