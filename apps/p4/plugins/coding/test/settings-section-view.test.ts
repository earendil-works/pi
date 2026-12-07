// A settings sheet section drawing a kind's own Settings part (`settings-section-view.tsx`; target §20, §18's
// ModelPicker), Model and folder's session defaults: a form turned read-only (Use the one above again of the one here,
// Edit revoked) drops the unsaved edit and shows the stored value; the chosen model still shows when its last provider
// is hidden (From above's Hide); the picker's sheet lost while open gives its history entry back, also when a provider
// stays but its account offers no model any more.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BUILT_IN_MODEL_PROVIDERS, BACKGROUND_CONTEXT as context, SessionDefaultsKind } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, testModelProvider } from "@earendil-works/p4/v1/testing";
import { CredentialSignIns, ModelProviderStore } from "../../providers/contract.server.ts";
import { flowOf } from "../../providers/contract.ts";
import { own } from "../../providers/test/own-ids.ts";
import type { SessionDefaultsId } from "../../sessions/contract.ts";
import { DefaultsStore } from "../../sessions/defaults.ts";
import { pathTo } from "../../things/test/test-app-page.ts";
import { BY, type CodingWorld, codingWorld } from "./world.ts";

/** The settings sheet's address of the workspace at the end of `path`, on `section` (none: the list). */
const settingsAt = (path: readonly string[], section = DEFAULTS_SECTION) =>
	pathTo(path, `/-/~settings/${section}?app=p4.coding.app`);

/** The Model and folder section's id. */
const DEFAULTS_SECTION = "p4.sessions.defaults";

/** The one in effect in the Model and folder section. */
const DEFAULTS = `[data-coding-settings-section="${DEFAULTS_SECTION}"] [data-coding-override="${SessionDefaultsKind.name}"]`;

/** Session defaults with every field empty: no model, a folder of its own, shared, the kind's own view. */
const EMPTY = { model: null, location: null, shared: true, opensWith: null };

/** The page's person, Anna, as a model provider's maker. */
const anna = (w: CodingWorld) => ({ kind: "person", person: w.page.as.person, name: "Anna" }) as const;

/** Whether the page shows `selector`. */
const shown = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

/** Whether the sheet of `level` drew the defaults' Settings part, so a click lands where it aims. */
const drawn = (level: string) => shown(`[data-coding-settings="${level}"] ${DEFAULTS} [data-sessions-defaults]`);

/** The attribute `name` of the first element `selector` matches, on `browser`. */
function attribute(browser: CodingWorld["page"]["browser"], selector: string, name: string): Promise<string | null> {
	return browser.evaluate(
		`document.querySelector(${JSON.stringify(selector)})?.getAttribute(${JSON.stringify(name)})`,
	);
}

/** Thing `thing`'s stored session defaults, as the server. */
function storedDefaults(w: CodingWorld, thing: SessionDefaultsId) {
	return w.page.server.host.root(
		async (ctx) =>
			(await (await ctx.get(DefaultsStore, {})).defaults.ofSessionDefaults.page({ sessionDefaults: thing }, 1, ctx))
				.items[0],
		context,
	);
}

/** Opens the sheet's section `section` from the shown sheet (the desktop's list beside it). */
async function pick(w: CodingWorld, section: string): Promise<void> {
	await w.page.browser.wait(shown(`[data-coding-settings-entry="${section}"]`));
	await w.page.browser.click(`[data-coding-settings-entry="${section}"]`);
	await w.page.browser.wait(shown(`[data-coding-settings-section="${section}"]`));
}

describe("a section's Settings part, read only and its picker", { skip: BROWSER_SKIP }, () => {
	it("Use the one above again drops the unsaved edit: the Defaults from above show their stored value (desktop; Astra M3a)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			// Loose ends' own Defaults (Override here) under Pi's seeded ones: Use the one above again there removes
			// Loose ends' own, and Pi's apply.
			await w.store((store, ctx) =>
				store.make(
					{
						kind: SessionDefaultsKind.name,
						workspace: w.loose,
						name: "Defaults",
						input: { defaults: EMPTY },
						by: BY,
					},
					ctx,
				),
			);
			await w.page.open(settingsAt([w.pi, w.loose]));
			const shared = `${DEFAULTS} [data-sessions-shared]`;
			await browser.wait(shown(`${shared}:not([data-disabled])[data-checked]`));
			await browser.click(shared);
			await browser.wait(shown(`${shared}[data-unchecked]`));
			await browser.click(`[data-coding-section-action="use-above"]`);
			await browser.wait(shown("[data-coding-confirm-yes]"));
			await browser.click("[data-coding-confirm-yes]");
			await browser.wait(
				shown(`${DEFAULTS}[data-coding-override-from="above"] [data-sessions-shared][data-disabled]`),
			);
			const thing = ids.thing(
				(await attribute(browser, DEFAULTS, "data-coding-override-thing"))!,
				SessionDefaultsKind,
			);
			assert.equal((await storedDefaults(w, thing))?.shared, true);
			assert.equal(await attribute(browser, shared, "aria-checked"), "true");
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("Edit revoked while editing: the read-only form shows the stored value (desktop; Astra M3b)", async () => {
		const w = await codingWorld(DESKTOP, "light", "member");
		try {
			const { browser } = w.page;
			// Leo a Participant of p3: its Defaults read only, until an Editor row on them.
			const leo = { kind: "person", person: w.page.as.person } as const;
			await w.store((store, ctx) =>
				store.setRole({ workspace: w.p3, party: leo, role: "participant", source: BY, by: BY }, ctx),
			);
			await w.page.open(settingsAt([w.pi, w.p3]));
			const shared = `${DEFAULTS} [data-sessions-shared]`;
			await browser.wait(shown(`${shared}[data-disabled][data-checked]`));
			const thing = ids.thing(
				(await attribute(browser, DEFAULTS, "data-coding-override-thing"))!,
				SessionDefaultsKind,
			);
			const edit = (gives: boolean) =>
				w.store((store, ctx) =>
					gives
						? store.setRole({ workspace: w.p3, thing, party: leo, role: "editor", source: BY, by: BY }, ctx)
						: store.unsetRole({ workspace: w.p3, thing, party: leo }, ctx),
				);
			await edit(true);
			await browser.wait(shown(`${shared}:not([data-disabled])`));
			await browser.click(shared);
			await browser.wait(shown(`${shared}[data-unchecked]`));
			await edit(false);
			await browser.wait(shown(`${shared}[data-disabled]`));
			assert.equal(await attribute(browser, shared, "aria-checked"), "true");
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("the defaults still show their chosen model when its last provider is hidden (desktop; Astra M4)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const provider = await testModelProvider(w.page.server, { workspace: w.pi, by: anna(w) }, context);
			await w.page.open(settingsAt([w.pi, w.p3, w.deployFix]));
			await browser.wait(drawn(w.deployFix));
			const thing = ids.thing(
				(await attribute(browser, DEFAULTS, "data-coding-override-thing"))!,
				SessionDefaultsKind,
			);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			await w.page.server.host.root(
				async (ctx) =>
					(await ctx.get(DefaultsStore, {})).set({ sessionDefaults: thing, defaults: { ...EMPTY, model } }, ctx),
				context,
			);
			await browser.wait(
				`document.querySelector('${DEFAULTS} [data-providers-picker]')?.textContent.includes("faux-1")`,
			);
			// Hidden here in From above (a session has no Model providers section).
			await pick(w, "p4.coding.from-above");
			await browser.click(`[data-coding-hide="${provider}"]`);
			// Hidden here: it folds away with the other hidden ones.
			await browser.wait(`!document.querySelector('[data-coding-hide="${provider}"]')`);
			await pick(w, DEFAULTS_SECTION);
			await browser.wait(
				`document.querySelector('${DEFAULTS} [data-providers-picker]')?.textContent.includes("Not available here")`,
			);
			assert.match(await browser.text(`${DEFAULTS} [data-providers-picker]`), /faux-1/);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	for (const chosen of [false, true]) {
		const choice = chosen ? "a model chosen" : "no model chosen";
		it(`the picker's sheet lost while open gives its history entry back (phone, ${choice}; Astra M5)`, async () => {
			const w = await codingWorld(PHONE);
			try {
				const { browser } = w.page;
				const provider = await testModelProvider(w.page.server, { workspace: w.pi, by: anna(w) }, context);
				await w.page.open(w.at([w.pi, w.p3]));
				await browser.wait(shown("[data-coding-hosted] [data-coding-settings-gear]"));
				await browser.click("[data-coding-hosted] [data-coding-settings-gear]");
				await pick(w, DEFAULTS_SECTION);
				await browser.wait(drawn(w.p3));
				if (chosen) {
					// A choice made: losing its provider leaves it shown, read-only, with nothing to pick from.
					const thing = ids.thing(
						(await attribute(browser, DEFAULTS, "data-coding-override-thing"))!,
						SessionDefaultsKind,
					);
					const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
					await w.page.server.host.root(
						async (ctx) =>
							(await ctx.get(DefaultsStore, {})).set(
								{ sessionDefaults: thing, defaults: { ...EMPTY, model } },
								ctx,
							),
						context,
					);
					await browser.wait(
						`document.querySelector('${DEFAULTS} [data-providers-model-trigger]')?.textContent.includes("faux-1")`,
					);
				}
				await browser.wait(shown(`${DEFAULTS} [data-providers-model-trigger]`));
				await browser.click(`${DEFAULTS} [data-providers-model-trigger]`);
				await browser.wait(`history.state?.p4sheet && document.querySelector("[data-providers-search]")`);
				await w.store((store, ctx) =>
					store.setSwitch({ workspace: w.p3, item: { kind: "thing", thing: provider }, shown: false }, ctx),
				);
				await browser.wait(`!document.querySelector("[data-providers-search]")`);
				await browser.wait("!history.state?.p4sheet");
				// Back leaves the section for the sheet's list: no stray entry of the picker's.
				await browser.back();
				await browser.wait(`location.pathname.endsWith("/-/~settings")`);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
	it("an account left with no models gives the picker's sheet back and leaves no chip (phone; Astra recheck)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			const person = w.page.as.person;
			// A real provider kind's account (a test credential: no network, no model use), in Coding.
			const providerType = own.providerType("github-copilot");
			const Kind = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === `p4.providers.${providerType}`)!;
			const made = await w.page.server.host.root(async (ctx) => {
				const signIns = await ctx.get(CredentialSignIns, { person });
				const attempt = await signIns.hold(
					{ flow: flowOf(Kind), credential: { type: "api_key", key: "test-fixture" } },
					ctx,
				);
				return w.store((store, sctx) =>
					store.make(
						{
							kind: Kind.name,
							workspace: w.pi,
							name: "Account",
							input: { attempt },
							by: { kind: "person", person },
						},
						sctx,
					),
				);
			}, context);
			const thing = ids.thing(made, Kind);
			await w.page.open(w.at([w.pi, w.p3]));
			await browser.wait(shown("[data-coding-hosted] [data-coding-settings-gear]"));
			await browser.click("[data-coding-hosted] [data-coding-settings-gear]");
			await pick(w, DEFAULTS_SECTION);
			await browser.wait(drawn(w.p3));
			await browser.click(`${DEFAULTS} [data-providers-model-trigger]`);
			await browser.wait(`history.state?.p4sheet && document.querySelector("[data-providers-model]")`);
			// Signing in again recomputes the account's models: none now; the provider stays, offering nothing.
			await w.page.server.host.root(
				async (ctx) =>
					(await ctx.get(ModelProviderStore, {})).replace(
						{
							provider: thing,
							providerType,
							credential: {
								type: "oauth",
								access: "fixture",
								refresh: "fixture",
								expires: Date.now() + 3_600_000,
								availableModelIds: [],
							},
						},
						ctx,
					),
				context,
			);
			await browser.wait(`document.querySelectorAll("[data-providers-model]").length === 0`);
			await browser.wait("!history.state?.p4sheet");
			await browser.wait(`!document.querySelector("[data-providers-search]")`);
			assert.equal(await browser.evaluate(shown(`${DEFAULTS} [data-providers-model-trigger]`)), false);
			assert.equal(await browser.evaluate(shown(`${DEFAULTS} [data-providers-picker="none"]`)), true);
			await browser.back();
			await browser.wait(`location.pathname.endsWith("/-/~settings")`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});
