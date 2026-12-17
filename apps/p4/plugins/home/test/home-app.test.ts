// The home app (`home-app.tsx`) in a browser, on a fresh Pi with every built-in plugin and the test model provider's
// kind: `/` draws it (the install's default, written in place as `?app=pi.home.app`). On a new Pi the Pi Roam intro
// (`intro.tsx`) plays first on the owner's first run (drawn under it, inert, its hero's symbol and letters and what
// its entrance brings in waiting), landing on the hero by itself or at once on a key, also with reduced motion, once per
// person and device; then the owner's first run (`first-run.tsx`): the hero and its two apps; pressing one opens the floor of Global's things with
// the provider choice beside it (the asking app pressed again, Escape or the phone sheet's × fold it back; no provider's models read meanwhile; no Radius card without the
// Radius plugin; All model providers opens the add dialog over the model provider kinds at Pi); a provider coming in
// lands in the slot, the act becomes Session defaults and the app lights; Continue opens it, and Back is the returning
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
				await browser.wait(present(`[data-home-back] [data-app-tile="pi.coding.app"]`));
				assert.equal(await browser.evaluate(present("[data-home-intro]")), false, "no intro");
				assert.deepEqual(browser.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`asks for a model provider from an app, lands one, opens the app; the returning Home lists it with Disconnect (${form})`, async () => {
			const { page, pi } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await recordFrames(page);
				await openHome(page);
				await browser.wait(shown(tile("coding")));
				// The floor and the choice only once an app asks; the asking app (expanded, its ×) or the phone sheet's ×
				// folds them back, and so does Escape.
				assert.equal(await browser.evaluate(present("[data-stage] [data-floor]")), false);
				const folded = `!${present("[data-stage] [data-floor]")} && !${present("[data-home-providers]")}`;
				const ask = async () => {
					await browser.settled(tile("coding"));
					await browser.click(tile("coding"));
					await browser.wait(`${present("[data-stage] [data-floor]")} && ${present("[data-home-providers]")}`);
					await browser.wait(present(`[data-act="choose"] [data-provider="radius"]`));
					// In place (the Radius card's ring turns on: the act's own entrance only).
					await browser.wait(
						`document.querySelector('[data-act="choose"]')?.getAnimations().length === 0 && ${present(`[data-floor="named"]`)}`,
					);
				};
				await ask();
				assert.equal(
					await browser.evaluate(present(`${tile("coding")}[aria-expanded="true"] [data-tile-closes]`)),
					true,
				);
				assert.equal(await browser.evaluate(present(`${tile("craft")}[aria-expanded="false"]`)), true);
				await browser.screenshot(join(SHOTS, `home-choose-${form}.png`));
				if (viewport.phone) await browser.click(`[data-act-sheet] button[aria-label="Close"]`);
				else await browser.click(tile("coding"));
				await browser.wait(folded);
				assert.equal(await browser.evaluate(present("[data-tile-closes]")), false, "no × once folded");
				await ask();
				await browser.escape();
				await browser.wait(folded);
				// No provider's models are read while none is in Pi.
				const catalogs = (await sentHolds(page)).filter(
					({ contract }) => contract === "pi.providers.model-provider-models",
				);
				assert.deepEqual(catalogs, []);
				// A provider coming in while the choice shows lands in the slot; the act becomes Session defaults.
				await browser.settled(tile("coding"));
				await browser.click(tile("coding"));
				await browser.wait(present("[data-home-providers]"));
				// SAFETY: the page signed in as a person (`freshPi`).
				await testModelProvider(page.server, { workspace: pi, by: page.as as Person }, context);
				await browser.wait(present("[data-floor] [data-provider-square]"));
				await browser.wait(
					`${present(`[data-act="defaults"]`)} && ${present(`${tile("coding")}[data-state="lit"]`)}`,
				);
				await browser.wait(present("[data-home-defaults]"));
				await browser.screenshot(join(SHOTS, `home-connected-${form}.png`));
				// Continue opens the app that asked; Back is home, now the returning Home.
				await browser.evaluate(press("Continue"));
				await browser.wait(`location.search === "?app=pi.coding.app"`);
				await browser.back();
				await browser.wait(present("[data-home-back] [data-home-provider]"));
				// Show me around: the onboarding plugin's chip under the welcome, opening its first screen, for the owner.
				const tour = "[data-home-welcome] [data-onboarding-show-around]";
				await browser.wait(present(tour));
				assert.equal(
					await browser.evaluate(`document.querySelector(${JSON.stringify(tour)}).getAttribute("href")`),
					"/?app=pi.onboarding.app",
				);
				// Sign in, to add more.
				await browser.wait(present("[data-home-sign-in]"));
				await browser.evaluate(press("Disconnect"));
				await browser.wait(present("[data-things-confirm-go]"));
				await browser.click("[data-things-confirm-go]");
				await browser.wait(`!${present("[data-home-provider]")}`);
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
				await browser.wait(shown(tile("coding")));
				await browser.click(tile("coding"));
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

		it(`opens the onboarding's craft track on the first Craft an app tap of a new Pi, then asks for a provider (${form})`, async () => {
			const { page } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await openHome(page);
				await browser.wait(present(`${tile("craft")}[data-opens="track"]`));
				await browser.settled(tile("craft"));
				await browser.click(tile("craft"));
				// The track resumes at its first step (`/-/craft/<step>`).
				await browser.wait(
					`location.pathname.startsWith("/-/craft") && location.search === "?app=pi.onboarding.app"`,
				);
				// Opening the track begins it (the owner's onboarding lists it): back home, the next tap is Craft an app's own.
				await browser.wait(present("[data-tour-frame]"));
				await browser.back();
				await browser.wait(present(`${tile("craft")}[data-opens="craft"]`));
				await browser.settled(tile("craft"));
				await browser.click(tile("craft"));
				await browser.wait(`${present("[data-home-providers]")} || location.pathname === "/-/craft"`);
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
				await browser.settled(tile("craft"));
				await browser.click(tile("craft"));
				await browser.wait(present("[data-home-providers]"));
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
				await browser.wait(shown(tile("coding")));
				await browser.click(tile("coding"));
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
				await browser.wait(present(`[data-home-back] [data-app-tile="pi.coding.app"]`));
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
