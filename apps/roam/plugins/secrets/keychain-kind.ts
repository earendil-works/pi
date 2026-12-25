// The built-in Keychain kind, shared by Secrets' server and page but not offered as a plugin contract.

import { admin, editor, obj } from "@earendil-works/pi-roam/v1";
import { Vault } from "./contract.ts";
import { secretsPlugin } from "./plugin.ts";

/** A vault using the macOS server user's Keychain. Made only through migration. */
export const MacKeychainKind = secretsPlugin.thing("macos-keychain", {
	implements: Vault,
	version: 1,
	placeAtLeast: { people: editor, agents: admin },
	input: obj({}),
	ticks: {},
});
