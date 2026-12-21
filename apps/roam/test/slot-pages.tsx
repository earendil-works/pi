// The page stand-ins the stored page slots' site tests share (the coding rail's width and switch, the Terminals
// list's width, Radius's steps put off, the model picker's recent providers, the composer's draft): a page as Anna on a
// storage the test seeds, what its storage holds now, a wrapper drawing its children once the page knows its person (so
// their first render reads the stored value), a remount that waits for the old mount to go and the new one to come, a
// storage that is full, and a drag of a splitter's border by pointer events.

import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { useMe } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";

/** The person the pages are opened as. */
export const anna = ids.person("anna");

/** A page as Anna, its storage seeded with `storage`. */
export function openedAsAnna(storage: Readonly<Record<string, string>> = {}): Promise<PageStandIns> {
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
export function storageNow(): Record<string, string> {
	const all: Record<string, string> = {};
	for (let index = 0; index < localStorage.length; index++) {
		const key = localStorage.key(index)!;
		all[key] = localStorage.getItem(key)!;
	}
	return all;
}

/** `children` once the page knows its person: their first render reads the stored value. */
export function Known({ children }: { readonly children: ReactNode }) {
	return useMe() === undefined ? null : children;
}

/**
 * A remount, as a plugin reload remounts a plugin's components: the mount drawn now (its `data-mount` marker present)
 * goes, the page waits until no marker is left, then renders `node` (drawing a marker of its own) and waits for it. The
 * stand-ins render concurrently, so both waits count: without the first, React updates the old mount in place.
 */
export async function remount(page: PageStandIns, node: ReactNode): Promise<void> {
	assert.ok(document.querySelector(MOUNT) !== null, "a mount to remount");
	page.render(null);
	await waitFor(() => assert.ok(document.querySelector(MOUNT) === null));
	page.render(node);
	await waitFor(() => assert.ok(document.querySelector(MOUNT) !== null));
}

/** The marker every mount `remount` remounts draws. */
const MOUNT = "[data-mount]";

/**
 * Makes the page's storage full (every write a quota failure) while `fn` runs, counting the writes tried by key
 * (`tried`), and reports whatever a handler threw to the window in `thrown`.
 */
export async function withFullStorage(
	fn: (tried: Map<string, number>) => Promise<void>,
): Promise<{ readonly thrown: readonly unknown[] }> {
	// The page's storage (the window's own, not Node's).
	const storage: Storage = Object.getPrototypeOf(localStorage);
	const setItem = storage.setItem;
	const tried = new Map<string, number>();
	storage.setItem = (key: string) => {
		tried.set(key, (tried.get(key) ?? 0) + 1);
		throw new DOMException("full", "QuotaExceededError");
	};
	// What a handler throws reaches the window, not React.
	const thrown: unknown[] = [];
	const heard = (event: ErrorEvent) => thrown.push(event.error);
	window.addEventListener("error", heard);
	try {
		await fn(tried);
	} finally {
		storage.setItem = setItem;
		window.removeEventListener("error", heard);
	}
	return { thrown };
}

/**
 * Drags `splitter` by `by` px along the inline axis with pointer events, as a mouse does: `during` runs after the move,
 * before the pointer is let go. jsdom has no pointer capture: the drag captures nothing.
 */
export async function dragSplitter(splitter: HTMLElement, by: number, during: () => Promise<void>): Promise<void> {
	const element = HTMLElement.prototype as { setPointerCapture?: (pointer: number) => void };
	const had = element.setPointerCapture;
	element.setPointerCapture = () => {};
	try {
		const at = { bubbles: true, button: 0, pointerId: 1 };
		splitter.dispatchEvent(new PointerEvent("pointerdown", { ...at, clientX: 100 }));
		splitter.dispatchEvent(new PointerEvent("pointermove", { ...at, clientX: 100 + by }));
		await during();
		splitter.dispatchEvent(new PointerEvent("pointerup", { ...at, clientX: 100 + by }));
	} finally {
		if (had === undefined) delete element.setPointerCapture;
		else element.setPointerCapture = had;
	}
}
