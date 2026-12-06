// The home app (`home-app.tsx`, `first-login.tsx`, `about-radius.tsx`) in a browser, on a fresh Pi with every built-in
// plugin and the test model provider's kind: `/` draws it (the install's default, written in place as
// `?app=@earendil-works/p4-home.app`) with the Coding tile from the fresh Pi's Coding and, for the owner, the
// first-login card, gone live once a model provider reaches Pi and back once the last goes, reading Pi's providers list
// and never a provider's models; the Coding tile opens the coding app and Back returns home; Sign in opens the add
// dialog over the model provider kinds at Pi; Super Admin is a tile and stays in the switcher's Apps, which list no
// second Home (the app home resolves to); a member present in Pi gets the tiles and a line that the owner signs in, and
// no owner's action (Sign in, "Use as home for everyone"). Desktop and phone. Skipped without `P4_BROWSER_TESTS=1` and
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
import { starterCoding } from "../../coding/test/starter-coding.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { BY } from "../../things/test/kind-server.ts";
import { recordFrames, sentHolds } from "../../things/test/page-world.ts";

/** The page's person. */
type Person = Extract<P4Principal, { kind: "person" }>;

/** A fresh Pi's page signed in as its owner, or as Leo, a member present in Pi; with Pi's and its Coding's ids. */
async function freshPi(
	viewport: Viewport,
	who: "owner" | "member",
): Promise<{ readonly page: OpenedPage; readonly pi: WorkspaceId; readonly coding: WorkspaceId }> {
	let pi = PI_WORKSPACE;
	let coding = PI_WORKSPACE;
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await rctx.get(ThingsStore, {});
					pi = (await store.workspaces.children.page({ parent: PI_WORKSPACE }, 1, ctx)).items[0]!.workspace;
					coding = await starterCoding(store, pi, ctx);
					if (who === "owner")
						return { kind: "person", person: (await store.machineOwner({}, ctx)).person, name: "Anna" } as const;
					const leo = await store.createPerson({ name: "Leo", madeBy: BY }, ctx);
					await store.putParty({ workspace: pi, party: { kind: "person", person: leo }, source: BY }, ctx);
					return { kind: "person", person: leo, name: "Leo" } as const;
				}, ctx),
		},
		context,
	);
	return { page, pi, coding };
}

/** The selector of the tile of the coding app at `coding`. */
function codingTile(coding: WorkspaceId): string {
	return `[data-app-tile="@earendil-works/p4-coding.app"][data-app-tile-root="${coding}"]`;
}

/** Whether `selector` matches, as a page script. */
function present(selector: string): string {
	return `document.querySelector(${JSON.stringify(selector)}) !== null`;
}

describe("the home app", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`shows the owner the Coding tile and the sign-in card, gone once a provider is in Pi (${form})`, async () => {
			const { page, pi, coding } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present(codingTile(coding)));
				assert.equal(
					await browser.evaluate("location.pathname + location.search"),
					"/?app=@earendil-works/p4-home.app",
				);
				// Home has no tile of its own; Super Admin, the other built-in global app, has one, opening it at home.
				assert.equal(await browser.evaluate(present(`[data-app-tile="@earendil-works/p4-home.app"]`)), false);
				assert.equal(
					await browser.evaluate(
						`document.querySelector('[data-app-tile="@earendil-works/p4-admin.app"]')?.getAttribute("href")`,
					),
					"/?app=@earendil-works/p4-admin.app",
				);
				await browser.wait(present(`[data-home-first-login="owner"] [data-home-sign-in]`));
				assert.equal(await browser.evaluate(present("[data-home-about-radius]")), true);
				await browser.screenshot(join(SHOTS, `home-owner-${form}.png`));
				await testModelProvider(page.server, { workspace: pi, by: page.as as Person }, context);
				await browser.wait(`!${present("[data-home-first-login]")}`);
				// The tile opens the coding app at its Coding.
				await browser.click(codingTile(coding));
				await browser.wait(present(`[data-coding-rail='${coding}']`));
				assert.equal(await browser.evaluate("location.search"), "?app=@earendil-works/p4-coding.app");
				// The tile was a push: Back is home again.
				await browser.back();
				await browser.wait(
					`${present(codingTile(coding))} && location.search === "?app=@earendil-works/p4-home.app"`,
				);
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
				await browser.wait(present(`${dialog} [data-things-make="p4-test-model-provider.faux"]`));
				assert.equal(
					await browser.evaluate(present(`${dialog} [data-things-make="@earendil-works/p4-notes.notes"]`)),
					false,
				);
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
					for (const thing of providers) await store.unlink({ workspace: pi, thing }, ctx);
				}, context);
				await browser.wait(present("[data-home-sign-in]"));
				const catalogs = (await sentHolds(page)).filter(
					({ contract }) => contract === "@earendil-works/p4-providers.model-provider-models",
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
			const { page, coding } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present(codingTile(coding)));
				await browser.click(viewport.phone ? "[data-place]" : "[data-switcher]");
				await browser.wait(present(`[data-switcher-app="@earendil-works/p4-coding.app"]`));
				assert.equal(await browser.evaluate(present(`[data-switcher-app="@earendil-works/p4-home.app"]`)), false);
				// Super Admin stays listed under Apps: home resolves to the home app, not to it.
				assert.equal(await browser.evaluate(present(`[data-switcher-app="@earendil-works/p4-admin.app"]`)), true);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`gives a member the tiles and the owner's line, no owner's action (${form})`, async () => {
			const { page, coding } = await freshPi(viewport, "member");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present(codingTile(coding)));
				await browser.wait(present(`[data-home-first-login="member"]`));
				assert.equal(await browser.evaluate(present("[data-home-sign-in]")), false);
				await browser.screenshot(join(SHOTS, `home-member-${form}.png`));
				// The switcher offers him no "Use as home for everyone" (on a phone its places sheet).
				const opener = viewport.phone ? "[data-place]" : "[data-switcher]";
				await browser.click(opener);
				await browser.wait(present(`[data-switcher-app="@earendil-works/p4-coding.app"]`));
				assert.equal(await browser.evaluate(present("[data-switcher-set-home]")), false);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
