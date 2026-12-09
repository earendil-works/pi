// An acting kind's tools (`thing-tools.ts`, target §6, §19) on a worker host with the things plugin's worker facet:
// `thingTools` and `workspaceTools` both go into `pi.things.kind-tools`, keyed by the kind's name, every call of a
// setup in one contribution; a second declaration for one kind (another plugin's, or the same setup's) is reported and
// the first by plugin name keeps it. Types: a `defineTool` declaration without `direct`, typed by its parameters and
// with its output schema, is a `KindTool` with no cast; a direct one, or one without a schema, is not.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	type HostError,
	obj,
	type P4Principal,
	Plain,
	type PluginFacet,
	str,
} from "@earendil-works/p4/v1";
import { defineTool, type KindTool, type SessionObjects } from "../contract.worker.ts";
import { KindTools, thingTools, workspaceTools } from "../thing-tools.ts";
import thingsWorker from "../worker.ts";
import { Board, TestArea } from "./kinds.ts";
import { workerBase } from "./worker-base.ts";

let host: Host<P4Principal> | undefined;
let errors: HostError[] = [];

afterEach(async () => {
	await host?.close(context);
	host = undefined;
	errors = [];
});

/** A worker host with the things plugin's worker facet and `more`. */
async function workerHost(more: readonly PluginFacet<P4Principal>[]): Promise<Host<P4Principal>> {
	host = createHost<P4Principal>({ readyTimeout: 2000, onError: (error) => errors.push(error) });
	const loaded = await host.load(
		[...workerBase(() => host!), { name: "pi.things", facet: thingsWorker }, ...more],
		context,
	);
	assert.deepEqual(loaded.failed, []);
	return host;
}

/** A board's read tool, as a kind's author writes it: a verb, typed parameters, its output schema. */
const read = defineTool({
	name: "read",
	description: "Reads a board.",
	parameters: obj({ board: str() }),
	structuredOutputSchema: str(),
	replay: "safe",
	execute: async ({ board }) => ({ output: [{ type: "text", text: board }], structuredOutput: board }),
});

/** A plain workspace's make tool (the tools builder gets the session's objects). */
const make = (objects: SessionObjects) =>
	defineTool({
		name: "make",
		description: "Makes a plain workspace.",
		parameters: obj({ name: str() }),
		structuredOutputSchema: str(),
		execute: async ({ name }) => ({ output: [], structuredOutput: `${name} in ${String(objects.here)}` }),
	});

describe("an acting kind's tools", () => {
	it("goes into one registry by kind name, from `thingTools` and `workspaceTools`", async () => {
		const facet = defineFacet((_host, self) => {
			thingTools(self, Board, { description: "Boards.", tools: () => [read] });
			workspaceTools(self, TestArea, { description: "Areas.", tools: (objects) => [make(objects)] });
		});
		const worker = await workerHost([{ name: "test-board", facet }]);
		const tools = (await worker.registry(KindTools, context)).value;
		// The things plugin's own (Plain's) beside the test's.
		assert.deepEqual([...tools.keys()].sort(), [Board.name, Plain.name, TestArea.name].sort());
		assert.equal(tools.get(Board.name)?.plugin, "test-board");
		assert.deepEqual(
			tools
				.get(Board.name)
				?.value.tools({} as SessionObjects)
				.map(({ name }) => name),
			["read"],
		);
		assert.equal(tools.get(TestArea.name)?.value.description, "Areas.");
		assert.deepEqual(errors, []);
	});

	it("keeps a kind's first declaration by plugin name and reports a second, also one of the same setup", async () => {
		const declaring = (description: string, twice = false) =>
			defineFacet((_host, self) => {
				thingTools(self, Board, { description, tools: () => [] });
				if (twice) thingTools(self, Board, { description: `${description} again`, tools: () => [] });
			});
		const worker = await workerHost([
			{ name: "test-b", facet: declaring("b") },
			{ name: "test-a", facet: declaring("a", true) },
		]);
		const tools = (await worker.registry(KindTools, context)).value;
		assert.deepEqual([tools.get(Board.name)?.plugin, tools.get(Board.name)?.value.description], ["test-a", "a"]);
		assert.equal(JSON.stringify(errors).match(/contributed twice/g)?.length, 2, JSON.stringify(errors));
	});

	it("takes a tool behind code mode as a kind tool, never a direct one or one without its output schema (types)", () => {
		const kindTool: KindTool = read;
		const direct = defineTool({
			name: "bash",
			description: "Runs.",
			parameters: obj({}),
			direct: true,
			execute: async () => ({ output: [] }),
		});
		// @ts-expect-error a kind's tools are behind code mode, never direct.
		const wrong: KindTool = direct;
		const schemaless = {
			name: "list",
			description: "Lists.",
			parameters: obj({}),
			execute: async () => ({ output: [] }),
		};
		// @ts-expect-error a kind's tool declares what scripts get back.
		const missing: KindTool = schemaless;
		assert.deepEqual([kindTool.name, wrong.direct, missing.name], ["read", true, "list"]);
	});
});
