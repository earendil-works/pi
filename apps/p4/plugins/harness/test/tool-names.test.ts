// The names the harness installs tools under (`tool-names.ts`): a part's tool behind code mode is named under its kind's
// agent form, or, in a namespace of its own (an MCP server's, `mcp__<server>`, or the one its part declares,
// `pi__things__workspace`), under that namespace; a direct one keeps its name; every name is one a script calls as it is.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { toolNameRefusal } from "../tool-names.ts";

/** A namespace of a tool's own. */
const GITHUB = { name: "mcp__github" };

describe("a tool's name", () => {
	it("is under its kind's agent form, or under its own namespace", () => {
		const under = { kind: "under", name: "acme.tally.tally" } as const;
		assert.equal(toolNameRefusal({ name: "acme__tally__tally__add" }, under), undefined);
		assert.match(toolNameRefusal({ name: "mcp__github__list" }, under) ?? "", /agent form/);
		assert.equal(toolNameRefusal({ name: "mcp__github__list", namespace: GITHUB }, under), undefined);
		assert.match(toolNameRefusal({ name: "mcp__slack__list", namespace: GITHUB }, under) ?? "", /own namespace/);
		// Another namespace of its own only as its part declares it (`ownNamespace`): no part takes another's names.
		const workspace = { name: "pi__things__workspace" };
		const things = { name: "pi__things__workspace__things", namespace: workspace };
		assert.match(toolNameRefusal(things, under) ?? "", /nor its part's own/);
		assert.equal(toolNameRefusal(things, { ...under, own: "pi__things__workspace" }), undefined);
		assert.match(toolNameRefusal(things, { ...under, own: "pi__control__plugins" }) ?? "", /nor its part's own/);
	});

	it("is free for a direct tool, but always one a script can call as it is", () => {
		assert.equal(toolNameRefusal({ name: "bash" }, { kind: "free" }), undefined);
		assert.match(toolNameRefusal({ name: "pi__x__y__a-b" }, { kind: "free" }) ?? "", /identifier/);
	});
});
