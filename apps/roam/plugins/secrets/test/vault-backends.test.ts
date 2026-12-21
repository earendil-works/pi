// Secrets boundary errors keep their stable codes and technical texts while carrying only translated, safe messages.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PluginError } from "@earendil-works/pi-roam/v1";
import { messages } from "../messages.ts";
import { secretsPlugin } from "../plugin.ts";
import { sanitizeVaultError, secretError } from "../vault-backends.ts";

const CASES = [
	{
		code: "item-missing",
		text: "Secret value is missing",
		message: messages.message("itemMissing"),
		personText: "The saved value is no longer available.",
	},
	{
		code: "item-unreadable",
		text: "Secret value is unreadable",
		message: messages.message("itemUnreadable"),
		personText: "The saved value can no longer be read.",
	},
	{
		code: "key-missing",
		text: "Secret vault key is missing",
		message: messages.message("keyMissing"),
		personText: "The saved value can no longer be unlocked.",
	},
	{
		code: "access-denied",
		text: "Secret access denied",
		message: messages.message("accessDenied"),
		personText: "You don't have access to this saved value.",
	},
	{
		code: "vault-failed",
		text: "Secret vault failed",
		message: messages.message("vaultFailed"),
		personText: "The saved value couldn't be accessed. Try again.",
	},
] as const;

describe("Secrets boundary errors", () => {
	it("keep every public code and technical text while supplying a person-facing message", () => {
		for (const expected of CASES) {
			const error = secretError(expected.code);
			assert.equal(error.code, secretsPlugin.id(expected.code));
			assert.equal(error.message, expected.text);
			assert.deepEqual(error.details, { message: expected.message });
			assert.equal(messages.render(expected.message), expected.personText);
		}
	});

	it("replace custody diagnostics with fixed public messages", () => {
		const diagnostic =
			"filesystem /private/vault provider=local keyReference=key-7 ciphertext=deadbeef payload=credential internal-store=sqlite";
		const failures: unknown[] = [
			new Error(diagnostic),
			new PluginError("provider.failed", diagnostic, { diagnostic }),
			new Proxy(new PluginError(secretsPlugin.id("key-missing"), diagnostic), {
				get() {
					throw new Error(diagnostic);
				},
			}),
		];
		for (const failure of failures) {
			const error = sanitizeVaultError(failure);
			assert.equal(error.code, secretsPlugin.id("vault-failed"));
			assert.equal(error.message, "Secret vault failed");
			assert.deepEqual(error.details, { message: messages.message("vaultFailed") });
			assert.ok(!JSON.stringify({ message: error.message, details: error.details }).includes(diagnostic));
		}
	});

	it("preserves allowed key and decryption codes without preserving their diagnostics", () => {
		for (const expected of [
			{ code: secretsPlugin.id("item-unreadable"), result: "item-unreadable", message: "itemUnreadable" },
			{ code: secretsPlugin.id("key-missing"), result: "key-missing", message: "keyMissing" },
			{ code: secretsPlugin.id("access-denied"), result: "access-denied", message: "accessDenied" },
		] as const) {
			const diagnostic = `untrusted custodian diagnostic for ${expected.code}`;
			const error = sanitizeVaultError(new PluginError(expected.code, diagnostic, { diagnostic }));
			assert.equal(error.code, secretsPlugin.id(expected.result));
			assert.deepEqual(error.details, { message: messages.message(expected.message) });
			assert.ok(!JSON.stringify({ message: error.message, details: error.details }).includes(diagnostic));
		}
	});
});
