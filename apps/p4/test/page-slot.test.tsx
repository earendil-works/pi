// Page slots (`src/api/v1/web/page-slot.ts`) on page stand-ins: a slot's value per part, shared by every reader of
// its name (a plugin reload's new declaration finds it) and kept for the page's life; a stored slot's record read back
// on the first render that meets it once the person is known (`Me` live), through its schema or its `parse` (another
// version, or a value refused, starts at `initial`), written through at every set and removed with `remove`; and on a
// full storage the person's least recently used records evicted, written back when it never fits, the value kept in
// page state.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	int,
	memoryLinkPair,
	type P4Principal,
	type PersonId,
	Server,
	type Writable,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { plugin, slotOf, useMe, usePageSlot } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { type ReactNode, useState } from "react";
import { heldStoreOf, paramsKey } from "../src/api/v1/web/held-store.ts";
import { type SlotStorageArea, Slots } from "../src/api/v1/web/page-slot.ts";
import { Me } from "../src/things/me.ts";

const pi = ids.workspace("pi");
const anna = ids.person("anna");

/** The probe's names. */
const probe = plugin("p4-test-page-slot");

/** A plain slot. */
const Count = probe.pageSlot<number>("count", { initial: 0 });

/** A stored slot, read back through its schema. */
const Stored = probe.pageSlot<number>("stored", { initial: 0, stored: { version: 2, schema: int() } });

/** A stored slot read back by a `parse` of its own: even numbers only. */
const Even = probe.pageSlot<number>("even", {
	initial: 0,
	stored: { version: 1, parse: (value) => (typeof value === "number" && value % 2 === 0 ? value : undefined) },
});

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
		full.setItem(record(anna, "p4-test-page-slot.old", ""), JSON.stringify({ version: 2, lastUse: 1, value: 1 }));
		full.setItem(record(anna, "p4-test-page-slot.new", ""), JSON.stringify({ version: 2, lastUse: 2, value: 2 }));
		const slots = new Slots(page.host, full, () => 3);
		// Me is live: the person is known at once.
		slots.handle(Stored, "a").set(5);
		assert.equal(full.getItem(record(anna, "p4-test-page-slot.old", "")), null, "the least recently used went");
		assert.notEqual(full.getItem(record(anna, "p4-test-page-slot.new", "")), null);
		assert.equal(JSON.parse(full.getItem(record(anna, Stored.name, "a"))!).value, 5);
		const none = fullStorage(0);
		const kept = new Slots(page.host, none, () => 4);
		kept.handle(Stored, "b").set(6);
		assert.equal(none.length, 0, "nothing fits");
		assert.equal(kept.handle(Stored, "b").read(), 6, "the value stays in page state");
		assert.deepEqual(page.errors, []);
	});
});

// ERNDL-1797: a `Me` whose member had no value for the page's reference when the slots first followed it made Chord's
// watch reject, and the slots never learnt the person: a stored part stayed at `initial` for the page's life.
describe("page slots and a Me failed when first followed", () => {
	const hosts: Host<P4Principal>[] = [];
	afterEach(async () => {
		for (const host of hosts.splice(0).reverse()) await host.close(context);
	});

	it("learn the person once Me heals, and read the stored part then", async () => {
		const anne: P4Principal = { kind: "person", person: anna, name: "Anna" };
		// The server's Me: Anna while `good` holds, a failure otherwise.
		let good: Writable<boolean> | undefined;
		const errors: unknown[] = [];
		const onError = (error: unknown) => void errors.push(error);
		const server = createHost<P4Principal>({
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
									return { kind: "person", person: anna, name: "Anna", owner: false } as const;
								}),
							};
						}),
					),
				},
			],
			context,
		);
		const page = createHost<P4Principal>({ principal: anne, principalKey: callerKey, onError });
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
		const storage = fullStorage(10);
		storage.setItem(record(anna, Stored.name, "p"), JSON.stringify({ version: 2, lastUse: 1, value: 7 }));
		const slots = new Slots(page, storage, () => 2);
		const stored = slots.handle(Stored, "p");
		// The slots' own reference to Me, joined to the failed hold: no value of its own.
		const joined = heldStoreOf(page).peek(Me, paramsKey({}));
		assert.ok(joined !== undefined && joined !== other);
		await waitFor(() => assert.throws(() => joined.me.value, /Me failed/));
		assert.ok(stored.read() === 0, "the person is not known while Me has no value");
		good!.set(true);
		await waitFor(() => assert.ok(stored.read() === 7, "the record read once Me told who"));
		other.release();
		// Me's failure is its derive's on the server, reported there once.
		assert.ok(errors.length === 1 && (errors[0] as { kind?: string }).kind === "derive_failed");
	});
});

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
