// The sessions plugin's tools for the agents (`tools.ts`), run by a real session's agents on a faux model
// (`testHarness`, whose fixture gives them as the plugin's worker facet does). Session defaults: a make in the session
// refused (they shape only sessions made below their place, and a session holds none), one at a place refused below
// Admin, made by agents Admin of a place, starting from those in effect there with the given fields replacing them (a
// field left out keeps the value inherited there, not the first one); read and edit by id, an edit refused below Admin
// with its fix; two edits of one script at once both hold (each changes only its fields, in the store's commit); a
// make's location placed on its machine first, so a location that can't be placed makes nothing and a retry makes it.
// The session kind's own tools (where the agents work among them):
// `session-tools.test.ts`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type Party,
	type Role,
	sessionOf,
	until,
	type ViewId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	owner as machineOwner,
	Place,
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	type TestHarness,
	type TestServer,
	type TestThings,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { FIRST_DEFAULTS, type SessionDefaults, SessionDefaultsKind } from "../contract.ts";

/** The environments plugin's folder: its worker facet gives the agents This device's environment. */
const ENVIRONMENTS = fileURLToPath(new URL("../../environments/", import.meta.url));

let t: TestServer;
let h: TestHarness;
/** The test's own folder on This device, the session's location in it; This device's id. */
let folder: string;
let device: MachineId;
let store: TestThings;
let pi: WorkspaceId;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-sessions-tools-")));
	await mkdir(join(folder, "work"));
	t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	const one = await t.host.get(OneThing, { kind: ThisDevice.name }, context);
	device = ids.thing(await until(one.thing, (id) => id !== "", within("This device", context)), ThisDevice);
	one.release();
	const location = { machine: device, folder: ids.folder(join(folder, "work")) };
	h = await testHarness(t, { plugins: [ENVIRONMENTS], location }, context);
	store = await thingsStore(t.host, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		await rm(folder, { recursive: true, force: true });
	}
});

/** The session's agents as a party. */
const agents = (): Party => ({ kind: "agent", session: sessionOf(h.workspace) });

/** A view's id a Defaults may open sessions with: not the first value (`null`). */
const SETTINGS = "pi.things.settings" as ViewId;

/** A workspace below `parent` (Pi when left out) where the session's agents have `role` (none: no row). */
async function place(name: string, role?: Role, parent?: WorkspaceId): Promise<WorkspaceId> {
	const workspace = await t.host.root(
		async (ctx) =>
			(await makeWorkspace(await ctx.get(Things, {}), Place, { workspace: parent ?? pi, name, input: {}, by }, ctx))
				.workspace,
		context,
	);
	if (role !== undefined) await store.setRole({ workspace, party: agents(), role, source: by, by }, context);
	return workspace;
}

/** Runs `code` as a script of the agents' next turn: its value parsed, or its error's line. */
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
	if (isError) return { error: text.slice(text.indexOf("Error:"), text.indexOf("\n", text.indexOf("Error:"))) };
	return JSON.parse(text.slice(text.indexOf("{")));
}

/** Session defaults `values` made at `workspace` by the machine's owner (as a person's make form does). */
const defaultsAt = (workspace: WorkspaceId, name: string, values: SessionDefaults) =>
	t.host.root(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					SessionDefaultsKind,
					{ workspace, name, input: { defaults: values }, by },
					ctx,
				)
			).thing,
		context,
	);

describe("session defaults' tools", () => {
	it("refuse a make in the session and below Admin; make one for Admins of a place, from those in effect", async () => {
		assert.deepEqual(
			await script(
				`return await tools.pi__sessions__defaults__make({ workspace: "${h.workspace}", shared: false });`,
			),
			{
				error:
					`Error: you may not make pi__sessions__defaults in ${h.workspace}: ${h.workspace} is a session, which ` +
					"holds no workspaces: it shapes only workspaces made below its place",
			},
		);
		const editor = await place("Editor make", "editor");
		assert.deepEqual(
			await script(`return await tools.pi__sessions__defaults__make({ workspace: "${editor}", shared: false });`),
			{
				error:
					`Error: you may not make pi__sessions__defaults in ${editor}: making it needs Admin there (agents; ` +
					`pi__things__workspace__ask_elevation asks for Admin for your session or a place above it); ` +
					`if one lives there already, change that one ` +
					"(pi__things__workspace__things lists it, its tools' namespace in `toolsIn`)",
			},
		);
		const admin = await place("Admin", "admin");
		const made = (await script(`
			const { defaults } = await tools.pi__sessions__defaults__make({ workspace: "${admin}", shared: false });
			return { defaults, read: await tools.pi__sessions__defaults__config({ defaults }) };
		`)) as { defaults: string; read: object };
		// From Pi's (the first values), `shared` given.
		assert.deepEqual(made.read, { model: null, location: null, shared: false, opensWith: null, manage: true });
		const edited = await script(
			`return await tools.pi__sessions__defaults__configure({ defaults: "${made.defaults}", shared: true });`,
		);
		assert.deepEqual(edited, { model: null, location: null, shared: true, opensWith: null, manage: true });
	});

	it("make one keeping each value inherited at its place that is left out, replacing those given", async () => {
		// P's own defaults (not the first ones); the agents Admin of Q below it.
		const p = await place("Inherits");
		await defaultsAt(p, "P's", { model: null, location: null, shared: false, opensWith: SETTINGS });
		const q = await place("Below", "admin", p);
		const made = (await script(`
			const { defaults } = await tools.pi__sessions__defaults__make({ workspace: "${q}", shared: true });
			return await tools.pi__sessions__defaults__config({ defaults });
		`)) as SessionDefaults;
		assert.deepEqual(made, { model: null, location: null, shared: true, opensWith: SETTINGS, manage: true });
	});

	it("keep both of two edits of one script at once: each changes only its fields", async () => {
		const workspace = await place("Two edits", "admin");
		const read = await script(`
			const { defaults } = await tools.pi__sessions__defaults__make({ workspace: "${workspace}" });
			await Promise.all([
				tools.pi__sessions__defaults__configure({ defaults, shared: false }),
				tools.pi__sessions__defaults__configure({ defaults, opensWith: "${SETTINGS}" }),
			]);
			return await tools.pi__sessions__defaults__config({ defaults });
		`);
		assert.deepEqual(read, { model: null, location: null, shared: false, opensWith: SETTINGS, manage: true });
	});

	it("place a make's location first: one the agents can't place makes nothing, and a retry makes it", async () => {
		// Astra A, round 1: a make that set its location after left a Defaults made with the inherited location.
		const workspace = await place("Placed", "admin");
		const make = (location: object) =>
			script(`return await tools.pi__sessions__defaults__make({
				workspace: "${workspace}", shared: false, location: ${JSON.stringify({ kind: "folder", location })} });`);
		assert.match(JSON.stringify(await make({ machine: "no-such-machine", folder: "/x" })), /can't work on machine/);
		assert.match(JSON.stringify(await make({ machine: device, folder: join(folder, "missing") })), /can't be placed/);
		const real = join(folder, "real");
		await mkdir(real);
		await symlink(real, join(folder, "link"), "dir");
		const made = (await make({ machine: device, folder: `${join(folder, "link")}/./` })) as { defaults: string };
		const read = await script(`return await tools.pi__sessions__defaults__config({ defaults: "${made.defaults}" });`);
		assert.deepEqual(read, {
			model: null,
			location: { kind: "folder", location: { machine: device, folder: real } },
			shared: false,
			opensWith: null,
			manage: true,
		});
	});

	it("refuse an edit below Admin with what the agents may do and the fix", async () => {
		const editor = await place("Editor", "editor");
		const defaults = await defaultsAt(editor, "Theirs", FIRST_DEFAULTS);
		assert.deepEqual(
			await script(
				`return await tools.pi__sessions__defaults__configure({ defaults: "${defaults}", shared: false });`,
			),
			{
				error: `Error: you may read ${defaults} but not edit it (pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
			},
		);
	});
});
