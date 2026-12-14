// The page's text size (`text-size.tsx`) on page stand-ins: a stored page slot of the chrome plugin, per person on this
// device, so a size the person stepped to survives a remount of its hold (as an apply of the chrome remounts it) and a
// page load (a new page on the old one's storage); a full storage throws out of no key handler, the size kept for the
// page; the raw key the size had before is ignored.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { useMe } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import { TextSizeHold } from "../text-size.tsx";

const anna = ids.person("anna");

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

/** Everything in the page's storage. */
function storageNow(): Record<string, string> {
	const all: Record<string, string> = {};
	for (let index = 0; index < localStorage.length; index++) {
		const key = localStorage.key(index)!;
		all[key] = localStorage.getItem(key)!;
	}
	return all;
}

/** `children` once the page knows its person: their first render reads the stored value. */
function Known({ children }: { readonly children: ReactNode }) {
	return useMe() === undefined ? null : children;
}

/** The root's font size as the hold set it (`""`: the page's own). */
const size = () => document.documentElement.style.fontSize;

/** Steps the size one up, as Ctrl + does off a Mac (jsdom's platform is none). */
function bigger(): void {
	window.dispatchEvent(new KeyboardEvent("keydown", { key: "=", ctrlKey: true, bubbles: true, cancelable: true }));
}

describe("the text size", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
		document.documentElement.style.removeProperty("font-size");
	});

	it("survives a remount and a page load, per person on this device", async () => {
		page = await opened();
		page.render(
			<Known>
				<TextSizeHold />
				<span data-known="" />
			</Known>,
		);
		await waitFor(() => assert.ok(document.querySelector("[data-known]") !== null));
		bigger();
		await waitFor(() => assert.equal(size(), "110%"));
		page.render(null);
		page.render(
			<Known>
				<TextSizeHold />
			</Known>,
		);
		assert.equal(size(), "110%", "a remount finds it");
		const kept = storageNow();
		assert.deepEqual(page.errors, []);
		await page.close(context);
		document.documentElement.style.removeProperty("font-size");
		page = await opened(kept);
		page.render(
			<Known>
				<TextSizeHold />
			</Known>,
		);
		await waitFor(() => assert.equal(size(), "110%", "a page load reads it back"));
		assert.deepEqual(page.errors, []);
	});

	it("throws out of no key handler on a full storage, keeping the size for the page", async () => {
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
			page.render(
				<Known>
					<TextSizeHold />
					<span data-known="" />
				</Known>,
			);
			await waitFor(() => assert.ok(document.querySelector("[data-known]") !== null));
			bigger();
			await waitFor(() => assert.equal(size(), "110%"));
		} finally {
			storage.setItem = setItem;
			window.removeEventListener("error", heard);
		}
		assert.equal(thrown.length, 0);
		assert.deepEqual(page.errors, []);
	});

	it("ignores the raw key the size had before", async () => {
		page = await opened({ "p4.chrome.text-size": "1.5" });
		page.render(
			<Known>
				<TextSizeHold />
				<span data-known="" />
			</Known>,
		);
		await waitFor(() => assert.ok(document.querySelector("[data-known]") !== null));
		assert.equal(size(), "");
		assert.deepEqual(page.errors, []);
	});
});
