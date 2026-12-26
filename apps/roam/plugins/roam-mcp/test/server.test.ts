// The endpoint as a real MCP client sees it. One server: each case has its own place and people.
import assert from "node:assert/strict";
import { cp, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as ctx,
	INVITE_PATH,
	type PiRoamPrincipal,
	type Reference,
	type Role,
	type Rung,
	SIGN_OUT_PATH,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	McpClient,
	ServerRuntime,
	STATELESS_PROTOCOL_VERSION,
	StreamableHttpTransport,
} from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	Place,
	person,
	refused,
	TEST_PLACES,
	type TestServer,
	type TestThings,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { type AppGrant, ConnectedApps } from "../contract.ts";

const ws = "pi__things__workspace__";
const doc = "pi__markdown_documents__document__";
const board = "pi__canvas__board__";
const widget = "pi__html_widgets__widget__";
const counter = "roam_test_counter__counter__";
let server: TestServer;
let store: TestThings;
let base: string;
let admin: string;
let controls: Reference<typeof ConnectedApps>;

async function settings(me: PiRoamPrincipal) {
	const page = await server.client(me, ctx);
	return page.get(ConnectedApps, {}, ctx);
}

function grant(workspace: WorkspaceId, role: Rung = "viewer", options: Partial<AppGrant> = {}): AppGrant {
	return { workspace, label: "Reader", role, readOnly: false, descendants: false, ...options };
}

function post(
	token: string,
	url = base,
	body: unknown = { id: 1, jsonrpc: "2.0", method: "ping" },
	headers: Record<string, string> = {},
) {
	return fetch(url, {
		method: "POST",
		headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...headers },
		body: typeof body === "string" ? body : JSON.stringify(body),
	});
}

function place(name: string, workspace = store.pi) {
	return store.makeWorkspace({ workspace, kind: Place.name, name, input: {}, by: BY }, ctx);
}

function documentAt(workspace: WorkspaceId, name: string, markdown: string) {
	return store.make({ workspace, name, kind: DocumentKind.name, input: { markdown }, by: BY }, ctx);
}

async function switchPlugin(plugin: string, on: boolean) {
	const plugins = (await server.host.registry(ServerRuntime, ctx)).value.plugins;
	const change = await plugins.change({ kind: "switch", request: { plugins: [plugin], on } }, ctx);
	assert.equal(change.kind, "delivered");
}

async function call(client: McpClient, name: string, args: Record<string, unknown> = {}) {
	const result = await client.callTool(name, args);
	assert.ok(result.structuredContent, `${name} must succeed`);
	return result.structuredContent as Record<string, unknown>;
}

async function connect(
	t: TestContext,
	token: string,
	workspace?: WorkspaceId,
	protocol: "auto" | typeof STATELESS_PROTOCOL_VERSION = "auto",
) {
	const client = new McpClient({ name: "reader", version: "1", protocol });
	t.after(() => client.close());
	const url = workspace ? `${base}/${workspace}` : base;
	const result = await client.connect(
		new StreamableHttpTransport({ url, headers: { Authorization: `Bearer ${token}` } }),
	);
	assert.equal(result.serverInfo.name, "pi-roam");
	return client;
}

async function names(client: McpClient) {
	return (await client.listTools()).map((tool) => tool.name);
}

async function roleAt(workspace: WorkspaceId, role: Rung) {
	const me = await person(server, { name: "Reader", in: [workspace], role }, ctx);
	const party = { kind: "person", person: me.person } as const;
	const page = await server.client(me, ctx);
	const mine = await page.get(ConnectedApps, {}, ctx);
	const { token } = await mine.connect(grant(workspace, role), ctx);
	return {
		page,
		token,
		grant: (role: Role) => store.setRole({ workspace, party, role, source: { kind: "manual" }, by: BY }, ctx),
		party,
	};
}

before(async () => {
	admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-mcp-admin-")));
	server = await testServer({ admin: { folder: admin }, plugins: [TEST_PLACES], bases: "installed" }, ctx);
	base = `http://127.0.0.1:${server.port}/x/pi.roam-mcp/mcp`;
	store = await thingsStore(server.host, ctx);
	assert.equal((await fetch(base, { method: "POST" })).status, 404);
	await switchPlugin("pi.roam-mcp", true);
	await cp(new URL("../../../test/plugins/roam-counter/", import.meta.url), join(server.userRoot, "counter"), {
		recursive: true,
	});
	await server.apply(ctx);
	controls = await settings(await owner(server, ctx));
	assert.equal(controls.allowGuests.value, false);
	await controls.setAllowGuests({ allow: true }, ctx);
});
after(async () => {
	try {
		await server?.close(ctx);
		assert.deepEqual(server.errors, []);
	} finally {
		await rm(admin, { recursive: true, force: true });
	}
});

describe("Roam MCP", () => {
	it("keeps app and sign-in credentials separate and enforces guest policy", async (t) => {
		await controls.setAllowGuests({ allow: false }, ctx);
		t.after(() => controls.setAllowGuests({ allow: true }, ctx));
		const workspace = await place("Team");
		const me = await owner(server, ctx);
		const invite = await store.createInvite(
			{ workspace, role: "viewer", by: { kind: "person", person: me.person } },
			ctx,
		);
		const signup = await fetch(new URL(INVITE_PATH, base), {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ name: "MCP reader", token: invite.link }),
		});
		assert.equal(signup.status, 200);
		const { token: signIn } = (await signup.json()) as { token: string };
		assert.equal((await post(signIn)).status, 401);
		const invited = (await store.persons(ctx)).find((row) => row.name === "MCP reader")!;
		const mine = await settings({ kind: "person", person: invited.person, name: invited.name });
		await refused(mine.setAllowGuests({ allow: true }, ctx));
		await refused(mine.connect(grant(workspace), ctx));
		await controls.setAllowGuests({ allow: true }, ctx);
		await until(mine.allowGuests, Boolean, ctx);
		await refused(mine.connect(grant(workspace, "editor"), ctx));
		await refused(mine.connect(grant(store.pi), ctx));
		const { token } = await mine.connect(grant(workspace), ctx);
		assert.equal((await post(token, new URL(SIGN_OUT_PATH, base).href)).status, 401);
		const headers = { authorization: `Bearer ${signIn}` };
		const ended = await fetch(new URL(SIGN_OUT_PATH, base), { method: "POST", headers });
		assert.equal(ended.ok, true);
		assert.equal((await post(token)).status, 200);
		await controls.setAllowGuests({ allow: false }, ctx);
		assert.equal((await post(token)).status, 403);
		const {
			rows: [app],
		} = await until(mine.apps, (state) => state.rows.length === 1, ctx);
		assert.equal(await controls.revoke({ app: app.app }, ctx), false);
		assert.equal(await mine.revoke({ app: app.app }, ctx), true);
		await controls.setAllowGuests({ allow: true }, ctx);
		assert.equal((await post(token)).status, 401);
	});

	it("limits even the owner's apps to the chosen scope, including after a move", async (t) => {
		const workspace = await place("Chosen");
		const child = await place("Child", workspace);
		const elsewhere = await place("Elsewhere");
		const note = await documentAt(child, "Notes", "Local");
		const exact = await controls.connect(grant(workspace, "admin"), ctx);
		assert.equal((await post(exact.token, `${base}/${child}`)).status, 403);
		const root = await connect(t, exact.token);
		const selected = { workspace, name: "Chosen" };
		assert.deepEqual(await call(root, `${ws}workspaces`), {
			workspaces: [{ ...selected, kind: Place.name, role: "admin", path: [selected] }],
		});
		const tree = await controls.connect(grant(workspace, "viewer", { descendants: true }), ctx);
		const under = await connect(t, tree.token, child);
		const read = () => call(under, `${doc}read`, { thing: note });
		assert.deepEqual(await read(), { value: { markdown: "Local" } });
		await assert.rejects(
			under.callTool(`${doc}write`, { thing: note, args: { markdown: "Denied" } }),
			/unavailable tool/,
		);
		await store.moveWorkspace({ workspace: child, parent: workspace, to: elsewhere }, ctx);
		await assert.rejects(read(), /Workspace unavailable/);
		await assert.rejects(under.listTools(), /Workspace unavailable/);
	});

	it(
		"withholds a pending read if the path, role ceiling or app changes during the call",
		{ timeout: 15000 },
		async (t) => {
			const workspace = await place("Delegation root");
			const child = await place("Still shared", workspace);
			const elsewhere = await place("Other root");
			const me = await person(server, { name: "Editor", in: [workspace, child, elsewhere], role: "editor" }, ctx);
			const mine = await settings(me);
			const { token } = await mine.connect(grant(workspace, "editor", { descendants: true }), ctx);
			const reader = await connect(t, token, child);
			const writer = await connect(t, (await controls.connect(grant(child, "admin"), ctx)).token);
			const { thing } = await call(writer, `${counter}make`, { name: "Count", input: {} });
			const waitFor = (minimum: number) => reader.callTool(`${counter}wait_for`, { thing, args: { minimum } });
			assert.deepEqual((await waitFor(0)).structuredContent, { value: 0 });
			// A second app releases the read only after the change. The person keeps Editor at the child throughout.
			async function interrupt(minimum: number, change: () => Promise<unknown>) {
				const pending = waitFor(minimum);
				await until(
					mine.activity,
					({ rows }) => rows[0]?.outcome === "started",
					within("pending read started", ctx),
				);
				await change();
				await call(writer, `${counter}increment`, { thing });
				const result = await pending;
				assert.equal(result.isError, true, `pending read ${minimum} must not return data after access changes`);
				assert.equal(result.structuredContent, undefined);
			}
			const party = { kind: "person", person: me.person } as const;
			await interrupt(1, () => store.setRole({ workspace, party, role: "viewer", source: BY, by: BY }, ctx));
			await assert.rejects(reader.callTool(`${counter}increment`, { thing }), /unavailable tool/);
			await interrupt(2, () => store.moveWorkspace({ workspace: child, parent: workspace, to: elsewhere }, ctx));
			await store.moveWorkspace({ workspace: child, parent: elsewhere, to: workspace }, ctx);
			const {
				rows: [app],
			} = await until(mine.apps, ({ rows }) => rows.length === 1, ctx);
			await interrupt(3, () => mine.revoke({ app: app.app }, ctx));
		},
	);

	it("blocks Viewer-writable widget state in read-only apps and excludes agent-only source reads", async (t) => {
		const workspace = await place("Widgets");
		const writer = await connect(t, (await roleAt(workspace, "editor")).token);
		const { thing } = await call(writer, `${widget}make`, { name: "Cart", input: { html: "<p>Cart</p>" } });
		const locked = await controls.connect(grant(workspace, "admin", { readOnly: true }), ctx);
		const reader = await connect(t, locked.token);
		const readable = await reader.listTools();
		assert.ok(readable.some((tool) => tool.name === `${widget}state`));
		assert.ok(
			readable.every((tool) => tool.annotations?.readOnlyHint === true),
			"no writes in a read-only catalog",
		);
		const change = (client: McpClient) =>
			client.callTool(`${widget}change_state`, { thing, args: { ops: [["s", ["items"], 3]] } });
		await assert.rejects(change(reader), /unavailable tool/);
		assert.deepEqual(await call(reader, `${widget}state`, { thing }), { value: { revision: 0, value: {} } });

		const viewer = await connect(t, (await roleAt(workspace, "viewer")).token);
		const tools = await viewer.listTools();
		assert.ok(!tools.some((tool) => tool.name === `${widget}read` || tool.name === `${widget}write`));
		assert.equal(tools.find((tool) => tool.name === `${widget}change_state`)?.annotations?.readOnlyHint, false);
		await change(viewer);
		assert.deepEqual(await call(writer, `${widget}state`, { thing }), {
			value: { revision: 1, value: { items: 3 } },
		});
	});

	it("keeps apps and activity personal and revokes just the selected client", async (t) => {
		const workspace = await place("Activity");
		const me = await person(server, { name: "Author", in: [workspace], role: "editor" }, ctx);
		const mine = await settings(me);
		await refused(mine.connect(grant(workspace, "editor", { label: "  " }), ctx), "invalid");
		const a = await mine.connect(grant(workspace, "editor", { label: "Editor" }), ctx);
		const b = await mine.connect(grant(workspace, "viewer", { label: "Reviewer", readOnly: true }), ctx);
		const first = await connect(t, a.token);
		const second = await connect(t, b.token);
		const command = `${doc}make`;
		const { thing } = await call(first, command, {
			name: "Sensitive title",
			input: { markdown: "Sensitive content" },
		});
		const read = () => call(second, `${doc}read`, { thing });
		assert.deepEqual(await read(), { value: { markdown: "Sensitive content" } });
		// Invalid input is rejected before dispatch. A valid edit that conflicts is a failed operation.
		await assert.rejects(first.callTool(`${doc}write`, { thing, args: { markdown: 42 } }), /Invalid params/);
		await assert.rejects(second.callTool(`${doc}write`, { thing, args: { markdown: "Denied" } }), /unavailable tool/);
		const failed = await first.callTool(`${doc}edit`, {
			thing,
			args: { edits: [{ old: "Sensitive conflict", new: "!" }] },
		});
		assert.equal(failed.isError, true);
		const apps = await until(mine.apps, ({ rows }) => rows.length === 2, ctx);
		const editor = apps.rows.find((row) => row.label === "Editor")!;
		const reviewer = apps.rows.find((row) => row.label === "Reviewer")!;
		assert.ok(editor.lastUsedAt > 0);
		// Check all public fields. A rejected write must not add an entry; no arguments, results or secrets.
		const actions = await until(mine.activity, () => true, ctx);
		const expected = (app: typeof editor, tool: string, outcome = "completed") => ({
			app: app.app,
			label: app.label,
			workspace,
			tool,
			outcome,
		});
		assert.deepEqual(
			actions.rows.map(({ action, at, ...details }) => details),
			[expected(editor, `${doc}edit`, "failed"), expected(reviewer, `${doc}read`), expected(editor, command)],
			"record only dispatched calls, attributed to the right app without their content",
		);
		assert.ok(!(await until(controls.activity, () => true, ctx)).rows.some((row) => row.app === editor.app));
		assert.ok(!(await until(controls.apps, () => true, ctx)).rows.some((row) => row.app === editor.app));
		assert.equal(await mine.revoke({ app: editor.app }, ctx), true);
		assert.equal((await post(a.token)).status, 401);
		assert.deepEqual(await read(), { value: { markdown: "Sensitive content" } });
		assert.equal((await until(mine.apps, () => true, ctx)).rows.length, 1);
		assert.equal((await until(mine.activity, () => true, ctx)).rows.length, 4);
	});

	it("uses live grants and marks only reads as side-effect-free", async (t) => {
		const workspace = await place("Studio");
		const thing = await store.make({ workspace, kind: BoardKind.name, name: "Board", input: {}, by: BY }, ctx);
		await documentAt(workspace, "Plan", "Draft");
		const { token, grant } = await roleAt(workspace, "admin");
		await grant("viewer");
		const client = await connect(t, token, workspace);
		const tools = await client.listTools();
		const items = tools.find((tool) => tool.name === `${board}items`);
		assert.ok(items?.outputSchema);
		assert.deepEqual(await call(client, `${board}items`, { thing }), { value: { rows: [], moreAfter: false } });
		assert.ok(!tools.some((tool) => tool.name === `${board}draw`));
		await grant("participant");
		const participant = await names(client);
		assert.ok(participant.includes(`${board}draw`));
		assert.ok(!participant.includes(`${ws}rename_thing`));
		await grant("editor");
		const editor = await names(client);
		assert.ok(editor.includes(`${ws}rename_thing`));
		assert.ok(!editor.includes(`${board}clear`));
		await grant("admin");
		const hints = new Map((await client.listTools()).map((tool) => [tool.name, tool.annotations?.readOnlyHint]));
		for (const name of [`${ws}things`, `${doc}name`, `${doc}read`, `${board}items`, `${board}read`])
			assert.equal(hints.get(name), true, name);
		for (const name of [
			`${ws}remove_thing`,
			`${doc}make`,
			`${doc}write`,
			`${doc}edit`,
			`${board}draw`,
			`${board}clear`,
		])
			assert.equal(hints.get(name), false, name);
		assert.deepEqual(await call(client, `${board}clear`, { thing }), { value: null });
		await grant("viewer");
		await assert.rejects(client.callTool(`${board}clear`, { thing }), /unavailable tool/);
		assert.ok(!(await names(client)).includes(`${board}clear`));
		await grant("none");
		await assert.rejects(client.callTool(`${board}items`, { thing }), /Workspace unavailable/);
		await assert.rejects(client.listTools(), /Workspace unavailable/);
		await grant("viewer");
		assert.ok((await names(client)).includes(`${board}items`));
	});

	it("does not borrow a write grant from another document and reads the latest committed text", async (t) => {
		const workspace = await place("Notes");
		const a = await documentAt(workspace, "Shared", "draft");
		const b = await documentAt(workspace, "Read only", "draft");
		const { token, party } = await roleAt(workspace, "participant");
		await store.setRole({ workspace, thing: b, role: "viewer", party, by: BY, source: BY }, ctx);
		const client = await connect(t, token, workspace, STATELESS_PROTOCOL_VERSION);
		// The same WebSocket reference as a page uses, held while the MCP client writes.
		const page = await server.client(await owner(server, ctx), ctx);
		const open = await page.get(DocumentKind.contract, { workspace, thing: a }, ctx);
		t.after(() => open.release());
		await open.writeText!({ markdown: "updated on the page" }, ctx);
		const write = (thing: string) => client.callTool(`${doc}write`, { thing, args: { markdown: "final" } });
		const read = (thing: string) => call(client, `${doc}read`, { thing, args: {} });
		assert.ok((await names(client)).includes(`${doc}write`));
		const updated = { value: { markdown: "updated on the page" } };
		assert.deepEqual(await read(a), updated);
		await assert.rejects(client.callTool(`${doc}write`, { thing: a }), /Invalid params/);
		await assert.rejects(write(b), /unavailable tool/);
		assert.deepEqual(await read(b), { value: { markdown: "draft" } });
		assert.deepEqual((await write(a)).structuredContent, { value: null });
		assert.deepEqual(await open.readText!({}, ctx), { markdown: "final" });
		assert.deepEqual(await read(a), { value: { markdown: "final" } });
	});

	it("exposes only typed makers and never workspace mutations", async (t) => {
		const workspace = await place("Projects");
		const { token } = await controls.connect(grant(workspace, "admin", { descendants: true }), ctx);
		const client = await connect(t, token);
		const input = { name: "Plan", input: { markdown: "First" } };
		const workspaceTools = async () =>
			(await names(client))
				.filter((tool) => tool.startsWith(ws))
				.map((tool) => tool.slice(ws.length))
				.sort();
		assert.deepEqual(await workspaceTools(), ["things", "workspaces"]);
		await assert.rejects(
			client.callTool(`${ws}make_thing`, { kind: DocumentKind.name, ...input }),
			/unavailable tool/,
		);
		await assert.rejects(client.callTool(`${ws}set_name`, { name: "No" }), /unavailable tool/);
		await assert.rejects(client.callTool("pi__mcp__server__make", input), /unavailable tool/);
		const { thing } = await call(client, `${doc}make`, input);
		await call(client, `${ws}rename_thing`, { thing, name: "New plan" });
		assert.deepEqual(await call(client, `${doc}name`, { thing }), { value: "New plan" });
		assert.deepEqual(await workspaceTools(), ["remove_thing", "rename_thing", "things", "workspaces"]);
		await call(client, `${ws}remove_thing`, { thing });
		await assert.rejects(client.callTool(`${doc}name`, { thing }), /unavailable tool/);
	});

	// Both withdrawal paths must hide new tools and reject previously discovered calls.
	const counterKind = "roam-test-counter.counter";
	const availability = {
		plugin: (on: boolean) => switchPlugin("roam-test-counter", on),
		"device policy": (on: boolean) => {
			const kinds = on ? {} : { [counterKind]: { make: "none" } };
			return writeFile(join(admin, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
		},
	};
	for (const [source, enable] of Object.entries(availability)) {
		it(`withdraws the counter and its maker via ${source}, then restores its current state`, async (t) => {
			const workspace = await place(source);
			const { token, page } = await roleAt(workspace, "editor");
			const here = await page.get(Workspace, { workspace }, ctx);
			t.after(() => here.release());
			// Wait for Roam's own offer to change. Polling MCP would hide transient failures and repeat requests.
			async function setAvailable(on: boolean) {
				await enable(on);
				await until(
					here.makes!,
					(kinds) => kinds.some((kind) => kind === counterKind) === on,
					within(`${source}: counter available = ${on}`, ctx),
				);
			}
			const client = await connect(t, token);
			const make = () => call(client, `${counter}make`, { name: "Days", input: {} });
			const { thing } = await make();
			const read = () => call(client, `${counter}count`, { thing });
			assert.deepEqual(await read(), { value: 0 });
			await call(client, `${counter}increment`, { thing });
			assert.deepEqual(await read(), { value: 1 });
			try {
				await setAvailable(false);
				assert.ok(!(await names(client)).some((tool) => tool.startsWith(counter)));
				await assert.rejects(read(), /unavailable tool/);
				await assert.rejects(make(), /unavailable tool/);
			} finally {
				await setAvailable(true);
			}
			assert.ok((await names(client)).includes(`${counter}count`));
			assert.deepEqual(await read(), { value: 1 });
		});
	}

	it("requires an authenticated JSON POST with a trusted origin and supported protocol", async () => {
		assert.equal((await fetch(base, { method: "POST" })).status, 401);
		assert.equal((await post("pr_mcp_bad")).status, 401);
		const { token } = await controls.connect(grant(store.pi), ctx);
		assert.equal((await post(token, base, undefined, { origin: "https://other.example" })).status, 403);
		const auth = { authorization: `Bearer ${token}` };
		const get = await fetch(base, { headers: auth });
		assert.equal(get.status, 405);
		assert.equal(get.headers.get("allow"), "POST");
		assert.equal((await post(token, `${base}?workspace=other`)).status, 400);
		assert.equal((await fetch(base, { method: "POST", headers: auth })).status, 415);
		for (const version of ["unsupported", STATELESS_PROTOCOL_VERSION]) {
			const response = await post(token, base, undefined, { "mcp-protocol-version": version });
			assert.equal(response.status, 400);
		}
	});

	it("does not dispatch malformed, unsupported or notification-only requests", async (t) => {
		const { token } = await roleAt(await place("Malformed requests"), "editor");
		const send = async (method: string, params: unknown, extra?: Record<string, string>) => {
			const response = await post(token, base, { jsonrpc: "2.0", id: 1, method, params }, extra);
			const reply = (await response.json()) as { error?: { code: number } };
			return reply.error?.code;
		};
		assert.equal(
			await send("initialize", { protocolVersion: "2025-11-25", clientInfo: {}, capabilities: {} }),
			-32602,
		);
		const name = `${doc}make`;
		const params = { name, arguments: { name: "Must not be created", input: {} } };
		const revision = "io.modelcontextprotocol/protocolVersion";
		assert.equal(await send("tools/call", { ...params, _meta: { [revision]: "unknown" } }), -32022);
		const headers = {
			"mcp-protocol-version": STATELESS_PROTOCOL_VERSION,
			"mcp-method": "tools/call",
			"mcp-name": name,
		};
		const client = "io.modelcontextprotocol/clientInfo";
		const capabilities = "io.modelcontextprotocol/clientCapabilities";
		const meta = { [revision]: STATELESS_PROTOCOL_VERSION };
		for (const _meta of [
			{ ...meta, [client]: { name: "reader", version: "1" } },
			{ ...meta, [capabilities]: {}, [client]: { name: "reader" } },
		]) {
			assert.equal(await send("tools/call", { ...params, _meta }, headers), -32602);
		}
		const notification = await post(token, base, { jsonrpc: "2.0", method: "tools/call", params });
		assert.equal(notification.status, 202);
		assert.equal(await notification.text(), "");
		assert.deepEqual(await call(await connect(t, token), `${ws}things`), { things: [] });
		assert.equal((await post(token, base, "{")).status, 400);
		assert.equal(await send("unlisted", {}), -32601);
	});

	it("keeps data across restart and withdraws the endpoint when switched off", async (t) => {
		const workspace = await place("Persistent");
		const thing = await documentAt(workspace, "Plan", "Saved");
		const { token } = await roleAt(workspace, "viewer");
		assert.deepEqual(server.errors, []);
		server = await server.restart(ctx);
		base = `http://127.0.0.1:${server.port}/x/pi.roam-mcp/mcp`;
		const client = await connect(t, token, workspace);
		assert.deepEqual(await call(client, `${doc}read`, { thing }), { value: { markdown: "Saved" } });
		assert.ok(!(await names(client)).includes(`${doc}write`));
		await switchPlugin("pi.roam-mcp", false);
		try {
			assert.equal((await post(token)).status, 404);
		} finally {
			await switchPlugin("pi.roam-mcp", true);
		}
		assert.ok((await names(client)).includes(`${doc}read`));
	});
});
