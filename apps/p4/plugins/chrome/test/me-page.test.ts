// The person's own page (`me-page.tsx`) in a browser, at the phone's and the desktop's widths, light and dark: their
// name in the head (renamed in place, the head following it), their groups (`PersonDetails`: who manages each) and
// their sign-ins, one row each, as the server orders them, the latest used first (made in another order): the browser's
// name ("A browser" for one named neither), at its end "This browser" for this page's own wherever it falls (another
// device of the person marks its own), else the day and time it was last used; nothing wider than the window. A row's
// sheet says how it signed in (its provider's title), since when and when last used, and ends it (End for another's,
// its row going live; Sign out for this browser's). On page stand-ins (`me-page.stand-ins.test.tsx`): an owner marked
// in the head once, a member not at all, and a Sign out clicked twice while its answer is on its way sending one
// request, its failure in the chrome's words. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PersonId, SIGN_IN_STORAGE } from "@earendil-works/p4/v1";
import { SignIns } from "@earendil-works/p4/v1/server/sign-in";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { chromePage } from "./chrome-page.ts";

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

describe("the person's own page", { skip: BROWSER_SKIP }, () => {
	for (const [width, viewport] of [
		["phone", PHONE],
		["desktop", DESKTOP],
	] as const) {
		for (const colorScheme of ["light", "dark"] as const) {
			// Mario on his phone, ERNDL-1271: a cramped table, "owner" twice, dates over four lines.
			it(`lists their sign-ins one row each, this browser marked, and ends another (${width}, ${colorScheme})`, async () => {
				await chromePage(
					"anna",
					async (page, { person }) => {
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
						await page.open("/me");
						await page.browser.wait(
							`document.querySelector("[data-me] [data-things-name]")?.textContent === "anna"`,
						);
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
	}

	it("shows their details: the name renamed in place (the head follows), their groups with who manages each", async () => {
		await chromePage("anna", async (page, { person }, writes) => {
			const kids = await writes.store((store, ctx) =>
				store.makeGroup({ name: "Kids", managedBy: { kind: "people" } }, ctx),
			);
			await writes.store((store, ctx) =>
				store.addToGroup({ group: kids, person: person.anna, source: { kind: "manual" } }, ctx),
			);
			await page.open("/me");
			const group = `document.querySelector('[data-things-person-group="${kids}"]')`;
			await page.browser.wait(`${group}?.textContent === "KidsManaged by the owners · Added by hand"`);
			await page.browser.click("[data-me] [data-things-rename-open]");
			await page.browser.wait(`document.querySelector("[data-things-rename]") === document.activeElement`);
			await page.browser.evaluate(`document.querySelector("[data-things-rename]").select()`);
			// The field stops at the name's wire bound (200): a paste past it never reaches the rename.
			await page.browser.call("Input.insertText", { text: "n".repeat(260) });
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-things-rename]").value.length`), 200);
			await page.browser.evaluate(`document.querySelector("[data-things-rename]").select()`);
			await page.browser.call("Input.insertText", { text: "anna Maria" });
			await page.browser.enter();
			await page.browser.wait(
				`document.querySelector("[data-me] [data-things-name]")?.textContent === "anna Maria"`,
			);
			// The sign-ins stay below them.
			await page.browser.wait(`document.querySelector("[data-sign-in]") !== null`);
		});
	});
});
