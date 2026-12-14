// A component's calls (`useAction`, `src/api/v1/web/action.ts`) on page stand-ins: `run` answers the call's `Result`
// (its value, or its refusal in the reader's words) and never throws or rejects, a call throwing before its first
// `await` included, which ends as a refusal; `pending` stays while any call is out (until the last of overlapping
// calls), a refusal is kept as `error` until the next call; the state belongs to the resource the held thing was made
// of, so a component shown for another bell starts clean and a call of the bell before still answers its caller but
// sets nothing shown now; back on the first bell after another (A, B, A), a call of the earlier visit ends nothing of
// the new visit's.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace, standIn } from "@earendil-works/p4/v1/testing/page";
import { type Action, type Result, useAction, useThing } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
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
type Deferred = { readonly promise: Promise<number>; resolve(n: number): void; reject(error: Error): void };

/** A promise the test resolves or rejects. */
function deferred(): Deferred {
	let resolve = (_n: number) => {};
	let reject = (_error: Error) => {};
	const promise = new Promise<number>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
}

/** The rings the stand-in server answers, in order: each `ring` takes the next. */
const rings: Deferred[] = [];

/** The latest render's action and the bell it holds, as the test reads them. */
let shown: { readonly action: Action; readonly thing: ThingId } | undefined;

/** Holds `thing` and keeps its action where the test reads it. */
function Ringer({ thing }: { readonly thing: ThingId }) {
	const held = useThing(BellKind, webshop, thing as typeof bell, NO_READ);
	const action = useAction(held.kind === "ready" ? held.held : undefined);
	if (held.kind === "ready") shown = { action, thing };
	return <p>{held.kind}</p>;
}

const NO_READ = [] as const;

/** A ring of the bell shown now, through its action. */
function ring(): Promise<Result<number>> {
	return shown!.action.run((ctx) => callRing(ctx));
}

/** Calls the shown bell's `ring` through its held snapshot (set by `Holder`). */
let callRing: (ctx: typeof context) => Promise<number> = () => Promise.reject(new Error("no bell"));

describe("useAction on page stand-ins", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		rings.length = 0;
		shown = undefined;
		await page?.close(context);
	});

	/** A page holding `thing`, its pull's `ring` what `callRing` calls. */
	async function open(thing: ThingId): Promise<PageStandIns> {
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
		page.render(<Holder thing={thing} />);
		await page.screen.findByText("ready");
		return page;
	}

	it("answers the value, keeps pending until the last of two overlapping calls, a refusal as error until the next", async () => {
		await open(bell);
		const [first, second] = [deferred(), deferred()];
		rings.push(first, second);
		const one = ring();
		const two = ring();
		await waitFor(() => assert.equal(shown!.action.pending, true));
		second.reject(new Error("too loud"));
		const refused = await two;
		assert.equal(refused.kind, "failed");
		const words = refused.kind === "failed" ? refused.error : "";
		await waitFor(() => assert.equal(shown!.action.error, words));
		assert.equal(shown!.action.pending, true, "the first call is still out");
		first.resolve(7);
		assert.deepEqual(await one, { kind: "done", value: 7 });
		await waitFor(() => assert.equal(shown!.action.pending, false));
		assert.equal(shown!.action.error, words, "kept until the next call");
		const third = deferred();
		rings.push(third);
		const three = ring();
		await waitFor(() => assert.deepEqual([shown!.action.pending, shown!.action.error], [true, undefined]));
		third.resolve(8);
		assert.deepEqual(await three, { kind: "done", value: 8 });
		await waitFor(() => assert.equal(shown!.action.pending, false));
	});

	it("answers a call that throws before its first await as a refusal, and ends it", async () => {
		await open(bell);
		const result = await shown!.action.run(() => {
			throw new Error("thrown at once");
		});
		assert.equal(result.kind, "failed");
		const words = result.kind === "failed" ? result.error : "";
		await waitFor(() => assert.deepEqual([shown!.action.pending, shown!.action.error], [false, words]));
	});

	it("starts clean for another bell; the call of the bell before answers its caller and sets nothing shown now", async () => {
		const p = await open(bell);
		const late = deferred();
		rings.push(late);
		const before = ring();
		await waitFor(() => assert.equal(shown!.action.pending, true));
		p.render(<Holder thing={other} />);
		await waitFor(() => assert.equal(shown!.thing, other));
		assert.deepEqual([shown!.action.pending, shown!.action.error], [false, undefined], "clean for the other bell");
		late.reject(new Error("too late"));
		assert.equal((await before).kind, "failed", "the caller still gets its answer");
		await new Promise((resolve) => setTimeout(resolve, 50));
		assert.deepEqual([shown!.action.pending, shown!.action.error], [false, undefined], "nothing set for the other");
	});

	// Astra, ERNDL-1744 review round 1: back on the first bell, its earlier call ended the new call's count.
	it("back on a bell after another (A, B, A), a call of the earlier visit ends nothing of the new one", async () => {
		const p = await open(bell);
		const [early, onOther, late] = [deferred(), deferred(), deferred()];
		rings.push(early, onOther, late);
		const first = ring();
		await waitFor(() => assert.equal(shown!.action.pending, true));
		p.render(<Holder thing={other} />);
		await waitFor(() => assert.equal(shown!.thing, other));
		const second = ring();
		await waitFor(() => assert.equal(shown!.action.pending, true));
		p.render(<Holder thing={bell} />);
		await waitFor(() => assert.equal(shown!.thing, bell));
		const third = ring();
		await waitFor(() => assert.equal(shown!.action.pending, true));
		early.resolve(1);
		await first;
		await new Promise((resolve) => setTimeout(resolve, 50));
		assert.equal(shown!.action.pending, true, "the new visit's call is still out");
		late.resolve(3);
		await third;
		await waitFor(() => assert.equal(shown!.action.pending, false));
		onOther.resolve(2);
		await second;
		await new Promise((resolve) => setTimeout(resolve, 50));
		assert.deepEqual(
			[shown!.action.pending, shown!.action.error],
			[false, undefined],
			"the other bell's end sets nothing",
		);
	});
});

/** `Ringer` for `thing`, its pull's `ring` what `callRing` calls. */
function Holder({ thing }: { readonly thing: ThingId }) {
	const held = useThing(BellKind, webshop, thing as typeof bell, NO_READ);
	const pull = held.kind === "ready" ? held.held.can.pull : undefined;
	if (pull !== undefined) callRing = (ctx) => pull.ring({}, ctx);
	return <Ringer thing={thing} />;
}
