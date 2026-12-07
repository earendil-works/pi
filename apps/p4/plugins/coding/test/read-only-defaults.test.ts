// The session defaults shown read-only on the coding app's settings screens (ERNDL-1279; target §20 rule 2; §18's
// ModelPicker): a form turned read-only (Use inherited of a thing linked here and above, Edit revoked) drops the
// unsaved edit and shows the stored value; the chosen model still shows when its last provider is hidden; the picker's
// sheet lost while open gives its history entry back, also when a provider stays but its account offers no model any
// more.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BUILT_IN_MODEL_PROVIDERS, BACKGROUND_CONTEXT as context, SessionDefaultsKind } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, testModelProvider } from "@earendil-works/p4/v1/testing";
import { CredentialSignIns, ModelProviderStore } from "../../providers/contract.server.ts";
import { flowOf } from "../../providers/contract.ts";
import { own } from "../../providers/test/own-ids.ts";
import { DefaultsStore } from "../../sessions/defaults.ts";
import { anna, attribute, DEFAULTS, drawn, EMPTY, settingsAt, shown, storedDefaults } from "./settings-world.ts";
import { BY, codingWorld } from "./world.ts";

describe("the read-only defaults", { skip: BROWSER_SKIP }, () => {
	it("Use inherited drops the unsaved edit: the Defaults from above show their stored value (desktop; Astra M3a)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			// Coding's own Defaults, and Loose ends' (Override here): Use inherited there removes Loose ends' own, and
			// Coding's apply.
			const thing = await w.store(async (store, ctx) => {
				const made = (workspace: typeof w.coding) =>
					store.make(
						{ kind: SessionDefaultsKind.name, workspace, name: "Defaults", input: { defaults: EMPTY }, by: BY },
						ctx,
					);
				const id = await made(w.coding);
				await made(w.loose);
				return ids.thing(id, SessionDefaultsKind);
			});
			await w.page.open(settingsAt([w.pi, w.coding, w.loose]));
			const shared = `${DEFAULTS} [data-sessions-shared]`;
			await browser.wait(shown(`${shared}:not([data-disabled])[data-checked]`));
			await browser.click(shared);
			await browser.wait(shown(`${shared}[data-unchecked]`));
			await browser.click(`${DEFAULTS} [data-coding-use-inherited]`);
			await browser.wait(
				shown(
					`${DEFAULTS}[data-coding-applies-from="above"][data-coding-applies-thing="${thing}"] [data-sessions-shared][data-disabled]`,
				),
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
			await w.page.open(settingsAt([w.pi, w.coding, w.p3]));
			const shared = `${DEFAULTS} [data-sessions-shared]`;
			await browser.wait(shown(`${shared}[data-disabled][data-checked]`));
			const thing = ids.thing(
				(await attribute(browser, DEFAULTS, "data-coding-applies-thing"))!,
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
			const provider = await testModelProvider(w.page.server, { workspace: w.coding, by: anna(w) }, context);
			await w.page.open(settingsAt([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(drawn(w.deployFix));
			const thing = ids.thing(
				(await attribute(browser, DEFAULTS, "data-coding-applies-thing"))!,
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
			await browser.click(`[data-coding-hide="${provider}"]`);
			await browser.wait(shown(`[data-coding-hide="${provider}"][data-unchecked]`));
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
				const provider = await testModelProvider(w.page.server, { workspace: w.coding, by: anna(w) }, context);
				await w.page.open(w.at([w.pi, w.coding, w.p3]));
				await browser.wait(shown("[data-coding-project] [data-coding-settings-gear]"));
				await browser.click("[data-coding-project] [data-coding-settings-gear]");
				await browser.wait(drawn(w.p3));
				if (chosen) {
					// A choice made: losing its provider leaves it shown, read-only, with nothing to pick from.
					const thing = ids.thing(
						(await attribute(browser, DEFAULTS, "data-coding-applies-thing"))!,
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
				await browser.back();
				await browser.wait(shown("[data-coding-project]"));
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
							workspace: w.coding,
							name: "Account",
							input: { attempt },
							by: { kind: "person", person },
						},
						sctx,
					),
				);
			}, context);
			const thing = ids.thing(made, Kind);
			await w.page.open(w.at([w.pi, w.coding, w.p3]));
			await browser.wait(shown("[data-coding-project] [data-coding-settings-gear]"));
			await browser.click("[data-coding-project] [data-coding-settings-gear]");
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
			await browser.wait(
				`document.querySelector('[data-coding-provider="${thing}"]') && document.querySelectorAll("[data-providers-model]").length === 0`,
			);
			await browser.wait("!history.state?.p4sheet");
			await browser.wait(`!document.querySelector("[data-providers-search]")`);
			assert.equal(await browser.evaluate(shown(`[data-coding-applies] [data-providers-model-trigger]`)), false);
			assert.equal(await browser.evaluate(shown(`${DEFAULTS} [data-providers-picker="none"]`)), true);
			await browser.back();
			await browser.wait(shown("[data-coding-project]"));
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});
