// `pi-roam login`'s sign-in to Radius (`src/login-command.ts`) over a test server's commands, as the terminal does it:
// for the Radius plugin's tests, which reach no file of the base.

import { setTimeout as delay } from "node:timers/promises";
import type { JsonValue } from "@earendil-works/pi-roam/v1";
import { type LoginPi, radiusSignIn } from "../src/login-command.ts";

/**
 * Signs in with remote access through the commands `run` runs, with `during` run at the first wait for the approval;
 * rejects with what the terminal would
 * say. `say` takes each line printed.
 */
export function signInOver(
	run: (name: string, args?: JsonValue) => Promise<unknown>,
	during: () => Promise<unknown>,
	say: (line: string) => void = () => {},
): Promise<unknown> {
	let first = true;
	const pi: LoginPi = {
		which: "",
		publicHost: undefined,
		run,
		choose: undefined,
		say,
		columns: undefined,
		// A real pause, though short: the plugin's own polls run on timers.
		sleep: async () => {
			await delay(20);
			if (!first) return;
			first = false;
			await during();
		},
	};
	return radiusSignIn(true, pi);
}
