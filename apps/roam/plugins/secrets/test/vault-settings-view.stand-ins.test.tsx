// Interrupted vault changes on page stand-ins. No vault backend or recovery key is used.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { FileVaultKind } from "../contract.ts";
import { type VaultPosition, VaultSettings, VaultSettingsKind } from "../vault-settings.ts";
import { VaultSettingsPart } from "../vault-settings-view.tsx";
import web from "../web.ts";

const pi = ids.workspace("pi");
const vault = ids.thing("settings", VaultSettingsKind);
const primary = ids.thing("file", FileVaultKind);
const other = ids.thing("other", FileVaultKind);
const route = { value: undefined, inner: [], go: () => {}, replace: () => {} };

function Part() {
	const hold = useThing(VaultSettingsKind, pi, vault, []);
	return hold.kind === "ready" ? (
		<VaultSettingsPart held={hold.held} readOnly={false} kept={null} route={route} thing={vault} workspace={pi} />
	) : null;
}

async function opened(at: VaultPosition) {
	const changes: unknown[] = [];
	const page = await pageStandIns(
		{
			builtIns: ["things"],
			facets: [{ name: "secrets", facet: web }],
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing: vault, kind: VaultSettingsKind.name, name: "Vault", ticks: ["view"] }],
			},
			serve: [
				standIn(VaultSettingsKind, () => ({})),
				{
					serve: (host) =>
						host.serve(
							VaultSettings,
							(_params, _principal, _admitted, self) => ({
								backends: constant([{ kind: FileVaultKind.name, label: "File vault", selectable: true }]),
								status: self.follow(async () => ({
									value: { at, primaryKind: FileVaultKind.name },
									detach: () => {},
								})),
								inventory: async () => [],
								change: async (request) => {
									changes.push(request);
									throw new Error("Migration refused");
								},
							}),
							{ admit: () => constant(allow({})) },
						),
				},
			],
		},
		context,
	);
	page.render(<Part />);
	return { page, changes };
}

describe("vault recovery", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("offers confirmed rotation, not a one-option picker, and keeps the confirmation after failure", async () => {
		const at = { kind: "idle", primary } as const;
		const openedVault = await opened(at);
		page = openedVault.page;
		await page.user.click(await page.screen.findByRole("button", { name: "Rotate key" }));
		await page.screen.findByText("Rotate key?");
		assert.deepEqual(openedVault.changes, []);
		await page.user.click(document.querySelector("[data-things-confirm-go]")!);
		await page.screen.findByRole("alert");
		assert.ok(document.querySelector("[data-things-confirm-go]") !== null);
		assert.ok(document.querySelector('[data-secrets-current-vault] [role="combobox"]') === null);
		assert.deepEqual(openedVault.changes, [{ at, action: { kind: "start", destination: FileVaultKind.name } }]);
	});

	for (const at of [
		{ kind: "preparing", primary, target: other },
		{ kind: "transferring", primary, source: other },
	] as const) {
		it(`offers recovery instead of rotation while ${at.kind}, with retry on failure`, async () => {
			const openedVault = await opened(at);
			page = openedVault.page;
			const resume = await page.screen.findByRole("button", { name: "Resume migration" });
			assert.ok(page.screen.queryByRole("button", { name: "Rotate key" }) === null);
			assert.equal(
				page.screen.queryByRole("button", { name: "Cancel migration" }) !== null,
				at.kind === "preparing",
			);
			await page.user.click(resume);
			await page.screen.findByRole("alert");
			assert.ok(page.screen.getByRole("button", { name: "Resume migration" }));
			assert.deepEqual(openedVault.changes, [{ at, action: { kind: "resume" } }]);
		});
	}
});
