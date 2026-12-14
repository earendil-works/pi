// The owner's card on a restored Pi whose vault key is missing (`restore-key-card.tsx`, `RestoreKeyCard`, drawn on
// Home) on page stand-ins:
// - while a restore asks, the owner's typed key goes to `restoreKey`, and the card goes once nothing asks;
// - a wrong key's refusal shows its words under the field, the card still there;
// - a slow refusal keeps the form and the typed key, then shows its words;
// - "I don't have it" asks first: Cancel changes nothing, the danger act calls `withoutKey`;
// - with only a migration's source vault's key missing (`partly`), the card and the question say so;
// - nothing for anyone but the owner, nor while nothing asks.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	PluginError,
	Translations,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInAnswers,
	type StandInValue,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import { useMe } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { VaultRecovery } from "../contract.ts";
import { messages } from "../messages.ts";
import { secretsPlugin } from "../plugin.ts";
import { RestoreKeyCard } from "../restore-key-card.tsx";

/** The secrets plugin's texts, as its web facet contributes them. */
const TEXTS = defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
});

/** A recovery key as the owner types it. */
const KEY = "7K2M-Q9XD-0000";

/**
 * `VaultRecovery` asking as `asking` says (`partly` as `partly` says), each call recorded and answered as the test's
 * `answers` say.
 */
function recovery(asking: StandInValue<boolean>, partly: StandInValue<boolean>): StandIn {
	return {
		serve: (host, calls) =>
			host.serve(
				VaultRecovery,
				(_params, _principal, _admitted, self) => ({
					asking: asking.watch(self),
					partly: partly.watch(self),
					recoveryKey: (args, ctx) =>
						calls.answer({ contract: VaultRecovery.name, params: {}, method: "recoveryKey", args }, ctx),
					restoreKey: (args, ctx) =>
						calls.answer({ contract: VaultRecovery.name, params: {}, method: "restoreKey", args }, ctx),
					withoutKey: (args, ctx) =>
						calls.answer({ contract: VaultRecovery.name, params: {}, method: "withoutKey", args }, ctx),
				}),
				{ admit: () => constant(allow({})) },
			),
	};
}

/** The card drawn for Anna, Pi's owner or not, `VaultRecovery` asking as `asking` and `partly` say. */
async function card(
	owner: boolean,
	asking: StandInValue<boolean>,
	answers?: StandInAnswers,
	partly = standInValue<boolean>(false),
): Promise<PageStandIns> {
	const page = await pageStandIns(
		{
			// `ErrorLine` and `ConfirmSheet`, the things plugin's.
			builtIns: ["things"],
			facets: [{ name: "secrets-test-texts", facet: TEXTS }],
			as: { person: ids.person("anna"), name: "Anna", owner },
			serve: [recovery(asking, partly)],
			...(answers === undefined ? {} : { answers }),
		},
		context,
	);
	page.render(
		<>
			<MeRead />
			<RestoreKeyCard />
		</>,
	);
	return page;
}

/** Marks the page once it read who its person is (`data-test-me`), after which the card decided whether to ask. */
function MeRead() {
	return useMe() === undefined ? null : <span data-test-me="" />;
}

/** Waits until the page read who its person is. */
const meRead = () => waitFor(() => assert.ok(document.querySelector("[data-test-me]") !== null));

/** The card's element, once drawn. */
const shown = () =>
	waitFor(() => {
		const element = document.querySelector<HTMLElement>("[data-secrets-restore-key]");
		assert.ok(element);
		return element;
	});

/** The card's field, `data-secrets-restore-key-field`. */
const field = () => document.querySelector<HTMLInputElement>("[data-secrets-restore-key-field]")!;

/** The calls of `method` the page made, their arguments. */
const callsOf = (page: PageStandIns, method: string) =>
	page.log.calls.filter((call) => call.method === method).map((call) => call.args);

describe("the restore's ask for the recovery key", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("sends the owner's typed key, and goes once nothing asks", async () => {
		const asking = standInValue<boolean>(true);
		page = await card(true, asking, () => null);
		await shown();
		await page.user.type(field(), KEY);
		await page.user.click(document.querySelector("[data-secrets-restore-key-use]")!);
		await waitFor(() => assert.deepEqual(callsOf(page!, "restoreKey"), [{ key: KEY }]));
		asking.set(false);
		await waitFor(() => assert.ok(document.querySelector("[data-secrets-restore-key]") === null));
		assert.deepEqual(page.errors, []);
	});

	it("shows a wrong key's words under the field, the card still there", async () => {
		page = await card(true, standInValue<boolean>(true), (call) => {
			if (call.method === "restoreKey") {
				// The refusal as the secrets plugin's server makes it (`secretError`).
				throw new PluginError(secretsPlugin.id("recovery-key-wrong"), "wrong", {
					message: messages.message("recoveryKeyWrong"),
				});
			}
			return undefined;
		});
		await shown();
		await page.user.type(field(), KEY);
		await page.user.click(document.querySelector("[data-secrets-restore-key-use]")!);
		await page.screen.findByText("That is not this Pi's recovery key. Check it and try again.");
		assert.equal(field().value, KEY, "the typed key stays to correct");
		assert.ok(document.querySelector("[data-secrets-restore-key]") !== null);
	});

	it("keeps the form and the typed key while a slow refusal comes, then shows its words", async () => {
		const refusal = Promise.withResolvers<void>();
		page = await card(true, standInValue<boolean>(true), async (call) => {
			if (call.method !== "restoreKey") return undefined;
			await refusal.promise;
			throw new PluginError(secretsPlugin.id("recovery-key-wrong"), "wrong", {
				message: messages.message("recoveryKeyWrong"),
			});
		});
		await shown();
		await page.user.type(field(), KEY);
		await page.user.click(document.querySelector("[data-secrets-restore-key-use]")!);
		await waitFor(() => assert.deepEqual(callsOf(page!, "restoreKey"), [{ key: KEY }]));
		assert.ok(document.querySelector("[data-secrets-restore-key]") !== null, "the form stays while it is checked");
		assert.equal(field().value, KEY);
		refusal.resolve();
		await page.screen.findByText("That is not this Pi's recovery key. Check it and try again.");
		assert.equal(field().value, KEY, "the typed key stays to correct");
	});

	it("asks before going on without the key: Cancel changes nothing, the danger act calls `withoutKey`", async () => {
		page = await card(true, standInValue<boolean>(true), () => null);
		await shown();
		await page.user.click(document.querySelector("[data-secrets-restore-key-without]")!);
		await page.screen.findByText("This Pi's old logins are dropped: you sign in to each again.");
		await page.user.click(document.querySelector("[data-secrets-restore-key-confirm] [data-things-confirm-cancel]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-secrets-restore-key-confirm]") === null));
		assert.deepEqual(callsOf(page, "withoutKey"), [], "Cancel calls nothing");
		await page.user.click(document.querySelector("[data-secrets-restore-key-without]")!);
		await page.user.click(
			await waitFor(() => {
				const go = document.querySelector<HTMLElement>(
					"[data-secrets-restore-key-confirm] [data-things-confirm-go]",
				);
				assert.ok(go);
				return go;
			}),
		);
		await waitFor(() => assert.deepEqual(callsOf(page!, "withoutKey"), [{}]));
		assert.deepEqual(page.errors, []);
	});

	it("says only the vault used before is still missing, and that its logins stay locked without its key", async () => {
		page = await card(true, standInValue<boolean>(true), () => null, standInValue<boolean>(true));
		await page.screen.findByText(
			"That key brought some logins back. The rest are in the vault used before: paste its recovery key too.",
		);
		await page.user.click(document.querySelector("[data-secrets-restore-key-without]")!);
		await page.screen.findByText("The logins in the vault used before stay locked: you sign in to each again.");
		assert.deepEqual(page.errors, []);
	});

	it("draws nothing for anyone but the owner, nor while nothing asks", async () => {
		page = await card(false, standInValue<boolean>(true));
		await meRead();
		assert.ok(document.querySelector("[data-secrets-restore-key]") === null, "not for another person");
		assert.deepEqual(
			page.frames.holds().filter((hold) => hold.contract === VaultRecovery.name),
			[],
			"nor held for them: they would be refused",
		);
		await page.close(context);
		const asking = standInValue<boolean>(false);
		page = await card(true, asking);
		// Drawn once it asks: the hold is in, so its absence before was the state's.
		asking.set(true);
		await shown();
		asking.set(false);
		await waitFor(() => assert.ok(document.querySelector("[data-secrets-restore-key]") === null));
		assert.deepEqual(page.errors, []);
	});
});
