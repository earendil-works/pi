// Pi's Things section opens the owner's Vault settings page with saved things and the available vaults.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { RadiusAccount } from "@earendil-works/pi-roam/v1/radius";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { piSettings, press } from "../../../test/page-tools.ts";
import { Secrets } from "../contract.server.ts";
import { FileVaultKind } from "../contract.ts";
import { MacKeychainKind } from "../keychain-kind.ts";
import { VaultSettingsKind } from "../vault-settings.ts";

const STILL = `document.getAnimations().every((animation) => animation.playState !== "running")`;
const SCREEN = "[data-vault-settings]";
const BACK = "[data-things-settings-up]";
const INVENTORY = "[data-secrets-inventory]";
const PICKER = "[data-secrets-current-vault]";
const TRIGGER = `${PICKER} [role="combobox"]`;
const ROTATE = "[data-secrets-rotate]";
const CONFIRM = "[data-secrets-confirm-vault]";
const CONFIRM_GO = `${CONFIRM} [data-things-confirm-go]`;
const FILE = `[data-pick-option="${FileVaultKind.name}"]`;
const KEYCHAIN = `[data-pick-option="${MacKeychainKind.name}"]`;

async function openVault(page: OpenedPage): Promise<void> {
	const one = await page.server.host.get(OneThing, { kind: VaultSettingsKind.name }, context);
	const vault = await until(one.thing, (id) => id !== "", context);
	await page.open(await piSettings(page));
	await press({ page }, `[data-things-list] [data-things-row="${vault}"]`);
	await page.browser.wait(`document.querySelector('[data-things-thing-settings] ${SCREEN}') !== null`);
}

describe("Vault settings in a browser", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`lists each thing by name and kind (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const page = await openPage({ plugins: [TEST_MODEL_PROVIDER], as: owner, viewport }, context);
			const { browser } = page;
			try {
				const { host } = page.server;
				const things = await thingsStore(host, context);
				const secrets = await host.get(Secrets, {}, context);
				const by = { kind: "person", person: page.as.person } as const;
				for (const name of ["Zebra runbook", "Alpha notes"]) {
					const thing = await things.make(
						{ kind: DocumentKind.name, name, workspace: things.pi, input: {}, by },
						context,
					);
					await secrets.put({ thing, value: Uint8Array.of(1) }, context);
				}
				const provider = await testModelProvider(
					page.server,
					{ workspace: things.pi, by: page.as, name: "Model login" },
					context,
				);
				await secrets.put({ thing: provider, value: Uint8Array.of(1) }, context);
				const account = await host.get(OneThing, { kind: RadiusAccount.name }, context);
				const radius = await until(account.thing, (id) => id !== "", context);
				assert.ok(radius);
				await secrets.put({ thing: radius, value: Uint8Array.of(1) }, context);

				await openVault(page);
				await browser.wait(`document.querySelectorAll('${INVENTORY} tbody tr').length === 4`);
				assert.equal(await browser.evaluate("document.querySelector('[data-sheet-frame]') === null"), true);
				assert.match(await browser.text(BACK), /Global Settings/i);
				assert.ok(
					await browser.evaluate(`Boolean(document.querySelector('${PICKER}')
						.compareDocumentPosition(document.querySelector('${INVENTORY}')) & Node.DOCUMENT_POSITION_FOLLOWING)`),
					"vault controls appear above the inventory",
				);
				assert.deepEqual(
					await browser.evaluate(`Array.from(document.querySelector('${INVENTORY}').rows, (row) =>
						Array.from(row.cells, (cell) => cell.textContent.trim()))`),
					[
						["Thing", "Kind", ""],
						["Alpha notes", "Document", ""],
						["Model login", "Model provider", ""],
						["Radius connection", "Account", ""],
						["Zebra runbook", "Document", ""],
					],
				);
				assert.equal(await browser.evaluate(`document.querySelector('${INVENTORY} tbody th a') === null`), true);
				await press(
					{ page },
					`${INVENTORY} tbody tr:first-child button[aria-label="Open settings for Alpha notes"]`,
				);
				await browser.wait(
					`document.querySelector('[data-things-thing-settings]')?.textContent.includes('Alpha notes')`,
				);
				await browser.back();
				await browser.wait(`document.querySelector('${SCREEN}') !== null`);
				await press({ page }, BACK);
				await browser.wait(
					`document.querySelector('[data-things-settings="workspace"] [data-things-list]') !== null`,
				);
				assert.deepEqual(browser.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`asks before changing the vault (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const page = await openPage({ plugins: [], as: owner, viewport }, context);
			const { browser } = page;
			try {
				await openVault(page);
				assert.match(await browser.text("[data-things-thing-settings] [data-things-head]"), /Vault/);
				await browser.wait(`document.querySelector('${PICKER}') !== null`);
				assert.match(await browser.text(PICKER), /File vault/);
				assert.equal(await browser.evaluate(`document.querySelector('${CONFIRM}') === null`), true);
				const width = viewport.phone ? "phone" : "desktop";
				await browser.settled(PICKER);
				await browser.screenshot(join(SHOTS, `vault-${width}.png`));
				if (process.platform === "darwin") {
					await press({ page }, TRIGGER);
					await browser.settled(`${FILE}[aria-selected="true"]`);
					await browser.wait(STILL);
					assert.equal(await browser.evaluate('document.querySelector("[data-pick-sheet]") === null'), true);
					await browser.screenshot(join(SHOTS, `vault-picker-${width}.png`));
					await press({ page }, FILE);
					await browser.wait(`document.activeElement?.matches('${TRIGGER}[aria-expanded="false"]')`);
					assert.equal(await browser.evaluate(`document.querySelector('${CONFIRM}') === null`), true);
					await press({ page }, TRIGGER);
					await press({ page }, KEYCHAIN);
					await browser.wait(`document.querySelector('${CONFIRM_GO}')?.textContent?.trim() === 'Migrate vault'`);
					assert.match(await browser.text(CONFIRM), /create a new key in macOS Keychain/);
					assert.match(
						await browser.text(CONFIRM),
						/old key for existing backups and the Keychain item for future restores/,
					);
				} else {
					assert.equal(await browser.evaluate(`document.querySelector('${TRIGGER}') === null`), true);
					await press({ page }, ROTATE);
					await browser.wait(`document.querySelector('${CONFIRM_GO}')?.textContent?.trim() === 'Rotate key'`);
				}
				assert.match(await browser.text(PICKER), /File vault/, "picking a vault does not start migration");
				assert.match(await browser.text(CONFIRM), /re-encrypt all saved secrets/);
				await browser.settled(CONFIRM_GO);
				await browser.wait(STILL);
				await browser.screenshot(join(SHOTS, `vault-confirm-${width}.png`));
				if (viewport.phone) await browser.back();
				else await press({ page }, `${CONFIRM} [data-things-confirm-cancel]`);
				await browser.wait(`document.querySelector('${CONFIRM}') === null`);
				await press({ page }, ROTATE);
				await browser.wait(`document.querySelector('${CONFIRM_GO}')?.textContent?.trim() === 'Rotate key'`);
				await press({ page }, CONFIRM_GO);
				await browser.wait(
					"document.querySelector('[data-sheet-frame] h2')?.textContent?.trim() === 'Key rotated'",
				);
				const key = "[data-secrets-new-key-value]";
				assert.equal(await browser.evaluate(`document.querySelector('${key}') === null`), true);
				await browser.settled("[data-secrets-new-key] button");
				await browser.wait(STILL);
				const notice = await browser.box("[data-secrets-new-key]");
				const done = await browser.box("[data-secrets-done]");
				assert.ok(Math.abs(done.x + done.width - notice.x - notice.width) < 2, "Done at the end of the form");
				await browser.screenshot(join(SHOTS, `vault-completion-${width}.png`));
				await press({ page }, "[data-secrets-new-key] button");
				await browser.wait(`document.querySelector('${key}') !== null`);
				await browser.back();
				await browser.wait("document.querySelector('[data-sheet-frame]') === null");
				assert.equal(await browser.evaluate(`document.querySelector('${key}') === null`), true);
				assert.match(await browser.text(PICKER), /File vault/);
				await browser.back();
				await browser.wait(
					`document.querySelector('[data-things-settings="workspace"] [data-things-list]') !== null`,
				);
				assert.deepEqual(browser.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
