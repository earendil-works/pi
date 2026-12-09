// The Radius sign-in's server commands (`ServerCommands`, the owner's over the data directory's socket, for `p4` and
// the desktop apps): `radius-status` (the sign-in as its page shows it), `radius-login` (starts a device-code sign-in:
// the code and where to enter it; the sign-in finishes once the owner approves it at Radius) and `radius-logout`.
// Each answers the sign-in as it is then.

import type { Context, JsonValue, Reference } from "@earendil-works/p4/v1";
import type { RadiusSignIn } from "./sign-in.ts";

/** A command over the sign-in: its name and what it does before the sign-in is answered. */
export type RadiusCommand = {
	readonly name: string;
	act(signIn: Reference<typeof RadiusSignIn>, context: Context): Promise<unknown>;
};

/** The commands. */
export const RADIUS_COMMANDS: readonly RadiusCommand[] = [
	{ name: "radius-status", act: async () => null },
	{ name: "radius-login", act: (signIn, context) => signIn.start({}, context) },
	{ name: "radius-logout", act: (signIn, context) => signIn.signOut({}, context) },
];

/** Runs `command` over `signIn`: the sign-in as it is then. */
export async function runCommand(
	command: RadiusCommand,
	signIn: Reference<typeof RadiusSignIn>,
	context: Context,
): Promise<JsonValue> {
	await command.act(signIn, context);
	// An account state is plain JSON (its schema's).
	return signIn.account.value as JsonValue;
}
