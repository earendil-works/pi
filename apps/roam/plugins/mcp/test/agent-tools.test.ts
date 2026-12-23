// The MCP server kind's tools for the agents (`agent-tools.ts`), run by a real session's agents on a faux model
// (`testHarness`, the mcp plugin's worker facet), against fake MCP servers over HTTP. A session's own agents (Editor
// of their session) make none, refused with the fix; at Admin they make one, read its status and tools, and use its
// tools in its namespace; `configure` sets its alias (its namespace follows) and moves it to another address; a server
// that names the person's own OAuth client by its ID and never its secret; one that asks for a sign-in is asked of a
// person with `ask_sign_in` (a request of `McpSignInRequest` in the session, naming the server and where the agents
// reached it: the session for one coming down from Pi, settled by a person's answer), refused for one that doesn't
// ask. `read` waits for the first connect of a server the agents hold nowhere (one made at a place off the session's
// path), which connects only while a call holds it.

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type Party,
	Request,
	type RequestId,
	sessionOf,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	Place,
	person,
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	type TestHarness,
	type TestServer,
	type TestThings,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { eventually } from "../../../test/until.ts";
import { McpServerKind } from "../contract.ts";
import { McpSignInRequest } from "../sign-in-request.ts";
import { type HttpMcp, httpMcp } from "./http-server.ts";

/** The mcp plugin's folder: its worker facet is the session's. */
const MCP = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
let store: TestThings;
let http: HttpMcp;
let other: HttpMcp;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	http = await httpMcp();
	other = await httpMcp();
	t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	h = await testHarness(t, { plugins: [MCP] }, context);
	store = await thingsStore(t.host, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		try {
			await t?.close(context);
		} finally {
			await http?.close();
			await other?.close();
		}
	}
});

/** The session's agents, as a party. */
const agents = (): Party => ({ kind: "agent", session: sessionOf(h.workspace) });

/** Runs `code` as a script of the agents' next turn: its value parsed, or `{ error }` with its error's text. */
async function script(code: string): Promise<Record<string, unknown>> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	const { isError, text } = h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
	return isError ? { error: text } : JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}

/** Makes an MCP server named `name` at `url` in the session through the agents' `make`: its id. */
async function make(name: string, url: string): Promise<string> {
	const args = JSON.stringify({ name, transport: { kind: "http", url } });
	const made = await script(`return await tools.pi__mcp__server__make(${args});`);
	assert.equal(typeof made.server, "string", JSON.stringify(made));
	return made.server as string;
}

/** Reads `server` through the agents' `read` until it passes `done`: what `read` answered then. */
function readUntil(server: string, done: (read: Record<string, unknown>) => boolean) {
	return eventually(
		() => script(`return await tools.pi__mcp__server__config({ server: ${JSON.stringify(server)} });`),
		done,
	);
}

describe("making", () => {
	beforeEach(() =>
		store.setRole({ workspace: h.workspace, party: agents(), role: "editor", source: by, by }, context),
	);

	it("is refused to a session's own agents (Editor), with the fix", async () => {
		const args = JSON.stringify({ name: "Nope", transport: { kind: "http", url: http.url } });
		const refused = await script(`return await tools.pi__mcp__server__make(${args});`);
		assert.match(String(refused.error), /Admin/);
	});

	it("at Admin makes a server whose status, tools and namespace the agents read and use", async () => {
		await store.setRole({ workspace: h.workspace, party: agents(), role: "admin", source: by, by }, context);
		const server = await make("Made", http.url);
		const read = await readUntil(server, (value) => value.status === "connected");
		assert.deepEqual(read, {
			name: "Made",
			alias: "",
			status: "connected",
			problem: null,
			tools: ["echo"],
			transport: { kind: "http", url: http.url },
			sourced: false,
		});
		const echoed = await eventually(
			() => script(`return { result: await tools.mcp__Made__echo({ text: "made" }) };`),
			(value) => value.error === undefined,
		);
		assert.deepEqual(echoed, { result: { content: [{ type: "text", text: "made" }] } });
	});

	it("names a person's own client by its ID, and hands over, sets and reads no secret of it", async () => {
		await store.setRole({ workspace: h.workspace, party: agents(), role: "admin", source: by, by }, context);
		const transport = { kind: "http", url: http.url, oauth: { clientId: "app-1", callbackPort: 3118 } };
		const code = (args: object) => `return await tools.pi__mcp__server__make(${JSON.stringify(args)});`;
		const made = await script(code({ name: "Own", transport }));
		assert.equal(typeof made.server, "string", JSON.stringify(made));
		const read = await readUntil(made.server as string, (value) => value.status === "connected");
		assert.deepEqual(read.transport, transport);
		assert.ok(!JSON.stringify(read).toLowerCase().includes("secret"), "not even whether one is set");
		for (const args of [
			{ name: "Bad", transport, clientSecret: "x" },
			{ name: "Bad", transport: { ...transport, oauth: { clientId: "app-1", clientSecret: "x" } } },
		])
			assert.notEqual((await script(code(args))).error, undefined, "a make takes no secret");
		const tools = await script("return { api: String(await api('pi__mcp__server')) };");
		assert.doesNotMatch(String(tools.api), /clientSecret/, "no tool takes one");
	});
});

describe("reading", () => {
	beforeEach(() => store.setRole({ workspace: h.workspace, party: agents(), role: "admin", source: by, by }, context));

	it("waits for the first connect of a server the agents hold nowhere", async () => {
		const place = await t.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						Place,
						{ workspace: await (await ctx.get(Things, {})).pi({}, ctx), name: "Elsewhere", input: {}, by },
						ctx,
					)
				).workspace,
			context,
		);
		await store.setRole({ workspace: place, party: agents(), role: "admin", source: by, by }, context);
		const args = JSON.stringify({ workspace: place, name: "Far", transport: { kind: "http", url: http.url } });
		const { server } = await script(`return await tools.pi__mcp__server__make(${args});`);
		const read = await script(`return await tools.pi__mcp__server__config({ server: ${JSON.stringify(server)} });`);
		assert.equal(read.status, "connected");
	});
});

describe("configure", () => {
	beforeEach(() => store.setRole({ workspace: h.workspace, party: agents(), role: "admin", source: by, by }, context));

	it("sets the alias, which names the namespace, and moves the server to another address", async () => {
		const server = await make("Aliased", http.url);
		await readUntil(server, (value) => value.status === "connected");
		const args = JSON.stringify({ server, alias: "renamed", transport: { kind: "http", url: other.url } });
		assert.deepEqual(await script(`return await tools.pi__mcp__server__configure(${args});`), {});
		const read = await readUntil(server, (value) => value.status === "connected");
		assert.equal(read.alias, "renamed");
		assert.deepEqual(read.transport, { kind: "http", url: other.url });
		await eventually(
			() => script(`return { result: await tools.mcp__renamed__echo({ text: "there" }) };`),
			(value) => value.error === undefined,
		);
	});
});

describe("asking for a sign-in", () => {
	beforeEach(() => store.setRole({ workspace: h.workspace, party: agents(), role: "admin", source: by, by }, context));

	it("resolves on a person's acknowledgement even when the agents' next read still requires sign-in", async () => {
		const guarded = await httpMcp();
		try {
			guarded.requireBearer("secret");
			// An Editor of the session when it asks: the request's electorate is frozen at its raise.
			const editor = await person(t, { name: "Edda", role: "editor", in: [h.workspace] }, context);
			const server = await make("Guarded", guarded.url);
			await readUntil(server, (value) => value.status === "signIn");
			const why = "I need its issues for the report.";
			const asked = await script(
				`return await tools.pi__mcp__server__ask_sign_in(${JSON.stringify({ server, why })});`,
			);
			assert.equal(asked.status, "open");
			await t.host.root(
				async (ctx) => {
					const held = withTicks(
						await ctx.get(Request, { request: asked.request as RequestId }),
						"view",
						"respond",
					);
					assert.ok(held);
					assert.partialDeepStrictEqual(await held.read({}, ctx), {
						type: McpSignInRequest.name,
						workspace: h.workspace,
						why,
						input: { server, workspace: h.workspace },
					});
					assert.equal((await held.answer({ answer: {} }, ctx))?.kind, "resolved");
				},
				context,
				{ principal: editor },
			);
			const after = await script(
				`return await tools.pi__mcp__server__config({ server: ${JSON.stringify(server)} });`,
			);
			assert.equal(after.status, "signIn");
		} finally {
			await guarded.close();
		}
	});

	it("asks at a server coming down from Pi, naming the session as where it is held", async () => {
		const guarded = await httpMcp();
		try {
			guarded.requireBearer("secret");
			const editor = await person(t, { name: "Ines", role: "editor", in: [h.workspace] }, context);
			const server = await t.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				const input = { transport: { kind: "http" as const, url: guarded.url } };
				return (
					await makeThing(
						things,
						McpServerKind,
						{ workspace: await things.pi({}, ctx), name: "Above", input, by },
						ctx,
					)
				).thing;
			}, context);
			await readUntil(server, (value) => value.status === "signIn");
			const asked = await script(
				`return await tools.pi__mcp__server__ask_sign_in(${JSON.stringify({ server, why: "From above." })});`,
			);
			assert.equal(asked.status, "open", JSON.stringify(asked));
			await t.host.root(
				async (ctx) => {
					const held = withTicks(await ctx.get(Request, { request: asked.request as RequestId }), "view");
					assert.partialDeepStrictEqual(await held!.read({}, ctx), { input: { server, workspace: h.workspace } });
				},
				context,
				{ principal: editor },
			);
		} finally {
			await guarded.close();
		}
	});

	it("is refused for a server that doesn't ask for one", async () => {
		const server = await make("Open", http.url);
		await readUntil(server, (value) => value.status === "connected");
		const refused = await script(
			`return await tools.pi__mcp__server__ask_sign_in(${JSON.stringify({ server, why: "just in case" })});`,
		);
		assert.match(String(refused.error), /doesn't ask for a sign-in/);
	});
});
