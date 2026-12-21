// The chrome's Sign out: the page's `signOut` with its failure in the chrome's words, so every place Sign out shows
// says the same, and whether the page offers it at all: not where its host keeps its sign-in (`HostKeepsSignIn`), which
// would only sign the page in anew. On a failure the page stays signed in and Sign out stays offered: trying again is a
// click.

import { type Context, isChordError, PluginError } from "@earendil-works/pi-roam/v1";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { signOut } from "@earendil-works/pi-roam/v1/web/sign-in";
import { HostKeepsSignIn } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { chromePlugin } from "./plugin.ts";

/** Signs the page out; rejects with the chrome's message for why it didn't. */
export async function signingOut(context: Context): Promise<void> {
	try {
		await signOut(context);
	} catch (error) {
		const key = isChordError(error, "forbidden") ? "signOutRefused" : "signOutFailed";
		throw new PluginError(chromePlugin.id("sign-out"), `chrome: ${key}`, { message: messages.message(key) });
	}
}

/** Whether the page offers Sign out: everywhere but where its host keeps its sign-in. */
export function useSignOutOffered(): boolean {
	return useRegistry(HostKeepsSignIn) !== true;
}
