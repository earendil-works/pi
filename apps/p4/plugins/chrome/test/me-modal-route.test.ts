// The person's own modal route (`me-modal-route.tsx`, `?modal=pi.chrome.me[/<section>]`, target §21 "Modal routes") in
// a browser, over a page of the test app's tree (Anna's place `A`'s Settings face: drawn in the main area by no app,
// its address never corrected). At the phone's and the desktop's widths, light and dark: their sign-ins, one row each,
// as the server orders them, the latest used first (made in another order): the browser's name ("A browser" for one
// named neither), at its end "This browser" for this page's own wherever it falls (another device of the person marks
// its own), else the day and time it was last used; nothing wider than the window. A row's sheet says how it signed in
// (its provider's title), since when and when last used, and ends it (End for another's, its row going live; Sign out
// for this browser's). At each width: the account, a link, opens it over the page shown, visible (a push); a section is
// chosen in place (a replace: one entry whatever the sections chosen), kept over a reload, the chosen section's link
// focused again on a desktop; one Back goes to the page under it, Forward opens it again at the last section; a phone's
// bar has Back and the close button as touch targets of 48 px, a desktop's section heading and close button share one
// line; its close goes back to the page below it, the focus left on something. On a desktop: Escape closes a sign-in's
// sheet over it first (the modal route dimmed under it meanwhile), then it; a narrower window swaps the modal for the
// sheet at the same section. The profile: the name renamed in its sheet (Escape in its field ends the edit alone; the
// head follows a rename), the field bounded, their groups. On page stand-ins (`me-modal-route.stand-ins.test.tsx`): the
// head, the groups and sections, the start, an old preference's piece, the profile's and the preferences' rows, Sign
// out's one request. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PersonId, SIGN_IN_STORAGE } from "@earendil-works/p4/v1";
import { SignIns } from "@earendil-works/p4/v1/server/sign-in";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
import { at, chromePage, historyMoves, meOver, pathTo, recordHistory } from "./chrome-page.ts";

/** The listed sign-ins: each row's name, whether it is this browser's, its end, and whether it fits the window. */
const ROWS = `[...document.querySelectorAll("[data-sign-in]")].map((row) => {
	const box = row.getBoundingClientRect();
	return {
		name: row.querySelector('[class*="label"]').textContent,
		current: row.hasAttribute("data-this-browser"),
		end: row.querySelector('[class*="value"]').textContent,
		fits: box.left >= 0 && box.right <= innerWidth,
	};
})`;

/** The open sign-in sheet's text, its lines joined. */
const SHEET = `document.querySelector("[data-sign-in-sheet]")?.innerText.replace(/\\s*\\n\\s*/g, " | ")`;

/** Whether `selector` is drawn and visible (not only in the document). */
const visible = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** The section the modal route shows (`data-me-shown`, `""` a phone's list), or `null` with none open. */
const SHOWN = `(document.querySelector("[data-me-shown]")?.dataset.meShown ?? null)`;

/** Waits until the modal route shows section `key` (`""`: a phone's list of sections). */
function shows(page: OpenedPage, key: string): Promise<void> {
	return page.browser.wait(`${SHOWN} === ${JSON.stringify(key)} && ${visible("[data-me]")}`);
}

/** Waits until no modal route is drawn. */
function closed(page: OpenedPage): Promise<void> {
	return page.browser.wait(`document.querySelector("[data-me]") === null`);
}

/** The history calls since `since`, and their count now. */
async function moved(page: OpenedPage, since: number, calls: readonly string[], flow: string): Promise<number> {
	const moves = await historyMoves(page);
	assert.deepEqual(moves.slice(since), calls, flow);
	return moves.length;
}

describe("the person's own modal route", { skip: BROWSER_SKIP }, () => {
	for (const [width, viewport] of [
		["phone", PHONE],
		["desktop", DESKTOP],
	] as const) {
		for (const colorScheme of ["light", "dark"] as const) {
			// Mario on his phone, ERNDL-1271: a cramped table, "owner" twice, dates over four lines.
			it(`lists their sign-ins one row each, this browser marked, and ends another (${width}, ${colorScheme})`, async () => {
				await chromePage(
					"anna",
					async (page, { pi, A, person }) => {
						// Made in one order, last used in another: the page lists them as the server orders them.
						const { chrome: phone, safari } = await page.server.host.root(async (ctx) => {
							const signIns = await ctx.get(SignIns, {});
							const now = Date.now;
							const start = now();
							let at = 0;
							const issue = (who: { person: PersonId; name: string }, label: string) => {
								at += 1;
								Date.now = () => start + at;
								return signIns.issue(
									{ ...who, provider: "owner", subject: who.person, label, kind: "browser" },
									ctx,
								);
							};
							const anna = { person: person.anna, name: "anna" };
							try {
								await issue({ person: person.kim, name: "kim" }, "Firefox · Mac");
								// Its User-Agent named neither browser nor system.
								await issue(anna, "");
								const chrome = await issue(anna, "Chrome · Android");
								const firefox = await issue(anna, "Firefox · Linux");
								const safari = await issue(anna, "Safari · iOS");
								Date.now = () => start + 5 * 60_000;
								await signIns.verify(firefox.token, ctx);
								return { chrome, safari };
							} finally {
								Date.now = now;
							}
						}, context);
						await page.open(meOver(pathTo([pi, A], "/settings"), "sign-ins"));
						await shows(page, "sign-ins");
						await page.browser.wait(`document.querySelectorAll("[data-sign-in]").length === 5`);
						const rows =
							await page.browser.evaluate<{ name: string; current: boolean; end: string; fits: boolean }[]>(
								ROWS,
							);
						assert.deepEqual(
							rows.map(({ name, current, fits }) => ({ name, current, fits })),
							[
								{ name: "Firefox · Linux", current: false, fits: true },
								{ name: "Safari · iOS", current: false, fits: true },
								{ name: "Chrome · Android", current: false, fits: true },
								{ name: "A browser", current: false, fits: true },
								// This page's own, used before the others here: marked where it falls.
								{ name: "browser test", current: true, fits: true },
							],
						);
						assert.equal(rows[4]!.end, "This browser");
						assert.ok(
							rows.slice(0, 4).every(({ end }) => end !== "" && end !== "This browser"),
							JSON.stringify(rows),
						);
						assert.equal(
							await page.browser.evaluate("document.documentElement.scrollWidth === innerWidth"),
							true,
						);
						await page.browser.click(`[data-sign-in="${phone.signIn}"]`);
						await page.browser.wait(`document.querySelector('[data-sign-in-end="${phone.signIn}"]') !== null`);
						assert.match(
							(await page.browser.evaluate<string>(SHEET)) ?? "",
							/Chrome · Android.*Owner link.*Since.*Last used.*End/,
						);
						await page.browser.click(`[data-sign-in-end="${phone.signIn}"]`);
						await page.browser.wait(`document.querySelectorAll("[data-sign-in]").length === 4`);
						await page.browser.wait(`document.querySelector("[data-sign-in-sheet]") === null`);
						// Astra, ERNDL-1271 polish round 2: another device of the person marks its own row, not the first's.
						await page.browser.evaluate(
							`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(safari.token)})`,
						);
						await page.browser.reload();
						await page.browser.wait(
							`document.querySelector("[data-this-browser]")?.dataset.signIn === ${JSON.stringify(safari.signIn)}`,
						);
						assert.equal(
							await page.browser.evaluate(`document.querySelectorAll("[data-this-browser]").length`),
							1,
						);
						await page.browser.click(`[data-sign-in="${safari.signIn}"]`);
						await page.browser.wait(`document.querySelector("[data-sign-in-sheet] [data-sign-in-out]") !== null`);
					},
					{ viewport, colorScheme },
				);
			});
		}

		it(`opens from the account over the page shown, a section chosen in place, Back and Forward (${width})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					const settings = pathTo([pi, A], "/settings");
					await recordHistory(page);
					await page.open(settings);
					await page.browser.wait(visible("[data-things-settings]"));
					let seen = (await historyMoves(page)).length;
					const base = (await page.browser.history()).index;
					// The account is a link to the modal route: one step over the page, at both widths.
					await page.browser.click("[data-account]");
					await at(page, meOver(settings));
					await shows(page, width === "phone" ? "" : "profile");
					seen = await moved(page, seen, ["pushState"], "the account's link");
					assert.equal((await page.browser.history()).index, base + 1, "one entry over the page");
					// Review round 2 (A.3): one entry per modal route, whatever the sections chosen.
					if (width === "phone") {
						await page.browser.click('[data-me-section="preferences"]');
						await shows(page, "preferences");
						await page.browser.click("[data-me-back]");
						await shows(page, "");
					} else {
						await page.browser.click('[data-me-section="preferences"]');
						await shows(page, "preferences");
					}
					await page.browser.click('[data-me-section="sign-ins"]');
					await at(page, meOver(settings, "sign-ins"));
					await shows(page, "sign-ins");
					seen = await moved(
						page,
						seen,
						width === "phone"
							? ["replaceState", "replaceState", "replaceState"]
							: ["replaceState", "replaceState"],
						"sections chosen in place",
					);
					await page.browser.reload();
					await shows(page, "sign-ins");
					// Review round 2 (B): the chosen section's link takes the focus as it opens, also after a reload.
					if (width === "desktop")
						await page.browser.wait(
							`document.activeElement === document.querySelector('[data-me-section="sign-ins"]')`,
						);
					await page.browser.back();
					await at(page, settings);
					await closed(page);
					await page.browser.wait(visible("[data-things-settings]"));
					await page.browser.forward();
					await at(page, meOver(settings, "sign-ins"));
					await shows(page, "sign-ins");
					if (width === "phone") {
						// Review round 2 (B): Back and the close button are touch targets of 48 px.
						assert.deepEqual(
							await page.browser.evaluate(
								`["[data-me-back]", "[data-me-close]"].map((at) => { const box = document.querySelector(at).getBoundingClientRect(); return [box.width, box.height]; })`,
							),
							[
								[48, 48],
								[48, 48],
							],
						);
						// A section's bar has Back to the sections, in place; the sections' bar has the close button.
						await page.browser.click("[data-me-back]");
						await at(page, meOver(settings));
						await shows(page, "");
					} else {
						// Review round 2 (B): the section's heading and the close button on one line.
						const middles = await page.browser.evaluate<number[]>(
							`["[data-me] h3", "[data-me-close]"].map((at) => { const box = document.querySelector(at).getBoundingClientRect(); return box.top + box.height / 2; })`,
						);
						assert.ok(Math.abs(middles[0]! - middles[1]!) <= 2, JSON.stringify(middles));
					}
					seen = (await historyMoves(page)).length;
					await page.browser.click("[data-me-close]");
					await at(page, settings);
					await closed(page);
					await moved(page, seen, ["traverseTo"], "the close: back to the page below it");
					assert.equal(
						await page.browser.evaluate(
							"document.activeElement !== null && document.activeElement !== document.body",
						),
						true,
						"the focus left on something",
					);
				},
				{ viewport },
			);
		});
	}

	it("closes a sign-in's sheet over it first at Escape, then it; a narrow window swaps it for the sheet", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const settings = pathTo([pi, A], "/settings");
				await page.open(meOver(settings, "sign-ins"));
				await shows(page, "sign-ins");
				await page.browser.wait(`document.querySelector("[data-me='modal'] [data-this-browser]") !== null`);
				await page.browser.size(PHONE);
				await page.browser.wait(`document.querySelector("[data-me='sheet']") !== null`);
				await shows(page, "sign-ins");
				await page.browser.size(DESKTOP);
				await page.browser.wait(`document.querySelector("[data-me='modal'] [data-this-browser]") !== null`);
				await page.browser.click("[data-this-browser]");
				await page.browser.wait(visible("[data-sign-in-sheet]"));
				// Review round 2 (B): the modal route dimmed under the sheet (Base UI's nested dialog, the scrim's colour).
				assert.equal(
					await page.browser.evaluate(
						`(() => { const modal = document.querySelector("[data-me='modal'][data-nested-dialog-open]"); return modal !== null && getComputedStyle(modal, "::after").backgroundColor !== "rgba(0, 0, 0, 0)"; })()`,
					),
					true,
					"dimmed",
				);
				await page.browser.escape();
				await page.browser.wait(`document.querySelector("[data-sign-in-sheet]") === null`);
				await at(page, meOver(settings, "sign-ins"));
				await shows(page, "sign-ins");
				await page.browser.escape();
				await at(page, settings);
				await closed(page);
			},
			{ viewport: DESKTOP },
		);
	});

	it("shows the profile as rows: the name renamed in its sheet, Escape there ending the edit alone, the groups", async () => {
		await chromePage("anna", async (page, { pi, A, person }, writes) => {
			const kids = await writes.store((store, ctx) =>
				store.makeGroup({ name: "Kids", managedBy: { kind: "people" } }, ctx),
			);
			await writes.store((store, ctx) =>
				store.addToGroup({ group: kids, person: person.anna, source: { kind: "manual" } }, ctx),
			);
			const profile = meOver(pathTo([pi, A], "/settings"), "profile");
			await page.open(profile);
			await page.browser.wait(`document.querySelector("[data-me-groups]")?.textContent === "GroupsKids"`);
			const field = `document.querySelector("[data-me-rename] [data-things-row-rename]")`;
			// Review round 2 (A.7): Escape in the field ends the edit, the modal route staying.
			await page.browser.click("[data-me-name]");
			await page.browser.wait(`${field} === document.activeElement`);
			await page.browser.escape();
			await page.browser.wait(`document.querySelector("[data-me-rename]") === null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-me]") !== null`), true, "it stays");
			await at(page, profile);
			await page.browser.click("[data-me-name]");
			await page.browser.wait(`${field} === document.activeElement`);
			await page.browser.evaluate(`${field}.select()`);
			// The field stops at the name's wire bound (200): a paste past it never reaches the rename.
			await page.browser.call("Input.insertText", { text: "n".repeat(260) });
			assert.equal(await page.browser.evaluate(`${field}.value.length`), 200);
			await page.browser.evaluate(`${field}.select()`);
			await page.browser.call("Input.insertText", { text: "anna Maria" });
			await page.browser.enter();
			await page.browser.wait(`document.querySelector("[data-me-name]")?.textContent === "Nameanna Maria"`);
			await page.browser.wait(`document.querySelector("[data-me] h2")?.textContent === "anna Maria"`);
		});
	});
});
