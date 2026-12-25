// The names the harness installs tools under (`tool-names.ts`): a part's tool behind code mode is named under its kind's
// agent form, or, in a namespace of its own (an MCP server's, `mcp__<server>`, or the one its part declares,
// `pi__things__workspace`), under that namespace; a direct one keeps its name; every name is one a script calls as it is.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { takenName, toolNameRefusal } from "../tool-names.ts";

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

	it("says what to write for a bare verb, and for a name its set's own tool has", () => {
		const under = { kind: "under", name: "acme.tally.tools" } as const;
		assert.equal(
			toolNameRefusal({ name: "add" }, under),
			"the tool name add is only the last part of one: write acme__tally__tools__add " +
				'(agentTool(<the kind>.name, "add")). The agents don\'t get this tool until then',
		);
		const shared = { ...under, own: "acme__tally__tally" };
		assert.match(
			toolNameRefusal({ name: "add", namespace: { name: "acme__tally__tally" } }, shared) ?? "",
			/^the tool name add is only the last part of one: write acme__tally__tally__add\./,
		);
		// One of the set's own, and one no script can call: the name to write is free and callable.
		assert.match(
			toolNameRefusal({ name: "make" }, under) ?? "",
			/^the tool name make is only the last part of one, and make is the set's own: write acme__tally__tools__create /,
		);
		assert.match(
			toolNameRefusal({ name: "change-state" }, under) ?? "",
			/: write acme__tally__tools__change_state \(agentTool\(<the kind>\.name, "change-state"\)\)/,
		);
		for (const name of ["acme__tally__tools__create", "acme__tally__tools__change_state"])
			assert.equal(toolNameRefusal({ name }, under), undefined, name);
		assert.equal(
			takenName("acme__tally__tools__switch"),
			"the tool name acme__tally__tools__switch is taken by the set's own switch tool: name yours otherwise, " +
				"for example acme__tally__tools__select. The agents don't get this tool until then",
		);
	});

	it("is free for a direct tool, but always one a script can call as it is", () => {
		assert.equal(toolNameRefusal({ name: "bash" }, { kind: "free" }), undefined);
		assert.match(toolNameRefusal({ name: "pi__x__y__a-b" }, { kind: "free" }) ?? "", /: write pi__x__y__a_b\./);
	});
});
