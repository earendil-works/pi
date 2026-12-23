// The steps the component tests of Share take on its rows (`share-page.ts` has the full pages'): a party's sheet opened
// and closed, a role picked, its row's words.

import assert from "node:assert/strict";
import type { PersonId } from "@earendil-works/pi-roam/v1";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { sheetOf } from "./share-selectors.ts";
import { gone, present } from "./things-page.tsx";

/** Clicks what `selector` finds, once there. */
export async function press(page: ComponentPage, selector: string): Promise<void> {
	await page.user.click(await present(selector));
}

/** Picks `option` from the `PickRow` `row` and waits until its choices are gone. */
export async function pick(page: ComponentPage, row: string, option: string): Promise<void> {
	await press(page, `${row} [role="combobox"]`);
	await press(page, `[data-open] [data-pick-option="${option}"]`);
	await gone('[role="combobox"][aria-expanded="true"]');
}

/** Opens party `key`'s sheet from its row. */
export async function openParty(page: ComponentPage, key: string): Promise<void> {
	await press(page, `[data-things-share] [data-things-share-row="${key}"]`);
	await present(sheetOf(key));
}

/** Closes party `key`'s sheet with Escape. */
export async function closeParty(page: ComponentPage, key: string): Promise<void> {
	await page.user.keyboard("{Escape}");
	await gone(sheetOf(key));
}

/** The words of party `key`'s row's end: its role and where it is set. */
export const reads = (key: string) =>
	document.querySelector(`[data-things-share-row="${key}"]`)?.lastElementChild?.textContent;

/** Waits until party `key`'s row ends with `text`. */
export const readsAs = (key: string, text: string) => waitFor(() => assert.equal(reads(key), text));

/** Person `id` as a party. */
export const personParty = (id: PersonId) => ({ kind: "person", person: id }) as const;

/** The calls of `methods` `page` made: each its method, on what, with what. */
export const writes = (page: ComponentPage, ...methods: readonly string[]) =>
	page.calls.log
		.filter(({ method }) => methods.includes(method))
		.map(({ method, params, args }) => ({ method, params, args }));
