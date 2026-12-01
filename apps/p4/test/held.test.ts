// `useHeld`'s store (`src/api/v1/held.ts`), on a real host: two takes of one contract and params get one reference and
// one object; one giving back keeps it; with no user it lingers, and a take inside the linger gets the same reference
// with no new object; after the linger it is released and filed no more; past the cap the oldest lingering reference is
// released at once, a take of a lingering one takes it off the lingering list, and references in use never count;
// other params hold apart; a reference that ended is left to its users and the next take holds anew; the store of a
// host goes with its host. In a browser, on the base probe (`test/plugins/base-probe/`): two components holding one
// `Counter` through `useHeld` share one object; both unmounted and mounted again within the linger, the page holds
// no new one.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	constant,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	int,
	type P4Principal,
	remote,
	Server,
	str,
	until,
} from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, openPage } from "@earendil-works/p4/v1/testing";
import { HELD_LINGER_CAP, HeldStore, heldStoreOf, type Taken } from "../src/api/v1/held.ts";
import { collected, eventually, within } from "./until.ts";

/** An object per `id`, its state the number of objects made so far. */
const Counted = remote("test.counted", {
	version: 1,
	params: { id: str() },
	hostAddress: () => Server(),
	state: { made: int() },
});

/** A host serving `Counted`, and how many objects it made. */
async function counting(t: { after(fn: () => unknown): void }) {
	const host = createHost<P4Principal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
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
	await until(taken.ref.state, (state) => state.kind === "live", within(`${id} live`, context));
	return taken;
}

describe("held references", () => {
	it("two takes of one contract and params share one reference and one object", async (t) => {
		const { host, made } = await counting(t);
		const store = new HeldStore(host, { lingerMs: 500, cap: 4 });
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
		const store = new HeldStore(host, { lingerMs: 200, cap: 4 });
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

	it("past the cap the oldest lingering reference is released at once; references in use never count", async (t) => {
		const { host } = await counting(t);
		const store = new HeldStore(host, { lingerMs: 2_000, cap: HELD_LINGER_CAP });
		const used = await take(store, "in-use");
		const taken: Taken<typeof Counted>[] = [];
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

	it("other params hold apart", async (t) => {
		const { host, made } = await counting(t);
		const store = new HeldStore(host, { lingerMs: 500, cap: 4 });
		const x = await take(store, "x");
		const y = await take(store, "y");
		assert.notEqual(x.ref, y.ref);
		assert.equal(made.count, 2);
		x.give();
		y.give();
	});

	it("an ended reference stays with its users and the next take holds anew", async (t) => {
		const { host, made } = await counting(t);
		const store = new HeldStore(host, { lingerMs: 500, cap: 4 });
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
			const host = { hold: () => assert.fail("nothing is held") };
			return new WeakRef(heldStoreOf(host));
		})();
		assert.ok(await collected([store]));
	});
});

describe("held references on the page", { skip: BROWSER_SKIP }, () => {
	it("two components share one object; a remount within the linger holds no new one", async () => {
		const page = await openPage(
			{ plugins: ["test/plugins/base-probe"], as: { kind: "person", id: "anna", name: "Anna" }, viewport: DESKTOP },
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
});
