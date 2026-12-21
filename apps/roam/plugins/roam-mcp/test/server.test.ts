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
	TEST_PLACES,
	type TestServer,
	type TestThings,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { AppAccess, holdScope } from "../apps.ts";
import { type AppGrant, ConnectedApps } from "../contract.ts";

const ws = "pi__things__workspace__";
const doc = "pi__markdown_documents__document__";
const board = "pi__canvas__board__";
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
function post(token: string, url = base) {
	return fetch(url, {
		method: "POST",
		headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
		body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "ping" }),
	});
}

function place(name: string) {
	return store.makeWorkspace({ workspace: store.pi, kind: Place.name, name, input: {}, by: BY }, ctx);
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
async function roleAt(workspace: WorkspaceId, role: Rung, descendants = false) {
	const me = await person(server, { name: "Reader", in: [workspace], role }, ctx);
	const party = { kind: "person", person: me.person } as const;
	return {
		token: (await (await settings(me)).connect(grant(workspace, role, { descendants }), ctx)).token,
		grant: (role: Role) => store.setRole({ workspace, party, role, source: { kind: "manual" }, by: BY }, ctx),
		party,
	};
}

before(async () => {
	admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-mcp-admin-")));
	server = await testServer(
		{
			admin: { folder: admin },
			plugins: [TEST_PLACES],
			bases: "installed",
		},
		ctx,
	);
	base = `http://127.0.0.1:${server.port}/x/pi.roam-mcp/mcp`;
	store = await thingsStore(server.host, ctx);
	const plugins = (await server.host.registry(ServerRuntime, ctx)).value.plugins;
	const off = await fetch(base, { method: "POST" });
	assert.equal(off.status, 404);
	const result = await plugins.change({ kind: "switch", request: { plugins: ["pi.roam-mcp"], on: true } }, ctx);
	assert.equal(result.kind, "delivered");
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
	it("refuses anonymous requests, Roam sign-ins and foreign origins", async () => {
		for (const token of ["", "Bearer bad", `Bearer ${server.token(await owner(server, ctx))}`]) {
			const rejected = await fetch(base, { method: "POST", headers: { authorization: token } });
			assert.equal(rejected.status, 401);
		}
		const { token } = await controls.connect(grant(store.pi), ctx);
		const rejected = await fetch(base, {
			method: "POST",
			headers: { authorization: `Bearer ${token}`, origin: "https://other.example" },
		});
		assert.equal(rejected.status, 403);
	});
	it("an app is not a device sign-in, and an invited viewer can only connect with owner approval", async (t) => {
		await controls.setAllowGuests({ allow: false }, ctx);
		t.after(() => controls.setAllowGuests({ allow: true }, ctx));
		const workspace = await place("Team");
		await place("Other");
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
		assert.equal(controls.owner.value, true);
		assert.equal(mine.owner.value, false);
		assert.equal(mine.allowGuests.value, false);
		await assert.rejects(mine.setAllowGuests({ allow: true }, ctx));
		await assert.rejects(mine.connect(grant(workspace), ctx));
		await controls.setAllowGuests({ allow: true }, ctx);
		await until(mine.allowGuests, Boolean, ctx);
		await assert.rejects(mine.connect(grant(workspace, "editor"), ctx));
		await assert.rejects(mine.connect(grant(store.pi), ctx));
		const { token } = await mine.connect(grant(workspace), ctx);
		const client = await connect(t, token);
		const places = await client.callTool(`${ws}workspaces`);
		const rows = (places.structuredContent as { workspaces: { workspace: string }[] }).workspaces;
		assert.deepEqual(
			rows.map((row) => row.workspace),
			[workspace],
		);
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
		const child = await store.makeWorkspace({ workspace, kind: Place.name, name: "Child", input: {}, by: BY }, ctx);
		const elsewhere = await place("Elsewhere");
		const note = await store.make(
			{ workspace: child, kind: DocumentKind.name, name: "Notes", input: { markdown: "Local" }, by: BY },
			ctx,
		);
		const exact = await controls.connect(grant(workspace, "admin"), ctx);
		assert.equal((await post(exact.token, `${base}/${child}`)).status, 403);
		const root = await connect(t, exact.token);
		const listed = await root.callTool(`${ws}workspaces`);
		assert.ok(!JSON.stringify(listed).includes(child));
		assert.ok(!JSON.stringify(listed).includes(store.pi));
		assert.ok(!(await names(root)).includes(`${ws}make_workspace`));
		const tree = await controls.connect(grant(workspace, "viewer", { descendants: true }), ctx);
		const under = await connect(t, tree.token, child);
		const read = () => under.callTool(`${doc}read`, { thing: note });
		assert.deepEqual((await read()).structuredContent, { value: { markdown: "Local" } });
		await assert.rejects(
			under.callTool(`${doc}write`, { thing: note, args: { markdown: "Denied" } }),
			/unavailable tool/,
		);
		await store.moveWorkspace({ workspace: child, parent: workspace, to: elsewhere }, ctx);
		await assert.rejects(read(), /Workspace unavailable/);
		await assert.rejects(under.listTools(), /Workspace unavailable/);
	});
	it("invalidates held rights during a pending call, even if the person stays an Editor at the target", async () => {
		const workspace = await place("Delegation root");
		const child = await store.makeWorkspace(
			{ workspace, kind: Place.name, name: "Still shared", input: {}, by: BY },
			ctx,
		);
		const elsewhere = await place("Other root");
		const principal = await person(
			server,
			{ name: "Editor", in: [workspace, child, elsewhere], role: "editor" },
			ctx,
		);
		const mine = await settings(principal);
		const scope = grant(workspace, "editor", { descendants: true });
		await mine.connect(scope, ctx);
		const {
			rows: [{ app }],
		} = await until(mine.apps, () => true, ctx);
		const { person: who } = principal;
		await server.host.root(
			async (root) => {
				const active = await root.get(AppAccess, { person: who, app });
				assert.equal(active.allowed.value, true);
				const held = await holdScope(scope, child, root);
				held.check();
				await store.setRole(
					{ workspace, party: { kind: "person", person: who }, role: "viewer", source: BY, by: BY },
					ctx,
				);
				assert.throws(held.check);
				const reduced = await holdScope(scope, child, root);
				assert.equal(reduced.grant.role, "viewer");
				await store.moveWorkspace({ workspace: child, parent: workspace, to: elsewhere }, ctx);
				assert.throws(reduced.check);
				await mine.revoke({ app }, ctx);
				assert.equal(active.allowed.value, false);
			},
			ctx,
			{ principal },
		);
	});
	it("enforces a separate read-only switch on Viewer-writable widget state", async (t) => {
		const workspace = await place("Cart");
		const { token } = await controls.connect(grant(workspace, "admin"), ctx);
		const writer = await connect(t, token);
		const widget = "pi__html_widgets__widget__";
		const made = await writer.callTool(`${widget}make`, { name: "Form", input: { html: "<p>Form</p>" } });
		const { thing } = made.structuredContent as { thing: string };
		const locked = await controls.connect(grant(workspace, "admin", { readOnly: true }), ctx);
		const reader = await connect(t, locked.token);
		assert.ok((await reader.listTools()).every((tool) => tool.annotations?.readOnlyHint));
		await assert.rejects(
			reader.callTool(`${widget}change_state`, { thing, args: { ops: [["s", ["price"], 0]] } }),
			/unavailable tool/,
		);
		assert.equal(
			((await reader.callTool(`${widget}state`, { thing })).structuredContent as { value: { revision: number } })
				.value.revision,
			0,
		);
		await assert.rejects(
			writer.callTool(`${ws}make_thing`, { kind: "pi.mcp.server", name: "Not exposed", input: {} }),
		);
	});
	it("keeps apps and activity personal and revokes just the selected client", async (t) => {
		const workspace = await place("Activity");
		const me = await person(server, { name: "Author", in: [workspace], role: "editor" }, ctx);
		const mine = await settings(me);
		await assert.rejects(mine.connect(grant(workspace, "editor", { label: "  " }), ctx));
		const a = await mine.connect(grant(workspace, "editor", { label: "Editor" }), ctx);
		const b = await mine.connect(grant(workspace, "viewer", { label: "Reviewer", readOnly: true }), ctx);
		const first = await connect(t, a.token);
		const second = await connect(t, b.token);
		const command = `${doc}make`;
		const made = await first.callTool(command, { name: "Sensitive title", input: { markdown: "Sensitive content" } });
		const { thing } = made.structuredContent as { thing: string };
		const read = () => second.callTool(`${doc}read`, { thing });
		assert.deepEqual((await read()).structuredContent, { value: { markdown: "Sensitive content" } });
		const failed = await first.callTool(`${doc}edit`, {
			thing,
			args: { edits: [{ old: "Sensitive conflict", new: "!" }] },
		});
		assert.equal(failed.isError, true);
		const apps = await until(mine.apps, () => true, ctx);
		assert.equal(apps.rows.length, 2);
		const editor = apps.rows.find((row) => row.label === "Editor")!;
		assert.ok(editor.lastUsedAt > 0);
		const actions = await until(mine.activity, () => true, ctx);
		assert.deepEqual(
			actions.rows.map(({ tool, label, outcome }) => [tool, label, outcome]),
			[
				[`${doc}edit`, "Editor", "failed"],
				[`${doc}read`, "Reviewer", "completed"],
				[command, "Editor", "completed"],
			],
		);
		const visible = JSON.stringify([apps, actions]);
		for (const secret of ["hash", a.token, b.token, "Sensitive"]) assert.ok(!visible.includes(secret));
		assert.ok(!(await until(controls.activity, () => true, ctx)).rows.some((row) => row.app === editor.app));
		assert.ok(!(await until(controls.apps, () => true, ctx)).rows.some((row) => row.app === editor.app));
		assert.equal(await mine.revoke({ app: editor.app }, ctx), true);
		assert.equal((await post(a.token)).status, 401);
		assert.equal((await post(b.token)).status, 200);
		assert.deepEqual((await read()).structuredContent, { value: { markdown: "Sensitive content" } });
		assert.equal((await until(mine.apps, () => true, ctx)).rows.length, 1);
		assert.equal((await until(mine.activity, () => true, ctx)).rows.length, 4);
	});
	it("distinguishes side-effect-free methods from writes for noninteractive clients", async (t) => {
		const workspace = await place("Tool hints");
		await store.make({ workspace, kind: DocumentKind.name, name: "Plan", input: { markdown: "Draft" }, by: BY }, ctx);
		await store.make({ workspace, kind: BoardKind.name, name: "Sketch", input: {}, by: BY }, ctx);
		const client = await connect(t, (await roleAt(workspace, "admin")).token, workspace);
		const tools = await client.listTools();
		const hints = new Map(tools.map((tool) => [tool.name, tool.annotations?.readOnlyHint]));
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
	});
	it("uses the current grants on every list and call, even on an already connected client", async (t) => {
		const workspace = await place("Studio");
		const thing = await store.make({ workspace, kind: BoardKind.name, name: "Board", input: {}, by: BY }, ctx);
		const { token, grant } = await roleAt(workspace, "admin");
		await grant("viewer");
		const client = await connect(t, token, workspace);
		const tools = await client.listTools();
		const items = tools.find((tool) => tool.name === `${board}items`);
		assert.ok(items?.outputSchema);
		assert.deepEqual((await client.callTool(`${board}items`, { thing })).structuredContent, {
			value: { rows: [], moreAfter: false },
		});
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
		assert.ok((await names(client)).includes(`${board}clear`));
		assert.deepEqual((await client.callTool(`${board}clear`, { thing })).structuredContent, { value: null });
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
		const make = (name: string) =>
			store.make({ workspace, name, kind: DocumentKind.name, input: { markdown: "draft" }, by: BY }, ctx);
		const a = await make("Shared");
		const b = await make("Read only");
		const { token, party } = await roleAt(workspace, "participant");
		await store.setRole({ workspace, thing: b, role: "viewer", party, by: BY, source: BY }, ctx);
		const client = await connect(t, token, workspace, STATELESS_PROTOCOL_VERSION);
		// The same WebSocket reference as a page uses, held while the MCP client writes.
		const page = await server.client(await owner(server, ctx), ctx);
		const open = await page.get(DocumentKind.contract, { workspace, thing: a }, ctx);
		t.after(() => open.release());
		await open.writeText!({ markdown: "updated on the page" }, ctx);
		const write = (thing: string) => client.callTool(`${doc}write`, { thing, args: { markdown: "final" } });
		const read = async (thing: string) =>
			(await client.callTool(`${doc}read`, { thing, args: {} })).structuredContent;
		assert.ok((await names(client)).includes(`${doc}write`));
		const updated = { value: { markdown: "updated on the page" } };
		assert.deepEqual(await read(a), updated);
		assert.deepEqual((await client.callTool(`${doc}read`, { thing: a })).structuredContent, updated);
		await assert.rejects(client.callTool(`${doc}write`, { thing: a }), /Invalid params/);
		assert.equal((await write(b)).isError, true);
		assert.deepEqual(await read(b), { value: { markdown: "draft" } });
		assert.deepEqual((await write(a)).structuredContent, { value: null });
		assert.deepEqual(await open.readText!({}, ctx), { markdown: "final" });
		assert.deepEqual(await read(a), { value: { markdown: "final" } });
		await assert.rejects(client.callTool(`${doc}write`, { thing: a, args: { markdown: 42 } }), /Invalid params/);
		assert.equal(
			(await client.callTool(`${doc}edit`, { thing: a, args: { edits: [{ old: "draft", new: "wrong" }] } })).isError,
			true,
		);
		assert.deepEqual(await read(a), { value: { markdown: "final" } });
	});

	it("supports opted-in CRUD but not cascading workspace operations", async (t) => {
		const workspace = await place("Projects");
		const { token } = await roleAt(workspace, "editor", true);
		const client = await connect(t, token, workspace);
		const create = await client.callTool(`${ws}make_workspace`, { kind: Place.name, name: "Proposal", input: {} });
		const child = (create.structuredContent as { workspace: WorkspaceId }).workspace;
		assert.ok(child);
		const inside = await connect(t, token, child);
		const call = async (name: string, args: Record<string, unknown>) => {
			const answer = await inside.callTool(name, args);
			assert.ok(answer.structuredContent, `${name} must succeed`);
			return answer.structuredContent as Record<string, unknown>;
		};
		await call(`${ws}set_name`, { name: "May" });
		assert.equal((await store.workspace(child, ctx))?.name, "May");
		await assert.rejects(inside.callTool(`${ws}set_private`, { private: true }), /unavailable tool/);
		const { thing: generic } = await call(`${ws}make_thing`, {
			kind: DocumentKind.name,
			name: "Generic",
			input: { markdown: "First" },
		});
		assert.deepEqual(await call(`${doc}read`, { thing: generic, args: {} }), { value: { markdown: "First" } });
		await call(`${ws}remove_thing`, { thing: generic });
		const { thing } = await call(`${doc}make`, { name: "Plan", input: { markdown: "Start" } });
		await call(`${ws}rename_thing`, { thing, name: "New plan" });
		assert.deepEqual(await call(`${doc}name`, { thing }), { value: "New plan" });
		const rows = (await call(`${ws}things`, {})).things as { thing: string }[];
		assert.ok(rows.some((row) => row.thing === thing));
		await call(`${ws}remove_thing`, { thing });
		await assert.rejects(inside.callTool(`${doc}name`, { thing }), /unavailable tool/);
		for (const name of ["archive_workspace", "remove_workspace"])
			await assert.rejects(client.callTool(`${ws}${name}`, { workspace: child }), /unavailable tool/);
		assert.equal((await store.workspace(child, ctx))?.name, "May");
	});
	it("reads a contributed state again after mutation and drops its tools when its plugin is off", async (t) => {
		const workspace = await place("Counter");
		const { token } = await roleAt(workspace, "editor");
		const client = await connect(t, token, workspace);
		const counter = "roam_test_counter__counter__";
		const made = await client.callTool(`${counter}make`, { name: "Days", input: {} });
		const thing = (made.structuredContent as { thing: string }).thing;
		assert.ok(thing);
		const read = async () => (await client.callTool(`${counter}count`, { thing })).structuredContent;
		assert.deepEqual(await read(), { value: 0 });
		await client.callTool(`${counter}increment`, { thing });
		assert.deepEqual(await read(), { value: 1 });
		const plugins = (await server.host.registry(ServerRuntime, ctx)).value.plugins;
		const change = (on: boolean) =>
			plugins.change({ kind: "switch", request: { plugins: ["roam-test-counter"], on } }, ctx);
		assert.equal((await change(false)).kind, "delivered");
		try {
			assert.ok(!(await names(client)).some((name) => name.startsWith(counter)));
		} finally {
			await change(true);
		}
		assert.deepEqual(await read(), { value: 1 });
	});
	it("withdraws a registered maker and its existing things when device policy blocks their kind", async (t) => {
		const workspace = await place("Device policy");
		const { token } = await roleAt(workspace, "admin");
		const client = await connect(t, token);
		const counter = "roam_test_counter__counter__";
		const made = await client.callTool(`${counter}make`, { name: "Restricted", input: {} });
		const { thing } = made.structuredContent as { thing: string };
		const read = () => client.callTool(`${counter}count`, { thing });
		assert.deepEqual((await read()).structuredContent, { value: 0 });
		const policy = (kinds: object) => writeFile(join(admin, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
		try {
			await policy({ "roam-test-counter.counter": { make: "none" } });
			await eventually(
				() => names(client),
				(tools) => !tools.some((tool) => tool.startsWith(counter)),
			);
			await assert.rejects(read(), /unavailable tool/);
			await assert.rejects(client.callTool(`${counter}make`, { name: "Denied", input: {} }), /unavailable tool/);
		} finally {
			await policy({});
		}
		await eventually(
			() => names(client),
			(tools) => tools.includes(`${counter}count`),
		);
		assert.deepEqual((await read()).structuredContent, { value: 0 });
	});
	it("refuses URL parameters, unsupported transports and mismatched protocol headers", async () => {
		const { token } = await roleAt(await place("Transport"), "viewer");
		const auth = { authorization: `Bearer ${token}` };
		const get = await fetch(base, { headers: auth });
		assert.equal(get.status, 405);
		assert.equal(get.headers.get("allow"), "POST");
		const post = { method: "POST", headers: auth, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) };
		assert.equal((await fetch(`${base}?workspace=other`, post)).status, 400);
		assert.equal((await fetch(base, post)).status, 415);
		for (const version of ["unsupported", STATELESS_PROTOCOL_VERSION]) {
			const response = await fetch(base, {
				...post,
				headers: { ...auth, "content-type": "application/json", "mcp-protocol-version": version },
			});
			assert.equal(response.status, 400);
		}
	});
	it("rejects missing client metadata and unsupported revisions before dispatch", async () => {
		const workspace = await place("Malformed requests");
		const { token } = await roleAt(workspace, "editor");
		const send = async (method: string, params: unknown, extra: Record<string, string> = {}) => {
			const response = await fetch(base, {
				method: "POST",
				headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...extra },
				body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
			});
			const reply = (await response.json()) as { error?: { code: number } };
			return reply.error?.code;
		};
		assert.equal(
			await send("initialize", { protocolVersion: "2025-11-25", clientInfo: {}, capabilities: {} }),
			-32602,
		);
		const name = `${ws}set_name`;
		const call = { name, arguments: { name: "Must not change" } };
		const revision = "io.modelcontextprotocol/protocolVersion";
		assert.equal(await send("tools/call", { ...call, _meta: { [revision]: "unknown" } }), -32022);
		const headers = {
			"mcp-protocol-version": STATELESS_PROTOCOL_VERSION,
			"mcp-method": "tools/call",
			"mcp-name": name,
		};
		const client = "io.modelcontextprotocol/clientInfo";
		const capabilities = "io.modelcontextprotocol/clientCapabilities";
		for (const data of [
			{},
			{ [client]: { name: "reader", version: "1" } },
			{ [capabilities]: {}, [client]: { name: "reader" } },
		]) {
			assert.equal(
				await send("tools/call", { ...call, _meta: { [revision]: STATELESS_PROTOCOL_VERSION, ...data } }, headers),
				-32602,
			);
		}
		assert.equal((await store.workspace(workspace, ctx))?.name, "Malformed requests");
	});
	it("never dispatches a notification and refuses malformed calls", async () => {
		const workspace = await place("Wire");
		const { token } = await roleAt(workspace, "editor");
		const post = (body: string) =>
			fetch(`${base}/${workspace}`, {
				method: "POST",
				headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
				body,
			});
		const notification = await post(
			JSON.stringify({
				jsonrpc: "2.0",
				method: "tools/call",
				params: { name: `${ws}set_name`, arguments: { name: "Wrong" } },
			}),
		);
		assert.equal(notification.status, 202);
		assert.equal(await notification.text(), "");
		assert.equal((await store.workspace(workspace, ctx))?.name, "Wire");
		const broken = await post("{");
		assert.equal(broken.status, 400);
		const unknown = await post(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "unlisted" }));
		assert.deepEqual(await unknown.json(), {
			jsonrpc: "2.0",
			id: 1,
			error: { code: -32601, message: "Method not found" },
		});
	});

	it("honors a widget’s own ticks, including viewer state changes but not agent-only source reads", async (t) => {
		const workspace = await place("Widgets");
		const editor = await connect(t, (await roleAt(workspace, "editor")).token, workspace);
		const widget = "pi__html_widgets__widget__";
		const made = await editor.callTool(`${widget}make`, { name: "Cart", input: { html: "<p>Cart</p>" } });
		const { thing } = made.structuredContent as { thing: string };
		const viewer = await connect(t, (await roleAt(workspace, "viewer")).token, workspace);
		const listed = await viewer.listTools();
		assert.equal(listed.find((tool) => tool.name === `${widget}change_state`)?.annotations?.readOnlyHint, false);
		const tools = listed.map((tool) => tool.name);
		assert.ok(!tools.includes(`${widget}read`));
		assert.ok(!tools.includes(`${widget}write`));
		await viewer.callTool(`${widget}change_state`, { thing, args: { ops: [["s", ["items"], 3]] } });
		const read = await editor.callTool(`${widget}state`, { thing });
		assert.deepEqual(read.structuredContent, { value: { revision: 1, value: { items: 3 } } });
	});
	it("keeps data across restart and withdraws the endpoint when switched off", async (t) => {
		const workspace = await place("Persistent");
		const me = await person(server, { name: "Reader", in: [workspace], role: "viewer" }, ctx);
		const thing = await store.make(
			{ workspace, name: "Plan", kind: DocumentKind.name, input: { markdown: "Saved" }, by: BY },
			ctx,
		);
		assert.deepEqual(server.errors, []);
		const { token } = await (await settings(me)).connect(grant(workspace), ctx);
		server = await server.restart(ctx);
		base = `http://127.0.0.1:${server.port}/x/pi.roam-mcp/mcp`;
		store = await thingsStore(server.host, ctx);

		const client = await connect(t, token, workspace);
		assert.deepEqual((await client.callTool(`${doc}read`, { thing, args: {} })).structuredContent, {
			value: { markdown: "Saved" },
		});
		assert.ok(!(await names(client)).includes(`${doc}write`));
		const plugins = (await server.host.registry(ServerRuntime, ctx)).value.plugins;
		const change = (on: boolean) =>
			plugins.change({ kind: "switch", request: { plugins: ["pi.roam-mcp"], on } }, ctx);
		assert.equal((await change(false)).kind, "delivered");
		try {
			const gone = await fetch(base, { method: "POST", headers: { authorization: `Bearer ${token}` } });
			assert.equal(gone.status, 404);
		} finally {
			await change(true);
		}
		assert.ok((await names(client)).includes(`${doc}read`));
	});
});
