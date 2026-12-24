// Interrupted vault changes (`vault-settings-view.tsx`) in a page of its own on the real server, the change stopped by the
// case as a Pi stopped in it leaves one; what the page then asks is refused, so no key changes.
// roam-test: server test/own-server.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { IdOf, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { present, worldPage } from "../../../test/world-page.tsx";
import { FileVaultKind } from "../contract.ts";
import { type VaultPosition, VaultSettings, VaultSettingsKind } from "../vault-settings.ts";
import { VaultSettingsPart } from "../vault-settings-view.tsx";
import { hasOtherVault, vaultChangeStopped } from "./secrets-case.node.ts";

type VaultSettingsId = IdOf<typeof VaultSettingsKind>;

const route = { value: undefined, inner: [], go: () => {}, replace: () => {} };

function Part({ pi, vault }: { readonly pi: WorkspaceId; readonly vault: VaultSettingsId }) {
	const hold = useThing(VaultSettingsKind, pi, vault, []);
	return hold.kind === "ready" ? (
		<VaultSettingsPart held={hold.held} readOnly={false} kept={null} route={route} thing={vault} workspace={pi} />
	) : null;
}

/** The owner's page over the vault, its change stopped `at` one of its stages; the first change it asks is refused. */
async function opened(at?: "preparing" | "transferring") {
	if (at !== undefined) await vaultChangeStopped(at);
	const { page, vault } = await worldPage({ as: "owner", builtIns: ["things", "secrets"] }, async ({ pi, things }) => {
		const row = (await things.placesIn(pi)).find(({ kind }) => kind === VaultSettingsKind.name);
		// The seeded thing of the kind.
		return { vault: row!.thing as VaultSettingsId };
	});
	page.calls.refuse(VaultSettings, "change", new Error("Migration refused"));
	page.render(<Part pi={page.pi} vault={vault} />);
	await present("[data-secrets-current-vault]");
	await page.loaded();
	/** What the page asked to change: the action, and the stage it was at. */
	const changes = () =>
		page.calls.log.flatMap(({ method, args }) => {
			if (method !== "change") return [];
			const { at, action } = args[0] as { readonly at: VaultPosition; readonly action: object };
			return [{ at: at.kind, action }];
		});
	return { page, changes };
}

describe("vault recovery", () => {
	it("offers confirmed rotation, not a one-option picker, and keeps the confirmation after failure", async () => {
		const { page, changes } = await opened();
		const pickers = document.querySelectorAll('[data-secrets-current-vault] [role="combobox"]').length;
		assert.equal(pickers, (await hasOtherVault()) ? 1 : 0, "a picker only where there is another vault to pick");
		await page.user.click(await page.screen.findByRole("button", { name: "Rotate key" }));
		await page.screen.findByText("Rotate key?");
		assert.deepEqual(changes(), []);
		await page.user.click(await present("[data-things-confirm-go]"));
		await page.screen.findByRole("alert");
		await present("[data-things-confirm-go]");
		assert.deepEqual(changes(), [{ at: "idle", action: { kind: "start", destination: FileVaultKind.name } }]);
	});

	for (const at of ["preparing", "transferring"] as const) {
		it(`offers recovery instead of rotation while ${at}, with retry on failure`, async () => {
			const { page, changes } = await opened(at);
			const resume = await page.screen.findByRole("button", { name: "Resume migration" });
			assert.ok(page.screen.queryByRole("button", { name: "Rotate key" }) === null);
			assert.equal(page.screen.queryByRole("button", { name: "Cancel migration" }) !== null, at === "preparing");
			await page.user.click(resume);
			await page.screen.findByRole("alert");
			assert.ok(page.screen.getByRole("button", { name: "Resume migration" }));
			assert.deepEqual(changes(), [{ at, action: { kind: "resume" } }]);
		});
	}
});
