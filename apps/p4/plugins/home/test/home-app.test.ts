// The home app (`home-app.tsx` with the Radius plugin's `RadiusSetup`, the sessions plugin's `FirstLogin`,
// `about-radius.tsx`) in a browser, on a fresh Pi with every built-in plugin and the test model provider's kind: `/`
// draws it (the install's default, written in place as `?app=pi.home.app`) with the Coding tile (a global app's,
// opening it at home with its rail at Pi) and, for the owner, the first-login card first, then the Radius card (no
// About Radius card; that one shows only without the Radius plugin), the apps under the setup; the first-login card
// turning live into the providers' list (each with Disconnect), the apps moving above the setup, once a model provider
// reaches Pi and back once the last goes, reading Pi's providers list and never a provider's models; the Coding tile
// opens the coding app picked (`?app=`) and Back returns home; Sign in opens the add dialog over the model provider
// kinds at Pi; at home the switcher marks home's app as the one drawing; a member present in Pi who may make no model
// provider there (a Viewer) gets the tiles and a line that the owner signs in, and no owner's action (Sign in) and no
// Radius card. On a new Pi the Pi Roam intro (`intro.tsx`) plays first, home waiting, a key fading it out; none once a
// provider is in Pi. Desktop and phone. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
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
			plugins: leaveOut.includes("radius") ? [TEST_MODEL_PROVIDER, RADIUS_ACCESS] : [TEST_MODEL_PROVIDER],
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

/** The selector of the coding app's tile, opening it at home (its rail at Pi). */
const CODING_TILE = `[data-app-tile="pi.coding.app"]`;

/** Whether the first-login card is the first of home's setup group, as a page script. */
const MODELS_FIRST = `document.querySelector("[data-home-setup] > div:not(:empty)")?.firstElementChild?.matches("[data-sessions-first-login]") === true`;

/** Whether the apps come before home's setup group, as a page script. */
const APPS_FIRST = `(document.querySelector("[data-home-setup]")?.compareDocumentPosition(document.querySelector('${CODING_TILE}')) & Node.DOCUMENT_POSITION_PRECEDING) !== 0`;

/** Whether `selector` matches, as a page script. */
function present(selector: string): string {
	return `document.querySelector(${JSON.stringify(selector)}) !== null`;
}

describe("the home app", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`plays the Pi Roam intro on a new Pi, then draws home; a key skips it; once per person and device; none once a provider is in Pi (${form})`, async () => {
			const { page, pi } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present("[data-home-intro] canvas"));
				assert.equal(await browser.evaluate(present("[data-sessions-first-login]")), false, "home waits");
				await browser.evaluate(`dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
				await browser.wait(present("[data-home-intro][data-leaving]"));
				await browser.wait(`!${present("[data-home-intro]")} && ${present("[data-sessions-first-login]")}`);
				await browser.reload();
				await browser.wait(present("[data-sessions-first-login]"));
				assert.equal(
					await browser.evaluate(present("[data-home-intro]")),
					false,
					"played once per person and device",
				);
				await testModelProvider(page.server, { workspace: pi, by: page.as as Person }, context);
				await browser.wait(`!${present("[data-sessions-first-login]")}`);
				await browser.reload();
				await browser.wait(present(CODING_TILE));
				assert.equal(await browser.evaluate(present("[data-home-intro]")), false, "no intro once set up");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`shows the owner the Coding tile and the sign-in card, then the provider listed once one is in Pi, Disconnect removing it (${form})`, async () => {
			const { page, pi } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present(CODING_TILE));
				assert.equal(await browser.evaluate("location.pathname + location.search"), "/?app=pi.home.app");
				// Home has no tile of its own.
				assert.equal(await browser.evaluate(present(`[data-app-tile="pi.home.app"]`)), false);
				await browser.wait(present(`[data-sessions-first-login="owner"] [data-sessions-sign-in]`));
				await browser.wait(present(`[data-radius-setup="sign-in"]`));
				assert.equal(await browser.evaluate(MODELS_FIRST), true, "the first-login card comes first");
				assert.equal(await browser.evaluate(APPS_FIRST), false, "the apps under the setup while no model works");
				assert.equal(await browser.evaluate(present("[data-home-about-radius]")), false);
				await browser.screenshot(join(SHOTS, `home-owner-${form}.png`));
				await testModelProvider(page.server, { workspace: pi, by: page.as as Person }, context);
				await browser.wait(`!${present("[data-sessions-first-login]")}`);
				// Home keeps the Models box: the provider listed with Disconnect, and Sign in to add more.
				await browser.wait(present("[data-sessions-provider] [data-sessions-disconnect]"));
				assert.equal(await browser.evaluate(present("[data-home-setup] [data-sessions-sign-in]")), true);
				assert.equal(await browser.evaluate(APPS_FIRST), true, "the apps above the setup once a model works");
				// The tile opens the coding app at home, its rail rooted at Pi.
				assert.equal(
					await browser.evaluate(`document.querySelector('${CODING_TILE}')?.getAttribute("href")`),
					"/?app=pi.coding.app",
				);
				await browser.click(CODING_TILE);
				// Its rail rooted at Pi (on a phone behind ☰: the app's start screen there).
				await browser.wait(present(viewport.phone ? "[data-coding-start]" : `[data-coding-rail='${pi}']`));
				assert.equal(await browser.evaluate("location.search"), "?app=pi.coding.app");
				// The tile was a push: Back is home again.
				await browser.back();
				await browser.wait(`${present(CODING_TILE)} && location.search === "?app=pi.home.app"`);
				// Disconnect asks first, then the provider goes: the sign-in card is back, the apps under it again.
				await browser.click("[data-sessions-disconnect]");
				await browser.wait(present("[data-things-confirm-go]"));
				await browser.click("[data-things-confirm-go]");
				await browser.wait(present(`[data-sessions-first-login="owner"] [data-sessions-sign-in]`));
				assert.equal(await browser.evaluate(present("[data-sessions-provider]")), false, "the provider gone");
				assert.equal(await browser.evaluate(APPS_FIRST), false, "the apps under the setup again");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		// Astra, round 1, should: the dialog's kinds and workspace are pinned (offering notes elsewhere passed before).
		it(`opens the add dialog over the model provider kinds at Pi from Sign in (${form})`, async () => {
			const { page, pi } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present("[data-sessions-sign-in]"));
				await browser.click("[data-sessions-sign-in]");
				const dialog = `[data-things-add-thing="${pi}"][data-things-held]`;
				await browser.wait(present(`${dialog} [data-things-make="pi.test-model-provider.faux"]`));
				assert.equal(await browser.evaluate(present(`${dialog} [data-things-make="pi.notes.notes"]`)), false);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		// Astra and Opus, round 1, must: the card held every provider's model catalog to learn whether there is any.
		it(`reads Pi's providers list for the card, never a provider's models (${form})`, async () => {
			const { page, pi } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await recordFrames(page);
				await page.open("/");
				await browser.wait(present("[data-sessions-sign-in]"));
				const providers = await Promise.all(
					["One", "Two", "Three"].map((name) =>
						testModelProvider(page.server, { workspace: pi, by: page.as as Person, name }, context),
					),
				);
				await browser.wait(`!${present("[data-sessions-first-login]")}`);
				await page.server.host.root(async (ctx) => {
					const store = await thingsStore(page.server.host, ctx);
					for (const thing of providers) await store.remove({ workspace: pi, thing }, ctx);
				}, context);
				await browser.wait(present(`[data-sessions-first-login="owner"]`));
				const catalogs = (await sentHolds(page)).filter(
					({ contract }) => contract === "pi.providers.model-provider-models",
				);
				assert.deepEqual(catalogs, []);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		// Opus, round 1, S3: Home and "Apps › Home" were the same screen. Now π is Home, and the menu lists every app,
		// the one drawing marked: home's app is that one at home, not a second Home.
		it(`marks home's app as the one drawing in the switcher at home (${form})`, async () => {
			const { page } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present(CODING_TILE));
				await browser.click("[data-switcher]");
				await browser.wait(present(`[data-switcher-app="pi.coding.app"]`));
				assert.equal(
					await browser.evaluate(
						`document.querySelector('[data-switcher-popup] [aria-current="page"]')?.dataset.switcherApp ?? null`,
					),
					"pi.home.app",
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`shows the About Radius card instead where the Radius plugin isn't installed (${form})`, async () => {
			const { page } = await freshPi(viewport, "owner", ["radius"]);
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present("[data-home-about-radius]"));
				assert.equal(await browser.evaluate(present("[data-radius-setup]")), false);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`gives a member the tiles and the owner's line, no owner's action (${form})`, async () => {
			const { page } = await freshPi(viewport, "member");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present(CODING_TILE));
				await browser.wait(present(`[data-sessions-first-login="member"]`));
				assert.equal(await browser.evaluate(present("[data-sessions-sign-in]")), false);
				assert.equal(await browser.evaluate(present("[data-radius-setup]")), false, "no Radius card");
				await browser.screenshot(join(SHOTS, `home-member-${form}.png`));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
