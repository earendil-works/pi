// The home app (`home-app.tsx`, `first-login.tsx`, `about-radius.tsx`) in a browser, on a fresh Pi with every built-in
// plugin and the test model provider's kind: `/` draws it (the install's default, written in place as
// `?app=p4.home.app`) with the Coding tile (a global app's, opening it at home with its rail at Pi) and, for the owner,
// the first-login card, gone live once a model provider reaches Pi and back once the last goes, reading Pi's providers
// list and never a provider's models; the Coding tile opens the coding app picked (`?pick=`) and Back returns home;
// Sign in opens the add dialog over the model provider kinds at Pi; Super Admin is no tile and in no switcher, at home
// or at a place, the owner's account menu's Admin opening it; the switcher's Apps list no second Home (the app home
// resolves to); a member present in Pi gets the tiles and a line that the owner signs in, and no owner's action (Sign
// in, "Use as home for everyone", Admin). Desktop and phone. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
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
import { starterOpensWith } from "../../coding/test/starter-coding.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { BY } from "../../things/test/kind-server.ts";
import { recordFrames, sentHolds } from "../../things/test/page-world.ts";

/** The page's person. */
type Person = Extract<P4Principal, { kind: "person" }>;

/** A fresh Pi's page (opening with the coding app) signed in as its owner, or as Leo, a member present in Pi; Pi's id. */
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
						{ workspace: pi, party: { kind: "person", person: leo }, role: "editor", source: BY, by: BY },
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
const CODING_TILE = `[data-app-tile="p4.coding.app"]`;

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
				assert.equal(await browser.evaluate("location.pathname + location.search"), "/?app=p4.home.app");
				// Home has no tile of its own, and Super Admin none (no app anyone picks: the owner's account menu has it).
				assert.equal(await browser.evaluate(present(`[data-app-tile="p4.home.app"]`)), false);
				assert.equal(await browser.evaluate(present(`[data-app-tile="p4.admin.app"]`)), false);
				await browser.wait(present(`[data-home-first-login="owner"] [data-home-sign-in]`));
				assert.equal(await browser.evaluate(present("[data-home-about-radius]")), true);
				await browser.screenshot(join(SHOTS, `home-owner-${form}.png`));
				await testModelProvider(page.server, { workspace: pi, by: page.as as Person }, context);
				await browser.wait(`!${present("[data-home-first-login]")}`);
				// The tile opens the coding app at home, its rail rooted at Pi.
				assert.equal(
					await browser.evaluate(`document.querySelector('${CODING_TILE}')?.getAttribute("href")`),
					"/?pick=p4.coding.app",
				);
				await browser.click(CODING_TILE);
				await browser.wait(present(`[data-coding-rail='${pi}']`));
				assert.equal(await browser.evaluate("location.search"), "?pick=p4.coding.app");
				// The tile was a push: Back is home again.
				await browser.back();
				await browser.wait(`${present(CODING_TILE)} && location.search === "?app=p4.home.app"`);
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
				await browser.wait(present("[data-home-sign-in]"));
				await browser.click("[data-home-sign-in]");
				const dialog = `[data-things-add-thing="${pi}"][data-things-held]`;
				await browser.wait(present(`${dialog} [data-things-make="p4.test-model-provider.faux"]`));
				assert.equal(await browser.evaluate(present(`${dialog} [data-things-make="p4.notes.notes"]`)), false);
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
				await browser.wait(present("[data-home-sign-in]"));
				const providers = await Promise.all(
					["One", "Two", "Three"].map((name) =>
						testModelProvider(page.server, { workspace: pi, by: page.as as Person, name }, context),
					),
				);
				await browser.wait(`!${present("[data-home-first-login]")}`);
				await page.server.host.root(async (ctx) => {
					const store = await ctx.get(ThingsStore, {});
					for (const thing of providers) await store.remove({ workspace: pi, thing }, ctx);
				}, context);
				await browser.wait(present("[data-home-sign-in]"));
				const catalogs = (await sentHolds(page)).filter(
					({ contract }) => contract === "p4.providers.model-provider-models",
				);
				assert.deepEqual(catalogs, []);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		// Opus, round 1, S3: Home and "Apps › Home" were the same screen; at home the switcher leaves home's app out.
		it(`lists no second Home in the switcher: its Apps leave out the app home resolves to (${form})`, async () => {
			const { page } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present(CODING_TILE));
				await browser.click(viewport.phone ? "[data-place]" : "[data-switcher]");
				await browser.wait(present(`[data-switcher-app="p4.coding.app"]`));
				assert.equal(await browser.evaluate(present(`[data-switcher-app="p4.home.app"]`)), false);
				// Super Admin isn't listed (ERNDL-1550).
				assert.equal(await browser.evaluate(present(`[data-switcher-app="p4.admin.app"]`)), false);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		// Mario, ERNDL-1550: Super Admin is no app anyone picks; the owner reaches it from the account menu.
		it(`lists Super Admin in no switcher or tiles, at home or at a place; the owner's Admin opens it (${form})`, async () => {
			const { page, pi } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				// At a place: Pi, in the coding app (its Opens with).
				await page.open(`/w/${pi}`);
				await browser.wait(present(`[data-coding-rail='${pi}']`));
				await browser.click(viewport.phone ? "[data-place]" : "[data-switcher]");
				await browser.wait(present(`[data-switcher-app="p4.home.app"]`));
				assert.equal(await browser.evaluate(present(`[data-switcher-app="p4.admin.app"]`)), false);
				// The home app's tiles at a place.
				await page.open(`/w/${pi}?pick=p4.home.app`);
				await browser.wait(present(CODING_TILE));
				assert.equal(await browser.evaluate(present(`[data-app-tile="p4.admin.app"]`)), false);
				// The account menu's Admin (on a phone the account sheet's) opens Super Admin at home.
				await page.open("/");
				await browser.wait(present(CODING_TILE));
				await browser.click("[data-account-menu]");
				await browser.click("[data-account-admin]");
				await browser.wait(`location.pathname + location.search === "/?app=p4.admin.app"`);
				await browser.wait(present("[data-admin-app]"));
				// Not offered as home for everyone either: no app anyone picks.
				await browser.click(viewport.phone ? "[data-place]" : "[data-switcher]");
				await browser.wait(present(`[data-switcher-app="p4.coding.app"]`));
				assert.equal(await browser.evaluate(present("[data-switcher-set-home]")), false);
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
				await browser.wait(present(`[data-home-first-login="member"]`));
				assert.equal(await browser.evaluate(present("[data-home-sign-in]")), false);
				await browser.screenshot(join(SHOTS, `home-member-${form}.png`));
				// The switcher offers him no "Use as home for everyone" (on a phone its places sheet).
				const opener = viewport.phone ? "[data-place]" : "[data-switcher]";
				await browser.click(opener);
				await browser.wait(present(`[data-switcher-app="p4.coding.app"]`));
				assert.equal(await browser.evaluate(present("[data-switcher-set-home]")), false);
				// Nor Admin in his account menu (on a phone the account sheet): only the owner has it.
				await page.open("/");
				await browser.wait(present(CODING_TILE));
				await browser.click("[data-account-menu]");
				await browser.wait(present("[data-account-me]"));
				assert.equal(await browser.evaluate(present("[data-account-admin]")), false);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
