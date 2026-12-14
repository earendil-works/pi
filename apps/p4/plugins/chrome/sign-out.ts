// The chrome's Sign out: the page's `signOut` (`/v1/web/sign-in`), its failure in the chrome's words, so every place
// Sign out shows (the account menu, the corner button, the places sheet, `/me`) says the same through `useAction`: the
// server refusing to end this sign-in (another sign-in provider issued it), or signing out failing (unreachable, an
// error). The page stays signed in and Sign out stays offered: trying again is a click.

import { type Context, isChordError, PluginError } from "@earendil-works/p4/v1";
import { signOut } from "@earendil-works/p4/v1/web/sign-in";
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
