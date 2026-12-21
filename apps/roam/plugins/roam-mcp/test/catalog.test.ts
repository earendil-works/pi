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
import { catalog, type Entry, InvalidArguments } from "../catalog.ts";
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
const registrations = new Map(exposed.map((entry) => [entry.kind.name, entry]));
const ws = (verb: string) => agentTool(Workspace.name, verb);
const read = agentTool(Board.name, "do-read");
const write = agentTool(Board.name, "do-write");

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

function setRole(workspace: WorkspaceId, role: Role, extras: string[] = []) {
	const party = { kind: "person", person: principal.person } as const;
	return store.setRole({ workspace, party, role, extras, source: BY, by: BY }, context);
}

async function asApp(grant: Partial<AppGrant>, run: (entries: ReadonlyMap<string, Entry>, ctx: Ctx) => Promise<void>) {
	const kinds = (await w.host.registry(ThingKinds, context)).value;
	await w.host.root(
		async (ctx) => {
			const effective: AppGrant = {
				label: "Reader",
				workspace,
				role: editor,
				readOnly: false,
				descendants: false,
				...grant,
			};
			const held = await holdScope(effective, workspace, ctx);
			await run(await catalog({ at: workspace, registry: { registrations, kinds }, ...held }, ctx), ctx);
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

	it("dispatches an annotated null signature without args and reuses its wrapper schemas", async () => {
		const thing = await store.make({ workspace, kind: Board.name, name: "Board", input: {}, by: BY }, context);
		await asApp({}, async (entries) => {
			const entry = entries.get(read)!;
			assert.deepEqual(await entry.call({ thing }), { value: "person" });
			await assert.rejects(entry.call({ thing, args: null }), InvalidArguments);
			await asApp({ readOnly: true }, async (next) => {
				assert.equal(entry.tool.inputSchema, next.get(read)!.tool.inputSchema);
				assert.equal(entry.tool.outputSchema, next.get(read)!.tool.outputSchema);
			});
		});
	});

	it("doesn't pass a person's extra plugin role through a lower cap, even to a plain member", async () => {
		const thing = await store.make({ workspace, kind: Review.name, name: "Private", input: {}, by: BY }, context);
		await setRole(workspace, editor, [Reviewer.name]);
		await w.host.root(
			async (ctx) => {
				const review = await ctx.get(Review.contract, { workspace, thing });
				assert.equal(review.name.value, "Private");
			},
			context,
			{ principal },
		);
		await asApp({}, async (entries) => {
			assert.ok(!entries.has(agentTool(Review.name, "name")));
			assert.deepEqual(await entries.get(ws("things"))!.call({}), { things: [] });
		});
	});

	it("caps removal by placeAtLeast and creation by the people threshold, independently of member opt-ins", async () => {
		await setRole(workspace, admin);
		const thing = await store.make({ workspace, kind: Guard.name, name: "Guard", input: {}, by: BY }, context);
		await store.make({ workspace, kind: Board.name, name: "Board", input: {}, by: BY }, context);
		await asApp({}, async (entries) => {
			assert.ok(!entries.has(ws("make-thing")));
			assert.ok(!entries.has(ws("set-name")));
			await assert.rejects(entries.get(ws("remove-thing"))!.call({ thing }), /unavailable/);
			await assert.rejects(entries.get(ws("rename-thing"))!.call({ thing, name: "New" }), /unavailable/);
		});
		await asApp({ role: admin }, async (entries) => {
			const make = entries.get(ws("make-thing"))!;
			await assert.rejects(make.call({ kind: Board.name, name: "No", input: {} }), InvalidArguments);
			await assert.rejects(make.call({ kind: Review.name, name: "No", input: { invalid: true } }), InvalidArguments);
			assert.ok(entries.has(agentTool(Review.name, "make")));
			assert.deepEqual(await entries.get(ws("remove-thing"))!.call({ thing }), { ok: true });
		});
	});

	it("rechecks locality after discovery, even for a thing still readable from above", async () => {
		const thing = await store.make({ workspace, kind: Board.name, name: "Board", input: {}, by: BY }, context);
		const other = await store.make({ workspace, kind: Guide.name, name: "Unlisted", input: {}, by: BY }, context);
		await asApp({ readOnly: true }, async (entries) => {
			assert.deepEqual(await entries.get(ws("things"))!.call({}), {
				things: [{ thing, kind: Board.name, name: "Board", ticks: ["read"] }],
			});
			assert.deepEqual(await entries.get(read)!.call({ thing }), { value: "person" });
			assert.ok(!entries.has(write));
		});
		await asApp({}, async (entries) => {
			await assert.rejects(entries.get(ws("remove-thing"))!.call({ thing: other }), /unavailable/);
			await store.move({ workspace: store.pi, from: workspace, thing }, context);
			for (const name of [read, write, ws("remove-thing")])
				await assert.rejects(entries.get(name)!.call({ thing }), /unavailable/);
			assert.deepEqual(await entries.get(ws("things"))!.call({}), { things: [] });
		});
	});

	it("refuses a still-writable board moved above the grant while the tool acquires its contract", async (t) => {
		const thing = await store.make({ workspace, kind: Board.name, name: "Board", input: {}, by: BY }, context);
		const grant: AppGrant = { label: "Writer", workspace, role: editor, readOnly: false, descendants: false };
		const kinds = (await w.host.registry(ThingKinds, context)).value;
		await w.host.root(
			async (ctx) => {
				const get = ctx.get.bind(ctx);
				const holds: string[] = [];
				t.mock.method(ctx, "get", async (...args: Parameters<typeof get>) => {
					const held = await get(...args);
					holds.push(args[0].name);
					if (args[0] === Board.contract) {
						await store.move({ workspace: store.pi, from: workspace, thing }, context);
						assert.equal(held.state.value.kind, "live");
						assert.ok(held.granted.has("doWrite"));
					}
					return held;
				});
				const held = await holdScope(grant, workspace, ctx);
				const entries = await catalog(
					{ at: workspace, registry: { registrations, kinds }, ...held },
					ctx,
					write,
					thing,
				);
				await assert.rejects(entries.get(write)!.call({ thing }), /unavailable/);
				assert.ok(!holds.includes(ThingsList.name));
				assert.deepEqual(
					holds.filter((name) => name === Locate.name || name === Board.contract.name),
					[Locate.name, Board.contract.name],
				);
			},
			context,
			{ principal },
		);
	});

	it("renames and removes by id without enumerating other things", async (t) => {
		const thing = await store.make({ workspace, kind: Board.name, name: "Board", input: {}, by: BY }, context);
		const grant: AppGrant = { label: "Writer", workspace, role: editor, readOnly: false, descendants: false };
		const kinds = (await w.host.registry(ThingKinds, context)).value;
		await w.host.root(
			async (ctx) => {
				const get = ctx.get.bind(ctx);
				let lookups = 0;
				t.mock.method(ctx, "get", async (...args: Parameters<typeof get>) => {
					assert.notEqual(args[0], ThingsList);
					if (args[0] === Locate) lookups++;
					return get(...args);
				});
				const held = await holdScope(grant, workspace, ctx);
				const scope = { at: workspace, registry: { registrations, kinds }, ...held };
				for (const [name, args] of [
					[ws("rename-thing"), { thing, name: "New name" }],
					[ws("remove-thing"), { thing }],
				] as const) {
					const entries = await catalog(scope, ctx, name, thing);
					assert.deepEqual(await entries.get(name)!.call(args), { ok: true });
				}
				assert.equal(lookups, 2);
			},
			context,
			{ principal },
		);
	});

	it("cuts off a pending state watch on loss of scope but not a rename", { timeout: 3000 }, async (t) => {
		const thing = await store.make({ workspace, kind: Board.name, name: "Board", input: {}, by: BY }, context);
		await asApp({}, async (entries, ctx) => {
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
			const read = entries.get(agentTool(Board.name, "title"))!.call({ thing });
			const denied = assert.rejects(read, /unavailable/);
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
		await asApp({ descendants: true }, async (entries) => {
			const list = entries.get(ws("workspaces"))!;
			assert.deepEqual(await list.call({}), {
				workspaces: [
					first,
					{ ...middle, kind: TestArea.name, role: "viewer", path: [root, middle] },
					{ ...last, kind: TestArea.name, role: "viewer", path: [root, middle, last] },
				],
			});
			await setRole(via, "none");
			assert.deepEqual(await list.call({}), { workspaces: [first] });
		});
	});
});
