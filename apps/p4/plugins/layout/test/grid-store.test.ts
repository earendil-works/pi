// The grid store (`grid-store.ts`) over a fake `Storage`: one record per grid, `{ lastUse, grid }`, its use updated on
// each read and write (a peek, as a render reads it, records no use); two grids of one person never clobber each
// other; a full storage evicts this person's records least recently used first, one at a time, others' never; a write
// that never fits writes the evicted back and stays in page state, as every grid does with storage refused; a dropped
// record is gone; a record any page code mangled reads as none. In a browser, `useStoredGrid` met again on a key reads
// its record again (another browser tab's newer write), whatever it wrote on that key before.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, openPage, owner } from "@earendil-works/p4/v1/testing";
import { type GridStorage, GridStore, gridRecord } from "../grid-store.ts";

/** A `Storage` holding at most `capacity` characters (names and values), full past it, as browsers are. */
class FakeStorage implements GridStorage {
	readonly items = new Map<string, string>();
	readonly #capacity: number;

	constructor(capacity: number) {
		this.#capacity = capacity;
	}

	get length(): number {
		return this.items.size;
	}

	key(index: number): string | null {
		return [...this.items.keys()][index] ?? null;
	}

	getItem(name: string): string | null {
		return this.items.get(name) ?? null;
	}

	setItem(name: string, value: string): void {
		const used = [...this.items].reduce((sum, [key, text]) => sum + (key === name ? 0 : key.length + text.length), 0);
		if (used + name.length + value.length > this.#capacity) throw new DOMException("full", "QuotaExceededError");
		this.items.set(name, value);
	}

	removeItem(name: string): void {
		this.items.delete(name);
	}
}

/** A store on `storage` whose clock counts up from 1. */
function storeOn(storage: GridStorage | undefined): GridStore {
	let now = 0;
	return new GridStore(storage, () => ++now);
}

describe("the grid store", () => {
	// Astra, ERNDL-1539 round 1, should 5: after the plugin's name a `.` let a dotted package's id name a record.
	it("names a record by the layout plugin's name, `:`, the person and the host's key", () => {
		assert.equal(
			gridRecord(ids.person("anna"), "w.x:y"),
			"@earendil-works/p4-layout.grid:anna:w.x:y",
			"a record's name: the plugin's name, then `:`",
		);
	});

	it("keeps one record per grid with its last use, two grids apart", () => {
		const storage = new FakeStorage(10_000);
		const store = storeOn(storage);
		store.write(ids.person("anna"), "home", { tree: 1 });
		store.write(ids.person("anna"), "w.coding", { tree: 2 });
		assert.deepEqual(JSON.parse(storage.getItem("@earendil-works/p4-layout.grid:anna:home")!), {
			lastUse: 1,
			grid: { tree: 1 },
		});
		assert.deepEqual(store.read(ids.person("anna"), "w.coding"), { tree: 2 });
		assert.equal(JSON.parse(storage.getItem("@earendil-works/p4-layout.grid:anna:w.coding")!).lastUse, 3);
	});

	it("peeks a record as a render reads it, recording no use", () => {
		const storage = new FakeStorage(10_000);
		const store = storeOn(storage);
		store.write(ids.person("anna"), "home", { tree: 1 });
		assert.deepEqual(store.peek(ids.person("anna"), "home"), { tree: 1 });
		assert.equal(JSON.parse(storage.getItem("@earendil-works/p4-layout.grid:anna:home")!).lastUse, 1);
		assert.equal(store.peek(ids.person("anna"), "none"), undefined);
	});

	it("evicts this person's least recently used records first, until the write fits", () => {
		const storage = new FakeStorage(270);
		const store = storeOn(storage);
		store.write(ids.person("anna"), "a", "x".repeat(20));
		store.write(ids.person("anna"), "b", "x".repeat(20));
		store.write(ids.person("leo"), "c", "x".repeat(10));
		store.read(ids.person("anna"), "a");
		store.write(ids.person("anna"), "d", "x".repeat(30));
		assert.deepEqual([...storage.items.keys()].sort(), [
			"@earendil-works/p4-layout.grid:anna:a",
			"@earendil-works/p4-layout.grid:anna:d",
			"@earendil-works/p4-layout.grid:leo:c",
		]);
	});

	it("writes the evicted back and keeps the grid in page state when it never fits", () => {
		const storage = new FakeStorage(120);
		const store = storeOn(storage);
		store.write(ids.person("anna"), "a", "x".repeat(20));
		store.write(ids.person("anna"), "big", "x".repeat(500));
		assert.deepEqual([...storage.items.keys()], ["@earendil-works/p4-layout.grid:anna:a"]);
		assert.deepEqual(store.read(ids.person("anna"), "big"), "x".repeat(500));
	});

	it("keeps every grid in page state with storage refused, and drops a record", () => {
		const store = storeOn(undefined);
		store.write(ids.person("anna"), "home", { tree: 1 });
		assert.deepEqual(store.read(ids.person("anna"), "home"), { tree: 1 });
		store.drop(ids.person("anna"), "home");
		assert.equal(store.read(ids.person("anna"), "home"), undefined);
	});

	it("reads a mangled record as none", () => {
		const storage = new FakeStorage(1000);
		storage.setItem("@earendil-works/p4-layout.grid:anna:home", "{not json");
		storage.setItem("@earendil-works/p4-layout.grid:anna:other", JSON.stringify({ grid: 1 }));
		const store = storeOn(storage);
		assert.equal(store.read(ids.person("anna"), "home"), undefined);
		assert.equal(store.read(ids.person("anna"), "other"), undefined);
	});
});

/**
 * A global app over `useStoredGrid`: its key `A` or `B` (toggled), the grid shown, and a write of "first" (test code,
 * a user-root plugin the case applies).
 */
const GRID_PROBE = `import { useState } from "react";
import {
	defineFacet,
	plugin,
	Translations,
} from "@earendil-works/p4/v1";
import {
	appView,
	FolderIcon,
	useStoredGrid,
} from "@earendil-works/p4/v1/web";

const gridProbePlugin = plugin("grid-probe");
const messages = gridProbePlugin.messages({ en: { grid: "Grid" } });
function View() {
	const [key, setKey] = useState("A");
	const [grid, write] = useStoredGrid(key, { parse: (value) => value, initial: "empty" });
	return <>
		<p data-at={key}>{String(grid)}</p>
		<button data-toggle-key="" onClick={() => setKey(key === "A" ? "B" : "A")}>key</button>
		<button data-write-grid="" onClick={() => write("first")}>write</button>
	</>;
}
export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, { app: gridProbePlugin.app("app"), title: messages.message("grid"), Icon: FolderIcon, View });
});
`;

describe("useStoredGrid in a page", { skip: BROWSER_SKIP }, () => {
	it("reads a key's record again when it meets the key again: another tab's newer write wins", async () => {
		// Astra, ERNDL-1274 round 1 recheck, must 3.
		const page = await openPage(
			{
				plugins: [],
				as: owner,
				viewport: DESKTOP,
			},
			context,
		);
		try {
			await mkdir(page.server.userRoot, { recursive: true });
			await writeFile(join(page.server.userRoot, "grid-probe.web.tsx"), GRID_PROBE);
			await page.server.apply(context);
			await page.open("/?app=grid-probe.app");
			const shows = (selector: string) =>
				page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
			const record = `@earendil-works/p4-layout.grid:${page.as.person}:A`;
			await shows("[data-at='A']");
			await page.browser.click("[data-write-grid]");
			await page.browser.wait(`JSON.parse(localStorage.getItem(${JSON.stringify(record)}))?.grid === "first"`);
			await page.browser.click("[data-toggle-key]");
			await shows("[data-at='B']");
			// Another browser tab writes A while this page shows B (one record, the last write wins).
			await page.browser.evaluate(
				`localStorage.setItem(${JSON.stringify(record)}, JSON.stringify({ lastUse: Date.now(), grid: "newer" }))`,
			);
			await page.browser.click("[data-toggle-key]");
			await shows("[data-at='A']");
			assert.equal(await page.browser.text("[data-at]"), "newer", "met again, the record is read again");
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
