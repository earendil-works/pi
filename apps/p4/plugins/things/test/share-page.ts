// Share's browser tests' helpers (`share.test.ts`, `share-menu.test.ts`, `share-back.test.ts`, `share-world.test.ts`): a party's role rows in
// the store, the selectors and steps a test drives Share by (a role menu's choice, its trigger's words, Why?), and
// whether the page fits a phone's width.

import type { Party, PersonId, ThingOrWorkspaceId } from "@earendil-works/p4/v1";
import { partyKey } from "../contract.ts";
import type { PageWorld } from "./page-world.ts";

/** `party`'s role rows, each as `<where> <role>` (`team`, `pi`, `thing`, else the id). */
export async function rows(w: PageWorld, party: Party, names: Readonly<Record<string, string>> = {}): Promise<string> {
	return w.store(async (store, ctx) => {
		const all = (await store.roles.ofParty.page({ partyKey: partyKey(party) }, 50, ctx)).items;
		const label = (at: ThingOrWorkspaceId) => (at === w.team ? "team" : at === w.pi ? "pi" : (names[at] ?? at));
		return all
			.map((row) => `${label(row.at)} ${row.role}`)
			.sort()
			.join(", ");
	});
}

/** A person's party. */
export const person = (id: PersonId) => ({ kind: "person", person: id }) as const;

/** The selector of party `key`'s row in the Share of `target`. */
export const rowOf = (target: string, key: string) =>
	`[data-things-share="${target}"] [data-things-share-row="${key}"]`;

/**
 * Clicks `selector` once it is drawn for good (testing.md rule 2): its box the same over three polls, so a row drawn
 * late above it (a list's late rows, a label's final words) can't move it between the aim and the click.
 */
export async function press(w: PageWorld, selector: string): Promise<void> {
	const at = JSON.stringify(selector);
	// A wait like every other (the case timeout bounds it): true once the box read the same three polls running.
	await w.page.browser.wait(`(() => {
		const r = document.querySelector(${at})?.getBoundingClientRect();
		if (r === undefined) return false;
		const now = r.x + "," + r.y;
		const last = window.__pressed;
		window.__pressed = { now, same: last?.now === now ? last.same + 1 : 0 };
		return window.__pressed.same >= 3;
	})()`);
	await w.page.browser.evaluate("delete window.__pressed");
	await w.page.browser.click(selector);
}

/** Picks `choice` from `key`'s role menu (a popover on a desktop, a sheet on a phone: the same hooks). */
export async function choose(w: PageWorld, key: string, choice: string): Promise<void> {
	await press(w, `[data-things-role-menu="${key}"]`);
	await press(w, `[data-things-role-popup="${key}"] [data-things-role-choice="${choice}"]`);
	// The menu (or the phone's sheet, with its history step back) gone before anything else is clicked.
	await w.page.browser.wait(`document.querySelector(${JSON.stringify(`[data-things-role-popup="${key}"]`)}) === null`);
	await w.page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
}

/** Waits until `key`'s role menu (or its words) reads `text`. */
export async function reads(w: PageWorld, key: string, text: string): Promise<void> {
	await w.page.browser.wait(
		`document.querySelector(${JSON.stringify(`[data-things-role-menu="${key}"]`)})?.textContent === ${JSON.stringify(text)}`,
	);
}

/** Whether the page is no wider than the viewport (nothing makes a phone zoom out or scroll sideways). */
export function fits(w: PageWorld): Promise<boolean> {
	return w.page.browser.evaluate<boolean>("document.documentElement.scrollWidth <= window.visualViewport.width");
}

/** Why? of `key`'s row: pressed, its line's words. */
export async function why(w: PageWorld, key: string): Promise<string> {
	await press(w, `[data-things-why="${key}"]`);
	const line = JSON.stringify(`[data-things-why-line="${key}"]`);
	await w.page.browser.wait(`document.querySelector(${line}) !== null`);
	const words = await w.page.browser.evaluate<string>(`document.querySelector(${line}).textContent`);
	// Closed again, so the rows below it are where they were for the next click.
	await press(w, `[data-things-why="${key}"]`);
	await w.page.browser.wait(`document.querySelector(${line}) === null`);
	return words;
}

/**
 * Whether the page says anywhere that something can't be opened (the marks things-decisions 228 forbids: every row a
 * reader sees opens).
 */
export function marksNoAccess(w: PageWorld): Promise<boolean> {
	return w.page.browser.evaluate<boolean>(`/no access|not let in/i.test(document.body.innerText)`);
}

/** Waits for Share drawn with a Share holder's controls and its links (each moves the rows as it comes). */
export async function holder(w: PageWorld): Promise<void> {
	await w.shows("[data-things-share-ready] [data-things-add-people]");
	await w.shows("[data-things-share-ready] [data-things-links]");
}
