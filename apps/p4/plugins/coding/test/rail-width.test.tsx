// The sidebar's width (`rail-width.ts`) on page stand-ins: a stored page slot of the coding plugin, per person on this
// device, so a width the person set survives a remount (as a plugin reload remounts the frame) and a page load (a new
// page on the old one's storage); a full storage throws out of no handler, the width kept for the page; the raw key
// the width had before is ignored.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { useMe } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { useRef } from "react";
import { useRailWidth } from "../rail-width.ts";

const anna = ids.person("anna");

/** Anna's record of the width, as the base names it. */
const RECORD = `pi.page-slot:${anna}:pi.coding.rail-width:`;

/** A page as Anna, its storage seeded with `storage`. */
function opened(storage: Readonly<Record<string, string>> = {}): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root" },
			as: { person: anna, name: "Anna" },
			storage,
		},
		context,
	);
}

/** The sidebar once the page knows its person: its first render reads the stored width. */
function Sidebar() {
	return useMe() === undefined ? null : <Shown />;
}

/** The sidebar and its splitter: the width as the sidebar shows it (`default` for none). */
function Shown() {
	const sidebar = useRef<HTMLElement>(null);
	const width = useRailWidth(sidebar);
	return (
		<>
			<aside data-width={width.width ?? "default"} ref={sidebar} />
			{/* biome-ignore lint/a11y/useSemanticElements: the splitter as the frame draws it. */}
			<div
				aria-valuenow={width.measured}
				data-splitter=""
				onKeyDown={width.onKeyDown}
				role="separator"
				tabIndex={0}
			/>
		</>
	);
}

/** The width the sidebar shows. */
const shown = () => document.querySelector<HTMLElement>("[data-width]")?.dataset.width;

/** Everything in the page's storage. */
function storageNow(): Record<string, string> {
	const all: Record<string, string> = {};
	for (let index = 0; index < localStorage.length; index++) {
		const key = localStorage.key(index)!;
		all[key] = localStorage.getItem(key)!;
	}
	return all;
}

/** Steps the width one key to the end (from the jsdom sidebar's 0 px: 16 px). */
async function widen(page: PageStandIns): Promise<void> {
	document.querySelector<HTMLElement>("[data-splitter]")!.focus();
	await page.user.keyboard("{ArrowRight}");
}

describe("the sidebar's width", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	it("survives a remount and a page load, per person on this device", async () => {
		page = await opened();
		page.render(<Sidebar />);
		await waitFor(() => assert.equal(shown(), "default"));
		await widen(page);
		await waitFor(() => assert.equal(shown(), "16"));
		await waitFor(() => assert.equal(JSON.parse(localStorage.getItem(RECORD) ?? "null")?.value, 16));
		page.render(null);
		page.render(<Sidebar />);
		assert.equal(shown(), "16", "a remount finds it");
		const kept = storageNow();
		assert.deepEqual(page.errors, []);
		await page.close(context);
		page = await opened(kept);
		page.render(<Sidebar />);
		await waitFor(() => assert.ok(shown() !== undefined));
		assert.equal(shown(), "16", "a page load reads it back");
		assert.deepEqual(page.errors, []);
	});

	it("throws out of no handler on a full storage, keeping the width for the page", async () => {
		page = await opened();
		const storage: Storage = Object.getPrototypeOf(localStorage);
		const setItem = storage.setItem;
		storage.setItem = () => {
			throw new DOMException("full", "QuotaExceededError");
		};
		const thrown: unknown[] = [];
		const heard = (event: ErrorEvent) => thrown.push(event.error);
		window.addEventListener("error", heard);
		try {
			page.render(<Sidebar />);
			await waitFor(() => assert.equal(shown(), "default"));
			await widen(page);
			await waitFor(() => assert.equal(shown(), "16"));
		} finally {
			storage.setItem = setItem;
			window.removeEventListener("error", heard);
		}
		assert.equal(thrown.length, 0);
		assert.deepEqual(page.errors, []);
	});

	it("ignores the raw key the width was kept under before", async () => {
		page = await opened({ "pi.coding.rail-width": "300" });
		page.render(<Sidebar />);
		await waitFor(() => assert.ok(shown() !== undefined));
		assert.equal(shown(), "default");
		assert.deepEqual(page.errors, []);
	});
});
