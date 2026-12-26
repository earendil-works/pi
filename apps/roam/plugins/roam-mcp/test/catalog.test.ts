// App ceilings and per-target checks against the live things layer. Shared host: each case gets its own place and person.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import {
	admin,
	agentTool,
	arr,
	bytes,
	type Context,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	described,
	editor,
	Locate,
	method,
	nul,
	obj,
	plugin,
	type Role,
	str,
	ThingsList,
	untilAborted,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThingKinds, thingServer } from "@earendil-works/pi-roam/v1/server";
import { type PagePerson, type TestThings, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { BY, editorIn } from "../../../test/things/kind-server.ts";
import { Board, Guard, Guide, TestArea } from "../../../test/things/kinds.ts";
import { type World, world } from "../../../test/things/world.ts";
import { holdScope } from "../apps.ts";
import { InvalidArguments, listTools, resolveTool, type Scope } from "../catalog.ts";
import { expose } from "../contract.server.ts";
import type { AppGrant } from "../contract.ts";

// A plain name, available only to callers admitted by the Review tick. A plugin role can add that tick to Editor.
const reviews = plugin("test-reviews");
const label = reviews.messages({ en: { review: "Review" } }).message("review");
const Reviewer = reviews.role("reviewer", { label });
const Review = reviews.thing("review", {
	version: 1,
	make: { atLeast: { people: admin, agents: editor } },
	ticks: { review: { label, atLeast: [admin, Reviewer] } },
});
const exposed = [
	expose(Review, { state: { name: str() }, make: true }),
	expose(Board, {
		state: { title: str() },
		methods: { doRead: method(described(nul(), "No arguments"), str()), doWrite: method() },
		readOnlyMethods: ["doRead"],
		rename: true,
		remove: true,
	}),
	expose(Guard, { state: { name: str() }, remove: true }),
];
const registrations = new Map(exposed.map((value) => [value.kind.name, { value, plugin: reviews.name }]));
const ws = (verb: string) => agentTool(Workspace.name, verb);
const read = agentTool(Board.name, "do-read");
const write = agentTool(Board.name, "do-write");
const makeReview = agentTool(Review.name, "make");

let w: World;
let store: TestThings;
let workspace: WorkspaceId;
let principal: PagePerson;

before(async () => {
	w = await world(context, [
		{
			name: reviews.name,
			facet: defineFacet((host) => thingServer(host, Review, { implement: () => ({}) })),
		},
	]);
	store = await thingsStore(w.host, context);
});

after(async () => {
	await w?.close(context);
	assert.deepEqual(w.errors, []);
});

beforeEach(async () => {
	workspace = await child(store.pi, "Root of grant");
	principal = await editorIn(store, "Reader", store.pi, context);
});

function child(parent: WorkspaceId, name: string) {
	return store.makeWorkspace({ workspace: parent, kind: TestArea.name, name, input: {}, by: BY }, context);
}

function makeBoard() {
	return store.make({ workspace, kind: Board.name, name: "Board", input: {}, by: BY }, context);
}

function setRole(workspace: WorkspaceId, role: Role, extras: string[] = []) {
	const party = { kind: "person", person: principal.person } as const;
	return store.setRole({ workspace, party, role, extras, source: BY, by: BY }, context);
}

async function asApp(grant: Partial<AppGrant>, run: (scope: Scope, ctx: Ctx) => Promise<void>) {
	const kinds = (await w.host.registry(ThingKinds, context)).value;
	const app: AppGrant = { label: "Reader", workspace, role: editor, readOnly: false, descendants: false, ...grant };
	return w.host.root(
		async (ctx) => {
			const held = await holdScope(app, workspace, ctx);
			return run({ ...held, registry: { registrations, kinds } }, ctx);
		},
		context,
		{ principal },
	);
}

describe("the connected app's catalog", () => {
	it("rejects root references and byte leaves before a maker or mutating method can run", () => {
		const ref = { ...obj({ texts: arr({ $ref: "#/$defs/text" }) }), $defs: { text: str() } };
		const methods = {
			importData: method(ref),
			save: method(undefined, ref),
			upload: method(obj({ data: bytes() })),
			download: method(undefined, arr(bytes())),
		};
		const kind = reviews.thing("unsupported", {
			version: 1,
			input: ref,
			make: { atLeast: editor },
			methods,
			state: { data: ref },
			ticks: {},
		});
		assert.throws(() => expose(kind, { make: true }), /\$ref/);
		assert.throws(() => expose(kind, { state: { data: ref } }), /\$ref/);
		for (const [name, declaration] of Object.entries(methods))
			assert.throws(() => expose(kind, { methods: { [name]: declaration } }), /\$ref|bytes/);
	});

	it("offers only read ticks and accepts an annotated no-argument read", async () => {
		const thing = await makeBoard();
		await asApp({ readOnly: true }, async (scope, ctx) => {
			const list = await resolveTool(scope, ws("things"), {}, ctx);
			assert.deepEqual(await list?.run(), {
				things: [{ thing, kind: Board.name, name: "Board", ticks: ["read"] }],
			});
			const call = await resolveTool(scope, read, { thing }, ctx);
			assert.deepEqual(await call?.run(), { value: "person" });
			await assert.rejects(resolveTool(scope, read, { thing, args: null }, ctx), InvalidArguments);
		});
	});

	it("excludes a plain member available to the person only through an extra plugin role", async () => {
		const thing = await store.make({ workspace, kind: Review.name, name: "Private", input: {}, by: BY }, context);
		await setRole(workspace, editor, [Reviewer.name]);
		await asApp({}, async (scope, ctx) => {
			const review = await ctx.get(Review.contract, { workspace, thing });
			assert.equal(review.name.value, "Private");
			const name = agentTool(Review.name, "name");
			assert.equal(
				await resolveTool(scope, name, { thing }, ctx),
				undefined,
				"the app cannot inherit a plugin role",
			);
			assert.ok(!(await listTools(scope, ctx)).some((tool) => tool.name === name));
		});
	});

	it("applies the app's people threshold and each registration's opt-ins to creation and removal", async () => {
		await setRole(workspace, admin);
		const thing = await store.make({ workspace, kind: Guard.name, name: "Guard", input: {}, by: BY }, context);
		const input = { name: "Review", input: {} };
		await asApp({}, async (scope, ctx) => {
			const tools = await listTools(scope, ctx);
			assert.ok(!tools.some((tool) => tool.name === makeReview || tool.name === ws("remove-thing")));
			assert.equal(await resolveTool(scope, makeReview, input, ctx), undefined);
			assert.equal(await resolveTool(scope, ws("remove-thing"), { thing }, ctx), undefined);
		});
		await asApp({ role: admin }, async (scope, ctx) => {
			assert.equal(await resolveTool(scope, agentTool(Board.name, "make"), input, ctx), undefined);
			assert.equal(await resolveTool(scope, ws("rename-thing"), { thing, name: "No" }, ctx), undefined);
			await assert.rejects(
				resolveTool(scope, makeReview, { name: "No", input: { invalid: true } }, ctx),
				InvalidArguments,
			);
			const remove = await resolveTool(scope, ws("remove-thing"), { thing }, ctx);
			assert.deepEqual(await remove?.run(), { ok: true });
		});
	});

	it("rechecks an already resolved target moved above the grant before dispatch", async () => {
		const thing = await makeBoard();
		await asApp({}, async (scope, ctx) => {
			const readCall = await resolveTool(scope, read, { thing }, ctx);
			const remove = await resolveTool(scope, ws("remove-thing"), { thing }, ctx);
			assert.ok(readCall && remove);
			await store.move({ workspace: store.pi, from: workspace, thing }, context);
			await assert.rejects(readCall.run(), /unavailable/);
			await assert.rejects(remove.run(), /unavailable/);
			assert.equal(await resolveTool(scope, read, { thing }, ctx), undefined);
		});
	});

	it("refuses a still-writable board moved above the grant while the tool acquires its contract", async (t) => {
		const thing = await makeBoard();
		await asApp({}, async (scope, ctx) => {
			const get = ctx.get.bind(ctx);
			t.mock.method(ctx, "get", async (...args: Parameters<typeof get>) => {
				const held = await get(...args);
				if (args[0] === Board.contract) {
					await store.move({ workspace: store.pi, from: workspace, thing }, context);
					assert.equal(held.state.value.kind, "live");
					assert.ok(held.granted.has("doWrite"));
				}
				return held;
			});
			const call = await resolveTool(scope, write, { thing }, ctx);
			assert.ok(call);
			await assert.rejects(call.run(), /unavailable/, "a live contract is not proof of a local placement");
		});
	});

	it("uses a keyed lookup instead of enumerating the workspace, including on denial", async (t) => {
		const thing = await makeBoard();
		const other = await store.make({ workspace, kind: Guide.name, name: "Unlisted", input: {}, by: BY }, context);
		await asApp({}, async (scope, ctx) => {
			const get = t.mock.method(ctx, "get");
			assert.equal(await resolveTool(scope, ws("remove-thing"), { thing: other }, ctx), undefined);
			for (const [name, input] of [
				[read, { thing }],
				[ws("rename-thing"), { thing, name: "New name" }],
				[ws("remove-thing"), { thing }],
			] as const) {
				const call = await resolveTool(scope, name, input, ctx);
				assert.ok(call);
				await call.run();
			}
			assert.equal(await resolveTool(scope, read, { thing }, ctx), undefined);
			const held = get.mock.calls.map((call) => call.arguments[0]);
			assert.ok(!held.includes(ThingsList), "a targeted call must not list the workspace");
			assert.equal(held.filter((contract) => contract === Locate).length, 5);
			const list = await resolveTool(scope, ws("things"), {}, ctx);
			assert.deepEqual(await list?.run(), { things: [] }, "an unregistered thing stays hidden");
		});
	});

	it("cuts off a pending state watch on loss of scope but not a rename", { timeout: 3000 }, async (t) => {
		const thing = await makeBoard();
		await asApp({}, async (scope, ctx) => {
			const get = ctx.get.bind(ctx);
			const board = await get(Board.contract, { workspace, thing });
			const waiting = Promise.withResolvers<Context>();
			t.mock.method(board.title, "watch", async (pending: Context) => {
				waiting.resolve(pending);
				await untilAborted(pending);
				throw pending.abortSignal?.reason;
			});
			t.mock.method(ctx, "get", async (...args: Parameters<typeof get>) =>
				args[0] === Board.contract ? board : get(...args),
			);
			const call = await resolveTool(scope, agentTool(Board.name, "title"), { thing }, ctx);
			assert.ok(call);
			const denied = assert.rejects(call.run(), /unavailable/);
			const pending = await waiting.promise;
			await store.rename({ thing, name: "Still readable" }, context);
			assert.equal(pending.abortSignal?.aborted, false);
			await store.move({ workspace: store.pi, from: workspace, thing }, context);
			await denied;
		});
	});

	it("lists only reachable paths, with no ancestor and no role higher than an intermediate role", async () => {
		const via = await child(workspace, "Via");
		const end = await child(via, "Destination");
		await setRole(via, "viewer");
		await setRole(end, "editor");
		const root = { workspace, name: "Root of grant" };
		const middle = { workspace: via, name: "Via" };
		const last = { workspace: end, name: "Destination" };
		const first = { ...root, kind: TestArea.name, role: editor, path: [root] };
		await asApp({ descendants: true }, async (scope, ctx) => {
			const list = async () => (await resolveTool(scope, ws("workspaces"), {}, ctx))?.run();
			assert.deepEqual(await list(), {
				workspaces: [
					first,
					{ ...middle, kind: TestArea.name, role: "viewer", path: [root, middle] },
					{ ...last, kind: TestArea.name, role: "viewer", path: [root, middle, last] },
				],
			});
			await setRole(via, "none");
			assert.deepEqual(await list(), { workspaces: [first] });
		});
	});
});
