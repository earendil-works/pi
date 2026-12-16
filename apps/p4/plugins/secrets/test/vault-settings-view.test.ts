// Pi's Things section opens the owner's Vault sheet and offers the vaults available on the server.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, openPage, owner, PHONE } from "@earendil-works/p4/v1/testing";
import { piSettings, press } from "../../../test/page-tools.ts";
import { FileVaultKind } from "../contract.ts";
import { MacKeychainKind } from "../keychain-kind.ts";

const ROW = "[data-things-list] [data-vault-settings-open]";
const SCREEN = "[data-vault-settings]";
const ACTIVE = "[data-secrets-active]";
const KEYCHAIN = `[data-pick-option="${MacKeychainKind.name}"]`;

describe("Vault settings in a browser", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`offers Keychain only when the server runs on macOS (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const page = await openPage({ plugins: [], as: owner, viewport }, context);
			const { browser } = page;
			try {
				await page.open(await piSettings(page));
				await press({ page }, ROW);
				assert.equal(await browser.evaluate(`document.querySelector('${ROW}')?.textContent?.trim()`), "Vault");
				await browser.wait(`document.querySelector('[data-sheet-frame] h2')?.textContent?.trim() === 'Vault'`);
				await press({ page }, "[data-secrets-vault-toggle]");
				await press({ page }, "[data-secrets-destination]");
				await browser.wait(`document.querySelector('[data-pick-option="${FileVaultKind.name}"]') !== null`);
				if (process.platform === "darwin") {
					await browser.wait(`document.querySelector('${KEYCHAIN}')?.textContent?.trim() === 'macOS Keychain'`);
					await press({ page }, KEYCHAIN);
					await browser.wait(
						`document.querySelector('[data-secrets-migrate]')?.textContent?.trim() === 'Migrate vault'`,
					);
					assert.match(
						await browser.evaluate<string>(`document.querySelector('${SCREEN}').textContent`),
						/If macOS asks.*Pi does not include this key in backups/s,
					);
					assert.equal(await browser.evaluate(`document.querySelector('${ACTIVE}').textContent`), "File vault");
					await browser.back();
					await browser.wait(`document.querySelector('${SCREEN}') === null`);
				} else {
					assert.equal(await browser.evaluate(`document.querySelector('${KEYCHAIN}') === null`), true);
				}
				assert.deepEqual(browser.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
