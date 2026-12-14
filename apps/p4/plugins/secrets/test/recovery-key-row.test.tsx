// The owner's recovery key row (`recovery-key-row.tsx`, `RecoveryKeyRowPart`, in Settings' This Pi) on page stand-ins:
// - for the owner, the row opens its sheet, which reads the key from the server as it opens and shows it with Copy;
// - nothing for anyone else, and nothing held for them.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, defineFacet, Translations } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn } from "@earendil-works/p4/v1/testing/page";
import { useMe } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { VaultRecovery } from "../contract.ts";
import { messages } from "../messages.ts";
import { RecoveryKeyRowPart } from "../recovery-key-row.tsx";

/** The secrets plugin's texts, as its web facet contributes them. */
const TEXTS = defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
});

/** The key the server answers. */
const KEY = "7K2M-Q9XD-0000-AAAA";

/** `VaultRecovery` asking nothing, each call recorded and answered as the test's `answers` say. */
const RECOVERY: StandIn = {
	serve: (host, calls) =>
		host.serve(
			VaultRecovery,
			() => ({
				asking: constant(false),
				partly: constant(false),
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

/** Marks the page once it read who its person is (`data-test-me`), after which the row decided whether to draw. */
function MeRead() {
	return useMe() === undefined ? null : <span data-test-me="" />;
}

/** The row drawn for Anna, Pi's owner or not. */
async function row(owner: boolean): Promise<PageStandIns> {
	const page = await pageStandIns(
		{
			// `ValueRow`, `SheetFrame` and `ErrorLine`, the things plugin's.
			builtIns: ["things"],
			facets: [{ name: "secrets-test-texts", facet: TEXTS }],
			as: { person: ids.person("anna"), name: "Anna", owner },
			serve: [RECOVERY],
			answers: (call) => (call.method === "recoveryKey" ? KEY : undefined),
		},
		context,
	);
	page.render(
		<>
			<MeRead />
			<RecoveryKeyRowPart />
		</>,
	);
	return page;
}

describe("the recovery key row", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("opens the owner's sheet, which reads the key as it opens and shows it with Copy", async () => {
		page = await row(true);
		const shown = await waitFor(() => {
			const element = document.querySelector<HTMLElement>("[data-secrets-recovery-key-row]");
			assert.ok(element);
			return element;
		});
		assert.equal(page.log.calls.length, 0, "the key is read only once the sheet opens");
		await page.user.click(shown);
		await waitFor(() => assert.equal(document.querySelector("[data-secrets-recovery-key]")?.textContent, KEY));
		assert.deepEqual(
			page.log.calls.map((call) => call.method),
			["recoveryKey"],
		);
		assert.ok(page.screen.queryByRole("button", { name: "Copy" }) !== null, "with Copy");
		assert.deepEqual(page.errors, []);
	});

	it("draws nothing for anyone but the owner, nor holds anything for them", async () => {
		page = await row(false);
		await waitFor(() => assert.ok(document.querySelector("[data-test-me]") !== null));
		assert.ok(document.querySelector("[data-secrets-recovery-key-row]") === null);
		assert.deepEqual(
			page.frames.holds().filter((hold) => hold.contract === VaultRecovery.name),
			[],
		);
		assert.deepEqual(page.errors, []);
	});
});
