// `useHeld`'s store (`src/api/v1/web/held-store.ts`), on a real host: two takes of one contract and params get one
// reference and one object; one giving back keeps it; with no user it lingers, and a take inside the linger gets the
// same reference with no new object; after the linger it is released and filed no more; a call out on a reference
// (`keep`) keeps it past the linger, the cap and a drain until its give, then it lingers (nothing for a reference filed
// no more or in another store); past the cap the oldest
// lingering reference is released at the turn's end (a burst giving back and taking again keeps every reference), a
// take of a lingering one takes it off the lingering list, and references in use never count; drained, every lingering
// reference is released at once (one in use stays); other params hold apart; a reference that ended is left to its
// users and the next take holds anew; the store of a host goes with its host; an ended reference (released, its host
// closed) leaves at once, a lingering one released and another's live lease untouched; a hold the host refuses is a
// refusal: readers that come while one reads it share it (one attempt, one fresh refusal), and once none reads it the
// next reader attempts anew (each episode fresh). A take's `follow` leaves with its hold (the reference goes live with
// the member); a reference follows the union of what its takes named until it is released (a holder's give, a take
// naming nothing let go of nothing; a take naming more, one `follow` for the union); lingering, it keeps following with
// no message, writes reaching it; a take within the linger reads at once and sends nothing; a member a reader watched
// without naming it goes with the screen; released, nothing is kept. A plugin apply (the host's `reloadState` moving)
// releases every lingering reference at each move, one in use staying live and followed; one taken last before the
// apply ended goes at the turn's end of its last give (a late call's too) unless taken again in that turn, then lingers
// as any; a retired generation's contract, lingering at the apply or kept by a call across it, is collected. In a
// browser, on the base probe
// (`test/plugins/base-probe/`): two components holding one `Counter` through `useHeld` share one object; both unmounted
// and mounted again within the linger, the page holds no new one; two readers of one refused hold make one attempt and
// one report (a reader moved under another host: `held-hooks.test.tsx`).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ReloadState, reloadState } from "@earendil-works/chord";
import {
	binaryCodec,
	constant,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	int,
	memoryLinkPair,
	method,
	type PiRoamPrincipal,
	plugin,
	Server,
	str,
	until,
	whileFollowed,
} from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, ids, openPage, within } from "@earendil-works/pi-roam/v1/testing";
import { HELD_LINGER_CAP, HeldStore, heldStoreOf, type Reloads, type Taken } from "../src/api/v1/web/held-store.ts";
import { collected, eventually } from "./until.ts";

const testNames = plugin("test");

/** An object per `id`, its state the number of objects made so far. */
const Counted = testNames.remote("counted", {
	version: 1,
	params: { id: str() },
	hostAddress: () => Server(),
	state: { made: int() },
});

/** A host serving `Counted`, and how many objects it made. */
async function counting(t: { after(fn: () => unknown): void }) {
	const host = createHost<PiRoamPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
	t.after(() => host.close(context));
	const made = { count: 0 };
	const facet = defineFacet((served) =>
		served.serve(Counted, () => {
			made.count += 1;
			return { made: constant(made.count) };
		}),
	);
	await host.load([{ name: "counted", facet }], context);
	return { host, made };
}

/** Takes `Counted { id }` and waits until its object is made. */
async function take(store: HeldStore, id: string) {
	const taken = store.take(Counted, { id }, id);
	if (taken.kind !== "held") throw taken.error;
	await until(taken.ref.state, (state) => state.kind === "live", within(`${id} live`, context));
	return taken;
}

describe("held references", () => {
	it("two takes of one contract and params share one reference and one object", async (t) => {
		const { host, made } = await counting(t);
		const store = new HeldStore(host, reloadState(host), { lingerMs: 500, cap: 4 });
		const a = await take(store, "x");
		const b = await take(store, "x");
		assert.equal(a.ref, b.ref);
		assert.equal(made.count, 1);
		a.give();
		assert.equal(store.lingering, 0, "still used by the other");
		assert.equal(store.peek(Counted, "x"), a.ref);
		b.give();
		a.give();
		assert.equal(store.lingering, 1, "a second give of one take counts once");
	});

	it("lingers with no user: a take inside the linger gets the same reference, after it the reference is released", async (t) => {
		const { host, made } = await counting(t);
		const store = new HeldStore(host, reloadState(host), { lingerMs: 200, cap: 4 });
		const first = await take(store, "x");
		first.give();
		assert.equal(store.lingering, 1);
		const again = await take(store, "x");
		assert.equal(again.ref, first.ref);
		assert.equal(made.count, 1, "no new object inside the linger");
		assert.equal(store.lingering, 0);
		again.give();
		// The release ends the reference's watches, so its end is looked for, not watched.
		await eventually(
			() => again.ref.state.value.kind,
			(kind) => kind === "ended",
		);
		assert.equal(store.peek(Counted, "x"), undefined);
		assert.equal(store.lingering, 0);
		const fresh = await take(store, "x");
		assert.notEqual(fresh.ref, first.ref);
		assert.equal(made.count, 2);
		fresh.give();
	});

	it("past the cap the oldest lingering reference is released at the turn's end; references in use never count", async (t) => {
		const { host } = await counting(t);
		const store = new HeldStore(host, reloadState(host), { lingerMs: 2_000, cap: HELD_LINGER_CAP });
		const used = await take(store, "in-use");
		const taken: Extract<Taken<typeof Counted>, { kind: "held" }>[] = [];
		for (let i = 0; i < HELD_LINGER_CAP + 1; i++) taken.push(await take(store, `n${i}`));
		for (const one of taken) one.give();
		await eventually(
			() => taken[0]!.ref.state.value.kind,
			(kind) => kind === "ended",
		);
		assert.equal(store.lingering, HELD_LINGER_CAP);
		for (const one of taken.slice(1)) assert.equal(one.ref.state.value.kind, "live");
		assert.equal(used.ref.state.value.kind, "live", "in use: never counted, never released");
		// A take of a lingering one takes it off the lingering list: the next give back lingers without releasing.
		const back = await take(store, "n1");
		assert.equal(store.lingering, HELD_LINGER_CAP - 1);
		back.give();
		assert.equal(store.lingering, HELD_LINGER_CAP);
		assert.equal(taken[2]!.ref.state.value.kind, "live", "the cap was not passed");
		// Giving back the one in use makes it lingering too, past the cap: the oldest lingering (n2) goes.
		used.give();
		await eventually(
			() => taken[2]!.ref.state.value.kind,
			(kind) => kind === "ended",
		);
		assert.equal(used.ref.state.value.kind, "live");
	});

	it("keeps a reference while a call is out: off the linger and out of the cap; its give lingers it again, once", async (t) => {
		const { host } = await counting(t);
		const store = new HeldStore(host, reloadState(host), { lingerMs: 2_000, cap: 1 });
		const kept = await take(store, "kept");
		kept.give();
		assert.equal(store.lingering, 1);
		const give = store.keep(kept.ref);
		assert.equal(store.lingering, 0, "a call out uses it: it lingers no more");
		const other = await take(store, "other");
		const more = await take(store, "more");
		other.give();
		more.give();
		await eventually(
			() => other.ref.state.value.kind,
			(kind) => kind === "ended",
		);
		store.drain();
		assert.equal(store.peek(Counted, "kept"), kept.ref, "neither the cap nor a drain releases a kept one");
		const second = store.keep(kept.ref);
		give();
		give();
		assert.equal(store.lingering, 0, "one give per keep: the second keep still holds it");
		second();
		assert.equal(store.lingering, 1, "given back: it lingers as any reference just left");
		store.drain();
		assert.equal(store.peek(Counted, "kept"), undefined);
	});

	it("keeps nothing for a reference filed no more (released) or never (another store's)", async (t) => {
		const { host } = await counting(t);
		const store = new HeldStore(host, reloadState(host), { lingerMs: 2_000, cap: 4 });
		const gone = await take(store, "gone");
		gone.give();
		store.drain();
		store.keep(gone.ref)();
		assert.equal(store.lingering, 0);
		assert.equal(store.peek(Counted, "gone"), undefined, "nothing filed again");
		const elsewhere = new HeldStore(host, reloadState(host), { lingerMs: 2_000, cap: 4 });
		const theirs = await take(elsewhere, "theirs");
		store.keep(theirs.ref)();
		assert.equal(elsewhere.lingering, 0, "the other store's take untouched");
		assert.equal(store.peek(Counted, "theirs"), undefined);
		theirs.give();
	});

	it("keeps the cap once per turn: a burst giving back past it and taking again finds every reference", async (t) => {
		const { host, made } = await counting(t);
		const store = new HeldStore(host, reloadState(host), { lingerMs: 30_000, cap: 4 });
		const taken: Extract<Taken<typeof Counted>, { kind: "held" }>[] = [];
		for (let i = 0; i < 6; i++) taken.push(await take(store, `n${i}`));
		// Six given back and taken again in one turn (StrictMode's replayed mount): each taken from the linger.
		for (const one of taken) one.give();
		assert.equal(store.lingering, 6, "within the turn the cap waits");
		const again = taken.map((_, i) => store.take(Counted, { id: `n${i}` }, `n${i}`));
		await Promise.resolve();
		assert.equal(store.lingering, 0);
		assert.equal(made.count, 6, "no reference held anew");
		for (const [i, one] of again.entries()) {
			assert.equal(one.kind === "held" ? one.ref : undefined, taken[i]!.ref);
			one.give();
		}
		// Given back for good: at the turn's end the oldest two go, four linger.
		await eventually(
			() => store.lingering,
			(lingering) => lingering === 4,
		);
		assert.deepEqual(
			["n0", "n1", "n2"].map((id) => store.peek(Counted, id) !== undefined),
			[false, false, true],
			"the oldest two released",
		);
	});

	it("an ended reference leaves at once: nothing peeks it, none lingers; another's live lease stays", async (t) => {
		const { host } = await counting(t);
		const store = new HeldStore(host, reloadState(host), { lingerMs: 30_000, cap: 32 });
		const kept = await take(store, "kept");
		const gone = await take(store, "gone");
		gone.give();
		assert.equal(store.lingering, 1);
		gone.ref.release();
		await eventually(
			() => ({ peeked: store.peek(Counted, "gone"), lingering: store.lingering }),
			({ peeked, lingering }) => peeked === undefined && lingering === 0,
		);
		assert.equal(kept.ref.state.value.kind, "live", "another's lease is not ended");
		assert.equal(store.peek(Counted, "kept"), kept.ref);
		kept.give();
	});

	// A host closed in the turn its references were taken and given, before their state watches start: each watch's
	// end still files its entry out.
	for (const count of [1, 48])
		it(`a host closed before ${count} references' state watches start leaves none to peek`, async (t) => {
			const { host } = await counting(t);
			const store = new HeldStore(host, reloadState(host), { lingerMs: 30_000, cap: 32 });
			const ids = Array.from({ length: count }, (_, at) => `id${at}`);
			const taken = ids.map((id) => {
				const one = store.take(Counted, { id }, id);
				if (one.kind !== "held") throw one.error;
				return one;
			});
			for (const one of taken) one.give();
			await host.close(context);
			await new Promise((resolve) => setImmediate(resolve));
			assert.ok(taken.every((one) => one.ref.state.value.kind === "ended"));
			assert.deepEqual(
				{ lingering: store.lingering, peeked: ids.filter((id) => store.peek(Counted, id) !== undefined).length },
				{ lingering: 0, peeked: 0 },
				"no ended reference left in the store",
			);
		});

	it("a host close leaves no ended reference for a first render to peek", async (t) => {
		const { host } = await counting(t);
		const store = new HeldStore(host, reloadState(host), { lingerMs: 30_000, cap: 32 });
		const one = await take(store, "x");
		one.give();
		await host.close(context);
		await eventually(
			() => ({ peeked: store.peek(Counted, "x"), lingering: store.lingering }),
			({ peeked, lingering }) => peeked === undefined && lingering === 0,
		);
	});

	it("a refused hold is shared by the readers that come while one reads it, attempted anew once none does", async (t) => {
		const { host } = await counting(t);
		let attempts = 0;
		const counted = {
			hold: ((Type, params, ctx) => {
				attempts += 1;
				return host.hold(Type, params, ctx);
			}) as typeof host.hold,
		};
		const store = new HeldStore(counted, reloadState(host), { lingerMs: 500, cap: 4 });
		const bad = { id: 1 } as never;
		const first = store.take(Counted, bad, "bad");
		const second = store.take(Counted, bad, "bad");
		assert.ok(first.kind === "refused" && second.kind === "refused");
		assert.deepEqual([first.fresh, second.fresh, attempts], [true, false, 1], "one attempt, one fresh refusal");
		assert.equal(second.error, first.error);
		assert.equal(store.peek(Counted, "bad"), undefined, "nothing held");
		assert.equal(store.lingering, 0);
		first.give();
		const third = store.take(Counted, bad, "bad");
		assert.ok(third.kind === "refused" && !third.fresh, "still read by the second: shared");
		assert.equal(attempts, 1);
		second.give();
		third.give();
		// None reads it: no negative cache, the next reader attempts anew and its refusal is fresh (a new episode).
		const again = store.take(Counted, bad, "bad");
		assert.ok(again.kind === "refused" && again.fresh);
		assert.equal(attempts, 2);
		again.give();
		const valid = await take(store, "bad-then-good");
		valid.give();
	});

	it("drained, every lingering reference is released at once, its timer cleared; one in use stays", async (t) => {
		const { host } = await counting(t);
		// A linger longer than any case: only the drain can release it.
		const store = new HeldStore(host, reloadState(host), { lingerMs: 3_600_000, cap: 4 });
		const lingering = await take(store, "x");
		const used = await take(store, "y");
		lingering.give();
		assert.equal(store.lingering, 1);
		store.drain();
		assert.equal(store.lingering, 0);
		assert.equal(store.peek(Counted, "x"), undefined);
		assert.equal(store.peek(Counted, "y"), used.ref);
		await eventually(
			() => lingering.ref.state.value.kind,
			(kind) => kind === "ended",
		);
		used.give();
		store.drain();
	});

	it("other params hold apart", async (t) => {
		const { host, made } = await counting(t);
		const store = new HeldStore(host, reloadState(host), { lingerMs: 500, cap: 4 });
		const x = await take(store, "x");
		const y = await take(store, "y");
		assert.notEqual(x.ref, y.ref);
		assert.equal(made.count, 2);
		x.give();
		y.give();
	});

	it("an ended reference stays with its users and the next take holds anew", async (t) => {
		const { host, made } = await counting(t);
		const store = new HeldStore(host, reloadState(host), { lingerMs: 500, cap: 4 });
		const first = await take(store, "x");
		first.ref.release();
		await eventually(
			() => first.ref.state.value.kind,
			(kind) => kind === "ended",
		);
		const next = await take(store, "x");
		assert.notEqual(next.ref, first.ref);
		assert.equal(made.count, 2);
		first.give();
		assert.equal(store.lingering, 0, "the ended one doesn't linger");
		assert.equal(store.peek(Counted, "x"), next.ref, "its give leaves the new one filed");
		next.give();
	});

	it("a host's store goes with its host", async () => {
		const store = (() => {
			const host = createHost<PiRoamPrincipal>({ onError: () => {} });
			return new WeakRef(heldStoreOf(host));
		})();
		assert.ok(await collected([store]));
	});
});

/** An object per `id` with followed members `shown` (a writable `set` changes) and `other`, and a plain `label`. */
const Shown = testNames.remote("shown", {
	version: 1,
	params: { id: str() },
	hostAddress: () => Server(),
	state: { shown: whileFollowed(int()), other: whileFollowed(int()), label: str() },
	methods: { set: method(int()) },
});

/** A page's host linked to a server serving `Shown`, and the kinds of the messages the page sent so far. */
async function linked(t: { after(fn: () => unknown): void }) {
	const server = createHost<PiRoamPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
	t.after(() => server.close(context));
	const facet = defineFacet((served) =>
		served.serve(Shown, ({ id }, _principal, self) => {
			const value = self.writable(1);
			return {
				shown: self.derive([value], ([n]) => n),
				other: constant(7),
				label: constant(id),
				set: async (next) => {
					value.set(next);
					return null;
				},
			};
		}),
	);
	await server.load([{ name: "shown", facet }], context);
	const page = createHost<PiRoamPrincipal>({ onError: () => {} });
	t.after(() => page.close(context));
	await page.load([], context);
	const [toPage, toServer] = memoryLinkPair();
	const sent: string[] = [];
	const up = toServer.send.bind(toServer);
	toServer.send = (message: Uint8Array) => {
		sent.push(binaryCodec.decode(message).kind);
		return up(message);
	};
	server.accept(toPage, { principal: { kind: "person", person: ids.person("anna"), name: "Anna" } }, context);
	page.connect(toServer, { principal: { kind: "server" } }, context);
	return { page, sent };
}

/** A member's value now, or none where a read throws (a followed member nothing follows). */
function memberValue(read: () => unknown): unknown {
	try {
		return read();
	} catch {
		return undefined;
	}
}

/** What a followed member nothing follows throws on a read. */
const NOT_FOLLOWED = /a followed member has a value only while something follows it/;

/**
 * Lets the memory link's messages and the microtasks behind them run: a few tasks (a memory link delivers each message
 * in a task of its own; a hop there and back, and a follow told a microtask later, take fewer).
 */
async function transported(): Promise<void> {
	for (let hop = 0; hop < 6; hop++) await new Promise((resolve) => setImmediate(resolve));
}

/** Takes `Shown { id: "x" }` from `store` following `follow`. */
function takeShown(store: HeldStore, follow?: readonly ("shown" | "other")[]) {
	const taken = store.take(Shown, { id: "x" }, "x", follow);
	if (taken.kind !== "held") throw taken.error;
	return taken;
}

describe("a hold's follow", () => {
	it("travels in the hold: the reference goes live with the member, no follow of its own", async (t) => {
		const { page, sent } = await linked(t);
		const store = new HeldStore(page, reloadState(page), { lingerMs: 30_000, cap: 4 });
		const before = sent.length;
		const taken = takeShown(store, ["shown"]);
		await until(taken.ref.state, (state) => state.kind === "live", within("x live", context));
		assert.deepEqual(
			sent.slice(before).filter((kind) => kind === "hold" || kind === "follow"),
			["hold"],
			"the follow set travelled in the hold",
		);
		assert.equal(taken.ref.shown.value, 1, "the first live state carried the member");
		assert.throws(() => taken.ref.other.value, NOT_FOLLOWED);
		taken.give();
	});

	it("follows the union of what its takes named until released: a holder's give lets go of nothing", async (t) => {
		const { page, sent } = await linked(t);
		const store = new HeldStore(page, reloadState(page), { lingerMs: 30_000, cap: 4 });
		const a = takeShown(store, ["shown"]);
		await until(a.ref.state, (state) => state.kind === "live", within("x live", context));
		const before = sent.length;
		const b = takeShown(store, ["other"]);
		assert.equal(a.ref, b.ref);
		await transported();
		const follows = () => sent.slice(before).filter((kind) => kind === "follow");
		assert.deepEqual(follows(), ["follow"], "one follow for the union");
		assert.deepEqual([a.ref.shown.value, a.ref.other.value], [1, 7]);
		a.give();
		await transported();
		assert.deepEqual([b.ref.shown.value, b.ref.other.value], [1, 7]);
		assert.deepEqual(follows(), ["follow"], "nothing let go");
		b.give();
	});

	it("names added by later takers, one at a time, stay followed together (a lease anew over the union)", async (t) => {
		const { page } = await linked(t);
		const store = new HeldStore(page, reloadState(page), { lingerMs: 30_000, cap: 4 });
		const plain = takeShown(store);
		await until(plain.ref.state, (state) => state.kind === "live", within("x live", context));
		const shown = takeShown(store, ["shown"]);
		const other = takeShown(store, ["other"]);
		await until(plain.ref.other, (value) => value === 7, within("other followed", context));
		assert.equal(
			memberValue(() => plain.ref.shown.value),
			1,
			"the first added name stays with the second",
		);
		other.give();
		shown.give();
		plain.give();
	});

	it("lingering, keeps following: no message, writes still reach it", async (t) => {
		const { page, sent } = await linked(t);
		const store = new HeldStore(page, reloadState(page), { lingerMs: 30_000, cap: 4 });
		const taken = takeShown(store, ["shown"]);
		await until(taken.ref.state, (state) => state.kind === "live", within("x live", context));
		taken.give();
		await transported();
		assert.deepEqual(
			sent.filter((kind) => kind === "follow"),
			[],
			"followed by its hold, never let go",
		);
		await taken.ref.set(2, context);
		await transported();
		assert.equal(taken.ref.shown.value, 2, "the lingering reference follows writes");
	});

	it("taken in the linger by a holder naming nothing: reads at once, sends nothing, lets go of nothing", async (t) => {
		const { page, sent } = await linked(t);
		const store = new HeldStore(page, reloadState(page), { lingerMs: 30_000, cap: 4 });
		// Held naming nothing, then named by a later taker: the names a lease follows, not the hold's own.
		const first = takeShown(store);
		const named = takeShown(store, ["shown", "other"]);
		await until(named.ref.other, (value) => value === 7, within("x followed", context));
		first.give();
		named.give();
		await transported();
		const before = sent.length;
		const face = takeShown(store);
		assert.equal(face.ref.label.value, "x");
		face.give();
		const back = takeShown(store, ["shown"]);
		assert.deepEqual([back.ref.shown.value, back.ref.other.value], [1, 7]);
		await transported();
		assert.deepEqual(sent.slice(before), [], "Back sends nothing");
		back.give();
	});

	// Astra, round 1, must 3: a refused follow left an unowned entry filed, outside the linger cap.
	it("a follow naming no followed member is refused for its taker alone: nothing filed, others kept", async (t) => {
		const { page } = await linked(t);
		const store = new HeldStore(page, reloadState(page), { lingerMs: 0, cap: 0 });
		// An untyped caller (a JavaScript plugin) naming a plain member.
		const refused = store.take(Shown, { id: "x" }, "x", ["label" as never]);
		assert.equal(refused.kind, "refused");
		assert.ok(refused.kind === "refused" && refused.fresh);
		assert.equal(store.peek(Shown, "x"), undefined, "nothing filed");
		assert.equal(store.lingering, 0);
		// Not shared: a valid reader of the same object, while the refused one still reads its refusal, holds it.
		const meanwhile = store.take(Shown, { id: "x" }, "x", ["shown"]);
		assert.equal(meanwhile.kind, "held", "the refusal was its taker's alone");
		meanwhile.give();
		refused.give();
		// A valid holder, then the bad name: refused alone, the valid one keeps its reference and its member.
		const held = new HeldStore(page, reloadState(page), { lingerMs: 30_000, cap: 4 });
		const valid = held.take(Shown, { id: "y" }, "y", ["shown"]);
		assert.equal(valid.kind, "held");
		const bad = held.take(Shown, { id: "y" }, "y", ["label" as never]);
		assert.equal(bad.kind, "refused");
		if (valid.kind !== "held") return;
		await until(valid.ref.state, (state) => state.kind === "live", within("y live", context));
		assert.equal(valid.ref.shown.value, 1);
		assert.equal(held.peek(Shown, "y"), valid.ref);
		bad.give();
		valid.give();
	});

	it("a member a reader watched without naming it goes with its screen", async (t) => {
		const { page } = await linked(t);
		const store = new HeldStore(page, reloadState(page), { lingerMs: 30_000, cap: 4 });
		const taken = takeShown(store);
		const watch = await taken.ref.shown.watch(context);
		assert.equal(watch.value, 1);
		void watch.stop();
		taken.give();
		await transported();
		assert.throws(() => taken.ref.shown.value, NOT_FOLLOWED);
	});

	it("released past the linger, keeps nothing", async (t) => {
		const { page, sent } = await linked(t);
		const store = new HeldStore(page, reloadState(page), { lingerMs: 50, cap: 4 });
		const taken = takeShown(store, ["shown"]);
		await until(taken.ref.state, (state) => state.kind === "live", within("x live", context));
		taken.give();
		await eventually(
			() => taken.ref.state.value.kind,
			(kind) => kind === "ended",
		);
		assert.equal(store.lingering, 0);
		await transported();
		assert.deepEqual(sent.slice(-1), ["release"], "its follows went with its release");
	});
});

/**
 * Plugin applies as a test moves them, the store's `reloads`: a revision moved by one at an apply's start (`applying`)
 * and again at its end, as the client moves a host's (Chord's `reloadState`).
 */
function applies() {
	let state: ReloadState = { revision: 0, applying: false };
	const followers = new Set<() => void>();
	const move = (applying: boolean) => {
		state = { revision: state.revision + 1, applying };
		for (const changed of followers) changed();
	};
	const reloads: Reloads = {
		read: () => state,
		subscribe: (changed) => {
			followers.add(changed);
			return () => followers.delete(changed);
		},
	};
	return { reloads, start: () => move(true), end: () => move(false) };
}

/** Lets a turn end: the store's queued work at the turn's end (the cap, a reference given back then) runs. */
const turnEnded = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * `Counted` as one plugin generation declares it: a contract object of its own, its address function a closure of
 * that generation's code; the second is weakly held, so a case sees whether anything still keeps the generation.
 */
function generation() {
	const hostAddress = () => Server();
	const Type = testNames.remote("counted", {
		version: 1,
		params: { id: str() },
		hostAddress,
		state: { made: int() },
	});
	return { Type, code: new WeakRef(hostAddress) };
}

/** An object per `id` whose `a` takes `b` again when its live context ends (its release). */
const Leaving = testNames.remote("leaving", {
	version: 1,
	params: { id: str() },
	hostAddress: () => Server(),
	state: { id: str() },
});

describe("held references across a plugin apply", () => {
	it("each move of the reloads releases every lingering reference; one in use stays, live", async (t) => {
		const { host, made } = await counting(t);
		const apply = applies();
		const store = new HeldStore(host, apply.reloads, { lingerMs: 3_600_000, cap: 4 });
		const used = await take(store, "used");
		const before = await take(store, "before");
		before.give();
		assert.equal(store.lingering, 1);
		apply.start();
		assert.deepEqual([store.lingering, store.peek(Counted, "before")], [0, undefined], "released at the start");
		const during = await take(store, "during");
		const late = await take(store, "late");
		late.give();
		await turnEnded();
		apply.end();
		assert.equal(store.peek(Counted, "late"), undefined, "given back while applying: gone at the turn's end");
		assert.equal(store.peek(Counted, "used"), used.ref, "in use: never released");
		assert.equal(used.ref.state.value.kind, "live");
		assert.equal(store.peek(Counted, "during"), during.ref);
		assert.equal(made.count, 4);
		used.give();
		during.give();
	});

	it("taken last before the apply ended, given back after it: gone at the turn's end, not lingering", async (t) => {
		const { host } = await counting(t);
		const apply = applies();
		const store = new HeldStore(host, apply.reloads, { lingerMs: 3_600_000, cap: 4 });
		const before = await take(store, "before");
		apply.start();
		const during = await take(store, "during");
		apply.end();
		before.give();
		during.give();
		assert.equal(store.lingering, 0, "neither lingers");
		assert.equal(store.peek(Counted, "before"), before.ref, "kept until the turn's end");
		await turnEnded();
		assert.deepEqual(
			[store.peek(Counted, "before"), store.peek(Counted, "during")],
			[undefined, undefined],
			"both released",
		);
		await eventually(
			() => [before.ref.state.value.kind, during.ref.state.value.kind],
			(kinds) => kinds.every((kind) => kind === "ended"),
		);
		// Taken after the apply: the linger as before.
		const after = await take(store, "after");
		after.give();
		await turnEnded();
		assert.equal(store.peek(Counted, "after"), after.ref);
		assert.equal(store.lingering, 1);
		store.drain();
	});

	it("given back and taken again in one turn after an apply (StrictMode's replayed mount): kept, then lingering", async (t) => {
		const { host, made } = await counting(t);
		const apply = applies();
		const store = new HeldStore(host, apply.reloads, { lingerMs: 3_600_000, cap: 4 });
		const first = await take(store, "x");
		apply.start();
		apply.end();
		first.give();
		const again = store.take(Counted, { id: "x" }, "x");
		await turnEnded();
		assert.equal(again.kind === "held" ? again.ref : undefined, first.ref, "the same reference");
		assert.equal(made.count, 1, "no object made anew");
		// The retake was a reader's since the apply: given back, it lingers as any.
		again.give();
		await turnEnded();
		assert.deepEqual([store.lingering, store.peek(Counted, "x")], [1, first.ref]);
		store.drain();
	});

	// Astra, slice 4b round 1, must 2: the release queued by the stale give ran after the fresh reader's linger began.
	it("given back after an apply, then taken and given back by a fresh reader in the same turn: the fresh linger stands", async (t) => {
		const { host } = await counting(t);
		const apply = applies();
		const store = new HeldStore(host, apply.reloads, { lingerMs: 3_600_000, cap: 4 });
		const first = await take(store, "x");
		apply.start();
		apply.end();
		first.give();
		const fresh = store.take(Counted, { id: "x" }, "x");
		fresh.give();
		await turnEnded();
		assert.deepEqual(
			[store.lingering, store.peek(Counted, "x"), first.ref.state.value.kind],
			[1, first.ref, "live"],
			"the fresh reader's linger",
		);
		store.drain();
	});

	// Astra, slice 4b round 1, must 1: the drain released a reference its own release had taken again.
	it("a drain whose release takes another lingering reference again leaves that one with its taker", async (t) => {
		const host = createHost<PiRoamPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		t.after(() => host.close(context));
		const apply = applies();
		const store = new HeldStore(host, apply.reloads, { lingerMs: 3_600_000, cap: 4 });
		const retaken: { take?: Taken<typeof Leaving> } = {};
		// `a`'s object, ending with its release, takes `b` again in its abort handler: synchronously, inside the drain.
		const facet = defineFacet((served) =>
			served.serve(Leaving, ({ id }, _principal, self) => {
				if (id === "a")
					self.onLive((ctx) =>
						ctx.abortSignal?.addEventListener("abort", () => {
							retaken.take = store.take(Leaving, { id: "b" }, "b");
						}),
					);
				return { id: constant(id) };
			}),
		);
		await host.load([{ name: "leaving", facet }], context);
		const taken = ["a", "b"].map((id) => {
			const one = store.take(Leaving, { id }, id);
			if (one.kind !== "held") throw one.error;
			return one;
		});
		for (const one of taken) await until(one.ref.state, (state) => state.kind === "live", within("live", context));
		for (const one of taken) one.give();
		assert.equal(store.lingering, 2);
		apply.start();
		const again = retaken.take;
		assert.ok(again?.kind === "held", "taken again inside the drain");
		assert.equal(again.ref, taken[1]!.ref, "the lingering one");
		await turnEnded();
		assert.equal(again.ref.state.value.kind, "live", "never released under its taker");
		assert.equal(store.peek(Leaving, "b"), again.ref);
		again.give();
	});

	it("a call out keeps its reference through an apply; given back late, it doesn't linger", async (t) => {
		const { host } = await counting(t);
		const apply = applies();
		const store = new HeldStore(host, apply.reloads, { lingerMs: 3_600_000, cap: 4 });
		const taken = await take(store, "x");
		const call = store.keep(taken.ref);
		taken.give();
		apply.start();
		apply.end();
		assert.equal(store.peek(Counted, "x"), taken.ref, "neither move cancels the call");
		assert.equal(taken.ref.state.value.kind, "live");
		// A retired generation's late call made after the apply keeps it too, but takes nothing: still no linger.
		const later = store.keep(taken.ref);
		call();
		assert.equal(store.peek(Counted, "x"), taken.ref, "the later call still keeps it");
		later();
		await turnEnded();
		assert.deepEqual([store.lingering, store.peek(Counted, "x")], [0, undefined], "the last give released it");
	});

	it("a reference in use keeps following its members through an apply: no lease ends", async (t) => {
		const { page, sent } = await linked(t);
		const apply = applies();
		const store = new HeldStore(page, apply.reloads, { lingerMs: 3_600_000, cap: 4 });
		const taken = takeShown(store, ["shown"]);
		await until(taken.ref.state, (state) => state.kind === "live", within("x live", context));
		const before = sent.length;
		apply.start();
		apply.end();
		await transported();
		assert.deepEqual(sent.slice(before), [], "nothing let go");
		await taken.ref.set(2, context);
		await transported();
		assert.equal(taken.ref.shown.value, 2, "still followed");
		taken.give();
		await turnEnded();
		await transported();
		assert.deepEqual(sent.slice(-1), ["release"], "given back after the apply: released");
	});

	it("a retired generation's contract goes with the apply: lingering at it, or given back late by a call", async (t) => {
		const { host } = await counting(t);
		const apply = applies();
		const store = new HeldStore(host, apply.reloads, { lingerMs: 3_600_000, cap: 4 });
		// Two generations' readers: the first given back before the apply (it lingers), the second's call out across it.
		// The call's give is let go once called, as `useAction` lets it go (a give keeps its entry).
		const call: { give?: () => void } = {};
		const [lingered, called] = (() => {
			const first = generation();
			const second = generation();
			const left = store.take(first.Type, { id: "x" }, "x");
			const out = store.take(second.Type, { id: "x" }, "x");
			if (left.kind !== "held" || out.kind !== "held") throw new Error("refused");
			call.give = store.keep(out.ref);
			left.give();
			out.give();
			return [first.code, second.code];
		})();
		assert.equal(store.lingering, 1);
		apply.start();
		apply.end();
		call.give?.();
		call.give = undefined;
		await turnEnded();
		assert.equal(store.lingering, 0);
		assert.ok(await collected([lingered, called]), "both generations' code collected");
	});
});

describe("held references on the page", { skip: BROWSER_SKIP }, () => {
	it("two components share one object; a remount within the linger holds no new one", async () => {
		const page = await openPage(
			{
				plugins: ["test/plugins/base-probe"],
				leaveOut: ["chrome"],
				as: { kind: "person", person: ids.person("anna"), name: "Anna" },
				viewport: DESKTOP,
			},
			context,
		);
		const { browser } = page;
		const both = (made: string) =>
			`document.querySelector('[data-held="first"]')?.textContent === "${made}" && document.querySelector('[data-held="second"]')?.textContent === "${made}"`;
		try {
			await page.open("/w/pi?probe=held");
			await browser.wait(both("1"));
			await browser.click("[data-held-toggle]");
			await browser.wait(`document.querySelector("[data-held]") === null`);
			await browser.click("[data-held-toggle]");
			await browser.wait(both("1"));
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("two readers of one refused hold: one attempt, one report; a reader after both left reports again", async () => {
		const page = await openPage(
			{
				plugins: ["test/plugins/base-probe"],
				leaveOut: ["chrome"],
				as: { kind: "person", person: ids.person("anna"), name: "Anna" },
				viewport: DESKTOP,
			},
			context,
		);
		const reported = () => page.browser.errors.filter((text) => text.includes("a hold the host refused")).length;
		try {
			await page.open("/w/pi?probe=refused");
			await page.browser.wait(`document.querySelectorAll("[data-refused]").length === 2`);
			await eventually(reported, (count) => count >= 1);
			assert.equal(reported(), 1, page.browser.errors.join("\n"));
			// Both leave, one comes back: a new episode, attempted and reported anew.
			await page.browser.click("[data-refused-toggle]");
			await page.browser.wait(`document.querySelector("[data-refused]") === null`);
			await page.browser.click("[data-refused-one]");
			await page.browser.wait(`document.querySelectorAll("[data-refused]").length === 1`);
			await eventually(reported, (count) => count === 2);
		} finally {
			await page.close(context);
		}
	});
});
