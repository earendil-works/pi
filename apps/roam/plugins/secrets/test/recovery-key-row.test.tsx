// The owner's recovery key row (`recovery-key-row.tsx`, `RecoveryKeyRowPart`, in Settings' This Pi) in a page of its own on the
// real server:
// - for the owner, the row opens its sheet, which reads the key from the server as it opens and shows it with Copy;
// - nothing for anyone else, and nothing held for them.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useMe } from "@earendil-works/pi-roam/v1/web";
import { present } from "../../../test/world-page.tsx";
import { VaultRecovery } from "../contract.ts";
import { RecoveryKeyRowPart } from "../recovery-key-row.tsx";
import { recoveryKey } from "./secrets-case.node.ts";

/** Marks the page once it read who its person is (`data-test-me`), after which the row decided whether to draw. */
function MeRead() {
	return useMe() === undefined ? null : <span data-test-me="" />;
}

/** The row drawn for the Pi's owner, or for an Editor of Team. */
async function row(as: "owner" | "editor"): Promise<ComponentPage> {
	const page = await componentPage({ as, builtIns: ["things", "secrets"] });
	page.render(
		<>
			<MeRead />
			<RecoveryKeyRowPart />
		</>,
	);
	return page;
}

describe("the recovery key row", () => {
	it("opens the owner's sheet, which reads the key as it opens and shows it with Copy", async () => {
		const page = await row("owner");
		const shown = await present("[data-secrets-recovery-key-row]");
		await page.loaded();
		const calls = () => page.calls.log.filter(({ contract }) => contract === VaultRecovery.name);
		assert.equal(calls().length, 0, "the key is read only once the sheet opens");
		await page.user.click(shown);
		assert.equal((await present("[data-secrets-recovery-key]")).textContent, await recoveryKey());
		assert.deepEqual(
			calls().map(({ method }) => method),
			["recoveryKey"],
		);
		assert.ok(page.screen.queryByRole("button", { name: "Copy" }) !== null, "with Copy");
	});

	it("draws nothing for anyone but the owner, nor holds anything for them", async () => {
		const page = await row("editor");
		await present("[data-test-me]");
		await page.loaded();
		assert.ok(document.querySelector("[data-secrets-recovery-key-row]") === null);
		assert.deepEqual(
			page.frames.holds().filter((hold) => hold.contract === VaultRecovery.name),
			[],
		);
	});
});
