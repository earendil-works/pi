// A host's grid (`useStoredGrid`, `grid-store.ts`) on page stand-ins: one stored page slot per key, its record
// `pi.page-slot:<person>:pi.layout.grids:<key>`; a stored record read back through the host's `parse` in the first
// render that meets the key once the person is known (never `initial` before it), `initial` where the host refuses it or none is stored; a
// change written through, two keys apart; a drop back to `initial`, its record gone; met again on a key, the page's
// value, another browser tab's later write counting from the next page. The quota's eviction and the record's format
// are the base's page slots' (`test/page-slot.test.tsx`).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PersonId } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { useMe } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { useStoredGrid } from "../grid-store.ts";

const anna = ids.person("anna");

/** The storage name of `person`'s record of grid `key` (the base's page slot's). */
function recordOf(person: PersonId, key: string): string {
	return `pi.page-slot:${person}:pi.layout.grids:${key}`;
}

/** A record as the base writes it, of `grid`. */
function stored(grid: unknown, version = 1): string {
	return JSON.stringify({ version, lastUse: 1, value: grid });
}

/** A host's grid: a text, which a host's `parse` reads back only as a text. */
function parseText(value: unknown): string | undefined {
	return typeof value === "string" ? value : undefined;
}

/** What each render of the probe showed. */
const shown: string[] = [];

/** A host of grid `key` (toggled between A and B by a button): its grid, a write and a drop. */
function Probe() {
	const [key, setKey] = useState("A");
	const [grid, set, drop] = useStoredGrid(key, { parse: parseText, initial: "initial" });
	shown.push(`${key}:${grid}`);
	return (
		<>
			<p data-grid="">{`${key}:${grid}`}</p>
			<button type="button" onClick={() => set(`written-${key}`)}>
				Write
			</button>
			<button type="button" onClick={drop}>
				Drop
			</button>
			<button type="button" onClick={() => setKey(key === "A" ? "B" : "A")}>
				Toggle
			</button>
		</>
	);
}

/** The probe once the page knows who reads it, as a host drawn after the page's first wave (the frame). */
function Signed() {
	return useMe() === undefined ? null : <Probe />;
}

/** A page stand-in as Anna, `storage` its device's storage at the start, with the probe drawn. */
async function opened(storage: Readonly<Record<string, string>> = {}): Promise<PageStandIns> {
	shown.length = 0;
	const page = await pageStandIns({ as: { person: anna, name: "Anna" }, storage }, context);
	page.render(<Signed />);
	return page;
}

/** What the probe shows now. */
function showing(): string | null | undefined {
	return document.querySelector("[data-grid]")?.textContent;
}

describe("a host's stored grid", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("reads a stored grid through the host's parse in the first render that meets its key", async () => {
		page = await opened({ [recordOf(anna, "A")]: stored("kept") });
		await waitFor(() => assert.equal(showing(), "A:kept"));
		assert.deepEqual(
			shown.filter((each) => each === "A:initial"),
			[],
			"never the initial before the stored grid",
		);
	});

	it("shows the initial where nothing is stored, the host's parse refuses the record, or another version wrote it", async () => {
		page = await opened({ [recordOf(anna, "B")]: stored(7) });
		await waitFor(() => assert.equal(showing(), "A:initial"));
		await page.user.click(page.screen.getByText("Toggle"));
		await waitFor(() => assert.equal(showing(), "B:initial", "a record its parse refuses"));
		await page.close(context);
		page = await opened({ [recordOf(anna, "A")]: stored("old", 0) });
		await waitFor(() => assert.equal(showing(), "A:initial", "a record of another version"));
	});

	it("writes a change through, each key its own record; a drop goes back to the initial, its record gone", async () => {
		page = await opened();
		await waitFor(() => assert.equal(showing(), "A:initial"));
		await page.user.click(page.screen.getByText("Write"));
		await waitFor(() => assert.equal(showing(), "A:written-A"));
		await waitFor(() =>
			assert.equal(JSON.parse(localStorage.getItem(recordOf(anna, "A")) ?? "{}").value, "written-A"),
		);
		await page.user.click(page.screen.getByText("Toggle"));
		await waitFor(() => assert.equal(showing(), "B:initial", "another key apart"));
		await page.user.click(page.screen.getByText("Toggle"));
		await waitFor(() => assert.equal(showing(), "A:written-A"));
		await page.user.click(page.screen.getByText("Drop"));
		await waitFor(() => assert.equal(showing(), "A:initial"));
		await waitFor(() => assert.equal(localStorage.getItem(recordOf(anna, "A")), null));
		assert.deepEqual(page.errors, []);
	});

	it("met again on a key, shows the page's value: another tab's later write counts from the next page", async () => {
		page = await opened();
		await waitFor(() => assert.equal(showing(), "A:initial"));
		await page.user.click(page.screen.getByText("Write"));
		await waitFor(() => assert.equal(showing(), "A:written-A"));
		await page.user.click(page.screen.getByText("Toggle"));
		await waitFor(() => assert.equal(showing(), "B:initial"));
		// Another browser tab writes A while this page shows B.
		localStorage.setItem(recordOf(anna, "A"), stored("newer"));
		await page.user.click(page.screen.getByText("Toggle"));
		await waitFor(() => assert.equal(showing(), "A:written-A", "the page's own value"));
		const newer = localStorage.getItem(recordOf(anna, "A"))!;
		await page.close(context);
		page = await opened({ [recordOf(anna, "A")]: newer });
		await waitFor(() => assert.equal(showing(), "A:newer", "the next page reads it"));
	});
});
