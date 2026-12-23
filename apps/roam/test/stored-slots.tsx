// What the stored page slots' component tests share (the coding rail's width and switch, the Terminals list's width,
// the model picker's recent providers, the composer's draft): a page whose storage the test seeds, what its storage holds
// now, a wrapper drawing its children once the page knows its person (so their first render reads the stored value), a
// remount that waits for the old mount to go and the new one to come, a storage that is full, and a drag of a splitter's
// border by the mouse. A page load is two cases: one says exactly what the storage holds, the other starts from that.

import assert from "node:assert/strict";
import type { PersonId } from "@earendil-works/pi-roam/v1";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { useMe } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";

/** A page whose storage held `storage` before it started, by the person it is (a slot's record names them). */
export function storedPage(
	storage: (person: PersonId) => Readonly<Record<string, string>> = () => ({}),
	options: Omit<ComponentPageOptions, "address"> = {},
): Promise<ComponentPage> {
	return componentPage({
		builtIns: [],
		...options,
		address: ({ person }) => {
			for (const [key, value] of Object.entries(storage(person))) localStorage.setItem(key, value);
			return "/";
		},
	});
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
 * goes, the page waits until no marker is left, then renders `node` (drawing a marker of its own) and waits for it. A page
 * renders concurrently, so both waits count: without the first, React updates the old mount in place.
 */
export async function remount(page: ComponentPage, node: ReactNode): Promise<void> {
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

/** Drags `splitter` by `by` px along the inline axis: `during` runs after the move, before the button is let go. */
export async function dragSplitter(
	page: ComponentPage,
	splitter: HTMLElement,
	by: number,
	during: () => Promise<void>,
): Promise<void> {
	const { left, top, width, height } = splitter.getBoundingClientRect();
	const from = { x: left + width / 2, y: top + height / 2 };
	await page.user.mouse.move(from);
	await page.user.mouse.down();
	await page.user.mouse.move({ x: from.x + by, y: from.y });
	await during();
	await page.user.mouse.up();
}
