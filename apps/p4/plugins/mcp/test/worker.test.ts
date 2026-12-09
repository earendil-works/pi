// The MCP servers' tools in code mode (`worker.ts`), run by a real session's agents on a faux model (`testHarness`),
// against the fake MCP server over HTTP: a server the agents hold with Use gives a tool per tool it lists, named after
// the server and the tool, which a script calls with the tool's arguments and gets the server's result; a tool the
// server lists later (a program telling its tools changed) comes once it is listed.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import {
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/p4/v1/worker";
import { eventually } from "../../../test/until.ts";
import { McpConnection } from "../connection.ts";
import { type McpServerId, McpServerKind } from "../contract.ts";
import { type HttpMcp, httpMcp } from "./http-server.ts";

/** The mcp plugin's folder: its worker facet is the session's. */
const MCP = fileURLToPath(new URL("../", import.meta.url));

/** The fake server as a program. */
const PROGRAM = fileURLToPath(new URL("./stdio-server.ts", import.meta.url));

let t: TestServer;
let h: TestHarness;
let http: HttpMcp;
let local: McpServerId;

before(async () => {
	http = await httpMcp();
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	const by = { kind: "person", person: (await machineOwner(t, context)).person } as const;
	h = await testHarness(t, { plugins: [MCP] }, context);
	await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const workspace = h.workspace;
		const input = { transport: { kind: "http" as const, url: http.url } };
		await makeThing(things, McpServerKind, { workspace, name: "Fake", input, by }, ctx);
		// The program tells its tools changed (over HTTP the fake has no stream to tell it on).
		const program = { transport: { kind: "stdio" as const, command: process.execPath, args: [PROGRAM] } };
		local = (await makeThing(things, McpServerKind, { workspace, name: "Local", input: program, by }, ctx)).thing;
	}, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		try {
			await t?.close(context);
		} finally {
			await http?.close();
		}
	}
});

/** Runs `code` as a script of the agents' next turn: its value parsed, or its error's text. */
async function script(code: string): Promise<unknown> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	const { isError, text } = h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
	if (isError) return { error: text };
	return JSON.parse(text.slice(text.indexOf("{")));
}

describe("an MCP server's tools in code mode", () => {
	it("give a tool per tool the server lists, which a script calls for the server's result", async () => {
		const answer = await eventually(
			() =>
				script(`
					const result = await tools.pi__mcp__server__fake_echo({ text: "hi" });
					return { result };
				`),
			(value) => !(typeof value === "object" && value !== null && "error" in value),
		);
		assert.deepEqual(answer, { result: { content: [{ type: "text", text: "hi" }] } });
	});

	it("give a tool the server lists later once it is listed", async () => {
		await eventually(
			() => script(`return { echoed: await tools.pi__mcp__server__local_echo({ text: "here" }) };`),
			(value) => !(typeof value === "object" && value !== null && "error" in value),
		);
		// The server lists a tool more (`grow` isn't one it lists: called on its connection, as the server would change).
		const connection = await t.host.get(McpConnection, { server: local }, context);
		try {
			await connection.call({ tool: "grow", arguments: {} }, context);
		} finally {
			connection.release();
		}
		const answer = await eventually(
			() => script(`return { result: await tools.pi__mcp__server__local_grown({}) };`),
			(value) => !(typeof value === "object" && value !== null && "error" in value),
		);
		assert.deepEqual(answer, { result: { content: [{ type: "text", text: "no such tool" }], isError: true } });
	});
});
