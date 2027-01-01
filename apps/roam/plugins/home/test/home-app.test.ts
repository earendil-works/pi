// The home app (`home-app.tsx`) in a browser, on a fresh Pi with every built-in plugin and the test model provider's
// kind: `/` draws it (the install's default, written in place as `?app=pi.home.app`). On a new Pi the Pi Roam intro
// (`intro.tsx`) plays first on the owner's first run (drawn under it, inert, its hero's symbol and letters and what
// its entrance brings in waiting), landing on the hero by itself or at once on a key, also with reduced motion, once per
// person and device; then the owner's first run (`first-run.tsx`), the choice open at once: the hero and the apps,
// Coding asking with the floor of Global's things and the provider choice beside it (no × to fold it: on a phone the
// sheet's × lowers it and the asking app raises it) (no provider's models read meanwhile; no Radius
// card without the Radius plugin; All model providers opens the add dialog over the model provider kinds at Pi; a
// provider with several ways to sign in grows its card to hold them, Escape, its press or another's opening folding
// them, a running sign-in left alone; one with a single way starts it); a provider coming in lands in the slot, the
// act becomes Connected (listing it) and the app lights; Connected's Continue shows Session defaults, whose Continue
// opens the app, and Back is the returning Home: Models on demand
// on a phone (dismissed by tap, swipe or Back), the provider listed. No intro once a
// provider is in Pi or without the providers plugin; a member gets the returning Home without Add provider; a guest of a
// session below Pi gets the guest Home (the greeting and the page's apps, Coding opening on her session), a person
// with no role anywhere its line saying nothing is shared. Back during Continue keeps the first run visible.
// A press during the intro or the entrance only hurries it: each part of the entrance takes none until it arrived.
// Desktop and phone. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	PHONE,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { historyMoves, recordFrames, recordHistory, sentHolds } from "../../../test/page-tools.ts";
import { starterOpensWith } from "../../../test/starter-coding.ts";
import { BY } from "../../../test/things/kind-server.ts";

/** The page's person. */
type Person = Extract<PiRoamPrincipal, { kind: "person" }>;

/**
 * The radius-access test plugin: with the radius plugin left out it serves `RadiusAccess` (not connected), so the
 * backup plugin's hold of it binds instead of waiting, which Chord reports after 5 s (a slow run's server error).
 */
const RADIUS_ACCESS = new URL("../../../test/plugins/radius-access", import.meta.url).pathname;

/**
 * A fresh Pi's page (opening with the coding app) signed in as its owner, as Leo, a Viewer of Pi, or as Sam, with no
 * role anywhere, with the built-in
 * plugins `leaveOut` names left out (the radius plugin's access then served unconnected); Pi's id.
 */
async function freshPi(
	viewport: Viewport,
	who: "owner" | "member" | "stranger",
	leaveOut: readonly string[] = [],
): Promise<{ readonly page: OpenedPage; readonly pi: WorkspaceId }> {
	let pi = PI_WORKSPACE;
	const page = await openPage(
		{
			// The test model provider's kind is a providers plugin's kind: without that plugin it is left out too.
			plugins: [
				...(leaveOut.includes("providers") ? [] : [TEST_MODEL_PROVIDER]),
				...(leaveOut.includes("radius") ? [RADIUS_ACCESS] : []),
			],
			leaveOut,
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await thingsStore(server.host, rctx);
					pi = store.pi;
					await starterOpensWith(store, pi, ctx);
					if (who === "owner")
						return { kind: "person", person: (await machineOwner(server, ctx)).person, name: "Anna" } as const;
					if (who === "stranger") {
						const sam = await store.createPerson({ name: "Sam", madeBy: BY }, ctx);
						return { kind: "person", person: sam, name: "Sam" } as const;
					}
					const leo = await store.createPerson({ name: "Leo", madeBy: BY }, ctx);
					await store.setRole(
						{ workspace: pi, party: { kind: "person", person: leo }, role: "viewer", source: BY, by: BY },
						ctx,
					);
					return { kind: "person", person: leo, name: "Leo" } as const;
				}, ctx),
		},
		context,
	);
	return { page, pi };
}

/** The first run's tile keyed `app` (`coding`, or a `tile` part's name: `SHOW_AROUND`). */
function tile(app: string): string {
	return `[data-app-tile="${app}"]`;
}

/** The onboarding's Show me around tile's part name. */
const SHOW_AROUND = "pi.onboarding.show-around";

/** Whether `selector` matches, as a page script. */
function present(selector: string): string {
	return `(document.querySelector(${JSON.stringify(selector)}) !== null)`;
}

/** A page expression: whether what `selector` matches is drawn. */
function shown(selector: string): string {
	return `(document.querySelector(${JSON.stringify(selector)})?.checkVisibility() === true)`;
}

/** A page expression: whether what `selector` matches is drawn and seen (not hidden, not transparent). */
function seen(selector: string): string {
	return `(document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true)`;
}

/** The hero's symbol and the last letter of its wordmark (the intro hands both over). */
const HERO_SYMBOL = "[data-home-hero] [data-symbol]";
const LAST_LETTER = "[data-home-hero] [data-wordmark] path:nth-child(4)";

/**
 * What the first run's connected state and the returning Home share: the hero's room, the tiles and (a desktop's) the
 * act and its head.
 */
const SHARED = ["[data-home-hero]", tile("coding"), tile(SHOW_AROUND), "[data-act-panel]", "[data-act-head]"] as const;
const SHARED_PHONE = ["[data-home-hero]", tile("coding"), tile(SHOW_AROUND)] as const;

/**
 * A page expression: the boxes of what `selectors` match, from the top of home's column, rounded, as text (the act's
 * without its height: its rows differ).
 */
function boxes(selectors: readonly string[]): string {
	return `(() => { const top = document.querySelector("[data-home-app]").getBoundingClientRect().top; return JSON.stringify(${JSON.stringify(selectors)}.map((selector) => { const box = document.querySelector(selector).getBoundingClientRect(); const at = [box.left, box.top - top, box.width]; return (selector === "[data-act-panel]" ? at : [...at, box.height]).map(Math.round); })); })()`;
}

/** A page expression: whether home's stage has no arrival running (a loop or a hover's transition aside). */
const STILL = `[...document.querySelectorAll("[data-stage]")].every((part) => part.getAnimations({ subtree: true }).every((animation) => animation instanceof CSSTransition || !Number.isFinite(Number(animation.effect.getComputedTiming().endTime))))`;

/** A page expression: when the last arrival running in Home ends, in ms from now (a loop or a transition aside). */
const LAST_ARRIVAL = `Math.max(0, ...document.querySelector("[data-home-app]").getAnimations({ subtree: true }).filter((animation) => !(animation instanceof CSSTransition) && Number.isFinite(Number(animation.effect.getComputedTiming().endTime))).map((animation) => Number(animation.effect.getComputedTiming().endTime) - Number(animation.currentTime ?? 0)))`;

/** Connected's Continue (the act's last button, after Add more providers). */
const CONNECTED_CONTINUE = "[data-home-connected] ~ div > button:last-child";

/** Presses the button whose text is `text`, as a page script. */
function press(text: string): string {
	return `[...document.querySelectorAll("button")].find((button) => button.textContent === ${JSON.stringify(text)}).click()`;
}

/** The first run's parts still arriving in the entrance after the intro (inert until then). */
const ARRIVING = ["[data-app-tile]", "[data-floor]", "[data-caption]", "[data-act-panel]"]
	.map((part) => `${part}[inert]`)
	.join(", ");

/** Opens `/`, past the intro when it plays (a key skips it) and the entrance's arrivals. */
async function openHome(page: OpenedPage): Promise<void> {
	const { browser } = page;
	await page.open("/");
	await browser.wait(`${present("[data-home-intro]")} || ${present("[data-home-view='skip']")}`);
	if (await browser.evaluate<boolean>(present("[data-home-intro]")))
		await browser.evaluate(`dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
	await browser.wait(`!${present("[data-home-intro]")} && !${present(ARRIVING)}`);
}

// Safari leaves :hover on the row replacing a button under the finger (Back to Models → Add provider).
// Move a pointer without pressing on both viewports. Only a hover-capable device should paint a highlight.
async function checkRowHover({ browser }: OpenedPage, selector: string, viewport: Viewport): Promise<void> {
	await browser.settled(selector);
	const row = `document.querySelector(${JSON.stringify(selector)})`;
	const fill = `getComputedStyle(${row}).backgroundColor`;
	// The resting fill with the pointer off the row: an earlier click may have left it right where the row is now.
	await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
	await browser.wait(`!${row}.matches(':hover')`);
	const resting = await browser.evaluate<string>(fill);
	const target = await browser.box(selector);
	await browser.call("Input.dispatchMouseEvent", {
		type: "mouseMoved",
		x: target.x + target.width / 2,
		y: target.y + target.height / 2,
	});
	await browser.wait(`${row}.matches(':hover')`);
	await browser.settled(selector);
	assert.equal((await browser.evaluate<string>(fill)) !== resting, !viewport.phone, `hover fill on ${selector}`);
}

describe("the home app", { skip: BROWSER_SKIP }, () => {
	it("opens no drawer over the person's settings; it comes once they are closed (phone)", async () => {
		const { page } = await freshPi(PHONE, "owner");
		try {
			const { browser } = page;
			// Its pauses pace motion alone, so the drawer is due as soon as the floor is named.
			await browser.call("Emulation.setEmulatedMedia", {
				features: [{ name: "prefers-reduced-motion", value: "reduce" }],
			});
			// Whether the drawer was ever there while the settings were.
			await browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `window.covered = false; new MutationObserver(() => {
	window.covered ||= document.querySelector("[data-me]") !== null && document.querySelector("[data-act-sheet]") !== null;
}).observe(document, { childList: true, subtree: true });`,
			});
			await page.open("/?modal=pi.chrome.me/preferences");
			// The floor is named in the steps right before the drawer's.
			await browser.wait(`document.querySelector("[data-others]:not([hidden])") !== null`);
			for (const press of ["[data-me-back]", "[data-me-close]"]) {
				await browser.settled("[data-me]");
				await browser.click(press);
			}
			await browser.settled("[data-act-sheet]");
			assert.equal(await browser.evaluate("window.covered"), false, "no drawer over the settings");
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("keeps the tiles accessible until Models opens, then dismisses by outside tap, swipe or Back on a phone", async () => {
		const { page, pi } = await freshPi(PHONE, "owner");
		try {
			const { browser } = page;
			const trigger = "[data-home-models]";
			const drawer = '[data-act-sheet][data-act="models"]';
			const name = "Local OpenAI-compatible provider (work)";
			// SAFETY: freshPi signs in as a person.
			await testModelProvider(page.server, { workspace: pi, by: page.as as Person, name }, context);
			await recordHistory(page);
			await page.open("/");
			await browser.wait(seen("[data-home-welcome]"));
			assert.equal(await browser.evaluate(present("[data-act-sheet]")), false, "no drawer on arrival");
			await browser.settled(tile("coding"));
			await browser.settled(trigger);
			const start = (await browser.history()).index;
			const before = (await historyMoves(page)).length;
			const open = async () => {
				await browser.click(trigger);
				await browser.settled(drawer);
				await browser.wait(seen("[data-act-backdrop]"));
				assert.equal(
					await browser.evaluate(`(() => {
						const dialog = document.querySelector('[data-act-sheet][role="dialog"]');
						return document.getElementById(dialog.getAttribute("aria-labelledby"))?.textContent;
					})()`),
					"Models",
				);
			};
			const closed = async () => {
				await browser.wait(`!${present("[data-act-sheet]")} && !history.state.roamSheet`);
				await browser.settled(trigger);
				assert.equal((await browser.history()).index, start);
			};
			await open();
			await browser.wait(seen("[data-home-provider]"));
			// A real tap where the Coding tile sits must dismiss, not open Coding.
			const box = await browser.box(tile("coding"));
			const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
			assert.ok(point.y < (await browser.box(drawer)).y, "Coding is behind the backdrop");
			await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
			await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
			await closed();

			await open();
			const panel = await browser.box(drawer);
			const middle = panel.x + panel.width / 2;
			await browser.swipe(middle, panel.y + 12, middle, PHONE.height - 8);
			await closed();

			await open();
			await browser.click("[data-home-defaults-row]");
			await browser.wait(seen("[data-home-defaults]"));
			await browser.evaluate(press("Back to Models"));
			await browser.click("[data-home-defaults-row]");
			await browser.wait(seen("[data-home-defaults]"));
			await browser.back();
			await closed();
			assert.deepEqual((await historyMoves(page)).slice(before), [
				"pushState",
				"traverseTo",
				"pushState",
				"traverseTo",
				"pushState",
			]);

			await open();
			await browser.escape();
			await closed();
			await browser.wait("document.activeElement?.hasAttribute('data-home-models')");
			await open();
			// At the desktop breakpoint both columns must shrink, not squeeze the name to a letter per line.
			await browser.size({ ...DESKTOP, width: 768 });
			await browser.settled('[data-act-panel][data-act="models"]');
			assert.ok(
				await browser.evaluate(`(() => {
					const row = document.querySelector("[data-home-provider]");
					const value = document.querySelector("[data-home-defaults-row] [id]");
					return row.offsetHeight < 144 && value.clientWidth >= value.scrollWidth;
				})()`),
				"the provider and session defaults fit in the narrow desktop panel",
			);
			await browser.wait("!history.state.roamSheet");
			await browser.size(PHONE);
			await closed();
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("Back during the first run's Continue cancels the departure and leaves Home usable on a phone", async () => {
		const { page, pi } = await freshPi(PHONE, "owner");
		try {
			const { browser } = page;
			await browser.call("Emulation.setEmulatedMedia", {
				features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
			});
			await recordHistory(page);
			await openHome(page);
			await browser.wait(seen("[data-home-providers]"));
			assert.ok(page.as?.kind === "person");
			await testModelProvider(page.server, { workspace: pi, by: page.as }, context);
			await browser.settled('[data-act-sheet][data-act="connected"]');
			await browser.click(CONNECTED_CONTINUE);
			const defaults = '[data-act-sheet][data-act="defaults"]';
			await browser.settled(defaults);
			const start = (await browser.history()).index;
			const before = (await historyMoves(page)).length;
			const back = async () => {
				await browser.back();
				await browser.wait(`!${present("[data-act-sheet]")} && !history.state.roamSheet`);
				assert.equal((await browser.history()).index, start - 1);
			};

			const actions = "[data-home-defaults] ~ div > button";
			// Hold the page growing out of the tile from its first frame, even on a slow machine.
			await browser.evaluate(`(() => {
				const observer = new MutationObserver(() => {
					const growth = document.getAnimations().find(a => a.effect.getKeyframes()[0]?.clipPath);
					if (!growth) return;
					observer.disconnect();
					growth.pause();
					window.growth = growth;
				});
				observer.observe(document.body, { childList: true });
			})()`);
			await browser.click(`${actions}:first-child`);
			await browser.wait('window.growth?.playState === "paused"');
			await browser.wait('getComputedStyle(document.querySelector("[data-home-app]")).opacity === "0"');
			await back();
			// Let an uncancelled animation finish so a late navigation can't pass the history check.
			await browser.evaluate('if (window.growth.playState === "paused") window.growth.finish()');
			assert.deepEqual((await historyMoves(page)).slice(before), []);
			assert.equal(await browser.evaluate("window.growth.effect.target.isConnected"), false);
			assert.equal(await browser.evaluate(seen(tile("coding"))), true);
			await browser.click("[data-home-open-defaults]");
			await browser.settled(defaults);
			await browser.click(`${actions}:first-child`);
			await browser.wait('location.search === "?app=pi.coding.app"');
			assert.deepEqual((await historyMoves(page)).slice(before), ["pushState", "replaceState"]);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`plays the Pi Roam intro on a new Pi, then the first run; a key skips it; once per person and device; none once a provider is in Pi (${form})`, async () => {
			const { page, pi } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present("[data-home-intro]"));
				// Home is drawn under the intro, inert, its apps waiting for the entrance.
				await browser.wait(present(tile("coding")));
				assert.equal(await browser.evaluate(present(`[data-home-view="play"][inert]`)), true, "home inert");
				assert.equal(await browser.evaluate(present("[data-act-sheet]")), false, "no drawer over the intro");
				assert.equal(await browser.evaluate(seen(tile("coding"))), false, "home waits");
				await browser.evaluate(`dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
				await browser.wait(`!${present("[data-home-intro]")} && ${shown(tile("coding"))}`);
				// Cut short, the entrance is brisk: every arrival in Home ends within a second, not beat by beat.
				assert.ok((await browser.evaluate<number>(LAST_ARRIVAL)) < 1000, "the parts come in together after a skip");
				// The whole lockup at once: the hero's symbol and its four letters.
				assert.equal(await browser.evaluate(seen(HERO_SYMBOL)), true, "the hero's symbol");
				assert.equal(await browser.evaluate(seen(LAST_LETTER)), true, "the hero's M");
				assert.equal(await browser.evaluate(present("[data-home-view][inert]")), false, "home no longer inert");
				assert.equal(await browser.evaluate("location.pathname + location.search"), "/?app=pi.home.app");
				await browser.reload();
				await browser.wait(shown(tile("coding")));
				assert.equal(
					await browser.evaluate(present("[data-home-intro]")),
					false,
					"played once per person and device",
				);
				// SAFETY: the page signed in as a person (`freshPi`).
				await testModelProvider(page.server, { workspace: pi, by: page.as as Person }, context);
				await browser.reload();
				await browser.wait(shown("[data-home-back]"));
				assert.equal(await browser.evaluate(present("[data-home-intro]")), false, "no intro once set up");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		for (const when of ["intro", "entrance"] as const)
			it(`takes no press on a part still arriving: a press where an app lands during the ${when} only hurries it (${form})`, async () => {
				const { page } = await freshPi(viewport, "owner");
				try {
					const { browser } = page;
					await page.open("/");
					await browser.wait(`${present("[data-home-intro]")} && ${present(tile(SHOW_AROUND))}`);
					// The intro plays to its end; the entrance's parts come in, Show me around's tile still on its way.
					if (when === "entrance") {
						await browser.wait(`!${present("[data-home-intro]")}`);
						assert.equal(
							await browser.evaluate(present(`${tile(SHOW_AROUND)}[inert]`)),
							true,
							"the arriving tile",
						);
					}
					// A real press (down, up, so a click) where Show me around's tile lands: it would open the tour.
					const box = await browser.box(tile(SHOW_AROUND));
					const at = { x: box.x + box.width / 2, y: box.y + box.height / 2, button: "left", clickCount: 1 };
					for (const type of ["mousePressed", "mouseReleased"])
						await browser.call("Input.dispatchMouseEvent", {
							type,
							...at,
							buttons: type === "mousePressed" ? 1 : 0,
						});
					await browser.wait(`!${present("[data-home-intro]")} && ${STILL} && !${present(ARRIVING)}`);
					assert.equal(await browser.evaluate("location.pathname + location.search"), "/?app=pi.home.app");
					// Once in, the tile takes its press (on a phone the choice's sheet is up over it).
					if (!viewport.phone) {
						await browser.click(tile(SHOW_AROUND));
						await browser.wait(`location.search === "?app=pi.onboarding.app"`);
					}
					assert.deepEqual(browser.errors, []);
					assert.deepEqual(page.server.errors, []);
				} finally {
					await page.close(context);
				}
			});

		for (const motion of ["no-preference", "reduce"] as const) {
			it(`lands the intro on the first run's hero by itself, then the entrance plays (${form}, reduced motion: ${motion})`, async () => {
				const { page } = await freshPi(viewport, "owner");
				try {
					const { browser } = page;
					await browser.call("Emulation.setEmulatedMedia", {
						features: [{ name: "prefers-reduced-motion", value: motion }],
					});
					await page.open("/");
					// With reduced motion the intro may have ended already by the first look.
					await browser.wait(`${present("[data-home-intro]")} || ${present(`[data-home-view="played"]`)}`);
					// The M comes last (with reduced motion the lockup fades in at once).
					if (motion === "no-preference")
						assert.equal(await browser.evaluate(seen(LAST_LETTER)), false, "the M waits for the intro");
					await browser.wait(`!${present("[data-home-intro]")}`);
					// The hero whole (with reduced motion its wordmark's fade may still run), then the entrance.
					assert.equal(await browser.evaluate(seen(HERO_SYMBOL)), true, "the hero's symbol");
					// A key while the parts come in one after another brings them in at once.
					if (motion === "no-preference") {
						// The apps rise more than two seconds after the intro: a frame for the entrance's listener first.
						await browser.evaluate("new Promise((done) => setTimeout(done, 100))");
						await browser.evaluate(`dispatchEvent(new KeyboardEvent("keydown", { key: "a" }))`);
						assert.equal(
							await browser.evaluate(
								`getComputedStyle(document.querySelector(${JSON.stringify(tile("coding"))})).opacity`,
							),
							"1",
							"a key hurries the entrance",
						);
					}
					await browser.wait(seen(LAST_LETTER));
					await browser.wait(seen(tile(SHOW_AROUND)));
					await browser.reload();
					await browser.wait(shown(tile("coding")));
					assert.equal(await browser.evaluate(present("[data-home-intro]")), false, "seen to its end");
					assert.deepEqual(browser.errors, []);
				} finally {
					await page.close(context);
				}
			});
		}

		it(`draws the returning Home at once and plays no intro without the providers plugin (${form})`, async () => {
			// Without the providers plugin what decides the first run never answers, and home must not wait on it.
			const { page } = await freshPi(viewport, "owner", ["providers"]);
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present(`[data-home-back] ${tile("coding")}`));
				assert.equal(await browser.evaluate(present("[data-home-intro]")), false, "no intro");
				assert.deepEqual(browser.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`opens with Coding asking for a model provider beside the floor, lands one, opens the app; the returning Home lists it (${form})`, async () => {
			const { page, pi } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await recordFrames(page);
				await recordHistory(page);
				await openHome(page);
				// The choice is open at once: the floor, Coding's line into the slot and the provider choice.
				const choice = `${present("[data-stage] [data-floor]")} && ${present(`[data-act="choose"] [data-provider="radius"]`)}`;
				await browser.wait(`${choice} && ${present(`${tile("coding")}[data-state="asking"]`)}`);
				await browser.wait(present(`[data-floor="named"]`));
				// Session defaults sits right under the slot; nothing but things on the floor (the last row may end short).
				const under = await browser.evaluate<number>(
					`(() => { const floor = document.querySelector("[data-stage] [data-floor]"); const cells = [...floor.children]; const at = (selector) => cells.findIndex((cell) => cell.matches(selector)); return at("[data-defaults]") - at("[data-slot]") - getComputedStyle(floor).gridTemplateColumns.split(" ").length; })()`,
				);
				assert.equal(under, 0, "Session defaults under the slot");
				assert.equal(
					await browser.evaluate(
						`document.querySelectorAll("[data-stage] [data-floor] > [aria-hidden='true']").length`,
					),
					0,
					"no empty squares",
				);
				// Show me around needs no provider: lit from the start, no line into the slot.
				assert.equal(await browser.evaluate(present(`${tile(SHOW_AROUND)}[data-state="lit"]`)), true);
				await browser.wait(`document.querySelector('[data-act="choose"]')?.getAnimations().length === 0`);
				if (viewport.phone) {
					// The sheet has no × on a phone: Back lowers the choice, the map stays; the asking app raises it again.
					assert.equal(await browser.evaluate(present("[data-act-sheet] [data-sheet-close]")), false);
					await browser.back();
					await browser.wait(`!${present("[data-home-providers]")} && ${present("[data-stage] [data-floor]")}`);
					await browser.settled(tile("coding"));
					await browser.click(tile("coding"));
					await browser.wait(present(`[data-act="choose"] [data-provider="radius"]`));
				} else {
					// Nothing to fold back to: the asking app pressed again and Escape keep the choice.
					await browser.settled(tile("coding"));
					await browser.click(tile("coding"));
					await browser.escape();
					assert.equal(await browser.evaluate(choice), true, "the choice stays");
				}
				// No provider's models are read while none is in Pi.
				const catalogs = (await sentHolds(page)).filter(
					({ contract }) => contract === "pi.providers.model-provider-models",
				);
				assert.deepEqual(catalogs, []);
				// A provider coming in while the choice shows lands in the slot; the act becomes Connected, listing it, and its
				// Continue shows Session defaults.
				await browser.wait(present("[data-home-providers]"));
				// SAFETY: the page signed in as a person (`freshPi`).
				await testModelProvider(page.server, { workspace: pi, by: page.as as Person }, context);
				await browser.wait(present("[data-floor] [data-provider-square]"));
				await browser.wait(
					`${present(`[data-act="connected"] [data-home-connected] [data-home-provider]`)} && ${present(`${tile("coding")}[data-state="lit"]`)}`,
				);
				if (viewport.phone) await browser.settled("[data-act-sheet]");
				await browser.click(CONNECTED_CONTINUE);
				await browser.wait(`${present(`[data-act="defaults"]`)} && ${present("[data-home-defaults]")}`);
				if (viewport.phone) await browser.settled("[data-act-sheet]");
				if (viewport.phone) {
					await browser.back();
					await browser.wait(`!${present("[data-act-sheet]")}`);
					await browser.click("[data-home-open-defaults]");
					await browser.wait(seen("[data-home-defaults]"));
				}
				// No going back from here: the landed provider's square opens nothing.
				assert.equal(await browser.evaluate(present(`[data-floor] [data-provider-square][role="button"]`)), false);
				// What the first run and the returning Home share sits at the same place and size in both: the tiles, and on
				// a desktop the act (on a phone the first run's is a sheet).
				const shared = viewport.phone ? SHARED_PHONE : SHARED;
				await browser.wait(STILL);
				const connected = await browser.evaluate<string>(boxes(shared));
				// Continue opens the app that asked; Back is home, now the returning Home.
				const before = (await historyMoves(page)).length;
				await browser.evaluate(press("Continue"));
				await browser.wait(`location.search === "?app=pi.coding.app"`);
				assert.deepEqual((await historyMoves(page)).slice(before), [viewport.phone ? "replaceState" : "pushState"]);
				await browser.back();
				await browser.wait(seen("[data-home-back]"));
				// Wait for the page's fade and the drawer's entrance before each picture.
				const arrived = `document.getAnimations().every((animation) => !Number.isFinite(Number(animation.effect.getComputedTiming().endTime)))`;
				if (viewport.phone) {
					await browser.settled("[data-home-models]");
					await browser.wait(arrived);
					await browser.screenshot(join(SHOTS, "home-tiles-phone.png"));
					await browser.click("[data-home-models]");
				}
				await browser.wait(seen("[data-home-provider]"));
				if (viewport.phone) await browser.settled("[data-act-sheet]");
				await browser.wait(STILL);
				assert.equal(await browser.evaluate<string>(boxes(shared)), connected, "nothing shared moves");
				await browser.wait(arrived);
				// The saved level is medium; faux-1 doesn't reason, so it runs at off.
				// Counts and the whole model summary belong under their labels, even on a wide panel.
				await browser.wait('document.querySelector("[data-home-defaults-row] [id]")?.textContent.includes("off")');
				assert.ok(
					await browser.evaluate(`(() => {
						const provider = document.querySelector("[data-home-provider]");
						const count = [...provider.querySelectorAll("span")].find(el => el.textContent === "2 models");
						const defaults = document.querySelector("[data-home-defaults-row]");
						const summary = document.getElementById(defaults.getAttribute("aria-describedby"));
						return [count, summary].every(detail => detail.offsetTop > detail.parentElement.offsetTop &&
							detail.clientWidth >= detail.scrollWidth && detail.clientHeight >= detail.scrollHeight) &&
							summary.textContent === "faux-1 · off";
					})()`),
					"the provider details fit under their labels",
				);
				assert.equal(await browser.text("[data-home-add-provider]"), "Add provider");
				// Show me around is the tile beside Coding (the onboarding's, the owner's), lit.
				await browser.wait(present(`[data-home-back] ${tile(SHOW_AROUND)}[data-state="lit"]`));
				await checkRowHover(page, "[data-home-add-provider]", viewport);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		// Astra, round 1, should: the dialog's kinds and workspace are pinned (offering documents elsewhere passed before).
		it(`opens the add dialog over the model provider kinds at Pi from All model providers (${form})`, async () => {
			const { page, pi } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await openHome(page);
				await browser.wait(present("[data-home-providers]"));
				if (viewport.phone) await browser.settled("[data-act-sheet]");
				else await browser.wait(STILL);
				const all = "[data-home-providers] > ul > li:last-child > button";
				await checkRowHover(page, all, viewport);
				await browser.click(all);
				const dialog = `[data-things-add-thing="${pi}"][data-things-held]`;
				await browser.wait(present(`${dialog} [data-things-make="pi.test-model-provider.faux"]`));
				await browser.settled("[data-sheet-frame]");
				await checkRowHover(page, `${dialog} [data-things-make]`, viewport);
				if (viewport.phone) {
					// Safari shows through the keyboard toolbar: the frame must cover the parent even as its body shrinks.
					await browser.evaluate(`document.querySelector("[data-sheet-frame] input").focus();
						Object.defineProperty(visualViewport, "height", { value: innerHeight - 300, configurable: true });
						visualViewport.dispatchEvent(new Event("resize"))`);
					await browser.wait(
						`document.querySelector("[data-sheet-frame]").lastElementChild.getBoundingClientRect().bottom === visualViewport.height`,
					);
					assert.equal(
						await browser.evaluate(
							`document.querySelector("[data-sheet-frame]").getBoundingClientRect().bottom === innerHeight`,
						),
						true,
						"the full-screen drawer still covers the provider drawer",
					);
				}
				assert.equal(
					await browser.evaluate(present(`${dialog} [data-things-make="pi.markdown-documents.document"]`)),
					false,
				);
				if (viewport.phone)
					await browser.evaluate(
						'delete visualViewport.height; visualViewport.dispatchEvent(new Event("resize"))',
					);
				// Anthropic also has a press behind the dialog. Only the dialog may take this key and name.
				await browser.click(`${dialog} [data-things-make="pi.providers.anthropic"]`);
				await browser.settled('[data-providers-method-item="api_key"]');
				await browser.click('[data-providers-method-item="api_key"]');
				// Its press starts it: the key's field, focused as it comes, before the name is renamed.
				const field = `${dialog} [data-providers-prompt="secret"]`;
				await browser.settled(field);
				await browser.click("[data-things-make-name-open]");
				await browser.wait('document.activeElement?.hasAttribute("data-things-make-name")');
				await browser.evaluate("document.activeElement.select()");
				await browser.call("Input.insertText", { text: " " });
				await browser.enter();
				await browser.settled(field);
				assert.equal(await browser.evaluate(present("[data-home-providers] li [data-providers-prompt]")), false);
				await browser.type(field, "sk-fixture");
				await browser.enter();
				await browser.wait(present(`${dialog} [data-providers-done]`));
				await browser.wait(present("[data-things-make-go]:disabled"));
				const names = () =>
					page.server.host.root(async (ctx) => {
						const store = await thingsStore(page.server.host, ctx);
						assert.ok(page.as?.kind === "person");
						return (await store.madeBy(page.as, ids.kind("pi.providers.anthropic"), ctx)).map((row) => row.name);
					}, context);
				assert.deepEqual(await names(), []);
				await browser.click("[data-things-make-name-open]");
				await browser.wait('document.activeElement?.hasAttribute("data-things-make-name")');
				await browser.call("Input.insertText", { text: "My Claude" });
				await browser.enter();
				await browser.settled("[data-things-make-go]:enabled");
				await browser.click("[data-things-make-go]");
				await browser.wait(present(`[data-act="connected"] [data-home-connected] [data-home-provider]`));
				assert.deepEqual(await names(), ["My Claude"]);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`grows a provider's card to its ways to sign in, Escape folding them; one way starts at its press (${form})`, async () => {
			const { page } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await openHome(page);
				await browser.wait(present("[data-home-providers]"));
				// OpenRouter signs in in the browser or with a key: pressed, its card grows to hold them, the first focused.
				const press = `[data-provider="openrouter"] > button[aria-expanded]`;
				const open = `[data-provider="openrouter"][data-state="choosing"]`;
				const ways = `${open} [data-providers-methods] [data-providers-method-start]`;
				// Pressed in the page, the drawn one: on a phone the sheet is still rising under a pointer's press.
				const pressCard = `[...document.querySelectorAll(${JSON.stringify(press)})].find((one) => one.checkVisibility()).click()`;
				await browser.wait(present(`${press}:enabled`));
				assert.equal(await browser.evaluate(present(`${press}[aria-expanded="false"]`)), true);
				await browser.evaluate(pressCard);
				await browser.wait(present(`${open} > button[aria-expanded="true"]`));
				assert.deepEqual(
					await browser.evaluate(
						`[...document.querySelectorAll(${JSON.stringify(ways)})].map((way) => way.dataset.providersMethodStart)`,
					),
					["oauth", "api_key"],
				);
				await browser.wait(`document.activeElement?.dataset.providersMethodStart === "oauth"`);
				if (viewport.phone) await browser.settled("[data-act-sheet]");
				// Escape folds the ways (inert once folded), not the act; the card's press has the focus again.
				await browser.escape();
				await browser.wait(`!${present(open)} && ${present(`${press}[aria-expanded="false"]`)}`);
				assert.equal(await browser.evaluate(present("[data-home-providers]")), true);
				assert.equal(
					await browser.evaluate(`document.activeElement?.parentElement?.dataset.provider`),
					"openrouter",
				);
				// Pressed again while open, the card folds too.
				await browser.evaluate(pressCard);
				await browser.wait(present(open));
				await browser.evaluate(pressCard);
				await browser.wait(`!${present(open)}`);
				// One open at most: opening Anthropic's ways folds OpenRouter's, the focus on Anthropic's first way.
				const anthropic = `li[data-state="choosing"]`;
				const pressAnthropic = `[...document.querySelectorAll("[data-home-providers] li > button[aria-expanded]")].find((button) => button.textContent.includes("Anthropic") && button.checkVisibility()).click()`;
				await browser.evaluate(pressCard);
				await browser.wait(present(open));
				await browser.evaluate(pressAnthropic);
				await browser.wait(`${present(anthropic)} && !${present(open)}`);
				await browser.wait(
					`document.activeElement?.dataset.providersMethodStart === "oauth" && document.activeElement.closest(${JSON.stringify(anthropic)}) !== null`,
				);
				await browser.evaluate(pressCard);
				await browser.wait(`${present(open)} && !${present(anthropic)}`);
				await browser.evaluate(pressCard);
				await browser.wait(`!${present(open)}`);
				// The key's way asks for the key under the card, which says no "Waiting for you to sign in…" meanwhile.
				await browser.evaluate(pressCard);
				await browser.wait(present(ways));
				await browser.evaluate(
					`document.querySelector(${JSON.stringify(`${open} [data-providers-method-start="api_key"]`)}).click()`,
				);
				await browser.wait(
					`${present(`[data-provider="openrouter"][data-state="waiting"]`)} && ${present(`[data-providers-prompt="secret"]`)}`,
				);
				assert.equal(await browser.evaluate(present(`[data-provider="openrouter"] output`)), false);
				if (viewport.phone) {
					// A software keyboard can shrink just the visual viewport, covering the whole collapsed drawer.
					await browser.size({ ...PHONE, width: 320, height: 568 });
					await browser.click('[aria-label="Show fewer model providers"]');
					await browser.evaluate(`document.querySelector('[data-providers-prompt="secret"]').focus();
						document.documentElement.style.setProperty("--safe-area-inset-top", "59px");
						Object.defineProperty(visualViewport, "height", { value: innerHeight - 300, configurable: true });
						visualViewport.dispatchEvent(new Event("resize"))`);
					await browser.wait(`(() => {
						const field = document.querySelector('[data-providers-prompt="secret"]');
						const box = field.getBoundingClientRect();
						return field === document.activeElement && box.bottom <= visualViewport.height &&
							field === document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
					})()`);
					assert.ok((await browser.box("[data-act-sheet]")).y >= 59, "the header clears the top inset");
					await browser.evaluate(`document.documentElement.style.removeProperty("--safe-area-inset-top");
						delete visualViewport.height;
						visualViewport.dispatchEvent(new Event("resize"))`);
				}
				// Opening another's ways leaves a running sign-in alone.
				await browser.evaluate(pressAnthropic);
				await browser.wait(present(anthropic));
				assert.equal(await browser.evaluate(present(`[data-provider="openrouter"][data-state="waiting"]`)), true);
				// Google signs in with a key alone: its press starts it, nothing to fold.
				await browser.evaluate(
					`[...document.querySelectorAll("[data-home-providers] li button")].find((button) => button.textContent.includes("Google")).click()`,
				);
				await browser.wait(present(`li[aria-label="Google"][data-state="waiting"]`));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`opens the tour from Show me around at once, before a provider is in (${form})`, async () => {
			const { page } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await openHome(page);
				await browser.wait(shown(tile(SHOW_AROUND)));
				if (viewport.phone) {
					await browser.settled("[data-act-sheet]");
					assert.equal(await browser.evaluate(present("[data-act-sheet] [data-sheet-close]")), false);
					await browser.back();
					await browser.wait(`!${present("[data-act-sheet]")}`);
				}
				assert.equal(await browser.evaluate(present(`${tile(SHOW_AROUND)}[data-state="lit"]`)), true);
				await browser.settled(tile(SHOW_AROUND));
				await browser.click(tile(SHOW_AROUND));
				// The tour's coding track (at its first step's piece), drawn by the onboarding app.
				await browser.wait(
					`location.pathname.startsWith("/-/coding") && location.search === "?app=pi.onboarding.app" && ${present("[data-tour-frame]")}`,
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`draws Coding alone without the onboarding plugin (${form})`, async () => {
			const { page } = await freshPi(viewport, "owner", ["onboarding"]);
			try {
				const { browser } = page;
				await openHome(page);
				await browser.wait(present("[data-home-providers]"));
				assert.equal(await browser.evaluate(present(tile(SHOW_AROUND))), false);
				await browser.wait(present(`${tile("coding")}[data-state="asking"]`));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`gives a member the returning Home's apps and no owner's action (${form})`, async () => {
			const { page } = await freshPi(viewport, "member");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present(`[data-home-back] ${tile("coding")}`));
				if (viewport.phone) await browser.click("[data-home-models]");
				await browser.wait(seen("[data-home-defaults-row]"));
				assert.equal(await browser.evaluate(present("[data-home-add-provider]")), false);
				assert.equal(await browser.evaluate(present(tile(SHOW_AROUND))), false, "Show me around is the owner's");
				assert.equal(
					await browser.evaluate(present("[data-onboarding-show-around]")),
					false,
					"no tour but the owner's",
				);
				if (viewport.phone) await browser.settled("[data-act-sheet]");
				await browser.screenshot(join(SHOTS, `home-member-${form}.png`));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`gives a guest of a session below Pi the guest Home: the greeting and the page's apps, Coding opening on her session (${form})`, async () => {
			const w = await codingWorld(viewport, "light", "guest");
			try {
				const { browser } = w.page;
				const coding = '[data-home-guest="places"] [data-app-tile="pi.coding.app"]';
				await w.page.open("/");
				await browser.wait(seen(coding));
				assert.equal(await browser.evaluate(present("[data-home-back]")), false, "no returning Home");
				assert.equal(await browser.evaluate(present("[data-app-tile='pi.home.app']")), false, "not Home itself");
				await browser.screenshot(join(SHOTS, `home-guest-${form}.png`));
				await browser.click(coding);
				await browser.wait(`location.search === "?app=pi.coding.app"`);
				if (!viewport.phone)
					await browser.wait(seen(`[data-coding-rail='${w.pi}'] [data-coding-row='${w.deployFix}']`));
				await browser.screenshot(join(SHOTS, `home-guest-coding-${form}.png`));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`tells a person with no role anywhere that nothing is shared with them (${form})`, async () => {
			const { page } = await freshPi(viewport, "stranger");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(seen('[data-home-guest="none"]'));
				assert.equal(await browser.evaluate(present("[data-app-tiles]")), false, "no apps");
				await browser.screenshot(join(SHOTS, `home-stranger-${form}.png`));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
