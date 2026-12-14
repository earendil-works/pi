// Tests of the external stores the React bindings read (slice 11 §3), without React: a store's snapshot is the
// watchable's value (`undefined` when it has none, never a throw), and subscribing calls back on every change until
// unsubscribed.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import {
	bool,
	constant,
	createHost,
	defineFacet,
	type FollowAttachment,
	type FollowObserver,
	followMembers,
	hostKind,
	int,
	listOf,
	local,
	memoryLinkPair,
	method,
	obj,
	ordered,
	remote,
	str,
} from "../../../src/index.ts";
import { watchStore } from "../../../src/react/stores.ts";

const Notes = local("test.notes", { version: 1, params: {}, members: { text: str(), write: method(str()) } });

describe("a watch store", () => {
	it("reads the value and calls back on changes until unsubscribed", async () => {
		const host = createHost({ onError: () => {} });
		await host.load(
			[
				{
					name: "@test/notes",
					facet: defineFacet((h) =>
						h.serve(Notes, (_params, self) => {
							const text = self.writable("a");
							return {
								text: self.derive([text], ([value]) => value),
								write: async (next) => {
									text.set(next);
									return null;
								},
							};
						}),
					),
				},
			],
			context,
		);
		const notes = await host.get(Notes, {}, context);
		const store = watchStore(notes.text);
		expect(store.snapshot()).toBe("a");
		let calls = 0;
		const unsubscribe = store.subscribe(() => calls++);
		await new Promise((resolve) => setTimeout(resolve, 10));
		await notes.write("b", context);
		for (let index = 0; index < 100 && store.snapshot() !== "b"; index++) await new Promise((r) => setTimeout(r, 5));
		expect(store.snapshot()).toBe("b");
		const seen = calls;
		expect(seen).toBeGreaterThan(0);
		unsubscribe();
		await notes.write("c", context);
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(calls).toBe(seen);
		notes.release();
		await host.close(context);
	});

	it("calls back once a held remote reference binds after the snapshot was read", async () => {
		const Server = hostKind("server");
		const Greeting = remote("test.greeting", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { text: str() },
		});
		const server = createHost({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		await server.load(
			[
				{
					name: "@test/greeting",
					facet: defineFacet((h) => h.serve(Greeting, () => ({ text: constant("hi") }))),
				},
			],
			context,
		);
		const client = createHost({ onError: () => {} });
		await client.load([], context);
		const held = client.hold(Greeting, {}, context);
		const store = watchStore(held.text);
		expect(store.snapshot()).toBeUndefined();
		let calls = 0;
		const unsubscribe = store.subscribe(() => calls++);
		const [mine, theirs] = memoryLinkPair();
		server.accept(theirs, { principal: { kind: "user" } }, context);
		client.connect(mine, { principal: { kind: "server" } }, context);
		for (let index = 0; index < 200 && calls === 0; index++) await new Promise((resolve) => setTimeout(resolve, 5));
		expect(calls).toBeGreaterThan(0);
		expect(store.snapshot()).toBe("hi");
		unsubscribe();
		held.release();
		await client.close(context);
		await server.close(context);
	});

	it("gives undefined for no watchable and for one without a value", () => {
		expect(watchStore(undefined).snapshot()).toBeUndefined();
		expect(watchStore(undefined).subscribe(() => {})).toBeTypeOf("function");
		const failing = {
			get value(): string {
				throw new Error("not ready");
			},
			watch: () => Promise.reject(new Error("x")),
		};
		expect(watchStore(failing).snapshot()).toBeUndefined();
	});
});

const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until `done` holds, in steps of 10 ms, at most `steps` of them. */
async function until(done: () => boolean, steps = 300): Promise<void> {
	for (let step = 0; step < steps && !done(); step++) await settle(10);
}

// A list over an ordered source whose first attach rejects: the list's first outcome is a failure, and the source
// attaches again after its backoff (1 s) while the list is followed, which heals it.
const Row = obj({ id: str(), name: str(), hidden: bool() });
/** A row as the source holds it. */
type RowValue = { readonly id: string; readonly name: string; readonly hidden: boolean };
const Rows = ordered(Row, { key: ["id"], order: ["hidden", "name"] });
const RowSource = local("stores.source", { version: 1, params: {}, members: { rows: Rows } });
const Screen = local("stores.screen", { version: 1, params: {}, members: { list: listOf(Row), more: method() } });

/** A host serving `Screen` over the failing-first source; `attaches` counts its attaches, `addRow` adds a row. */
async function listHost() {
	let attaches = 0;
	let observer: FollowObserver<unknown> | undefined;
	const first: RowValue[] = [{ id: "a", name: "a", hidden: false }];
	const attach = async (given: FollowObserver<unknown>): Promise<FollowAttachment<RowValue[]>> => {
		attaches++;
		if (attaches === 1) throw new Error("first attach failed");
		observer = given;
		return { value: first, detach: () => {} };
	};
	const addRow = () => {
		const row = { id: "b", name: "b", hidden: false };
		observer?.advance(
			{ kind: "value", value: [...first, row], ops: [["p", [], 1, 0, [row]]], retired: false },
			context,
		);
	};
	const host = createHost({ onError: () => {} });
	await host.load(
		[
			{
				name: "@test/list",
				facet: defineFacet((h) => {
					h.serve(RowSource, (_params, self) => ({ rows: self.ordered(attach) }));
					h.serve(Screen, (_params, self) => {
						const list = self.list("rows", self.get(RowSource, {}).rows, { first: 10 });
						return { list: list.value, more: (ctx) => list.more(ctx) };
					});
				}),
			},
		],
		context,
	);
	return { host, attaches: () => attaches, addRow };
}

/** The rows' ids a list snapshot shows. */
const idsOf = (snapshot: unknown) => (snapshot as { rows: { id: string }[] } | undefined)?.rows.map(({ id }) => id);

// A plain derive member, good at activation, failing after `breakPlain` and healing at `heal`.
const Panel = local("stores.panel", {
	version: 1,
	params: {},
	members: { plain: int(), heal: method(), breakPlain: method() },
});

/** A host serving `Panel`. */
async function panelHost() {
	const host = createHost({ onError: () => {} });
	await host.load(
		[
			{
				name: "@test/panel",
				facet: defineFacet((h) =>
					h.serve(Panel, (_params, self) => {
						const broken = self.writable(false);
						return {
							plain: self.derive([broken], ([bad]) => {
								if (bad) throw new Error("plain failed");
								return 1;
							}),
							heal: async () => {
								broken.set(false);
								return null;
							},
							breakPlain: async () => {
								broken.set(true);
								return null;
							},
						};
					}),
				),
			},
		],
		context,
	);
	return host;
}

describe("a watch store over a member whose first outcome is a failure (ERNDL-1797)", () => {
	it("calls back once a list another reader follows heals, and for every change after", async () => {
		const { host, attaches, addRow } = await listHost();
		const screen = host.hold(Screen, {}, context);
		await until(() => screen.state.value.kind === "live");
		const lease = followMembers(screen, ["list"]);
		const store = watchStore(screen.list);
		let calls = 0;
		const unsubscribe = store.subscribe(() => calls++);
		await settle(50);
		expect([calls, store.snapshot(), attaches()]).toEqual([0, undefined, 1]);
		expect(() => screen.list.value).toThrow("first attach failed");
		await until(() => calls > 0);
		expect([attaches(), idsOf(store.snapshot())]).toEqual([2, ["a"]]);
		const healed = calls;
		addRow();
		await until(() => calls > healed);
		expect([calls - healed, idsOf(store.snapshot())]).toEqual([1, ["a", "b"]]);
		unsubscribe();
		lease();
		screen.release();
		await host.close(context);
	});

	it("keeps the list followed while it waits when nothing else follows it, so it retries and heals", async () => {
		const { host, attaches } = await listHost();
		const screen = await host.get(Screen, {}, context);
		const store = watchStore(screen.list);
		let calls = 0;
		const unsubscribe = store.subscribe(() => calls++);
		await until(() => calls > 0);
		expect([calls, attaches(), idsOf(store.snapshot())]).toEqual([1, 2, ["a"]]);
		unsubscribe();
		screen.release();
		await host.close(context);
	});

	it("lets the list go when unsubscribed while it waits: nothing follows it, it retries nothing", async () => {
		const { host, attaches } = await listHost();
		const screen = await host.get(Screen, {}, context);
		const store = watchStore(screen.list);
		let calls = 0;
		const unsubscribe = store.subscribe(() => calls++);
		await settle(50);
		unsubscribe();
		await settle(1500);
		expect([calls, attaches()]).toEqual([0, 1]);
		expect(() => screen.list.value).toThrow("a followed member has a value only while something follows it");
		screen.release();
		await host.close(context);
	});

	it("still calls back for a failure after a value and for its recovery", async () => {
		const host = await panelHost();
		const panel = await host.get(Panel, {}, context);
		const store = watchStore(panel.plain);
		let calls = 0;
		const unsubscribe = store.subscribe(() => calls++);
		await settle();
		const atStart = calls;
		await panel.breakPlain(context);
		await settle();
		const afterFailure = calls;
		await panel.heal(context);
		await settle();
		expect([atStart, afterFailure, calls, store.snapshot()]).toEqual([1, 2, 3, 1]);
		unsubscribe();
		panel.release();
		await host.close(context);
	});

	it("stays quiet for a released reference's member: its watch rejects `released`, the snapshot is its last state", async () => {
		const host = await panelHost();
		const panel = await host.get(Panel, {}, context);
		void panel.plain.value;
		panel.release();
		await expect(panel.plain.watch(context)).rejects.toMatchObject({ code: "released" });
		const store = watchStore(panel.plain);
		let calls = 0;
		store.subscribe(() => calls++);
		await settle();
		expect([calls, store.snapshot()]).toEqual([0, 1]);
		await host.close(context);
	});
});
