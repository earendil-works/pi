// A component's calls (`useAction`, `src/api/v1/web/action.ts`) on page stand-ins, rendered under StrictMode: `run`
// answers the call's `Result` (its value, or its refusal in the reader's words) and never throws or rejects, a call
// throwing before its first `await` included, and an error with no text of its own (the base's fallback words); `run`
// takes one call at a time (a second one while a call is out answers `busy` at once, two in one handler too, reported
// once per visit where it was called), while `overlap` runs calls meant to overlap and is never refused; `pending`
// stays while a call is out, a refusal is kept as `error` until the next call; the calls belong to the object any
// snapshot of it names (`held`, `held.can.<tick>`, `held.plain`, a spread copy: one object), so a component shown for
// another bell starts clean and a call of the bell before still answers its caller but sets nothing shown now; back on
// the first bell after another (A, B, A) nothing of the earlier visit shows or makes the new one busy (also across two
// synchronous commits and a redirect straight back), and a late start of the earlier visit leaves the new one's state
// alone; a call out keeps its object held past its view's end and the page's eviction (`drain`) until it settles, then
// the object lingers as any just left (also at the last of two calls, the last refused); a component's own calls
// (`useAction()`) keep nothing. A change of object renders nothing more than that change (its hold's first answer, a
// switch of bells: as often as a twin without `useAction`); a transition render that changed the object and was
// abandoned leaves the visit as it was; a call a child starts in its layout effect at the change belongs to the new
// visit, also beside a saved call of the visit before (started in that layout effect or a synchronous event); a call of
// the visit before renders nothing, settling after the change or started by a child's effect at it (the visit is
// written by a layout effect); the visit before's object is collected once released, a call refused on it or not; a
// parent's and a child's calls on one object hold while a sibling suspends (urgent, in a transition, abandoned).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { type Action, type Held, type Result, useAction, useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import {
	type ReactNode,
	StrictMode,
	Suspense,
	startTransition,
	use,
	useEffect,
	useLayoutEffect,
	useState,
} from "react";
import { flushSync } from "react-dom";
import { RESOURCE } from "../src/api/v1/web/access.ts";
import { heldStoreOf, paramsKey } from "../src/api/v1/web/held-store.ts";
import { BellKind } from "./plugins/hooks-probe/contract.ts";
import { collected } from "./until.ts";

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

/** The latest render's action, the bell it holds and the render's `tick`, as the test reads them. */
let shown: { readonly action: Action; readonly thing: ThingId; readonly tick: number } | undefined;

/** Holds `thing` and keeps its action (naming the bell as `naming` says) where the test reads it. */
function Ringer({ thing, naming, tick }: { readonly thing: ThingId; readonly naming: Naming; readonly tick: number }) {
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
	if (held !== undefined) shown = { action, thing, tick };
	return <p>{hold.kind}</p>;
}

const NO_READ = [] as const;

/** `Ringer` for `thing`, its pull's `ring` what `callRing` calls. */
function Holder({ thing, naming, tick }: { readonly thing: ThingId; readonly naming: Naming; readonly tick: number }) {
	const hold = useThing(BellKind, webshop, thing as typeof bell, NO_READ);
	const pull = hold.kind === "ready" ? hold.held.can.pull : undefined;
	if (pull !== undefined) callRing = (ctx) => pull.ring({}, ctx);
	return <Ringer naming={naming} thing={thing} tick={tick} />;
}

/** Whether the shown tree's effects were cleaned up: set by `Witness`'s cleanup, cleared by its setup. */
let cleanedUp = false;

/** Unmounted with the bells' holders, in the same commit: its cleanup says theirs ran (one pass runs them all). */
function Witness() {
	useEffect(() => {
		cleanedUp = false;
		return () => {
			cleanedUp = true;
		};
	}, []);
	return null;
}

/** Calls the shown bell's `ring` through its held snapshot (set by `Holder`). */
let callRing: (ctx: typeof context) => Promise<number> = () => Promise.reject(new Error("no bell"));

/** A ring of the bell shown now, through its action's `run`. */
function ring(): Promise<Result<number>> {
	return shown!.action.run((ctx) => callRing(ctx));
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

	/** A page holding `thing` through `Holder`, under StrictMode; a busy `run` warns (`busy`: allowed, kept). */
	async function open(thing: ThingId, naming: Naming = "held", busy?: "busy"): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				tree: TREE,
				...(busy === undefined ? {} : { allowWarnings: "a run answering busy is reported once per visit" }),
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

	/** What is shown now, and how many times a tree was rendered. */
	let now: { thing: ThingId; naming: Naming; tick: number } = { thing: bell, naming: "held", tick: 0 };

	/** Shows `thing` on the open page. */
	function show(thing: ThingId, naming: Naming = "held"): void {
		now = { thing, naming, tick: now.tick + 1 };
		page!.render(
			<StrictMode>
				<Holder naming={naming} thing={thing} tick={now.tick} />
				<Witness />
			</StrictMode>,
		);
	}

	/**
	 * Renders what is shown again and waits for its commit: every state update queued before (an earlier call's end)
	 * is in it, so what shows after it is what those updates left.
	 */
	async function committed(): Promise<void> {
		show(now.thing, now.naming);
		const { tick } = now;
		await waitFor(() => assert.equal(shown?.tick, tick));
	}

	/** Leaves the bells: renders something else and waits until the holders' effects were cleaned up. */
	async function away(): Promise<void> {
		page!.render(<p>elsewhere</p>);
		await waitFor(() => assert.ok(cleanedUp, "the holders' effects cleaned up"));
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
		const p = await open(bell, "held", "busy");
		const first = deferred();
		rings.push(first);
		// Two presses in one turn: the second sees the same render.
		const one = ring();
		const two = ring();
		assert.deepEqual(await two, { kind: "busy" }, "a second call while one is out is busy");
		await waitFor(() => assert.equal(shown!.action.pending, true));
		assert.deepEqual(await ring(), { kind: "busy" }, "still busy on a later turn");
		assert.equal(rings.length, 0, "the first call took its ring; no other ran");
		// A busy run is reported where it was called, once for the visit however often it answers busy.
		assert.equal(p.warnings.length, 1, "one busy report for the visit");
		assert.match(
			p.warnings[0]!,
			/pi-roam: ring \(.*action\.test\.tsx:\d+:\d+\): run answered busy: a call of this visit was still out\. A call meant to overlap uses action\.overlap\./,
			"the busy run reported where it was called",
		);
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
		const p = await open(bell, "held", "busy");
		const [first, second] = [deferred(), deferred()];
		rings.push(first, second);
		const one = shown!.action.overlap((ctx) => callRing(ctx));
		const two = shown!.action.overlap((ctx) => callRing(ctx));
		await waitFor(() => assert.equal(rings.length, 0, "overlap ran both: never busy"));
		assert.equal(shown!.action.pending, true);
		assert.deepEqual(p.warnings, [], "overlapping calls report nothing");
		assert.deepEqual(await ring(), { kind: "busy" }, "run waits for nothing: refused while an overlap call is out");
		assert.equal(p.warnings.length, 1, "a run beside them is reported busy");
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
		await committed();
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
		await committed();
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
		await committed();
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
		await open(bell, "spread", "busy");
		const [first, second] = [deferred(), deferred()];
		rings.push(first, second);
		const one = ring();
		await waitFor(() => assert.equal(shown!.action.pending, true));
		// A render with a new copy: the same visit, so its call still shows and makes a second one busy.
		await committed();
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
		await away();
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

	// Astra, ERNDL-1793 round 1: a thrown value whose `message` getter throws escaped before the call ended: the next
	// call said busy and the keep was never given back.
	it("ends a call refused with a value whose text throws when read: the next call runs, the keep is given back", async () => {
		const p = await open(bell);
		const store = heldStoreOf(p.host);
		const key = paramsKey({ workspace: webshop, thing: bell });
		const thrown = Object.defineProperty(new Error(), "message", {
			get() {
				throw new Error("its text unreadable");
			},
		});
		const result = await shown!.action.run(() => Promise.reject(thrown));
		assert.deepEqual(result, { kind: "failed", error: "Something went wrong." });
		const next = deferred();
		rings.push(next);
		const two = ring();
		next.resolve(2);
		assert.deepEqual(await two, { kind: "done", value: 2 }, "the next call runs: not busy");
		await away();
		store.drain();
		assert.ok(store.peek(BellKind.contract, key) === undefined, "released: nothing kept it");
	});

	// Opus, ERNDL-1793 round 1: sites key effects and memos on the answer.
	it("answers the same object across a render while its state stays", async () => {
		await open(bell);
		const before = shown!.action;
		await committed();
		assert.ok(shown!.action === before, "the answer stays the same object while its state does");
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
		await away();
		store.drain();
		assert.ok(store.peek(BellKind.contract, key) === undefined, "released: no call kept it");
		out.resolve(1);
		await call;
	});
});

/** Both bells held, for a view that switches between them in its own state. */
function Both({ view: View }: { readonly view: (props: { one: BellHeld; two: BellHeld }) => ReactNode }) {
	const one = useThing(BellKind, webshop, bell, NO_READ);
	const two = useThing(BellKind, webshop, other, NO_READ);
	return one.kind === "ready" && two.kind === "ready" ? <View one={one.held} two={two.held} /> : null;
}

/** A bell as `Both` hands it on. */
type BellHeld = Held<typeof BellKind.contract>;

/**
 * A page with both bells, their `ring` answering 0 (the cases' calls are their own promises); a busy answer's report
 * is allowed (cases call `run` beside a call out on purpose; the report's own cases count it).
 */
function bellsPage(): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: TREE,
			allowWarnings: "cases call run beside a call out on purpose",
			serve: [
				standIn(BellKind, ({ self }) => ({
					rings: () => self.derive([], () => 0),
					rang: () => self.events(),
					ring: async () => 0,
				})),
			],
		},
		context,
	);
}

// Astra, ERNDL-1793 round 1: visits across synchronous commits and a redirect straight back (both held).
describe("useAction's visits across fast switches, under StrictMode", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	/** The page with both bells, their `ring` answering 0. */
	async function opened(): Promise<PageStandIns> {
		page = await bellsPage();
		return page;
	}

	it("after A, B, A in two synchronous commits, A's new visit is not busy by its earlier call", async () => {
		const p = await opened();
		let go: (step: number) => void = () => {};
		let latest: Action | undefined;
		const first = Promise.withResolvers<number>();
		function View({ one, two }: { one: BellHeld; two: BellHeld }) {
			const [step, setStep] = useState(0);
			const action = useAction(step === 1 ? two : one);
			useLayoutEffect(() => {
				latest = action;
				go = setStep;
			});
			return (
				<button type="button" onClick={() => void action.run(() => first.promise)}>
					{action.pending ? "out" : "send"}
				</button>
			);
		}
		p.render(
			<StrictMode>
				<Both view={View} />
			</StrictMode>,
		);
		await p.user.click(await p.screen.findByText("send"));
		await p.screen.findByText("out");
		flushSync(() => go(1));
		flushSync(() => go(2));
		const result = await latest!.run(() => 42);
		first.resolve(1);
		assert.deepEqual(result, { kind: "done", value: 42 });
	});

	it("on B redirecting straight back to A, A's new visit is not busy by its earlier call", async () => {
		const p = await opened();
		const first = Promise.withResolvers<number>();
		const answered = Promise.withResolvers<string>();
		function View({ one, two }: { one: BellHeld; two: BellHeld }) {
			const [step, setStep] = useState(0);
			const action = useAction(step === 1 ? two : one);
			// Once per step, with the action of that step's render (as the probe that found it).
			// biome-ignore lint/correctness/useExhaustiveDependencies: `action` is read at the step it changed to.
			useLayoutEffect(() => {
				if (step === 1) setStep(2);
				if (step === 2) void action.run(() => 42).then((result) => answered.resolve(result.kind));
			}, [step]);
			return (
				<button
					type="button"
					onClick={() => (step === 0 && !action.pending ? void action.run(() => first.promise) : setStep(1))}
				>
					{action.pending ? "out" : "send"}
				</button>
			);
		}
		p.render(
			<StrictMode>
				<Both view={View} />
			</StrictMode>,
		);
		await p.user.click(await p.screen.findByText("send"));
		await p.user.click(await p.screen.findByText("out"));
		const kind = await answered.promise;
		first.resolve(1);
		assert.equal(kind, "done");
	});
});

/** Sets the `Ticker`'s count: a later commit of the page, so updates queued before it (an effect's) are in by then. */
let tick: (n: number) => void = () => {};

/** Draws its count: the case waits for it to know the page committed what was queued before. */
function Ticker() {
	const [n, setN] = useState(0);
	useLayoutEffect(() => {
		tick = setN;
	}, []);
	return <p>{`tick ${n}`}</p>;
}

/** Commits a tick and waits for it: what was queued before it (a state change in an effect) is committed too. */
async function settled(p: PageStandIns, n: number): Promise<void> {
	tick(n);
	await p.screen.findByText(`tick ${n}`);
}

/** A bell's calls, drawn: counted against `Drawn`, its twin without `useAction`. */
function Calling({ held }: { readonly held: BellHeld }) {
	const action = useAction(held);
	return <p>{action.pending ? "out" : "idle"}</p>;
}

/** `Calling`'s twin without `useAction`. */
function Drawn({ held }: { readonly held: BellHeld }) {
	return <p>{held === undefined ? "none" : "drawn"}</p>;
}

/** Holds the bell itself and names it to `useAction` once ready: counted against `OwnDrawn`. */
function OwnCalling() {
	const hold = useThing(BellKind, webshop, bell, NO_READ);
	useAction(hold.kind === "ready" ? hold.held : undefined);
	return <p>{`calling ${hold.kind}`}</p>;
}

/** `OwnCalling`'s twin without `useAction`. */
function OwnDrawn() {
	const hold = useThing(BellKind, webshop, bell, NO_READ);
	return <p>{`drawn ${hold.kind}`}</p>;
}

// Opus, sessions cut: a reader of A with no member read rendered once more than its twin when A's hold answered, the
// new visit stored by an effect's state change after the commit.
describe("useAction's renders, under StrictMode", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	/** The page with both bells, their `ring` answering 0. */
	async function opened(): Promise<PageStandIns> {
		page = await bellsPage();
		return page;
	}

	it("renders no more than its twin without useAction when its object's hold answers", async () => {
		const p = await opened();
		p.render(
			<>
				<OwnCalling />
				<OwnDrawn />
				<Ticker />
			</>,
		);
		await p.screen.findByText("calling ready");
		await p.screen.findByText("drawn ready");
		await settled(p, 1);
		assert.equal(p.rendered("OwnCalling").length, p.rendered("OwnDrawn").length, "as often as its twin");
		assert.deepEqual(p.errors, []);
	});

	it("renders once per change of object (A, B, A), as its twin", async () => {
		const p = await opened();
		let go: (step: number) => void = () => {};
		function View({ one, two }: { one: BellHeld; two: BellHeld }) {
			const [step, setStep] = useState(0);
			useLayoutEffect(() => {
				go = setStep;
			}, []);
			const held = step === 1 ? two : one;
			return (
				<>
					<Calling held={held} />
					<Drawn held={held} />
				</>
			);
		}
		p.render(
			<>
				<Both view={View} />
				<Ticker />
			</>,
		);
		await p.screen.findByText("idle");
		await settled(p, 1);
		p.rendered("Calling");
		p.rendered("Drawn");
		flushSync(() => go(1));
		flushSync(() => go(2));
		await settled(p, 2);
		assert.equal(p.rendered("Calling").length, 2, "one render per change");
		assert.equal(p.rendered("Drawn").length, 2, "its twin's count");
		assert.deepEqual(p.errors, []);
	});

	it("leaves the visit as it was after a transition render that changed the object and was abandoned", async () => {
		const p = await opened();
		const out = deferred();
		// Never settles: the transition's render that reads it is abandoned, the page keeps what it showed.
		const never = new Promise<void>(() => {});
		let suspended = 0;
		let latest: Action | undefined;
		let go: (target: { readonly bell: 1 | 2; readonly wait: boolean }) => void = () => {};
		function View({ one, two }: { one: BellHeld; two: BellHeld }) {
			const [target, setTarget] = useState<{ readonly bell: 1 | 2; readonly wait: boolean }>({
				bell: 1,
				wait: false,
			});
			const action = useAction(target.bell === 2 ? two : one);
			useLayoutEffect(() => {
				latest = action;
				go = setTarget;
			});
			if (target.wait) {
				suspended += 1;
				use(never);
			}
			return <p>{action.pending ? "out" : "idle"}</p>;
		}
		p.render(<Both view={View} />);
		await p.screen.findByText("idle");
		const call = latest!.run(() => out.promise);
		await p.screen.findByText("out");
		startTransition(() => go({ bell: 2, wait: true }));
		await waitFor(() => assert.ok(suspended > 0, "the transition rendered the other bell"));
		// The committed render's visit, its call still out: the abandoned render stored nothing.
		flushSync(() => go({ bell: 1, wait: false }));
		assert.equal(p.screen.queryByText("out")?.textContent, "out", "the first bell's call still shows");
		assert.deepEqual(await latest!.run(() => 0), { kind: "busy" }, "still its visit: busy");
		out.resolve(1);
		assert.deepEqual(await call, { kind: "done", value: 1 });
		await p.screen.findByText("idle");
	});

	it("takes a call a child starts in its layout effect at the change of object as the new visit's", async () => {
		const p = await opened();
		const out = deferred();
		let go: (step: number) => void = () => {};
		let call: Promise<Result<number>> | undefined;
		// A child's layout effects run before its parent's: the new visit is committed, not written yet.
		function Starter({ action, step }: { readonly action: Action; readonly step: number }) {
			// biome-ignore lint/correctness/useExhaustiveDependencies: once per step, with that step's action.
			useLayoutEffect(() => {
				if (step === 1) call ??= action.run(() => out.promise);
			}, [step]);
			return null;
		}
		function View({ one, two }: { one: BellHeld; two: BellHeld }) {
			const [step, setStep] = useState(0);
			const action = useAction(step === 1 ? two : one);
			useLayoutEffect(() => {
				go = setStep;
			}, []);
			return (
				<>
					<Starter action={action} step={step} />
					<p>{action.pending ? "out" : "idle"}</p>
				</>
			);
		}
		p.render(<Both view={View} />);
		await p.screen.findByText("idle");
		// The layout effect's update commits before flushSync returns.
		flushSync(() => go(1));
		assert.equal(p.screen.queryByText("out")?.textContent, "out", "the new visit's call shows");
		out.resolve(3);
		assert.deepEqual(await call, { kind: "done", value: 3 });
		await p.screen.findByText("idle");
	});
});

// Astra and Opus, round 1 of this hook's committed visit: calls at a commit's edges (before the visit is written, a
// saved one of the visit before), what they render, and what they keep.
describe("useAction's visits at a commit's edges, under StrictMode", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	/** The page with both bells, their `ring` answering 0. */
	async function opened(): Promise<PageStandIns> {
		page = await bellsPage();
		return page;
	}

	for (const by of ["layout effect", "event"] as const)
		it(`keeps the new visit's call when a saved one of the visit before starts beside it, both before the visit is written (a child's ${by})`, async () => {
			const p = await opened();
			const out = deferred();
			let first: Action | undefined;
			let latest: Action | undefined;
			let go = () => {};
			let call: Promise<Result<number>> | undefined;
			let late: Promise<Result<number>> | undefined;
			// A child's layout effect runs before its parent's: the new visit is committed, not written yet.
			function Starter({ action, second }: { readonly action: Action; readonly second: boolean }) {
				useLayoutEffect(() => {
					if (!second) return;
					call = action.run(() => out.promise);
					if (by === "layout effect") late = first!.run(async () => 4);
					else window.dispatchEvent(new Event("save"));
				}, [second, action.run]);
				return null;
			}
			function View({ one, two }: { one: BellHeld; two: BellHeld }) {
				const [second, setSecond] = useState(false);
				const action = useAction(second ? two : one);
				useLayoutEffect(() => {
					latest = action;
					go = () => setSecond(true);
					if (!second) first = action;
				});
				// A listener added once, by the first visit: a synchronous event runs its saved `run`.
				// biome-ignore lint/correctness/useExhaustiveDependencies: the first visit's action, saved on purpose.
				useLayoutEffect(() => {
					const save = () => {
						late = action.run(async () => 4);
					};
					window.addEventListener("save", save);
					return () => window.removeEventListener("save", save);
				}, []);
				return (
					<>
						<Starter action={action} second={second} />
						<p>{`${second ? "B" : "A"} ${action.pending ? "out" : "idle"} ${action.error ?? "-"}`}</p>
					</>
				);
			}
			p.render(<Both view={View} />);
			await p.screen.findByText("A idle -");
			flushSync(() => go());
			assert.equal(p.screen.queryByText("B out -")?.textContent, "B out -", "the new visit's call shows");
			assert.deepEqual(await latest!.run(() => 5), { kind: "busy" }, "and makes it busy");
			assert.deepEqual(await late, { kind: "done", value: 4 }, "the saved call answers its caller");
			out.reject(new Error("B refused"));
			assert.equal((await call)?.kind, "failed");
			await p.screen.findByText("B idle B refused");
		});

	it("renders nothing when a call of the visit before settles", async () => {
		const p = await opened();
		const out = deferred();
		let latest: Action | undefined;
		let go = () => {};
		function Switching({ one, two }: { one: BellHeld; two: BellHeld }) {
			const [second, setSecond] = useState(false);
			const action = useAction(second ? two : one);
			useLayoutEffect(() => {
				latest = action;
				go = () => setSecond(true);
			});
			return <p>{`${second ? "B" : "A"} ${action.pending ? "out" : "idle"}`}</p>;
		}
		p.render(
			<>
				<Both view={Switching} />
				<Ticker />
			</>,
		);
		await p.screen.findByText("A idle");
		const call = latest!.run(() => out.promise);
		await p.screen.findByText("A out");
		flushSync(() => go());
		await settled(p, 1);
		p.rendered("Switching");
		out.reject(new Error("too late"));
		assert.equal((await call).kind, "failed", "it answers its caller");
		await settled(p, 2);
		assert.equal(p.rendered("Switching").length, 0, "nothing of the visit shown changed");
		assert.equal(p.screen.queryByText("B idle")?.textContent, "B idle");
	});

	// The visit is written by a layout effect: a child's (passive) effect, which runs after every layout effect of the
	// commit, already finds the new one, so a saved call of the visit before sets nothing.
	it("renders nothing for a saved call of the visit before that a child's effect starts at the change", async () => {
		const p = await opened();
		const out = deferred();
		let first: Action | undefined;
		let go = () => {};
		let late: Promise<Result<number>> | undefined;
		function Saver({ second }: { readonly second: boolean }) {
			useEffect(() => {
				if (second) late = first!.run(() => out.promise);
			}, [second]);
			return null;
		}
		function View({ one, two }: { one: BellHeld; two: BellHeld }) {
			const [second, setSecond] = useState(false);
			const action = useAction(second ? two : one);
			useLayoutEffect(() => {
				go = () => setSecond(true);
				if (!second) first = action;
			});
			return (
				<>
					<Saver second={second} />
					<p>{`${second ? "B" : "A"} ${action.pending ? "out" : "idle"}`}</p>
				</>
			);
		}
		p.render(
			<>
				<Both view={View} />
				<Ticker />
			</>,
		);
		await p.screen.findByText("A idle");
		await settled(p, 1);
		p.rendered("View");
		flushSync(() => go());
		await settled(p, 2);
		assert.equal(p.rendered("View").length, 1, "the change alone");
		out.resolve(4);
		assert.deepEqual(await late, { kind: "done", value: 4 }, "the saved call answers its caller");
		await settled(p, 3);
		assert.equal(p.rendered("View").length, 0, "its end renders nothing either");
	});

	for (const called of [false, true])
		it(`lets go of the visit before's object once the page released it (${called ? "a call refused on it" : "no call on it"})`, async () => {
			const p = await opened();
			const store = heldStoreOf(p.host);
			let latest: Action | undefined;
			let go: (step: number) => void = () => {};
			function Starting() {
				const [step, setStep] = useState(0);
				const hold = useThing(BellKind, webshop, step === 0 ? bell : other, NO_READ);
				const action = useAction(hold.kind === "ready" ? hold.held : undefined);
				useLayoutEffect(() => {
					latest = action;
					go = setStep;
				});
				return <p>{`${step} ${hold.kind} ${action.error ?? "-"}`}</p>;
			}
			p.render(<Starting />);
			await p.screen.findByText("0 ready -");
			const key = paramsKey({ workspace: webshop, thing: bell });
			const weak = new WeakRef(store.peek(BellKind.contract, key)!);
			if (called) {
				await latest!.run(() => {
					throw new Error("refused");
				});
				await p.screen.findByText("0 ready refused");
			}
			flushSync(() => go(1));
			await p.screen.findByText("1 ready -");
			// More commits: React's spare copy of the component (its fiber before) holds the first bell's state no more.
			for (const step of [2, 3, 4]) flushSync(() => go(step));
			store.drain();
			assert.ok(store.peek(BellKind.contract, key) === undefined, "released");
			assert.ok(await collected([weak]), "collected while the component stays on the other bell");
		});

	for (const mode of ["urgent", "transition", "abandoned"] as const)
		it(`keeps a parent's and a child's calls on one object while a sibling suspends (${mode})`, async () => {
			const p = await opened();
			const gate = Promise.withResolvers<void>();
			const entered = Promise.withResolvers<void>();
			const parentCall = deferred();
			const childCall = deferred();
			const nextCall = deferred();
			let latest: Action | undefined;
			let young: Action | undefined;
			let go: (step: number) => void = () => {};
			let replayed = 0;
			let called = 0;
			function Nested({ held, initial }: { readonly held: BellHeld; readonly initial: BellHeld }) {
				const child = useAction(held);
				useLayoutEffect(() => {
					young = child;
				});
				// biome-ignore lint/correctness/useExhaustiveDependencies: once per visit (its `run`), as a child's mount.
				useLayoutEffect(() => {
					replayed++;
					if (held === initial)
						void child.run(() => {
							called++;
							return childCall.promise;
						});
				}, [child.run]);
				return <span>{`child ${child.pending}`}</span>;
			}
			function Parent({ held, initial }: { readonly held: BellHeld; readonly initial: BellHeld }) {
				const action = useAction(held);
				useLayoutEffect(() => {
					latest = action;
				});
				return (
					<>
						<Nested held={held} initial={initial} />
						<div>{`parent ${action.pending}`}</div>
					</>
				);
			}
			function Sibling({ step }: { readonly step: number }) {
				if (step === 1) {
					entered.resolve();
					use(gate.promise);
				}
				return <b>{`step ${step}`}</b>;
			}
			function View({ one, two }: { one: BellHeld; two: BellHeld }) {
				const [step, setStep] = useState(0);
				useLayoutEffect(() => {
					go = setStep;
				}, []);
				return (
					<Suspense fallback={<p>wait</p>}>
						<Parent held={step === 1 ? two : one} initial={one} />
						<Sibling step={step} />
					</Suspense>
				);
			}
			p.render(<Both view={View} />);
			await p.screen.findByText("child true");
			assert.ok(replayed >= 2, "StrictMode replayed the child's layout effect");
			assert.equal(called, 1, "the replay's second run was busy");
			const first = latest!;
			const work = first.run(() => parentCall.promise);
			await p.screen.findByText("parent true");
			if (mode === "urgent") flushSync(() => go(1));
			else startTransition(() => go(1));
			await entered.promise;
			if (mode === "urgent") await p.screen.findByText("wait");
			assert.deepEqual(await latest!.run(() => 0), { kind: "busy" }, "the parent's visit is the first bell's");
			assert.deepEqual(await young!.run(() => 0), { kind: "busy" }, "the child's too");
			if (mode === "abandoned") {
				flushSync(() => go(2));
				gate.resolve();
				await p.screen.findByText("step 2");
				assert.equal(latest!.run, first.run, "the first bell's visit, never left");
				assert.equal(latest!.pending, true);
				assert.equal(young!.pending, true);
			} else {
				gate.resolve();
				await p.screen.findByText("step 1");
				assert.equal(latest!.pending, false, "the other bell's visit: clean");
				assert.equal(young!.pending, false);
				const fresh = latest!.overlap(() => nextCall.promise);
				await p.screen.findByText("parent true");
				assert.deepEqual(await latest!.run(() => 0), { kind: "busy" });
				assert.deepEqual(await young!.run(() => 3), { kind: "done", value: 3 }, "the child's own visit");
				flushSync(() => go(2));
				await p.screen.findByText("step 2");
				assert.equal(latest!.pending, false, "back on the first bell: a new visit, clean");
				assert.notEqual(latest!.run, first.run);
				nextCall.reject(new Error("late"));
				assert.equal((await fresh).kind, "failed");
				assert.deepEqual(await latest!.run(() => 5), { kind: "done", value: 5 });
			}
			parentCall.reject(new Error("first refused"));
			childCall.resolve(9);
			await work;
			await p.screen.findByText("child false");
			await p.screen.findByText("parent false");
			assert.equal(latest!.error, mode === "abandoned" ? "first refused" : undefined);
			assert.deepEqual(p.errors, []);
		});

	it("gives its object back at the last of two calls, after the view's end and a drain, the last refused", async () => {
		const p = await opened();
		const store = heldStoreOf(p.host);
		const [first, last] = [deferred(), deferred()];
		let latest: Action | undefined;
		function View({ one }: { one: BellHeld }) {
			const action = useAction(one);
			useLayoutEffect(() => {
				latest = action;
			});
			return <div>{`pending ${action.pending}`}</div>;
		}
		p.render(<Both view={View} />);
		await p.screen.findByText("pending false");
		const key = paramsKey({ workspace: webshop, thing: bell });
		const one = latest!.run(() => first.promise);
		const two = latest!.overlap(() => last.promise);
		assert.deepEqual(await latest!.run(() => 0), { kind: "busy" });
		await p.screen.findByText("pending true");
		const unmounted = Promise.withResolvers<void>();
		function Away() {
			useEffect(() => unmounted.resolve(), []);
			return null;
		}
		p.render(<Away />);
		await unmounted.promise;
		first.resolve(42);
		assert.deepEqual(await one, { kind: "done", value: 42 });
		store.drain();
		assert.equal(store.peek(BellKind.contract, key)?.state.value.kind, "live", "the last call keeps it");
		last.reject(new Error("late"));
		assert.deepEqual(await two, { kind: "failed", error: "late" });
		store.drain();
		assert.ok(store.peek(BellKind.contract, key) === undefined, "given back at the last call's end");
		assert.deepEqual(p.errors, []);
	});
});

// M3 review (Astra must 2): the busy report remembered the last visit that warned, so a saved callback of an earlier
// visit warned again (seven warnings for three visits), and it kept that visit's object until another warned.
describe("useAction's busy report, per visit", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	/** The page with both bells, their `ring` answering 0, busy reports allowed and kept. */
	async function opened(): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				tree: TREE,
				allowWarnings: "a run answering busy is reported once per visit",
				serve: [
					standIn(BellKind, ({ self }) => ({
						rings: () => self.derive([], () => 0),
						rang: () => self.events(),
						ring: async () => 0,
					})),
				],
			},
			context,
		);
		return page;
	}

	it("reports once per visit, a saved callback of an earlier visit for its own: three visits, three reports", async () => {
		const p = await opened();
		let go: (step: number) => void = () => {};
		let latest: Action["run"] | undefined;
		function View({ one, two }: { one: BellHeld; two: BellHeld }) {
			const [step, setStep] = useState(0);
			const action = useAction(step === 1 ? two : one);
			useLayoutEffect(() => {
				go = setStep;
				latest = action.run;
			});
			return <p>visit {step}</p>;
		}
		p.render(<Both view={View} />);
		await p.screen.findByText("visit 0");
		const [first, second, third] = [deferred(), deferred(), deferred()];
		const busy = async (run: Action["run"]) => assert.equal((await run(() => 0)).kind, "busy");
		const runA = latest!;
		const a = runA(() => first.promise);
		await busy(runA);
		flushSync(() => go(1));
		const runB = latest!;
		const b = runB(() => second.promise);
		await busy(runB);
		await busy(runA);
		await busy(runB);
		flushSync(() => go(2));
		const runC = latest!;
		const c = runC(() => third.promise);
		await busy(runC);
		await busy(runA);
		await busy(runC);
		first.resolve(1);
		second.resolve(2);
		third.resolve(3);
		assert.deepEqual(
			(await Promise.all([a, b, c])).map((result) => result.kind),
			["done", "done", "done"],
		);
		assert.equal(p.warnings.length, 3, "one report per visit, a saved callback's for its own");
	});

	it("keeps no visit's object once the visit is gone, a busy answer reported or not", async () => {
		const p = await opened();
		let owner: WeakRef<object> | undefined;
		let latest: Action["run"] | undefined;
		function Single({ thing, n }: { readonly thing: typeof bell; readonly n: number }) {
			const hold = useThing(BellKind, webshop, thing, NO_READ);
			const action = useAction(hold.kind === "ready" ? hold.held : undefined);
			useLayoutEffect(() => {
				if (hold.kind === "ready" && thing === bell) owner = new WeakRef(hold.held[RESOURCE]);
				latest = action.run;
			});
			return (
				<p>
					{thing}:{hold.kind}:{n}
				</p>
			);
		}
		p.render(<Single n={0} thing={bell} />);
		await p.screen.findByText(`${bell}:ready:0`);
		const first = deferred();
		const one = latest!(() => first.promise);
		assert.equal((await latest!(() => 0)).kind, "busy");
		first.resolve(1);
		await one;
		p.render(<Single n={1} thing={other} />);
		await p.screen.findByText(`${other}:ready:1`);
		const store = heldStoreOf(p.host);
		store.drain();
		assert.equal(store.peek(BellKind.contract, paramsKey({ workspace: webshop, thing: bell })), undefined);
		for (let n = 2; n < 10; n++) flushSync(() => p.render(<Single n={n} thing={other} />));
		assert.equal(await collected([owner!]), true, "the first bell's object, its visit gone");
	});
});
