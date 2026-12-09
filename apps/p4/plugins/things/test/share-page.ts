// Share's browser tests' helpers (`share*.test.ts`, `invite-sheet.test.ts` and the Settings faces' tests): a party's
// role rows in the store, the selectors and steps a test drives Share's rows by (a party's sheet, its Role pick, its
// row's words, its Why line), a `PickRow`'s pick, a workspace's Settings face and a rename in place, and whether the
// page fits a phone's width.

import type { Party, PersonId, ThingOrWorkspaceId } from "@earendil-works/p4/v1";
import { partyKey } from "../contract.ts";
import type { Paged, PageWorld } from "./page-world.ts";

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
export async function press(w: { readonly page: Paged }, selector: string): Promise<void> {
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

/** The selector of party `key`'s sheet (`PartySheet`: a small modal on a desktop, a bottom sheet on a phone). */
export const sheetOf = (key: string) => `[data-things-party-sheet="${key}"]`;

/**
 * Opens party `key`'s sheet from its row and waits until it has finished appearing; past a handful of parties, from
 * their list's sheet ("People and agents N").
 */
export async function openParty(w: PageWorld, key: string): Promise<void> {
	const row = JSON.stringify(`[data-things-share] [data-things-share-row="${key}"]`);
	// Share's rows drawn: the party's own, or the one row folding them.
	await w.page.browser.wait(`document.querySelector(${row}) !== null || document.querySelector(${FOLDED}) !== null`);
	if (await w.page.browser.evaluate<boolean>(`document.querySelector(${row}) === null`)) {
		await press(w, "[data-things-share-all]");
		await w.page.browser.settled(LISTED);
		await press(w, `${LISTED} [data-things-share-row="${key}"]`);
	} else await press(w, `[data-things-share-row="${key}"]`);
	await w.page.browser.settled(sheetOf(key));
}

/** Share's one row folding its parties, and their list's sheet. */
const FOLDED = JSON.stringify("[data-things-share-all]");
const LISTED = "[data-sheet-frame]:has([data-things-share-search])";

/**
 * Closes party `key`'s sheet (Escape: Back would close a dialog under it too), and the parties' list's sheet it was
 * opened from, and waits until they are gone.
 */
export async function closeParty(w: PageWorld, key: string): Promise<void> {
	await w.page.browser.escape();
	await w.page.browser.wait(`document.querySelector(${JSON.stringify(sheetOf(key))}) === null`);
	await closeList(w);
}

/** Closes the parties' list's sheet, if it is open. */
async function closeList(w: PageWorld): Promise<void> {
	if (await w.gone(LISTED)) return;
	await w.page.browser.escape();
	await w.page.browser.wait(`document.querySelector(${JSON.stringify(LISTED)}) === null`);
}

/**
 * Picks `option` from the `PickRow` `row` (a menu on a desktop, a small sheet on a phone: the same hooks) and waits
 * until its choices are gone.
 */
export async function pick(w: PageWorld, row: string, option: string): Promise<void> {
	await press(w, row);
	await press(w, `[data-pick-option="${option}"]`);
	await w.page.browser.wait(`document.querySelector("[data-pick-option]") === null`);
}

/**
 * In party `key`'s sheet: a rung or `inherit` picked from its Role, `extra:<role>` toggled, or `remove` (Remove from
 * here, Not here); then the sheet closed (a removed party's closes with its row).
 */
export async function choose(w: PageWorld, key: string, choice: string): Promise<void> {
	await openParty(w, key);
	if (choice === "remove") {
		await press(w, `[data-things-party-remove="${key}"]`);
		await w.page.browser.wait(`document.querySelector(${JSON.stringify(sheetOf(key))}) === null`);
		return closeList(w);
	}
	if (choice.startsWith("extra:"))
		await press(w, `${sheetOf(key)} [data-things-party-extra="${choice.slice("extra:".length)}"]`);
	else await pick(w, `[data-things-party-role="${key}"]`, choice);
	await closeParty(w, key);
}

/** Waits until party `key`'s row ends with `text`: its role and where it is set ("Editor · from Global"). */
export async function reads(w: PageWorld, key: string, text: string): Promise<void> {
	await w.page.browser.wait(
		`document.querySelector(${JSON.stringify(`[data-things-share-row="${key}"]`)})?.lastElementChild.textContent === ${JSON.stringify(text)}`,
	);
}

/** Opens the invite sheet from Share (its Invite link row). */
export async function openInvite(w: PageWorld): Promise<void> {
	await press(w, "[data-things-invite-open]");
	await w.page.browser.settled("[data-things-invite]");
}

/** Makes the link as the sheet stands and answers its secret (the URL's fragment). */
export async function makeLink(w: PageWorld): Promise<string> {
	await press(w, "[data-things-invite-go]");
	await w.page.browser.wait(
		`document.querySelector("[data-things-invite-url]")?.value.includes("/_p4/sign-in/invite/#")`,
	);
	const url = await w.page.browser.evaluate<string>(`document.querySelector("[data-things-invite-url]").value`);
	return url.slice(url.indexOf("#") + 1);
}

/** A workspace's Settings face, drawn. */
export const FACE = "[data-things-workspace-settings]";

/** Gives the page's person Editor in Pi too (Team's parent). */
export const inPi = (w: PageWorld) => w.role(w.party, "editor", { workspace: w.pi });

/**
 * Renames in place: the title (or a row sheet's Rename) pressed open by `open`, the field `field`'s text replaced by
 * `name`, Enter.
 */
export async function renameIn(w: { readonly page: Paged }, open: string, field: string, name: string): Promise<void> {
	await press(w, open);
	await w.page.browser.wait(`document.activeElement?.matches(${JSON.stringify(field)}) === true`);
	await w.page.browser.evaluate(`document.querySelector(${JSON.stringify(field)}).select()`);
	await w.page.browser.call("Input.insertText", { text: name });
	await w.page.browser.enter();
}

/** Whether `selector` is a row that does something when pressed (a button), not words alone. */
export function pressable(w: PageWorld, selector: string): Promise<boolean> {
	return w.page.browser.evaluate<boolean>(`document.querySelector(${JSON.stringify(selector)}).tagName === "BUTTON"`);
}

/** Whether the page is no wider than the viewport (nothing makes a phone zoom out or scroll sideways). */
export function fits(w: PageWorld): Promise<boolean> {
	return w.page.browser.evaluate<boolean>("document.documentElement.scrollWidth <= window.visualViewport.width");
}

/** The Why line of party `key`: its sheet opened, the line's words read, the sheet closed again. */
export async function why(w: PageWorld, key: string): Promise<string> {
	await openParty(w, key);
	const line = JSON.stringify(`[data-things-why-line="${key}"]`);
	// The line shows once the place above it names is known.
	await w.page.browser.wait(`document.querySelector(${line}) !== null`);
	const words = await w.page.browser.evaluate<string>(`document.querySelector(${line}).textContent`);
	await closeParty(w, key);
	return words;
}

/**
 * Whether the page says anywhere that something can't be opened (the marks things-decisions 228 forbids: every row a
 * reader sees opens).
 */
export function marksNoAccess(w: PageWorld): Promise<boolean> {
	return w.page.browser.evaluate<boolean>(`/no access|not let in/i.test(document.body.innerText)`);
}

/** Waits for Share drawn with a Share holder's controls (Add people and Invite link after its parties' rows). */
export async function holder(w: PageWorld): Promise<void> {
	await w.shows("[data-things-share] [data-things-add-people]");
	await w.shows("[data-things-share] [data-things-invite-open]");
}
