// pi core's claim on `pi.` names (`src/core-names.ts`): a plugin of the user's root serving a `pi.` type or registry is
// left out at the start, reported, while one serving its own names loads; the rule a worker's host applies to its
// scripts alike.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Plugin } from "@earendil-works/chord/plugins";
import { mayServeCore } from "../src/core-names.ts";
import { starting } from "./support.ts";

/** A single-file plugin of the user's root serving a registry `names` under plugin name `name`. */
function servingNames(name: string): string {
	return `import { defineFacet, plugin } from "@earendil-works/p4/v1";
const Names = plugin(${JSON.stringify(name)}).registry("names", { version: 1 });
export default defineFacet((host) => host.serve(Names, { compose: (table) => table.length }));
`;
}

/** A discovered plugin named `name`, from a required root or not. */
function discovered(name: string, required: boolean): Plugin {
	return {
		name,
		dir: `/x/${name}`,
		root: "/x",
		repo: "/x",
		required,
		layout: "directory",
		facets: {},
		package: undefined,
	};
}

describe("pi core's names", () => {
	it("leave out a plugin of the user's root serving a pi. name, reported; one serving its own names loads", async (t) => {
		const { started, errors } = await starting(t, [], {
			"taken.server.ts": servingNames("pi.taken"),
			"own.server.ts": servingNames("acme.own"),
		});
		await started;
		const failed = errors.flatMap((error) =>
			error.kind === "plugin_failed" ? [[error.error.plugin, (error.error.error as Error).message]] : [],
		);
		assert.deepEqual(failed, [["taken", `plugin "taken": registry pi.taken.names is not this plugin's to serve`]]);
	});

	it("let a plugin of a required root and a facet the base passes serve pi. names, any plugin the rest", () => {
		const plugins = [discovered("notes", true), discovered("acme", false)];
		const mayServe = mayServeCore((name) => plugins.find((plugin) => plugin.name === name));
		assert.equal(mayServe("notes", "pi.notes.notes"), true);
		assert.equal(mayServe("pi.server", "pi.server.runtime"), true, "a facet the base passes");
		assert.equal(mayServe("acme", "pi.notes.notes"), false);
		assert.equal(mayServe("acme", "acme.polls.poll"), true);
	});
});
