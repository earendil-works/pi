// The person's own modal route (`me-modal-route.tsx`, `?modal=pi.chrome.me[/<section>]`, target §21 "Modal routes") in
// a browser, over a page of the test app's tree (Anna's place `A`'s Settings face: drawn in the main area by no app,
// its address never corrected). At the phone's and the desktop's widths, light and dark: their sign-ins, one row each,
// this page's own first under "This browser" wherever the server's order puts it (another device of the person marks
// its own), then the others as the server orders them, the latest used first (made in another order): the browser's
// name ("A browser" for one named neither) and its facts (when last used, when and how it signed in); nothing wider
// than the window. A row's Sign out asks in place, in a popover from it, and signs another out once asked, its row
// going live. At each width: the account, a link, opens it over the page shown, visible (a push); a section is
// chosen in place (a replace: one entry whatever the sections chosen), kept over a reload, the chosen section's link
// focused again on a desktop; one Back goes to the page under it, Forward opens it again at the last section; a phone's
// bar has Back and the close button as touch targets of 48 px, a desktop's section heading and close button share one
// line; its close goes back to the page below it, the focus left on something. On a desktop: Sign in another device,
// the row above Sign-ins, makes a device link at a press (the test Pi has no host name; on loopback, so it says to open
// it in another browser on this device, with no QR code), which signs another browser in, whose sign-in then shows in Sign-ins "with Sign-in link"; Tab to a sign-in's Sign out shows its tooltip; Escape closes its question, returning focus without the tooltip, then closes the modal. A
// narrower window swaps it for the sheet at the same section. The profile: the name typed in place (Escape in its
// field takes the edit back alone; Enter saves it, the head following), the field bounded, their groups. In component
// tests (`me-modal-route.component.test.tsx`): the head, the groups and sections, the start, an old preference's
// piece, the profile's and the preferences' rows, Sign out's one request. Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.
// roam-test: service worker (signing another browser out)

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PersonId, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { BROWSER_SKIP, Browser, DESKTOP, type OpenedPage, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { at, chromePage, historyMoves, meOver, pathTo, recordHistory } from "./chrome-page.ts";

/** The listed sign-ins: each row's name, whether it is this browser's, its facts, and whether it fits the window. */
const ROWS = `[...document.querySelectorAll("[data-sign-in]")].map((row) => {
	const box = row.getBoundingClientRect();
	return {
		name: row.querySelector("[data-sign-in-name]").textContent,
		current: row.hasAttribute("data-this-browser"),
		facts: [...row.querySelectorAll("[data-sign-in-facts] > * > *")].map((fact) => fact.textContent),
		fits: box.left >= 0 && box.right <= innerWidth,
	};
})`;

/** The open sign-in question's text, its lines joined. */
const QUESTION = `document.querySelector("[data-sign-in-ask]")?.innerText.replace(/\\s*\\n\\s*/g, " | ")`;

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
			it(`lists their sign-ins one row each, this browser first, and signs another out (${width}, ${colorScheme})`, async () => {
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
							await page.browser.evaluate<{ name: string; current: boolean; facts: string[]; fits: boolean }[]>(
								ROWS,
							);
						assert.deepEqual(
							rows.map(({ name, current, fits }) => ({ name, current, fits })),
							[
								// This page's own, used before the others here: first all the same.
								{ name: "browser test", current: true, fits: true },
								{ name: "Firefox · Linux", current: false, fits: true },
								{ name: "Safari · iOS", current: false, fits: true },
								{ name: "Chrome · Android", current: false, fits: true },
								{ name: "A browser", current: false, fits: true },
							],
						);
						assert.equal(rows[0]!.facts.length, 1, JSON.stringify(rows));
						assert.ok(
							rows
								.slice(1)
								.every(
									({ facts }) =>
										facts.length === 2 &&
										facts[0]!.startsWith("Last used ") &&
										facts[1]!.endsWith("Owner link"),
								),
							JSON.stringify(rows),
						);
						assert.equal(
							await page.browser.evaluate("document.documentElement.scrollWidth === innerWidth"),
							true,
						);
						await page.browser.click(`[data-sign-in-out="${phone.signIn}"]`);
						await page.browser.wait(visible(`[data-sign-in-ask="${phone.signIn}"]`));
						assert.match(
							(await page.browser.evaluate<string>(QUESTION)) ?? "",
							/Sign out Chrome · Android\?.*Last used.*It has to sign in again\..*Cancel.*Sign out/,
						);
						await page.browser.click(`[data-sign-in-ask="${phone.signIn}"] [data-things-confirm-go]`);
						await page.browser.wait(`document.querySelectorAll("[data-sign-in]").length === 4`);
						await page.browser.wait(`document.querySelector("[data-sign-in-ask]") === null`);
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
						await page.browser.click(`[data-sign-in-out="${safari.signIn}"]`);
						await page.browser.wait(visible(`[data-sign-in-ask="${safari.signIn}"]`));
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
						// Back is the single control in the section's bar, with a 48 px touch target.
						assert.deepEqual(
							await page.browser.evaluate(`(() => {
								const box = document.querySelector("[data-me-back]").getBoundingClientRect();
								return [box.width, box.height];
							})()`),
							[48, 48],
						);
						assert.ok(await page.browser.evaluate(`document.querySelector("[data-me-close]") === null`));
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

	it("shows a sign-in's tooltip when the person tabs to Sign out", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				await page.open(meOver(pathTo([pi, A], "/settings"), "sign-ins"));
				const { browser } = page;
				await browser.wait(visible("[data-this-browser] [data-sign-in-out]"));
				await browser.wait(`document.activeElement.matches('[data-me-section="sign-ins"]')`);
				await browser.evaluate(`document.querySelector("[data-me-close]").focus()`);
				for (const type of ["keyDown", "keyUp"])
					await browser.call("Input.dispatchKeyEvent", {
						type,
						key: "Tab",
						code: "Tab",
						windowsVirtualKeyCode: 9,
					});
				await browser.wait(`document.activeElement.matches("[data-this-browser] [data-sign-in-out]")`);
				await browser.wait(visible("[data-sign-in-tip]"));
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-sign-in-tip]").textContent`),
					"Sign out of this browser",
				);
			},
			{ viewport: DESKTOP },
		);
	});

	it("keeps its rows in place as the person's name comes in, after a load of its own (phone)", async () => {
		await chromePage(
			"anna",
			async (page) => {
				const { browser } = page;
				// Where the first section's row is at each frame, from the sheet's top: it slides in with its rows.
				await browser.call("Page.addScriptToEvaluateOnNewDocument", {
					source: `window.places = new Set(); window.nameless = false; (function look() {
	const sheet = document.querySelector("[data-me]"), row = sheet?.querySelector("[data-me-section]");
	if (row) {
		window.nameless ||= sheet.querySelector("[data-person-initial]") === null;
		window.places.add(row.getBoundingClientRect().top - sheet.getBoundingClientRect().top);
	}
	requestAnimationFrame(look);
})();`,
				});
				await page.open(meOver("/"));
				await browser.wait(`document.querySelector("[data-me] [data-person-initial]") !== null`);
				await browser.settled("[data-me]");
				assert.equal(await browser.evaluate("window.nameless"), true, "the rows were there before the name");
				assert.equal(await browser.evaluate("window.places.size"), 1, "the row's places");
			},
			{ viewport: PHONE },
		);
	});

	it("signs another browser in by a device link it shows, that browser's sign-in then listed live", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				await page.open(meOver(pathTo([pi, A], "/settings"), "sign-ins"));
				await shows(page, "sign-ins");
				await page.browser.wait(`document.querySelectorAll("[data-sign-in]").length === 1`);
				// Sign in another device, the row above Sign-ins: with no host name (the test Pi's), its link for another
				// browser here is made only on a press.
				await page.browser.click('[data-me-section="another-device"]');
				await shows(page, "another-device");
				await page.browser.click("[data-device-link] [data-device-link-make]");
				await page.browser.wait(visible("[data-device-link] [data-device-link-local]"));
				const url = await page.browser.evaluate<string>(`document.querySelector("[data-device-link-url]").value`);
				assert.ok(url.startsWith(`${page.origin}/_pi-roam/sign-in/link/#`), url);
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-device-link] [data-things-qr]") === null`),
					true,
					"on loopback: to open in another browser here, no QR code",
				);
				const other = await Browser.start();
				try {
					await other.open(url);
					await other.wait(
						`location.pathname === "/" && localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)}) !== null`,
					);
				} finally {
					await other.close();
				}
				await page.browser.click('[data-me-section="sign-ins"]');
				await shows(page, "sign-ins");
				await page.browser.wait(`document.querySelectorAll("[data-sign-in]").length === 2`);
				const rows = await page.browser.evaluate<{ name: string; current: boolean; facts: string[] }[]>(ROWS);
				assert.match(rows[1]?.facts.at(-1) ?? "", / with Sign-in link$/, JSON.stringify(rows));
			},
			{ viewport: DESKTOP },
		);
	});

	it("closes a sign-in's question over it first at Escape, then it; a narrow window swaps it for the sheet", async () => {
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
				await page.browser.click("[data-this-browser] [data-sign-in-out]");
				await page.browser.wait(visible("[data-sign-in-ask]"));
				await page.browser.escape();
				await page.browser.wait(`document.querySelector("[data-sign-in-ask]") === null`);
				await at(page, meOver(settings, "sign-ins"));
				await shows(page, "sign-ins");
				await page.browser.wait(`document.activeElement.matches("[data-this-browser] [data-sign-in-out]")`);
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-sign-in-tip][data-open]") === null`),
					true,
					"returning focus leaves the tooltip closed",
				);
				await page.browser.escape();
				await at(page, settings);
				await closed(page);
			},
			{ viewport: DESKTOP },
		);
	});

	it("shows the profile as rows: the name typed in place, Escape there taking the edit back alone, the groups", async () => {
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
			const field = `document.querySelector("[data-me-name-field]")`;
			// Escape in the field takes the edit back, the modal route staying.
			await page.browser.click("[data-me-name-field]");
			await page.browser.wait(`${field} === document.activeElement`);
			await page.browser.call("Input.insertText", { text: "x" });
			await page.browser.escape();
			await page.browser.wait(`${field}?.value === "anna"`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-me]") !== null`), true, "it stays");
			await at(page, profile);
			await page.browser.evaluate(`${field}.select()`);
			// The field stops at the name's wire bound (200): a paste past it never reaches the rename.
			await page.browser.call("Input.insertText", { text: "n".repeat(260) });
			assert.equal(await page.browser.evaluate(`${field}.value.length`), 200);
			await page.browser.evaluate(`${field}.select()`);
			await page.browser.call("Input.insertText", { text: "anna Maria" });
			await page.browser.enter();
			await page.browser.wait(`${field}?.value === "anna Maria"`);
			await page.browser.wait(`document.querySelector("[data-me] h2")?.textContent === "anna Maria"`);
		});
	});
});
