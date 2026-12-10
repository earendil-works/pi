// The home app (`home-app.tsx` with the sessions plugin's `FirstLogin`, `about-radius.tsx`) in a browser, on a fresh Pi
// with every built-in plugin and the test model provider's kind: `/` draws it (the install's default, written in place
// as `?app=pi.home.app`) with the Coding tile (a global app's, opening it at home with its rail at Pi) and, for the
// owner, the first-login card, gone live once a model provider reaches Pi and back once the last goes, reading Pi's
// providers list and never a provider's models; the Coding tile opens the coding app picked (`?app=`) and Back returns
// home; Sign in opens the add dialog over the model provider kinds at Pi; at home the switcher marks home's app as the
// one drawing; a member present in Pi who may make no model provider there (a Viewer) gets the tiles and a line that
// the owner signs in, and no owner's action (Sign in). Desktop and phone. Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.
import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type P4Principal, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	type OpenedPage,
	openPage,
	PHONE,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { starterOpensWith } from "../../coding/test/starter-coding.ts";
import { recordFrames, sentHolds } from "../../things/test/page-world.ts";

/** The page's person. */
type Person = Extract<P4Principal, { kind: "person" }>;

/** A fresh Pi's page (opening with the coding app) signed in as its owner, or as Leo, a Viewer of Pi; Pi's id. */
async function freshPi(
	viewport: Viewport,
	who: "owner" | "member",
): Promise<{ readonly page: OpenedPage; readonly pi: WorkspaceId }> {
	let pi = PI_WORKSPACE;
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await rctx.get(ThingsStore, {});
					pi = (await store.workspaces.children.page({ parent: PI_WORKSPACE }, 1, ctx)).items[0]!.workspace;
					await starterOpensWith(store, pi, ctx);
					if (who === "owner")
						return { kind: "person", person: (await store.machineOwner({}, ctx)).person, name: "Anna" } as const;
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

/** Whether `selector` matches, as a page script. */
function present(selector: string): string {
	return `document.querySelector(${JSON.stringify(selector)}) !== null`;
}

describe("the home app", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`shows the owner the Coding tile and the sign-in card, gone once a provider is in Pi (${form})`, async () => {
			const { page, pi } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present(CODING_TILE));
				assert.equal(await browser.evaluate("location.pathname + location.search"), "/?app=pi.home.app");
				// Home has no tile of its own.
				assert.equal(await browser.evaluate(present(`[data-app-tile="pi.home.app"]`)), false);
				await browser.wait(present(`[data-sessions-first-login="owner"] [data-sessions-sign-in]`));
				assert.equal(await browser.evaluate(present("[data-home-about-radius]")), true);
				await browser.screenshot(join(SHOTS, `home-owner-${form}.png`));
				await testModelProvider(page.server, { workspace: pi, by: page.as as Person }, context);
				await browser.wait(`!${present("[data-sessions-first-login]")}`);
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
					const store = await ctx.get(ThingsStore, {});
					for (const thing of providers) await store.remove({ workspace: pi, thing }, ctx);
				}, context);
				await browser.wait(present("[data-sessions-sign-in]"));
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

		it(`gives a member the tiles and the owner's line, no owner's action (${form})`, async () => {
			const { page } = await freshPi(viewport, "member");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present(CODING_TILE));
				await browser.wait(present(`[data-sessions-first-login="member"]`));
				assert.equal(await browser.evaluate(present("[data-sessions-sign-in]")), false);
				await browser.screenshot(join(SHOTS, `home-member-${form}.png`));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
