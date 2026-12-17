// The home app (`home-app.tsx`) in a browser, on a fresh Pi with every built-in plugin and the test model provider's
// kind: `/` draws it (the install's default, written in place as `?app=pi.home.app`). On a new Pi the Pi Roam intro
// (`intro.tsx`) plays first on the owner's first run (drawn under it, inert, its hero's symbol and letters and what
// its entrance brings in waiting), landing on the hero by itself or at once on a key, also with reduced motion, once per
// person and device; then the owner's first run (`first-run.tsx`), the choice open at once: the hero and the two apps,
// Coding asking with the floor of Global's things and the provider choice beside it (no × to fold it: on a phone the
// sheet's × lowers it and the asking app raises it), the restore offer under it opening the restore's act, whose Back
// returns to the choice (no provider's models read meanwhile; no Radius card without the Radius plugin; All model
// providers opens the add dialog over the model provider kinds at Pi; a provider with several ways to sign in grows its
// card to hold them, Escape, its press or another's opening folding them, a running sign-in left alone; one with a
// single way starts it); a provider coming in lands in the slot, the act becomes Session defaults and the app lights;
// Continue opens it, and Back is the returning
// Home (`returning-home.tsx`): the provider listed with Disconnect, which asks first. No intro and the returning Home at
// once once a provider is in Pi, or without the providers plugin; a member gets the returning Home without Sign in.
// Desktop and phone. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type P4Principal, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	PHONE,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { recordFrames, sentHolds } from "../../../test/page-tools.ts";
import { starterOpensWith } from "../../../test/starter-coding.ts";
import { BY } from "../../../test/things/kind-server.ts";

/** The page's person. */
type Person = Extract<P4Principal, { kind: "person" }>;

/**
 * The radius-access test plugin: with the radius plugin left out it serves `RadiusAccess` (not connected), so the
 * backup plugin's hold of it binds instead of waiting, which Chord reports after 5 s (a slow run's server error).
 */
const RADIUS_ACCESS = new URL("../../../test/plugins/radius-access", import.meta.url).pathname;

/**
 * A fresh Pi's page (opening with the coding app) signed in as its owner, or as Leo, a Viewer of Pi, with the built-in
 * plugins `leaveOut` names left out (the radius plugin's access then served unconnected); Pi's id.
 */
async function freshPi(
	viewport: Viewport,
	who: "owner" | "member",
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

/** The first run's tile of app `app` (`coding`, `craft`). */
function tile(app: string): string {
	return `[data-app-tile="${app}"]`;
}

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

/** What the first run's connected state and the returning Home share: the tiles and (a desktop's) the act. */
const SHARED = [tile("coding"), tile("craft"), "[data-act-panel]"] as const;
const SHARED_PHONE = [tile("coding"), tile("craft")] as const;

/**
 * A page expression: the boxes of what `selectors` match, from the top of home's column, rounded, as text (the act's
 * without its height: its rows differ).
 */
function boxes(selectors: readonly string[]): string {
	return `(() => { const top = document.querySelector("[data-home-app]").getBoundingClientRect().top; return JSON.stringify(${JSON.stringify(selectors)}.map((selector) => { const box = document.querySelector(selector).getBoundingClientRect(); const at = [box.left, box.top - top, box.width]; return (selector === "[data-act-panel]" ? at : [...at, box.height]).map(Math.round); })); })()`;
}

/** A page expression: whether home's stage has no arrival running (a loop or a hover's transition aside). */
const STILL = `[...document.querySelectorAll("[data-stage]")].every((part) => part.getAnimations({ subtree: true }).every((animation) => animation instanceof CSSTransition || !Number.isFinite(Number(animation.effect.getComputedTiming().endTime))))`;

/** Presses the button whose text is `text`, as a page script. */
function press(text: string): string {
	return `[...document.querySelectorAll("button")].find((button) => button.textContent === ${JSON.stringify(text)}).click()`;
}

/** Opens `/`, past the intro when it plays (a key skips it). */
async function openHome(page: OpenedPage): Promise<void> {
	const { browser } = page;
	await page.open("/");
	await browser.wait(`${present("[data-home-intro]")} || ${present("[data-home-view='skip']")}`);
	if (await browser.evaluate<boolean>(present("[data-home-intro]")))
		await browser.evaluate(`dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
	await browser.wait(`!${present("[data-home-intro]")}`);
}

describe("the home app", { skip: BROWSER_SKIP }, () => {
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
				assert.equal(await browser.evaluate(seen(tile("coding"))), false, "home waits");
				await browser.evaluate(`dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
				await browser.wait(`!${present("[data-home-intro]")} && ${shown(tile("coding"))}`);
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
					await browser.wait(seen(LAST_LETTER));
					await browser.wait(seen(tile("craft")));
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

		it(`opens with Coding asking for a model provider beside the floor, offers the restore, lands one, opens the app; the returning Home lists it with Disconnect (${form})`, async () => {
			const { page, pi } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await recordFrames(page);
				await openHome(page);
				// The choice is open at once: the floor, Coding's line into the slot and the provider choice.
				const choice = `${present("[data-stage] [data-floor]")} && ${present(`[data-act="choose"] [data-provider="radius"]`)}`;
				await browser.wait(`${choice} && ${present(`${tile("coding")}[data-state="asking"]`)}`);
				await browser.wait(present(`[data-floor="named"]`));
				// The floor ends on a whole row (a Pi's twelve things and the slot: seven across, one empty square).
				const lastRow = await browser.evaluate<number>(
					`(() => { const floor = document.querySelector("[data-stage] [data-floor]"); return floor.children.length % getComputedStyle(floor).gridTemplateColumns.split(" ").length; })()`,
				);
				assert.equal(lastRow, 0, "the last row is full");
				assert.equal(await browser.evaluate(present(`${tile("craft")}[data-state="aside"]`)), true);
				await browser.wait(present("[data-restore-offer] button"));
				await browser.wait(`document.querySelector('[data-act="choose"]')?.getAnimations().length === 0`);
				await browser.screenshot(join(SHOTS, `home-choose-${form}.png`));
				if (viewport.phone) {
					// The sheet's × lowers the choice, the map stays; the asking app raises it again.
					await browser.click(`[data-act-sheet] button[aria-label="Close"]`);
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
				// The restore offer (on a phone at the sheet's foot) opens the restore in the act; Back returns to the choice.
				// Pressed in the page: the offer may still rise into place, where a press at its place would miss. On a phone it
				// moved into the raised sheet, drawn anew once the backup plugin answered again.
				await browser.wait(present("[data-restore-offer] button"));
				await browser.evaluate(`document.querySelector("[data-restore-offer] button").click()`);
				await browser.wait(
					`${present(`[data-act="restore"]`)} && ${present(`[data-home-app][data-phase="restore"]`)}`,
				);
				await browser.evaluate(press("Back"));
				await browser.wait(`!${present(`[data-act="restore"]`)} && ${choice}`);
				// No provider's models are read while none is in Pi.
				const catalogs = (await sentHolds(page)).filter(
					({ contract }) => contract === "pi.providers.model-provider-models",
				);
				assert.deepEqual(catalogs, []);
				// A provider coming in while the choice shows lands in the slot; the act becomes Session defaults.
				await browser.wait(present("[data-home-providers]"));
				// SAFETY: the page signed in as a person (`freshPi`).
				await testModelProvider(page.server, { workspace: pi, by: page.as as Person }, context);
				await browser.wait(present("[data-floor] [data-provider-square]"));
				await browser.wait(
					`${present(`[data-act="defaults"]`)} && ${present(`${tile("coding")}[data-state="lit"]`)}`,
				);
				await browser.wait(present("[data-home-defaults]"));
				await browser.screenshot(join(SHOTS, `home-connected-${form}.png`));
				// The landed provider pressed: the choice again, Back to Session defaults; another provider landing takes the
				// slot, the first joins the floor.
				const first = await browser.evaluate<string>(
					`document.querySelector("[data-floor] [data-provider-square]").getAttribute("data-thing-id")`,
				);
				const again = async () => {
					await browser.wait(present(`[data-provider-square][role="button"]`));
					await browser.evaluate(`document.querySelector("[data-floor] [data-provider-square]").click()`);
					await browser.wait(present(`[data-act="choose"] [data-provider="radius"]`));
				};
				await again();
				await browser.evaluate(press("Back"));
				await browser.wait(present(`[data-home-app][data-phase="connected"] [data-act="defaults"]`));
				await again();
				// SAFETY: the page signed in as a person (`freshPi`).
				const second = await testModelProvider(
					page.server,
					{ workspace: pi, by: page.as as Person, name: "Faux 2" },
					context,
				);
				await browser.wait(present(`[data-floor] [data-provider-square][data-thing-id="${second}"]`));
				await browser.wait(present(`[data-home-app][data-phase="connected"] [data-act="defaults"]`));
				assert.equal(
					await browser.evaluate(present(`[data-floor] [data-thing-id="${first}"]`)),
					true,
					"the first on the floor",
				);
				await browser.screenshot(join(SHOTS, `home-another-${form}.png`));
				// What the first run and the returning Home share sits at the same place and size in both: the tiles, and on
				// a desktop the act (on a phone the first run's is a sheet).
				const shared = viewport.phone ? SHARED_PHONE : SHARED;
				await browser.wait(STILL);
				const connected = await browser.evaluate<string>(boxes(shared));
				// Continue opens the app that asked; Back is home, now the returning Home.
				await browser.evaluate(press("Continue"));
				await browser.wait(`location.search === "?app=pi.coding.app"`);
				await browser.back();
				await browser.wait(present("[data-home-back] [data-home-provider]"));
				await browser.wait(STILL);
				assert.equal(await browser.evaluate<string>(boxes(shared)), connected, "nothing shared moves");
				// The page's own arrival (the app fading in) over before the picture.
				await browser.wait(
					`document.getAnimations().every((animation) => !Number.isFinite(Number(animation.effect.getComputedTiming().endTime)))`,
				);
				await browser.screenshot(join(SHOTS, `home-back-${form}.png`));
				// Show me around: the onboarding plugin's chip under the welcome, opening its first screen, for the owner.
				const tour = "[data-home-welcome] [data-onboarding-show-around]";
				await browser.wait(present(tour));
				assert.equal(
					await browser.evaluate(`document.querySelector(${JSON.stringify(tour)}).getAttribute("href")`),
					"/?app=pi.onboarding.app",
				);
				// Sign in, to add more.
				await browser.wait(present("[data-home-sign-in]"));
				// Disconnect (both providers are listed: the second landed above), which asks first.
				const providerRows = `document.querySelectorAll("[data-home-provider]").length`;
				assert.equal(await browser.evaluate(providerRows), 2);
				await browser.evaluate(press("Disconnect"));
				await browser.wait(present("[data-things-confirm-go]"));
				await browser.click("[data-things-confirm-go]");
				await browser.wait(`${providerRows} === 1`);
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
				await browser.evaluate(
					`[...document.querySelectorAll("[data-home-providers] button")].find((button) => button.textContent.includes("All model providers")).click()`,
				);
				const dialog = `[data-things-add-thing="${pi}"][data-things-held]`;
				await browser.wait(present(`${dialog} [data-things-make="pi.test-model-provider.faux"]`));
				assert.equal(
					await browser.evaluate(present(`${dialog} [data-things-make="pi.markdown-documents.document"]`)),
					false,
				);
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
				await browser.wait(shown(tile("coding")));
				await browser.click(tile("coding"));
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
				await browser.screenshot(join(SHOTS, `home-provider-methods-${form}.png`));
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

		it(`opens the onboarding's craft track on the first Craft an app tap of a new Pi, then asks for a provider (${form})`, async () => {
			const { page } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await openHome(page);
				await browser.wait(present(`${tile("craft")}[data-opens="track"]`));
				// Pressed in the page: an app aside stands back (its opacity), which a settled press waits out forever.
				await browser.wait(shown(tile("craft")));
				await browser.evaluate(`document.querySelector(${JSON.stringify(tile("craft"))}).click()`);
				// The track resumes at its first step (`/-/craft/<step>`).
				await browser.wait(
					`location.pathname.startsWith("/-/craft") && location.search === "?app=pi.onboarding.app"`,
				);
				// Opening the track begins it (the owner's onboarding lists it): back home, the next tap is Craft an app's own.
				await browser.wait(present("[data-tour-frame]"));
				await browser.back();
				await browser.wait(present(`${tile("craft")}[data-opens="craft"]`));
				// Pressed in the page: an app aside stands back (its opacity), which a settled press waits out forever.
				await browser.wait(shown(tile("craft")));
				await browser.evaluate(`document.querySelector(${JSON.stringify(tile("craft"))}).click()`);
				await browser.wait(
					`${present(`${tile("craft")}[data-state="asking"]`)} || location.pathname === "/-/craft"`,
				);
				assert.equal(await browser.evaluate("location.pathname"), "/", "the second tap asks for a provider");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`asks for a provider from Craft an app and offers no Show me around without the onboarding plugin (${form})`, async () => {
			const { page } = await freshPi(viewport, "owner", ["onboarding"]);
			try {
				const { browser } = page;
				await openHome(page);
				// Pressed in the page: an app aside stands back (its opacity), which a settled press waits out forever.
				await browser.wait(shown(tile("craft")));
				await browser.evaluate(`document.querySelector(${JSON.stringify(tile("craft"))}).click()`);
				await browser.wait(
					`${present(`${tile("craft")}[data-state="asking"]`)} && ${present("[data-home-providers]")}`,
				);
				assert.equal(await browser.evaluate(present(`${tile("coding")}[data-state="aside"]`)), true);
				assert.equal(await browser.evaluate("location.pathname"), "/");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`offers no Radius card where the Radius plugin isn't installed (${form})`, async () => {
			const { page } = await freshPi(viewport, "owner", ["radius"]);
			try {
				const { browser } = page;
				await openHome(page);
				await browser.wait(present(`[data-provider="openrouter"]`));
				assert.equal(await browser.evaluate(present(`[data-provider="radius"]`)), false);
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
				assert.equal(await browser.evaluate(present("[data-home-sign-in]")), false);
				assert.equal(
					await browser.evaluate(present("[data-onboarding-show-around]")),
					false,
					"no tour but the owner's",
				);
				await browser.screenshot(join(SHOTS, `home-member-${form}.png`));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
