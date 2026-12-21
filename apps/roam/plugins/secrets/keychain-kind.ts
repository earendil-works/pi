// The built-in Keychain kind, shared by Secrets' server and page but not offered as a plugin contract.

import { obj } from "@earendil-works/pi-roam/v1";
import { VaultV1 } from "./contract.ts";
import { secretsPlugin } from "./plugin.ts";

/** A vault using the macOS server user's Keychain. Made only through migration. */
export const MacKeychainKind = secretsPlugin.thing("macos-keychain", {
	implements: VaultV1,
	version: 1,
	input: obj({}),
	ticks: {},
});
