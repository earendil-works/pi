// The Radius sign-in's server commands (`ServerCommands`, the owner's over the data directory's socket, for `p4` and
// the desktop apps): `radius-status` (the sign-in), `radius-login` (starts a device-code sign-in: the code and where to
// enter it; once the owner approves it at Radius, the Pi signs in with a new Radius account) and `radius-logout` (signs
// the Pi out of Radius; the account stays). Each answers the sign-in as it is then, in the commands' words: signed out
// (why the last sign-in failed), signing in (the code), signed in, or sign in again (why).

import type { Context, JsonValue, Problem, Reference } from "@earendil-works/p4/v1";
import type { RadiusAccountSignIn } from "./account-sign-in.ts";
import type { CommandSignInState } from "./command-sign-in.ts";
import type { AccountState } from "./contract.ts";

/** A command over the sign-in: its name and what it does before the sign-in is answered. */
export type RadiusCommand = {
	readonly name: string;
	act(signIn: Reference<typeof RadiusAccountSignIn>, context: Context): Promise<unknown>;
};

/** The commands. */
export const RADIUS_COMMANDS: readonly RadiusCommand[] = [
	{ name: "radius-status", act: async () => null },
	{ name: "radius-login", act: (signIn, context) => signIn.startCommandSignIn({}, context) },
	{ name: "radius-logout", act: (signIn, context) => signIn.signOut({}, context) },
];

/** The sign-in as a command answers it (see the file's head): signed in or to sign in again without its account's id. */
type Answer =
	| { readonly status: "signedOut"; readonly problem: Problem | null }
	| { readonly status: "signingIn"; readonly code: string; readonly uri: string; readonly expiresAt: number }
	| Omit<Exclude<AccountState, { readonly status: "signedOut" }>, "provider">;

/** Runs `command` over `signIn`: the sign-in as it is then. */
export async function runCommand(
	command: RadiusCommand,
	signIn: Reference<typeof RadiusAccountSignIn>,
	context: Context,
): Promise<JsonValue> {
	await command.act(signIn, context);
	return answerOf(signIn.account.value, signIn.commandSignIn.value);
}

/** `account` and the commands' sign-in `command` in the commands' words. */
function answerOf(account: AccountState, command: CommandSignInState): Answer {
	if (command.kind === "code") {
		return { status: "signingIn", code: command.code, uri: command.uri, expiresAt: command.expiresAt };
	}
	if (account.status === "signedOut") return { status: "signedOut", problem: command.problem };
	const { provider: _, ...answer } = account;
	return answer;
}
