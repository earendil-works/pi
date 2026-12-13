// Which steps of Home's Radius card the owner put off with "Not now", kept in this browser's storage (a device's
// choice, as the sidebar's width): a step put off shows as one line, from which it opens again.

import { useState } from "react";
import { radiusPlugin } from "./plugin.ts";

/** A step of the card that can be put off: signing in, or turning remote access on. */
export type SetupStep = "signIn" | "remote";

/** Where the browser keeps each step's choice: its storage is the origin's, every plugin's, so the key is the plugin's. */
const KEYS: Readonly<Record<SetupStep, string>> = {
	signIn: radiusPlugin.id("later-sign-in"),
	remote: radiusPlugin.id("later-remote"),
};

/** Whether `step` is put off on this device, and putting it off or opening it again. */
export function useLater(step: SetupStep): readonly [boolean, (later: boolean) => void] {
	// The browser's storage is a trust boundary: only the value this hook writes counts.
	const [later, setLater] = useState(() => storage()?.getItem(KEYS[step]) === "1");
	const keep = (next: boolean) => {
		setLater(next);
		if (next) storage()?.setItem(KEYS[step], "1");
		else storage()?.removeItem(KEYS[step]);
	};
	return [later, keep];
}

/** The page's storage, or `undefined` where the browser refuses it (a sandboxed frame). */
function storage(): Storage | undefined {
	try {
		return localStorage;
	} catch {
		return undefined;
	}
}
