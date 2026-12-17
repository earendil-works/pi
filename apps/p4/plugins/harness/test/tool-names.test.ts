// The names the harness installs tools under (`tool-names.ts`): a part's tool behind code mode is named under its kind's
// agent form, or, in a namespace of its own (an MCP server's, `mcp__<server>`, or a switched tool's, `docs`), under that
// namespace; a direct one keeps its name; every name is one a script calls as it is.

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
		assert.equal(toolNameRefusal({ name: "docs__list", namespace: { name: "docs" } }, under), undefined);
		assert.match(toolNameRefusal({ name: "docs__a-b", namespace: { name: "docs" } }, under) ?? "", /identifier/);
		assert.match(toolNameRefusal({ name: "x__list", namespace: { name: "a-b" } }, under) ?? "", /identifier/);
	});

	it("is free for a direct tool, but always one a script can call as it is", () => {
		assert.equal(toolNameRefusal({ name: "bash" }, { kind: "free" }), undefined);
		assert.match(toolNameRefusal({ name: "pi__x__y__a-b" }, { kind: "free" }) ?? "", /identifier/);
	});
});
