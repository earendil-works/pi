// The MCP servers' tools in code mode (`worker.ts`), run by a real session's agents on a faux model (`testHarness`),
// against the fake MCP server over HTTP: a server the agents hold with Use gives a tool per tool it lists, named after
// the server and the tool as pi names MCP tools (`mcp__<server>__<tool>`), in a namespace per server, which a script
// calls with the tool's arguments and gets the server's result; a tool the server lists later (a program telling its
// tools changed) comes once it is listed; a second server of the same name gets a short hash; a rename renames, and so
// does an alias (its name again once cleared); a server whose tools are still coming is listed as connecting, and a
// script's call to one waits until it is listed.

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, withTicks } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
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
	assert.equal((await ask(code)).status, "done");
	return scriptAnswer();
}

/** Sends an input whose turn runs `code` as a script: the run's settled record. */
function ask(code: string) {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	return h.ask("go", context);
}

/** The last script's value parsed, or its error's text. */
function scriptAnswer(): unknown {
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
					const result = await tools.mcp__Fake__echo({ text: "hi" });
					return { result };
				`),
			(value) => !(typeof value === "object" && value !== null && "error" in value),
		);
		assert.deepEqual(answer, { result: { content: [{ type: "text", text: "hi" }] } });
	});

	it("give a tool the server lists later once it is listed", async () => {
		await eventually(
			() => script(`return { echoed: await tools.mcp__Local__echo({ text: "here" }) };`),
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
			() => script(`return { result: await tools.mcp__Local__grown({}) };`),
			(value) => !(typeof value === "object" && value !== null && "error" in value),
		);
		assert.deepEqual(answer, { result: { content: [{ type: "text", text: "no such tool" }], isError: true } });
	});

	it("gives a second server of the same name a short hash, and follows a rename", async () => {
		const second = await t.host.root(async (ctx) => {
			const by = { kind: "person", person: (await machineOwner(t, context)).person } as const;
			const input = { transport: { kind: "http" as const, url: http.url } };
			const things = await ctx.get(Things, {});
			return (await makeThing(things, McpServerKind, { workspace: h.workspace, name: "Fake", input, by }, ctx))
				.thing;
		}, context);
		const listed = () =>
			script(
				`return { names: Object.keys(tools).filter((name) => name.startsWith("mcp__") && name.endsWith("__echo")).sort() };`,
			);
		const both = (await eventually(listed, (value) => (value as { names?: string[] }).names?.length === 3)) as {
			names: string[];
		};
		assert.equal(both.names.filter((name) => name === "mcp__Fake__echo").length, 1, "one keeps the plain name");
		assert.ok(
			both.names.some((name) => /^mcp__Fake_[0-9a-f]{6}__echo$/.test(name)),
			"the other has a hash",
		);
		await t.host.root(
			async (ctx) => (await ctx.get(Things, {})).rename({ thing: second, name: "Other" }, ctx),
			context,
		);
		const renamed = (await eventually(listed, (value) =>
			((value as { names?: string[] }).names ?? []).includes("mcp__Other__echo"),
		)) as { names: string[] };
		assert.deepEqual(renamed.names, ["mcp__Fake__echo", "mcp__Local__echo", "mcp__Other__echo"]);
	});

	it("names a server's tools after its alias once set, after its name again once cleared", async () => {
		const aliased = await t.host.root(async (ctx) => {
			const by = { kind: "person", person: (await machineOwner(t, context)).person } as const;
			const input = { transport: { kind: "http" as const, url: http.url } };
			const things = await ctx.get(Things, {});
			return (await makeThing(things, McpServerKind, { workspace: h.workspace, name: "Named", input, by }, ctx))
				.thing;
		}, context);
		const setAlias = (alias: string) =>
			t.host.root(async (ctx) => {
				const server = await ctx.get(McpServerKind.contract, { workspace: h.workspace, thing: aliased });
				await withTicks(server, "edit")!.setAlias({ alias }, ctx);
			}, context);
		const listed = () =>
			script(`return { names: Object.keys(tools).filter((name) => /^mcp__(Named|github)__echo$/.test(name)) };`);
		const named = (value: unknown) => (value as { names?: string[] }).names ?? [];
		await eventually(listed, (value) => named(value).includes("mcp__Named__echo"));
		await setAlias("github");
		assert.deepEqual(named(await eventually(listed, (value) => named(value).includes("mcp__github__echo"))), [
			"mcp__github__echo",
		]);
		await setAlias("");
		assert.deepEqual(named(await eventually(listed, (value) => named(value).includes("mcp__Named__echo"))), [
			"mcp__Named__echo",
		]);
		await t.host.root(async (ctx) => (await ctx.get(Things, {})).remove({ thing: aliased }, ctx), context);
	});

	it("puts each server's tools in a namespace of its own", async () => {
		const answer = (await eventually(
			() => script(`return { api: await api("mcp__Local") };`),
			(value) => String((value as { api?: string }).api).includes("tools.mcp__Local__echo"),
		)) as { api: string };
		assert.match(answer.api, /\/\/ mcp__Local\n/, "its namespace");
	});

	it("names each server's namespace in its row of the things list", async () => {
		const answer = (await eventually(
			() =>
				script(
					`return { rows: (await tools.pi__things__workspace__things({})).map((row) => [row.name, row.toolsIn ?? null]) };`,
				),
			(value) => JSON.stringify(value).includes('"mcp__Local"'),
		)) as { rows: [string, string | null][] };
		assert.deepEqual(
			answer.rows.filter(([name]) => name === "Local"),
			[["Local", "mcp__Local"]],
		);
	});

	it("gives two tools whose names would meet a hash each, whatever the listing's order", async () => {
		const shapes = { description: "Meets the other.", inputSchema: { type: "object" } };
		const meeting = await httpMcp({
			more: [
				{ name: "a-b", ...shapes },
				{ name: "a_b", ...shapes },
			],
		});
		try {
			await t.host.root(async (ctx) => {
				const by = { kind: "person", person: (await machineOwner(t, context)).person } as const;
				const input = { transport: { kind: "http" as const, url: meeting.url } };
				await makeThing(
					await ctx.get(Things, {}),
					McpServerKind,
					{ workspace: h.workspace, name: "Meet", input, by },
					ctx,
				);
			}, context);
			const answer = (await eventually(
				() =>
					script(`return { names: Object.keys(tools).filter((name) => name.startsWith("mcp__Meet__")).sort() };`),
				(value) => ((value as { names?: string[] }).names ?? []).length === 3,
			)) as { names: string[] };
			assert.ok(answer.names.includes("mcp__Meet__echo"));
			const meetings = answer.names.filter((name) => name !== "mcp__Meet__echo");
			assert.ok(
				meetings.every((name) => /^mcp__Meet__a_b_[0-9a-f]{8}$/.test(name)),
				String(answer.names),
			);
		} finally {
			await meeting.close();
		}
	});

	it("lists a server whose tools are still coming as connecting, and a call to one waits for it", async () => {
		const folder = await mkdtemp(join(tmpdir(), "pi-roam-mcp-hold-"));
		try {
			const hold = join(folder, "hold");
			await t.host.root(async (ctx) => {
				const by = { kind: "person", person: (await machineOwner(t, context)).person } as const;
				const args = [PROGRAM, "--hold", hold];
				const input = { transport: { kind: "stdio" as const, command: process.execPath, args } };
				const things = await ctx.get(Things, {});
				await makeThing(things, McpServerKind, { workspace: h.workspace, name: "Slow", input, by }, ctx);
			}, context);
			// Listed once the session holds it, while the program waits.
			await eventually(
				async () => {
					await script(`return {};`);
					return h.sections().get("codemode");
				},
				(text) =>
					text?.includes(
						`- mcp__Slow (connecting: its tools are not listed yet; a call to one by name waits for it)`,
					) === true,
			);
			const asked = ask(`return { result: await tools.mcp__Slow__echo({ text: "late" }) };`);
			const harness = await h.harness(context);
			await eventually(
				() => harness.durable.inspect(context),
				({ tasks }) => tasks.some((task) => task.record.kind === "pi.tool" && task.state.kind === "sleeping"),
			);
			await writeFile(hold, "");
			assert.equal((await asked).status, "done");
			assert.deepEqual(scriptAnswer(), { result: { content: [{ type: "text", text: "late" }] } });
		} finally {
			await rm(folder, { recursive: true, force: true });
		}
	});
});
