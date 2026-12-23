// Page slots (`src/api/v1/web/page-slot.ts`) on page stand-ins: a slot's value per part, shared by every reader of
// its name (a plugin reload's new declaration finds it) and kept for the page's life; a stored slot's record read back
// on the first render that meets it once the person is known (`Me` live), through its schema or its `parse` (another
// version, or a value refused, starts at `initial`), written through at every set and removed with `remove`; and on a
// full storage the person's least recently used records evicted (those stored with `evict: "last"` only after every
// other), written back when it never fits, the value kept in page state and `set` answering so (before the person is
// known: queued, unless storage is absent), the record written before the readers are told; `usePageSlot`'s setter
// `useState`'s (no answer, one function); a part's live value bound to its slot's version across a plugin reload,
// declarations ordered as made (a newer version starts over and retires every older declaration for good, a rollback
// too; an older one used late takes nothing back); and what the compiler refuses: storage for a slot whose value isn't
// JSON as a whole.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	int,
	memoryLinkPair,
	nullable,
	obj,
	type PersonId,
	type PiRoamPrincipal,
	Server,
	str,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import { callerKey } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import {
	type PageSlot,
	type PageSlotOptions,
	plugin,
	type SlotStorage,
	slotOf,
	useMe,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { type ReactNode, useEffect, useState } from "react";
import { heldStoreOf, paramsKey } from "../src/api/v1/web/held-store.ts";
import { type SlotStorageArea, Slots } from "../src/api/v1/web/page-slot.ts";
import { Me, type MeValue } from "../src/things/me.ts";
import { collected } from "./until.ts";

const pi = ids.workspace("pi");
const anna = ids.person("anna");

/** The probe's names. */
const probe = plugin("roam-test-page-slot");

/** A plain slot. */
const Count = probe.pageSlot<number>("count", { initial: 0 });

/** A stored slot, read back through its schema. */
const Stored = probe.pageSlot<number>("stored", { initial: 0, stored: { version: 2, schema: int() } });

/** A stored slot read back by a `parse` of its own: even numbers only. */
const Even = probe.pageSlot<number>("even", {
	initial: 0,
	stored: { version: 1, parse: (value) => (typeof value === "number" && value % 2 === 0 ? value : undefined) },
});

/** A stored slot whose records a full storage gives up last. */
const Kept = probe.pageSlot<string>("kept", { initial: "", stored: { version: 1, schema: str(), evict: "last" } });

/** `person`'s record of slot `name` at `part`, as the base names it. */
function record(person: PersonId, name: string, part: string): string {
	return `pi.page-slot:${person}:${name}:${part}`;
}

/** A page stand-in as Anna, its storage seeded with `storage`. */
function opened(storage: Readonly<Record<string, string>> = {}): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
			as: { person: anna, name: "Anna" },
			storage,
		},
		context,
	);
}

/** Every value a slot reader rendered, by its name. */
const renders: Record<string, unknown[]> = {};

/** Renders `slot`'s value at `part`, each render's value kept under `name`; a button sets it to 4. */
function Reader({ name, slot, part }: { readonly name: string; readonly slot: typeof Count; readonly part?: string }) {
	const [value, set] = usePageSlot(slot, part);
	const seen = renders[name] ?? [];
	renders[name] = seen;
	seen.push(value);
	return (
		<button type="button" data-reader={name} onClick={() => set(4)}>
			{String(value)}
		</button>
	);
}

/** Holds `Me` until it is in, then shows `children` (a part met with the person known). */
function WithMe({ children }: { readonly children: ReactNode }) {
	const me = useMe();
	const [shown] = useState(() => children);
	return me === undefined ? null : shown;
}

describe("page slots", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
		for (const name of Object.keys(renders)) delete renders[name];
	});

	it("share a part's value by the slot's name, a new declaration of the name included", async () => {
		page = await opened();
		const Again = probe.pageSlot<number>("count", { initial: 0 });
		page.render(
			<>
				<Reader name="a" slot={Count} part="x" />
				<Reader name="b" slot={Again} part="x" />
				<Reader name="c" slot={Count} part="y" />
			</>,
		);
		await page.user.click(await page.screen.findByText("0", { selector: "[data-reader=a]" }));
		await waitFor(() => assert.equal(renders.b?.at(-1), 4));
		assert.equal(renders.c?.at(-1), 0, "another part keeps its own");
		assert.equal(slotOf(page.host, Count, "x").read(), 4, "outside React the same value");
		assert.deepEqual(page.errors, []);
	});

	it("read a stored part's record on the first render that meets it, Me live", async () => {
		page = await opened({ [record(anna, Stored.name, "p")]: JSON.stringify({ version: 2, lastUse: 1, value: 7 }) });
		page.render(
			<WithMe>
				<Reader name="stored" slot={Stored} part="p" />
			</WithMe>,
		);
		await waitFor(() => assert.ok(renders.stored !== undefined));
		assert.equal(renders.stored![0], 7, "the first render reads the record, never `initial` first");
		assert.deepEqual(page.errors, []);
	});

	it("start at initial for a record of another version, and for one its parse refuses", async () => {
		page = await opened({
			[record(anna, Stored.name, "p")]: JSON.stringify({ version: 1, lastUse: 1, value: 7 }),
			[record(anna, Even.name, "p")]: JSON.stringify({ version: 1, lastUse: 1, value: 3 }),
		});
		page.render(
			<WithMe>
				<Reader name="stored" slot={Stored} part="p" />
				<Reader name="even" slot={Even} part="p" />
			</WithMe>,
		);
		await waitFor(() => assert.ok(renders.even !== undefined));
		assert.equal(renders.stored![0], 0);
		assert.equal(renders.even![0], 0);
		assert.deepEqual(page.errors, []);
	});

	it("write a set through and remove the record with remove", async () => {
		page = await opened();
		page.render(
			<WithMe>
				<Reader name="even" slot={Even} part="q" />
			</WithMe>,
		);
		const name = record(anna, Even.name, "q");
		await page.user.click(await page.screen.findByText("0"));
		await waitFor(() => assert.equal(JSON.parse(window.localStorage.getItem(name) ?? "null")?.value, 4));
		slotOf(page.host, Even, "q").remove();
		assert.equal(window.localStorage.getItem(name), null);
		await waitFor(() => assert.equal(renders.even?.at(-1), 0));
		assert.deepEqual(page.errors, []);
	});

	it("evict the person's least recently used records on a full storage, and keep the value when it never fits", async () => {
		page = await opened();
		page.render(
			<WithMe>
				<span data-me="" />
			</WithMe>,
		);
		await waitFor(() => assert.ok(document.querySelector("[data-me]") !== null));
		const full = fullStorage(2);
		full.setItem(record(anna, "roam-test-page-slot.old", ""), JSON.stringify({ version: 2, lastUse: 1, value: 1 }));
		full.setItem(record(anna, "roam-test-page-slot.new", ""), JSON.stringify({ version: 2, lastUse: 2, value: 2 }));
		const slots = new Slots(page.host, full, () => 3);
		// Me is live: the person is known at once.
		slots.handle(Stored, "a").set(5);
		assert.equal(full.getItem(record(anna, "roam-test-page-slot.old", "")), null, "the least recently used went");
		assert.notEqual(full.getItem(record(anna, "roam-test-page-slot.new", "")), null);
		assert.equal(JSON.parse(full.getItem(record(anna, Stored.name, "a"))!).value, 5);
		const none = fullStorage(0);
		const kept = new Slots(page.host, none, () => 4);
		kept.handle(Stored, "b").set(6);
		assert.equal(none.length, 0, "nothing fits");
		assert.equal(kept.handle(Stored, "b").read(), 6, "the value stays in page state");
		assert.deepEqual(page.errors, []);
	});

	it("evict records stored with evict last only once no other of the person's is left", async () => {
		page = await knownPage();
		const full = fullStorage(3);
		full.setItem(
			record(anna, Kept.name, "old"),
			JSON.stringify({ version: 1, lastUse: 1, value: "a", evict: "last" }),
		);
		full.setItem(
			record(anna, Kept.name, "new"),
			JSON.stringify({ version: 1, lastUse: 3, value: "b", evict: "last" }),
		);
		full.setItem(
			record(anna, "roam-test-page-slot.layout", ""),
			JSON.stringify({ version: 1, lastUse: 2, value: 1 }),
		);
		const slots = new Slots(page.host, full, () => 4);
		assert.equal(slots.handle(Kept, "c").set("c"), true);
		assert.equal(
			full.getItem(record(anna, "roam-test-page-slot.layout", "")),
			null,
			"the ordinary record went first",
		);
		assert.notEqual(full.getItem(record(anna, Kept.name, "old")), null, "though older, the last ones stay");
		assert.equal(slots.handle(Kept, "d").set("d"), true);
		assert.equal(full.getItem(record(anna, Kept.name, "old")), null, "then the least recently used of the last");
		assert.notEqual(full.getItem(record(anna, Kept.name, "new")), null);
		assert.equal(JSON.parse(full.getItem(record(anna, Kept.name, "c"))!).evict, "last", "the record says it");
		assert.deepEqual(page.errors, []);
	});

	it("answer from set whether storage kept the value", async () => {
		page = await knownPage();
		const roomy = fullStorage(5);
		assert.equal(new Slots(page.host, roomy, () => 1).handle(Stored, "a").set(1), true, "written");
		const none = new Slots(page.host, fullStorage(0), () => 1);
		assert.equal(none.handle(Stored, "a").set(1), false, "never fits: page state only");
		assert.equal(none.handle(Stored, "a").read(), 1);
		const refusing: SlotStorageArea = {
			...fullStorage(5),
			setItem: () => {
				throw new DOMException("refused", "SecurityError");
			},
		};
		assert.equal(new Slots(page.host, refusing, () => 1).handle(Stored, "a").set(1), false, "storage refused");
		assert.equal(new Slots(page.host, undefined, () => 1).handle(Stored, "a").set(1), false, "no storage");
		assert.equal(none.handle(Count, "a").set(1), true, "a slot not stored keeps it in page state, as asked");
		assert.deepEqual(page.errors, []);
	});

	it("answer an early set as queued with storage, and as not kept without it, before the person is known", async () => {
		page = await opened();
		const storage = fullStorage(5);
		const queued = new Slots(page.host, storage, () => 1).handle(Stored, "a");
		const absent = new Slots(page.host, undefined, () => 1).handle(Stored, "a");
		assert.equal(queued.set(1), true, "queued");
		assert.equal(absent.set(1), false, "storage known absent");
		assert.equal(queued.read(), 1, "a pending set reads at once");
		page.render(
			<WithMe>
				<span data-me="" />
			</WithMe>,
		);
		await waitFor(() =>
			assert.equal(JSON.parse(storage.getItem(record(anna, Stored.name, "a")) ?? "null")?.value, 1),
		);
		assert.equal(absent.set(2), false);
		assert.deepEqual(page.errors, []);
	});

	it("store a set before telling the readers, so what a reader writes then is what stays", async () => {
		page = await knownPage();
		const storage = fullStorage(5);
		const handle = new Slots(page.host, storage, () => 1).handle(Stored, "p");
		handle.subscribe(() => {
			if (handle.read() !== 0) handle.remove();
		});
		handle.set(5);
		assert.equal(handle.read(), 0);
		assert.equal(storage.getItem(record(anna, Stored.name, "p")), null, "the reader's remove stayed");
		assert.deepEqual(page.errors, []);
	});

	it("give React a setter that answers nothing, the same function while the value changes", async () => {
		page = await knownPage();
		const setters = new Set<unknown>();
		function SetIt() {
			const [value, set] = usePageSlot(Count, "setter");
			setters.add(set);
			// An effect returning the setter's call: React must get nothing back to clean up.
			// biome-ignore lint/correctness/useExhaustiveDependencies: it runs again at each value, so the setter is read across them.
			useEffect(() => set((before) => (before < 2 ? before + 1 : before)), [set, value]);
			return <span data-value={value} />;
		}
		page.render(<SetIt />);
		await waitFor(() => assert.equal(document.querySelector<HTMLElement>("[data-value]")?.dataset.value, "2"));
		page.render(null);
		await waitFor(() => assert.ok(document.querySelector("[data-value]") === null));
		assert.equal(setters.size, 1, "one setter");
		assert.deepEqual(page.errors.map(String), [], "nothing for React to clean up");
	});
});

describe("page slots across a plugin reload", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	it("start a part over from the new version's read or initial, never the old shape", async () => {
		page = await knownPage();
		const storage = fullStorage(10);
		const slots = new Slots(page.host, storage, () => 1);
		const before = probe.pageSlot<string>("shape", { initial: "", stored: { version: 1, schema: str() } });
		slots.handle(before, "p").set("abc");
		// A record a page of the new code wrote, for a part the old code never met here.
		storage.setItem(record(anna, before.name, "q"), JSON.stringify({ version: 2, lastUse: 1, value: { text: "q" } }));
		const after = probe.pageSlot<{ readonly text: string }>("shape", {
			initial: { text: "" },
			stored: { version: 2, schema: obj({ text: str() }) },
		});
		assert.deepEqual(slots.handle(after, "p").read(), { text: "" }, "the live old value not kept: initial");
		assert.deepEqual(slots.handle(after, "q").read(), { text: "q" }, "the new version's record read");
		assert.deepEqual(page.errors, []);
	});

	it("let a pending set of the old declaration write nothing once a new version took the name", async () => {
		page = await knownPage();
		const storage = fullStorage(10);
		const slots = new Slots(page.host, storage, () => 1);
		const before = probe.pageSlot<string>("pending", { initial: "", stored: { version: 1, schema: str() } });
		const old = slots.handle(before, "p");
		const after = probe.pageSlot<number>("pending", { initial: 0, stored: { version: 2, schema: int() } });
		const now = slots.handle(after, "p");
		now.set(2);
		assert.equal(old.set("late"), false, "the old declaration's set is retired");
		assert.equal(now.read(), 2);
		assert.equal(JSON.parse(storage.getItem(record(anna, after.name, "p"))!).value, 2, "its record untouched");
		old.remove();
		assert.equal(now.read(), 2, "so is its remove");
		const again = slots.handle(before, "other");
		assert.equal(again.set("back"), false, "old code meeting a new part writes nothing");
		assert.equal(slots.handle(after, "other").read(), 0, "and takes nothing back");
		assert.equal(storage.getItem(record(anna, before.name, "other")), null);
		assert.deepEqual(page.errors, []);
	});

	it("retire live parts for an older declaration first used after a newer one took the name", async () => {
		page = await knownPage();
		const storage = fullStorage(10);
		const slots = new Slots(page.host, storage, () => 1);
		const old = probe.pageSlot<string>("late", { initial: "", stored: { version: 1, schema: str() } });
		const current = slots.handle(
			probe.pageSlot<number>("late", { initial: 0, stored: { version: 2, schema: int() } }),
			"p",
		);
		current.set(2);
		assert.equal(slots.handle(old, "p").set("late"), false, "the older declaration writes nothing");
		assert.equal(current.set(3), true);
		assert.equal(JSON.parse(storage.getItem(record(anna, old.name, "p"))!).value, 3);
		assert.deepEqual(page.errors, []);
	});

	it("keep a retired declaration retired after a rollback, for every part, reading its own initial", async () => {
		page = await knownPage();
		const slots = new Slots(page.host, fullStorage(10), () => 1);
		const first = () => probe.pageSlot<string>("rollback", { initial: "", stored: { version: 1, schema: str() } });
		const old = first();
		slots.handle(old, "q").set("orig");
		slots
			.handle(probe.pageSlot<number>("rollback", { initial: 0, stored: { version: 2, schema: int() } }), "q")
			.set(2);
		assert.equal(slots.handle(old, "q").read(), "", "its known part reads its initial");
		const current = slots.handle(first(), "p");
		current.set("live");
		assert.equal(slots.handle(old, "p").set("late"), false, "a part it never met");
		assert.equal(current.read(), "live");
		assert.deepEqual(page.errors, []);
	});

	it("retire a version skipped by a reload that kept the live one, though declared after the first", async () => {
		page = await knownPage();
		const storage = fullStorage(10);
		const slots = new Slots(page.host, storage, () => 1);
		const first = () => probe.pageSlot<string>("skipped", { initial: "", stored: { version: 1, schema: str() } });
		slots.handle(first(), "p").set("initial");
		// A version declared (a reload) whose code ran nothing yet, then a reload back to the first version.
		const skipped = probe.pageSlot<number>("skipped", { initial: 0, stored: { version: 2, schema: int() } });
		const current = slots.handle(first(), "p");
		current.set("live");
		assert.equal(slots.handle(skipped, "p").set(2), false, "a skipped version writes nothing");
		assert.equal(current.set("newest"), true);
		assert.equal(JSON.parse(storage.getItem(record(anna, skipped.name, "p"))!).value, "newest");
		assert.deepEqual(page.errors, []);
	});

	it("let no old write reach storage after a reader of it moved the name to a new version", async () => {
		page = await knownPage();
		const storage = fullStorage(10);
		const slots = new Slots(page.host, storage, () => 1);
		const previous = slots.handle(
			probe.pageSlot<string>("moved", { initial: "", stored: { version: 1, schema: str() } }),
			"p",
		);
		const next = probe.pageSlot<number>("moved", { initial: 0, stored: { version: 2, schema: int() } });
		previous.subscribe(() => slots.handle(next, "p").set(2));
		previous.set("late");
		assert.equal(JSON.parse(storage.getItem(record(anna, next.name, "p"))!).value, 2);
		assert.deepEqual(page.errors, []);
	});

	it("keep the value for a new declaration of the same version, and for a slot not stored", async () => {
		page = await knownPage();
		const slots = new Slots(page.host, fullStorage(10), () => 1);
		const before = probe.pageSlot<string>("same", { initial: "", stored: { version: 3, schema: str() } });
		slots.handle(before, "p").set("draft");
		const after = probe.pageSlot<string>("same", { initial: "", stored: { version: 3, schema: str() } });
		assert.equal(slots.handle(after, "p").read(), "draft");
		const memory = probe.pageSlot<number | undefined>("memory", { initial: undefined });
		slots.handle(memory, "p").set(1);
		const memoryAgain = probe.pageSlot<number | undefined>("memory", { initial: undefined });
		assert.equal(slots.handle(memoryAgain, "p").read(), 1);
		assert.deepEqual(page.errors, []);
	});
});

/** A page stand-in as Anna with `Me` in: a part met now knows the person at once. */
async function knownPage(): Promise<PageStandIns> {
	const page = await opened();
	page.render(
		<WithMe>
			<span data-me="" />
		</WithMe>,
	);
	await waitFor(() => assert.ok(document.querySelector("[data-me]") !== null));
	return page;
}

// ERNDL-1797: a `Me` whose member had no value for the page's reference when the slots first followed it made Chord's
// watch reject, and the slots never learnt the person: a stored part stayed at `initial` for the page's life.
describe("page slots and a Me failed when first followed", () => {
	const hosts: Host<PiRoamPrincipal>[] = [];
	afterEach(async () => {
		for (const host of hosts.splice(0).reverse()) await host.close(context);
	});

	it("learn the person once Me heals, and read the stored part then", async () => {
		const { page, good, other, errors } = await failedMe(hosts);
		const storage = fullStorage(10);
		storage.setItem(record(anna, Stored.name, "p"), JSON.stringify({ version: 2, lastUse: 1, value: 7 }));
		const slots = new Slots(page, storage, () => 2);
		const stored = slots.handle(Stored, "p");
		// The slots' own reference to Me, joined to the failed hold: no value of its own.
		const joined = heldStoreOf(page).peek(Me, paramsKey({}));
		assert.ok(joined !== undefined && joined !== other);
		await waitFor(() => assert.throws(() => joined.me.value, /Me failed/));
		assert.ok(stored.read() === 0, "the person is not known while Me has no value");
		good.set(true);
		await waitFor(() => assert.ok(stored.read() === 7, "the record read once Me told who"));
		other.release();
		// Me's failure is its derive's on the server, reported there once.
		assert.ok(errors.length === 1 && (errors[0] as { kind?: string }).kind === "derive_failed");
	});
});

// What waits for the person is data: a retired or removed plugin's declaration, and its `parse`, is collected while
// `Me` has no value, however long; queued writes reach storage once the person is known, and a record met meanwhile is
// read through the declaration that reads the part next, its readers told.
describe("page slots while the person is unknown", () => {
	const hosts: Host<PiRoamPrincipal>[] = [];
	afterEach(async () => {
		for (const host of hosts.splice(0).reverse()) await host.close(context);
	});

	it("keep no declaration or parse while waiting, then write what was queued and read the rest on the next read", async () => {
		const { page, good, other } = await failedMe(hosts);
		const storage = fullStorage(10);
		storage.setItem(
			record(anna, "roam-test-page-slot.waits", "u"),
			JSON.stringify({ version: 4, lastUse: 1, value: 8 }),
		);
		const slots = new Slots(page, storage, () => 2);
		/** A declaration of `waits` at `version`, its `parse` keeping `token` (as a plugin's code keeps its module). */
		const declared = (token: { readonly version: number }) =>
			probe.pageSlot<number>("waits", {
				initial: 0,
				stored: {
					version: token.version,
					parse: (value) => (typeof value === "number" && token.version > 0 ? value : undefined),
				},
			});
		const tokens: WeakRef<object>[] = [];
		const told: string[] = [];
		const meet = (version: number) => {
			const token = { version };
			tokens.push(new WeakRef(token));
			const slot = declared(token);
			// Every version's plugin met both parts; each newer version retired the older one's.
			slots.handle(slot, "p").set(version);
			slots.handle(slot, "u").subscribe(() => told.push(`u${version}`));
		};
		// Four versions met before the person is known; the last one's plugin removed with no replacement.
		for (let version = 1; version <= 4; version++) meet(version);
		assert.ok(await collected(tokens), "no declaration's parse kept by the wait for the person");
		good.set(true);
		await waitFor(() =>
			assert.deepEqual(JSON.parse(storage.getItem(record(anna, "roam-test-page-slot.waits", "p"))!), {
				version: 4,
				lastUse: 2,
				value: 4,
			}),
		);
		assert.deepEqual(told, ["u4"], "the live part's readers told to read again");
		// A declaration of the version claims the part: its own parse reads the record met meanwhile.
		const reading: string[] = [];
		const again = probe.pageSlot<number>("waits", {
			initial: 0,
			stored: {
				version: 4,
				parse: (value) => {
					reading.push("parsed");
					return typeof value === "number" ? value : undefined;
				},
			},
		});
		assert.equal(slots.handle(again, "u").read(), 8, "the record read through the declaration reading it");
		assert.equal(slots.handle(again, "u").read(), 8);
		assert.deepEqual(reading, ["parsed"], "once");
		assert.equal(slots.handle(again, "p").read(), 4, "the queued value kept");
		other.release();
	});

	it("let an effect wait for the record before setting, even when the value stays initial", async () => {
		const { page, good, other } = await failedMe(hosts);
		const storage = fullStorage(10);
		storage.setItem(record(anna, Stored.name, "r"), JSON.stringify({ version: 2, lastUse: 1, value: 5 }));
		const slots = new Slots(page, storage, () => 2);
		assert.ok(slots.handle(Count, "").ready(), "a plain slot never waits");
		const stored = slots.handle(Stored, "r");
		const empty = slots.handle(Stored, "new");
		const queued = slots.handle(Stored, "set");
		queued.set(9);
		const told: number[] = [];
		for (const part of [stored, empty, queued]) {
			assert.equal(part.ready(), false);
			part.subscribe(() => {
				if (part.ready()) told.push(part.read());
			});
		}
		good.set(true);
		await waitFor(() => assert.deepEqual(told, [5, 0, 9]));
		stored.set((before) => before + 1);
		assert.equal(JSON.parse(storage.getItem(record(anna, Stored.name, "r"))!).value, 6);
		other.release();
	});

	it("become ready when Me answers with an agent, with no record to read", async () => {
		const { page, good, other } = await failedMe(hosts, { kind: "agent", session: ids.session("deploy") });
		const slots = new Slots(page, fullStorage(10), () => 2);
		const part = slots.handle(Stored, "r");
		const told: boolean[] = [];
		part.subscribe(() => told.push(part.ready()));
		assert.equal(part.ready(), false);
		good.set(true);
		await waitFor(() => assert.deepEqual(told, [true]));
		assert.ok(slots.handle(Stored, "another").ready());
		assert.equal(part.set(1), false, "page state alone");
		other.release();
	});

	it("tell a mounted reader once the person is known, which reads the record met meanwhile", async () => {
		const { page, good, other } = await failedMe(hosts);
		const storage = fullStorage(10);
		storage.setItem(record(anna, Stored.name, "r"), JSON.stringify({ version: 2, lastUse: 1, value: 5 }));
		const slots = new Slots(page, storage, () => 2);
		const handle = slots.handle(Stored, "r");
		const seen: (number | string)[] = [];
		handle.subscribe(() => seen.push("told", handle.read(), "read"));
		assert.equal(handle.read(), 0, "initial while the person is unknown");
		good.set(true);
		await waitFor(() => assert.ok(seen.length > 0));
		assert.deepEqual(seen, ["told", 5, "read"], "told once, its read telling no one");
		assert.equal(handle.read(), 5);
		other.release();
	});

	it("keep only a name's live part while waiting: no retired version's value, the last set written", async () => {
		const { page, good, other } = await failedMe(hosts);
		const storage = fullStorage(10);
		const slots = new Slots(page, storage, () => 2);
		const values: WeakRef<object>[] = [];
		/** A plugin's apply at `version`: its declaration sets the part to a value of its own, then is gone. */
		const applied = (version: number) => {
			const slot = probe.pageSlot<{ readonly version: number } | null>("replaced", {
				initial: null,
				stored: { version, schema: nullable(obj({ version: int() })) },
			});
			const value = { version };
			values.push(new WeakRef(value));
			slots.handle(slot, "p").set(value);
		};
		for (let version = 1; version <= 12; version++) applied(version);
		assert.ok(await collected(values.slice(0, -1)), "no retired version's value kept by the wait");
		good.set(true);
		await waitFor(() =>
			assert.deepEqual(JSON.parse(storage.getItem(record(anna, "roam-test-page-slot.replaced", "p"))!).value, {
				version: 12,
			}),
		);
		other.release();
	});

	it("make every waiting part ready before telling anyone: a reader setting another part from its record", async () => {
		const { page, good, other } = await failedMe(hosts);
		const storage = fullStorage(10);
		storage.setItem(record(anna, Stored.name, "a"), JSON.stringify({ version: 2, lastUse: 1, value: 1 }));
		storage.setItem(record(anna, Stored.name, "b"), JSON.stringify({ version: 2, lastUse: 1, value: 42 }));
		const slots = new Slots(page, storage, () => 2);
		const a = slots.handle(Stored, "a");
		const b = slots.handle(Stored, "b");
		let calls = 0;
		a.subscribe(() => {
			calls++;
			if (calls === 1) b.set((before) => before + 1);
		});
		const seenB: number[] = [];
		b.subscribe(() => seenB.push(b.read()));
		good.set(true);
		await waitFor(() => assert.equal(calls, 1));
		assert.equal(b.read(), 43, "b's record read before a's reader acted on it");
		assert.deepEqual(seenB, [43], "b's reader told once: by the set, which made the record's telling needless");
		assert.equal(JSON.parse(storage.getItem(record(anna, Stored.name, "b"))!).value, 43);
		assert.equal(a.read(), 1);
		other.release();
	});

	it("tell no reader of a part retired before its turn", async () => {
		const { page, good, other } = await failedMe(hosts);
		const storage = fullStorage(10);
		const name = "roam-test-page-slot.turns";
		for (const part of ["a", "b"])
			storage.setItem(record(anna, name, part), JSON.stringify({ version: 1, lastUse: 1, value: 1 }));
		const slots = new Slots(page, storage, () => 2);
		const first = probe.pageSlot<number>("turns", { initial: 0, stored: { version: 1, schema: int() } });
		const a = slots.handle(first, "a");
		const b = slots.handle(first, "b");
		let calls = 0;
		// A's reader applies a newer version of the slot: b, retired, is told nothing.
		a.subscribe(() => {
			calls++;
			slots.handle(probe.pageSlot<number>("turns", { initial: 0, stored: { version: 2, schema: int() } }), "a");
		});
		const seenB: number[] = [];
		b.subscribe(() => seenB.push(b.read()));
		good.set(true);
		await waitFor(() => assert.equal(calls, 1));
		assert.deepEqual(seenB, []);
		other.release();
	});

	it("write a queued set evicting no record being opened before others", async () => {
		const { page, good, other } = await failedMe(hosts);
		// Room for two records: a's (the oldest) and b's, both the person's own words.
		const storage = fullStorage(2);
		const words = probe.pageSlot<string>("words-a", {
			initial: "",
			stored: { version: 1, schema: str(), evict: "last" },
		});
		const seed = (part: string, lastUse: number) =>
			storage.setItem(
				record(anna, words.name, part),
				JSON.stringify({ version: 1, lastUse, value: `unsent ${part}`, evict: "last" }),
			);
		seed("a", 1);
		seed("b", 2);
		const slots = new Slots(page, storage, () => 3);
		const a = slots.handle(words, "a");
		const seen: string[] = [];
		a.subscribe(() => seen.push(a.read()));
		assert.equal(a.read(), "", "initial while the person is unknown");
		slots.handle(words, "c").set("unsent c");
		good.set(true);
		await waitFor(() => assert.ok(seen.length > 0));
		assert.deepEqual(seen, ["unsent a"], "a, being opened, kept: b evicted for c");
		const kept = () =>
			[...["a", "b", "c"]].filter((part) => storage.getItem(record(anna, words.name, part)) !== null);
		assert.deepEqual(kept(), ["a", "c"]);
		other.release();
	});

	it("write a queued set after the queued removes, so it evicts nothing their room fits", async () => {
		const { page, good, other } = await failedMe(hosts);
		const storage = fullStorage(2);
		const words = probe.pageSlot<string>("words-b", { initial: "", stored: { version: 1, schema: str() } });
		// Another slot's part, met after this slot's: its remove comes later in the slots' own order.
		const later = probe.pageSlot<string>("words-c", { initial: "", stored: { version: 1, schema: str() } });
		storage.setItem(record(anna, words.name, "a"), JSON.stringify({ version: 1, lastUse: 1, value: "a" }));
		storage.setItem(record(anna, later.name, "b"), JSON.stringify({ version: 1, lastUse: 2, value: "b" }));
		const slots = new Slots(page, storage, () => 3);
		slots.handle(words, "probe").read();
		slots.handle(later, "b").remove();
		slots.handle(words, "c").set("c");
		good.set(true);
		await waitFor(() => assert.ok(storage.getItem(record(anna, words.name, "c")) !== null));
		assert.equal(storage.getItem(record(anna, later.name, "b")), null, "b removed");
		assert.notEqual(storage.getItem(record(anna, words.name, "a")), null, "a, with room, never evicted");
		other.release();
	});

	it("give a record being opened no priority where it is of another version", async () => {
		const { page, good, other } = await failedMe(hosts);
		const storage = fullStorage(2);
		const words = probe.pageSlot<string>("words-e", {
			initial: "",
			stored: { version: 2, schema: str(), evict: "last" },
		});
		/** `part`'s record at `version`, used last at `lastUse`. */
		const seed = (part: string, version: number, lastUse: number) =>
			storage.setItem(
				record(anna, words.name, part),
				JSON.stringify({ version, lastUse, value: `unsent ${part}`, evict: "last" }),
			);
		// a's record is an older version's, the oldest; b's is the live version's.
		seed("a", 1, 1);
		seed("b", 2, 2);
		const slots = new Slots(page, storage, () => 3);
		const a = slots.handle(words, "a");
		const seen: string[] = [];
		a.subscribe(() => seen.push(a.read()));
		slots.handle(words, "c").set("unsent c");
		good.set(true);
		await waitFor(() => assert.ok(seen.length > 0));
		assert.deepEqual(seen, [""], "a's record, another version's, opens as initial");
		const kept = ["a", "b", "c"].filter((part) => storage.getItem(record(anna, words.name, part)) !== null);
		assert.deepEqual(kept, ["b", "c"], "a, of no use, evicted for c; b's words kept");
		other.release();
	});

	for (const when of ["by a reader told", "after the person is known"] as const) {
		it(`show a record still to be read that a set ${when} evicted`, async () => {
			const { page, good, other } = await failedMe(hosts);
			// Room for one record: b's, which c's set must evict.
			const storage = fullStorage(1);
			const words = probe.pageSlot<string>(`words-${when === "by a reader told" ? "f" : "g"}`, {
				initial: "",
				stored: { version: 1, schema: str(), evict: "last" },
			});
			storage.setItem(
				record(anna, words.name, "b"),
				JSON.stringify({ version: 1, lastUse: 1, value: "unsent b", evict: "last" }),
			);
			const slots = new Slots(page, storage, () => 3);
			const a = slots.handle(words, "a");
			const b = slots.handle(words, "b");
			const c = slots.handle(words, "c");
			assert.equal(b.read(), "", "initial while the person is unknown");
			let calls = 0;
			if (when === "by a reader told")
				a.subscribe(() => {
					calls++;
					c.set("unsent c");
				});
			// b's reader for after the person is known: told, it reads at once; c set before then, outside React.
			else
				b.subscribe(() => {
					calls++;
				});
			good.set(true);
			await waitFor(() => assert.equal(calls, 1));
			if (when === "after the person is known") c.set("unsent c");
			assert.notEqual(storage.getItem(record(anna, words.name, "c")), null, "c written");
			assert.equal(storage.getItem(record(anna, words.name, "b")), null, "b evicted");
			assert.equal(b.read(), "unsent b", "b's words shown still");
			assert.equal(storage.getItem(record(anna, words.name, "b")), null, "and not written back by the read");
			other.release();
		});
	}

	for (const step of ["set", "remove"] as const) {
		it(`keep no evicted record once a ${step} replaced it before its read`, async () => {
			const { page, good, other } = await failedMe(hosts);
			const storage = fullStorage(1);
			const drafts = probe.pageSlot<{ readonly text: string } | null>(`drafts-${step}`, {
				initial: null,
				stored: { version: 1, schema: nullable(obj({ text: str() })), evict: "last" },
			});
			storage.setItem(
				record(anna, drafts.name, "a"),
				JSON.stringify({ version: 1, lastUse: 1, value: { text: "old draft" }, evict: "last" }),
			);
			// Each read of the old draft's record, its value held weakly (a mock would keep each result it answered).
			const old: WeakRef<object>[] = [];
			const parse = JSON.parse;
			JSON.parse = (text: string) => {
				const read = parse(text);
				if (read?.value?.text === "old draft") old.push(new WeakRef(read.value));
				return read;
			};
			const slots = new Slots(page, storage, () => 3);
			const a = slots.handle(drafts, "a");
			try {
				slots.handle(drafts, "c").set({ text: "c" });
				good.set(true);
				await waitFor(() => assert.equal(storage.getItem(record(anna, drafts.name, "a")), null, "a evicted for c"));
			} finally {
				JSON.parse = parse;
			}
			if (step === "set") a.set({ text: "replaced" });
			else a.remove();
			assert.ok(old.length > 0);
			assert.ok(await collected(old), "the evicted record released");
			assert.deepEqual(a.read(), step === "set" ? { text: "replaced" } : null);
			other.release();
		});
	}

	it("read a record being opened that a queued set had to evict, as it was, and leave it evicted", async () => {
		const { page, good, other } = await failedMe(hosts);
		// Room for one record: c's set must evict a's.
		const storage = fullStorage(1);
		const words = probe.pageSlot<string>("words-d", {
			initial: "",
			stored: { version: 1, schema: str(), evict: "last" },
		});
		storage.setItem(
			record(anna, words.name, "a"),
			JSON.stringify({ version: 1, lastUse: 1, value: "unsent a", evict: "last" }),
		);
		const slots = new Slots(page, storage, () => 3);
		const a = slots.handle(words, "a");
		const seen: string[] = [];
		a.subscribe(() => seen.push(a.read()));
		slots.handle(words, "c").set("unsent c");
		good.set(true);
		await waitFor(() => assert.ok(seen.length > 0));
		assert.deepEqual(seen, ["unsent a"], "the reader opening a gets its words");
		assert.equal(storage.getItem(record(anna, words.name, "a")), null, "evicted, not written back by the read");
		assert.notEqual(storage.getItem(record(anna, words.name, "c")), null);
		other.release();
	});

	it("leave a part its parse retired or removed as that left it, never the record read", async () => {
		const { page, good, other } = await failedMe(hosts);
		const storage = fullStorage(10);
		for (const part of ["retired", "removed"])
			storage.setItem(
				record(anna, "roam-test-page-slot.parsed", part),
				JSON.stringify({ version: 1, lastUse: 1, value: 1 }),
			);
		storage.setItem(record(anna, Stored.name, "known"), JSON.stringify({ version: 2, lastUse: 1, value: 9 }));
		const slots = new Slots(page, storage, () => 2);
		// A part whose record tells when the person is known.
		const known = slots.handle(Stored, "known");
		/** A declaration of the next version, made now (a plugin's apply run by the parse). */
		const newer = () => probe.pageSlot<number>("parsed", { initial: 0, stored: { version: 2, schema: int() } });
		/** A declaration at version 1 whose `parse` runs `then` first (plugin code: anything). */
		const parsing = (then: () => void) =>
			probe.pageSlot<number>("parsed", {
				initial: 0,
				stored: {
					version: 1,
					parse: (value) => {
						then();
						return typeof value === "number" ? value : undefined;
					},
				},
			});
		const removing = slots.handle(
			parsing(() => removing.remove()),
			"removed",
		);
		good.set(true);
		await waitFor(() => assert.equal(known.read(), 9));
		assert.equal(removing.read(), 0, "removed by its own parse");
		assert.equal(storage.getItem(record(anna, "roam-test-page-slot.parsed", "removed")), null);
		const retiring = slots.handle(
			parsing(() => slots.handle(newer(), "retired").set(2)),
			"retired",
		);
		assert.equal(retiring.read(), 0, "retired by its parse: its own initial, never the record");
		assert.equal(slots.handle(newer(), "retired").read(), 2, "the newer version's value");
		other.release();
	});

	it("write a waiting set as its last setter's declaration keeps it", async () => {
		const { page, good, other } = await failedMe(hosts);
		const storage = fullStorage(10);
		const slots = new Slots(page, storage, () => 2);
		const plain = probe.pageSlot<string>("words", { initial: "", stored: { version: 1, schema: str() } });
		const last = probe.pageSlot<string>("words", {
			initial: "",
			stored: { version: 1, schema: str(), evict: "last" },
		});
		slots.handle(plain, "p");
		slots.handle(last, "p").set("draft");
		good.set(true);
		// Waited for until written, then read once: a wrong eviction fails at once, with its difference.
		await waitFor(() => assert.ok(storage.getItem(record(anna, last.name, "p")) !== null));
		other.release();
		assert.deepEqual(JSON.parse(storage.getItem(record(anna, last.name, "p"))!), {
			version: 1,
			lastUse: 2,
			value: "draft",
			evict: "last",
		});
	});
});

/**
 * A page host on a server whose `Me` failed after another holder (`other`) saw `answer`: the person is unknown to
 * slots following it until `good` is set again; the hosts closed through `hosts`.
 */
async function failedMe(
	hosts: Host<PiRoamPrincipal>[],
	answer: MeValue = { kind: "person", person: anna, name: "Anna", owner: false },
): Promise<{
	readonly page: Host<PiRoamPrincipal>;
	readonly good: Writable<boolean>;
	readonly other: { release(): void };
	readonly errors: readonly unknown[];
}> {
	const anne: PiRoamPrincipal = { kind: "person", person: anna, name: "Anna" };
	// The server's Me: `answer` while `good` holds, a failure otherwise.
	let good: Writable<boolean> | undefined;
	const errors: unknown[] = [];
	const onError = (error: unknown) => void errors.push(error);
	const server = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		onError,
	});
	await server.load(
		[
			{
				name: "test.me",
				facet: defineFacet((host) =>
					host.serve(Me, (_params, _principal, self) => {
						good = self.writable(true);
						return {
							me: self.derive([good], ([now]) => {
								if (!now) throw new Error("Me failed");
								return answer;
							}),
						};
					}),
				),
			},
		],
		context,
	);
	const page = createHost<PiRoamPrincipal>({ principal: anne, principalKey: callerKey, onError });
	hosts.push(server, page);
	await page.load([], context);
	const [up, down] = memoryLinkPair();
	page.connect(up, { principal: { kind: "server" }, trusted: true }, context);
	server.accept(down, { principal: anne, trusted: true }, context);
	// Another holder saw Anna, then Me failed: the slots' reference joins its hold with no value of its own.
	const other = page.hold(Me, {}, context);
	await waitFor(() => assert.ok(other.state.value.kind === "live"));
	good!.set(false);
	await waitFor(() => assert.throws(() => other.me.value, /Me failed/));
	return { page, good: good!, other, errors };
}

/** A storage of `room` records at most, refusing more with the browser's quota error. */
function fullStorage(room: number): SlotStorageArea {
	const items = new Map<string, string>();
	return {
		get length() {
			return items.size;
		},
		key: (index) => [...items.keys()][index] ?? null,
		getItem: (key) => items.get(key) ?? null,
		removeItem: (key) => void items.delete(key),
		setItem: (key, value) => {
			if (!items.has(key) && items.size >= room) throw new DOMException("full", "QuotaExceededError");
			items.set(key, value);
		},
	};
}

describe("the stored value's type", () => {
	it("the compiler refuses storage for a slot whose value isn't JSON as a whole (type checks; never run)", () => {
		const check = (host: Host) => {
			const options = { initial: undefined, stored: { version: 1, schema: str() } };
			// @ts-expect-error a stored value can't be `undefined`, the options apart from the call
			probe.pageSlot<string | undefined>("shape", options);
			// @ts-expect-error nor inline
			probe.pageSlot<string | undefined>("shape", { initial: undefined, stored: { version: 1, schema: str() } });
			// @ts-expect-error nor nested
			const nested: SlotStorage<readonly (string | undefined)[]> = { version: 1, parse: () => ["a", undefined] };
			// @ts-expect-error options of a slot that isn't JSON take no storage
			const taken: PageSlotOptions<string | undefined> = options;
			// @ts-expect-error a declaration of such a slot has none
			const declared: PageSlot<string | undefined> = { name: "roam-test-page-slot.shape", ...options };
			// @ts-expect-error a stored declaration doesn't widen to take `undefined`
			const widened: PageSlot<string | undefined> = probe.pageSlot<string>("shape", {
				initial: "",
				stored: { version: 1, schema: str() },
			});
			slotOf(host, probe.pageSlot<string | null>("shape", { initial: null, stored: { version: 1, schema: str() } }));
			// Options typed apart from the call: storing ones are taken as they are, and don't widen.
			const narrow: PageSlotOptions<string> = { initial: "", stored: { version: 1, schema: str() } };
			probe.pageSlot<string>("shape", narrow);
			// @ts-expect-error options storing a `string` are no options of a `string | undefined`
			const wide: PageSlotOptions<string | undefined> = narrow;
			const memory: PageSlotOptions<string | undefined> = { initial: undefined };
			probe.pageSlot<string | undefined>("shape", memory);
			return [nested, taken, declared, widened, wide];
		};
		assert.equal(typeof check, "function");
	});
});
