// A component's calls (`useAction`, `src/api/v1/web/action.ts`) on page stand-ins, rendered under StrictMode: `run`
// answers the call's `Result` (its value, or its refusal in the reader's words) and never throws or rejects, a call
// throwing before its first `await` included, and an error with no text of its own (the base's fallback words); `run`
// takes one call at a time (a second one while a call is out answers `busy` at once, two in one handler too), while
// `overlap` runs calls meant to overlap and is never refused; `pending` stays while a call is out, a refusal is kept as
// `error` until the next call; the calls belong to the object any snapshot of it names (`held`, `held.can.<tick>`,
// `held.plain`, a spread copy: one object), so a component shown for another bell starts clean and a call of the bell
// before still answers its caller but sets nothing shown now; back on the first bell after another (A, B, A) nothing of
// the earlier visit shows or makes the new one busy, and a late start of the earlier visit leaves the new one's state
// alone; a call out keeps its object held past its view's end and the page's eviction (`drain`) until it settles, then
// the object lingers as any just left; a component's own calls (`useAction()`) keep nothing.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace, standIn } from "@earendil-works/p4/v1/testing/page";
import { type Action, type Held, type Result, useAction, useThing } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { StrictMode } from "react";
import { heldStoreOf, paramsKey } from "../src/api/v1/web/held-store.ts";
import { BellKind } from "./plugins/hooks-probe/contract.ts";

const pi = ids.workspace("pi");
const webshop = ids.workspace("webshop");
const bell = ids.thing("bell", BellKind);
const other = ids.thing("other-bell", BellKind);

/** Pi > webshop, with two bells the person may pull. */
const TREE: StandInPlace = {
	workspace: pi,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	children: [
		{
			workspace: webshop,
			kind: ids.kind("pi.coding.project"),
			name: "webshop",
			things: [
				{ thing: bell, kind: BellKind.name, name: "Bell", ticks: ["pull"] },
				{ thing: other, kind: BellKind.name, name: "Other bell", ticks: ["pull"] },
			],
		},
	],
};

/** A call held open until the test settles it. */
type Deferred = { readonly promise: Promise<number>; resolve(n: number): void; reject(error: unknown): void };

/** A promise the test resolves or rejects. */
function deferred(): Deferred {
	let resolve = (_n: number) => {};
	let reject = (_error: unknown) => {};
	const promise = new Promise<number>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
}

/** The rings the stand-in server answers, in order: each `ring` takes the next. */
const rings: Deferred[] = [];

/** How a `Ringer` names its object to `useAction`. */
type Naming = "held" | "tick" | "plain" | "spread" | "own";

/** The latest render's action and the bell it holds, as the test reads them. */
let shown: { readonly action: Action; readonly thing: ThingId } | undefined;

/** Holds `thing` and keeps its action (naming the bell as `naming` says) where the test reads it. */
function Ringer({ thing, naming }: { readonly thing: ThingId; readonly naming: Naming }) {
	const hold = useThing(BellKind, webshop, thing as typeof bell, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const named =
		naming === "held"
			? held
			: naming === "tick"
				? held?.can.pull
				: naming === "plain"
					? held?.plain
					: naming === "spread"
						? // A new copy at every render: it names the same object.
							held?.can.pull && { ...held.can.pull }
						: undefined;
	const action = useAction(named);
	if (held !== undefined) shown = { action, thing };
	return <p>{hold.kind}</p>;
}

const NO_READ = [] as const;

/** `Ringer` for `thing`, its pull's `ring` what `callRing` calls. */
function Holder({ thing, naming = "held" }: { readonly thing: ThingId; readonly naming?: Naming }) {
	const hold = useThing(BellKind, webshop, thing as typeof bell, NO_READ);
	const pull = hold.kind === "ready" ? hold.held.can.pull : undefined;
	if (pull !== undefined) callRing = (ctx) => pull.ring({}, ctx);
	return <Ringer naming={naming} thing={thing} />;
}

/** Calls the shown bell's `ring` through its held snapshot (set by `Holder`). */
let callRing: (ctx: typeof context) => Promise<number> = () => Promise.reject(new Error("no bell"));

/** A ring of the bell shown now, through its action's `run`. */
function ring(): Promise<Result<number>> {
	return shown!.action.run((ctx) => callRing(ctx));
}

/** Settles after the page's commits of the last few turns. */
function settled(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 50));
}

/** `pending` and `error` of the action shown now. */
function state(): readonly [boolean, string | undefined] {
	return [shown!.action.pending, shown!.action.error];
}

describe("useAction on page stand-ins", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		rings.length = 0;
		shown = undefined;
		await page?.close(context);
		page = undefined;
	});

	/** A page holding `thing` through `Holder`, under StrictMode. */
	async function open(thing: ThingId, naming: Naming = "held"): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				tree: TREE,
				serve: [
					standIn(BellKind, ({ self }) => ({
						rings: () => self.derive([], () => 0),
						rang: () => self.events(),
						ring: () => {
							const next = rings.shift();
							return next === undefined ? Promise.reject(new Error("unexpected ring")) : next.promise;
						},
					})),
				],
			},
			context,
		);
		show(thing, naming);
		await page.screen.findByText("ready");
		return page;
	}

	/** Shows `thing` on the open page. */
	function show(thing: ThingId, naming: Naming = "held"): void {
		page!.render(
			<StrictMode>
				<Holder naming={naming} thing={thing} />
			</StrictMode>,
		);
	}

	it("answers the value or the refusal; pending while out, a refusal kept until the next call", async () => {
		await open(bell);
		const [first, second] = [deferred(), deferred()];
		rings.push(first, second);
		const one = ring();
		await waitFor(() => assert.deepEqual(state(), [true, undefined]));
		first.reject(new Error("too loud"));
		const refused = await one;
		assert.equal(refused.kind, "failed");
		const words = refused.kind === "failed" ? refused.error : "";
		await waitFor(() => assert.deepEqual(state(), [false, words]));
		const two = ring();
		await waitFor(() => assert.deepEqual(state(), [true, undefined], "cleared by the next call"));
		second.resolve(8);
		assert.deepEqual(await two, { kind: "done", value: 8 });
		await waitFor(() => assert.deepEqual(state(), [false, undefined]));
	});

	it("takes one call at a time: a second one while a call is out answers busy at once, two in one handler too", async () => {
		await open(bell);
		const first = deferred();
		rings.push(first);
		// Two presses in one turn: the second sees the same render.
		const one = ring();
		const two = ring();
		assert.deepEqual(await two, { kind: "busy" }, "a second call while one is out is busy");
		await waitFor(() => assert.equal(shown!.action.pending, true));
		assert.deepEqual(await ring(), { kind: "busy" }, "still busy on a later turn");
		assert.equal(rings.length, 0, "the first call took its ring; no other ran");
		first.resolve(1);
		assert.deepEqual(await one, { kind: "done", value: 1 }, "the first call untouched");
		await waitFor(() => assert.equal(shown!.action.pending, false));
		const next = deferred();
		rings.push(next);
		const three = ring();
		next.resolve(3);
		assert.deepEqual(await three, { kind: "done", value: 3 }, "runs again once the first settled");
	});

	it("overlap runs calls meant to overlap, never busy; pending until the last ends; run is busy meanwhile", async () => {
		await open(bell);
		const [first, second] = [deferred(), deferred()];
		rings.push(first, second);
		const one = shown!.action.overlap((ctx) => callRing(ctx));
		const two = shown!.action.overlap((ctx) => callRing(ctx));
		await waitFor(() => assert.equal(rings.length, 0, "overlap ran both: never busy"));
		assert.equal(shown!.action.pending, true);
		assert.deepEqual(await ring(), { kind: "busy" }, "run waits for nothing: refused while an overlap call is out");
		second.reject(new Error("too loud"));
		const refused = await two;
		const words = refused.kind === "failed" ? refused.error : "";
		await waitFor(() => assert.deepEqual(state(), [true, words], "the first is still out"));
		first.resolve(7);
		assert.deepEqual(await one, { kind: "done", value: 7 });
		await waitFor(() => assert.deepEqual(state(), [false, words], "kept until the next call"));
	});

	it("keeps run and overlap one function each across its own state's changes (a row's callbacks stay)", async () => {
		await open(bell);
		const { run, overlap } = shown!.action;
		const out = deferred();
		rings.push(out);
		const call = ring();
		await waitFor(() => assert.equal(shown!.action.pending, true));
		assert.equal(shown!.action.run, run, "run is one function across its own state's changes");
		assert.equal(shown!.action.overlap, overlap);
		out.resolve(1);
		await call;
		await waitFor(() => assert.equal(shown!.action.pending, false));
		assert.equal(shown!.action.run, run, "run is one function across its own state's changes");
	});

	it("answers a call that throws before its first await as a refusal, and ends it", async () => {
		await open(bell);
		const result = await shown!.action.run(() => {
			throw new Error("thrown at once");
		});
		assert.equal(result.kind, "failed");
		const words = result.kind === "failed" ? result.error : "";
		await waitFor(() => assert.deepEqual(state(), [false, words]));
	});

	// Page audit round 2, base-web P3: `String(error)` threw in the catch, and the call never settled.
	it("settles a call refused with no text of its own (no toString): the base's fallback words", async () => {
		await open(bell);
		const result = await shown!.action.run(() => Promise.reject(Object.create(null)));
		assert.deepEqual(result, { kind: "failed", error: "Something went wrong." });
		await waitFor(() => assert.deepEqual(state(), [false, "Something went wrong."]));
	});

	it("starts clean for another bell; the call of the bell before answers its caller and sets nothing shown now", async () => {
		await open(bell);
		const late = deferred();
		rings.push(late);
		const before = ring();
		await waitFor(() => assert.equal(shown!.action.pending, true));
		show(other);
		await waitFor(() => assert.equal(shown!.thing, other));
		assert.deepEqual(state(), [false, undefined], "clean for the other bell");
		late.reject(new Error("too late"));
		assert.equal((await before).kind, "failed", "the caller still gets its answer");
		await settled();
		assert.deepEqual(state(), [false, undefined], "nothing set for the other");
	});

	// The page audit's N2 (contexts report): back on A, A's old spinner and refusal came back.
	it("back on a bell after another (A, B, A) shows nothing of the earlier visit, and is not busy by it", async () => {
		await open(bell);
		const [early, again] = [deferred(), deferred()];
		rings.push(early, again);
		const first = ring();
		await waitFor(() => assert.equal(shown!.action.pending, true));
		show(other);
		await waitFor(() => assert.equal(shown!.thing, other));
		show(bell);
		await waitFor(() => assert.equal(shown!.thing, bell));
		assert.deepEqual(state(), [false, undefined], "no old spinner while the earlier call is still out");
		const second = ring();
		await waitFor(() => assert.equal(shown!.action.pending, true, "the new visit runs: not busy by the old call"));
		early.reject(new Error("old refusal"));
		assert.equal((await first).kind, "failed");
		await settled();
		assert.deepEqual(state(), [true, undefined], "the earlier visit's refusal sets nothing");
		again.resolve(2);
		assert.deepEqual(await second, { kind: "done", value: 2 });
		await waitFor(() => assert.deepEqual(state(), [false, undefined]));
	});

	// Page audit (api-astra): a late start from A's saved callback replaced B's state, B looked idle, its refusal lost.
	it("a late start of an earlier visit answers its caller and leaves the visit shown now alone", async () => {
		await open(bell);
		const runA = shown!.action.run;
		show(other);
		await waitFor(() => assert.equal(shown!.thing, other));
		const [onOther, lateA] = [deferred(), deferred()];
		rings.push(onOther, lateA);
		const b = ring();
		await waitFor(() => assert.equal(shown!.action.pending, true));
		const a = runA((ctx) => callRing(ctx));
		lateA.resolve(9);
		assert.deepEqual(await a, { kind: "done", value: 9 }, "the late start runs and answers its caller");
		await settled();
		assert.equal(shown!.action.pending, true, "B's call still shows");
		onOther.reject(new Error("B refused"));
		const refused = await b;
		const words = refused.kind === "failed" ? refused.error : "";
		await waitFor(() => assert.deepEqual(state(), [false, words], "B's refusal shows"));
	});

	it("takes any snapshot as the object: a tick snapshot owns as held does, another bell through it starts clean", async () => {
		await open(bell, "tick");
		const late = deferred();
		rings.push(late);
		const before = ring();
		await waitFor(() => assert.equal(shown!.action.pending, true));
		show(other, "tick");
		await waitFor(() => assert.equal(shown!.thing, other));
		assert.deepEqual(state(), [false, undefined], "clean for the other bell");
		late.resolve(1);
		await before;
		show(bell, "plain");
		await waitFor(() => assert.equal(shown!.thing, bell));
		const through = deferred();
		rings.push(through);
		const plain = ring();
		await waitFor(() => assert.equal(shown!.action.pending, true, "held.plain names the bell too"));
		through.resolve(2);
		assert.deepEqual(await plain, { kind: "done", value: 2 });
	});

	it("takes a spread copy, made anew at every render, as the same object: one visit across its renders", async () => {
		await open(bell, "spread");
		const [first, second] = [deferred(), deferred()];
		rings.push(first, second);
		const one = ring();
		await waitFor(() => assert.equal(shown!.action.pending, true));
		// A render with a new copy: the same visit, so its call still shows and makes a second one busy.
		show(bell, "spread");
		await settled();
		assert.equal(shown!.action.pending, true);
		assert.deepEqual(await ring(), { kind: "busy" });
		first.resolve(1);
		assert.deepEqual(await one, { kind: "done", value: 1 });
		await waitFor(() => assert.equal(shown!.action.pending, false));
	});

	it("keeps the object held while a call is out: past its view's end and a drain, then it lingers as any", async () => {
		const p = await open(bell);
		const store = heldStoreOf(p.host);
		const key = paramsKey({ workspace: webshop, thing: bell });
		const out = deferred();
		rings.push(out);
		const call = ring();
		await waitFor(() => assert.equal(shown!.action.pending, true));
		p.render(<p>elsewhere</p>);
		await p.screen.findByText("elsewhere");
		// The holders gave their takes back (their effects' cleanup ran).
		await settled();
		store.drain();
		const ref = store.peek(BellKind.contract, key);
		assert.ok(ref !== undefined, "still filed: the call keeps it");
		assert.equal(ref.state.value.kind, "live");
		out.resolve(5);
		assert.deepEqual(await call, { kind: "done", value: 5 }, "the call settles, its view gone");
		assert.equal(store.lingering, 1, "given back: it lingers as a reference just left");
		store.drain();
		assert.ok(store.peek(BellKind.contract, key) === undefined, "released by the next drain");
	});

	it("takes snapshots only: held.data names no object (type checks; never run)", () => {
		const check = (held: Held<typeof BellKind.contract>) => {
			useAction(held);
			useAction(held.plain);
			useAction({ ...held.can.pull! });
			// @ts-expect-error `held.data` is no snapshot of the object: it names nothing.
			useAction(held.data);
		};
		assert.equal(typeof check, "function");
	});

	it("keeps nothing for a component's own calls (useAction())", async () => {
		const p = await open(bell, "own");
		const store = heldStoreOf(p.host);
		const key = paramsKey({ workspace: webshop, thing: bell });
		const out = deferred();
		rings.push(out);
		const call = ring();
		await waitFor(() => assert.equal(shown!.action.pending, true));
		p.render(<p>elsewhere</p>);
		await p.screen.findByText("elsewhere");
		await settled();
		store.drain();
		assert.ok(store.peek(BellKind.contract, key) === undefined, "released: no call kept it");
		out.resolve(1);
		await call;
	});
});
