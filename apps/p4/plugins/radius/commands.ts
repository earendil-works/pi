// The Radius plugin's server commands (`ServerCommands`), for `pi-roam` and the desktop apps. They are the owner's,
// over the data directory's socket. The sign-in's: `radius-status`, `radius-login` (by device code; with `{ "way":
// "browser" }` by the system browser, which Radius returns to the Pi's own callback) and `radius-logout`. The owner's
// Pis, and the Pis others share with the owner, through this Pi's sign-in, so a desktop app lists and opens them
// without a sign-in of its own and the bearer never leaves the Pi: `radius-pis` and `radius-open` (in the Pi's
// organization: the sign-in's own unless the arguments name another, a shared Pi's).
//
// `radius-status` also names what a desktop app needs beside the sign-in: the Radius server id this Pi registered as
// and the name an owner gave it at Radius (an app shows one Pi, by that name, where it reaches it through the socket
// and Radius lists it too) and the address of the Radius thing's Settings face (where an app sends the owner to sign
// in).

import {
	type Context,
	checkValue,
	contribute,
	type FacetHost,
	invalid,
	type JsonValue,
	lit,
	obj,
	opt,
	type P4Principal,
	type Problem,
	type Reference,
	type Static,
	str,
	until,
} from "@earendil-works/p4/v1";
import { OneThing, ServerCommands, Things } from "@earendil-works/p4/v1/server";
import { RadiusAccountSignIn } from "./account-sign-in.ts";
import type { CommandSignInState, CommandWay } from "./command-sign-in.ts";
import { RadiusAccess, type RadiusAccessValue } from "./contract.server.ts";
import { type AccountState, RadiusAccount, RadiusServerId } from "./contract.ts";
import { radiusPlugin } from "./plugin.ts";
import { listPis, openPi } from "./radius-api.ts";
import { RadiusRemote } from "./remote.ts";

/** A command over the sign-in: its name and what it does with its arguments before the sign-in is answered. */
type SignInCommand = {
	readonly name: string;
	act(signIn: Reference<typeof RadiusAccountSignIn>, context: Context, args: JsonValue | undefined): Promise<unknown>;
};

/** The sign-in's commands. */
const SIGN_IN_COMMANDS: readonly SignInCommand[] = [
	{ name: "radius-status", act: async () => null },
	{ name: "radius-login", act: (signIn, context, args) => signIn.startCommandSignIn({ way: wayOf(args) }, context) },
	{ name: "radius-logout", act: (signIn, context) => signIn.signOut({}, context) },
];

/** The sign-in as a command answers it (see the file's head): a sign-in under way says its way and what it shows. */
type SignInAnswer =
	| { readonly status: "signedOut"; readonly problem: Problem | null }
	| {
			readonly status: "signingIn";
			readonly way: "code";
			readonly code: string;
			readonly uri: string;
			readonly expiresAt: number;
	  }
	| { readonly status: "signingIn"; readonly way: "browser"; readonly url: string }
	| Exclude<AccountState, { readonly status: "signedOut" }>;

/**
 * What a sign-in command answers: the sign-in, the Radius server id this Pi last registered as (`null`: none yet), the
 * name an owner gave the Pi at Radius (`null`: none, Radius has the device's name, which an app doesn't show), and the
 * address of the Radius thing's Settings face on this Pi's page.
 */
type StatusAnswer = SignInAnswer & {
	readonly server: string | null;
	readonly name: string | null;
	readonly settings: string;
};

/** What `radius-pis` and `radius-open` answer when the Pi isn't signed in to Radius (or must sign in again). */
const SIGNED_OUT = { kind: "signedOut" } as const;

/**
 * `radius-open`'s arguments: the Pi's server id, the address of its page to open (`/`, no second `/` after it), and
 * its organization's id (a shared Pi's, as `radius-pis` names it; left out: the sign-in's own, as older callers ask).
 */
const OpenArgs = obj({
	server: RadiusServerId,
	path: str({ min: 1, max: 4096, pattern: "^/(?!/)" }),
	organization: opt(str({ min: 1, max: 256 })),
});

/** Contributes the commands on `host`: one object per command, as a registry takes one contribution per object. */
export function serveCommands(host: FacetHost<P4Principal>): void {
	for (const command of SIGN_IN_COMMANDS) {
		contribute(host, radiusPlugin.id(command.name), (self) => {
			const signIn = self.get(RadiusAccountSignIn, {});
			const remote = self.get(RadiusRemote, {});
			const things = self.get(Things, {});
			const account = self.get(OneThing, { kind: RadiusAccount.name });
			self.contribute(ServerCommands, {
				name: command.name,
				run: async (context, args): Promise<StatusAnswer> => {
					await command.act(signIn, context, args);
					const thing = await until(account.thing, (id) => id !== "", context);
					return {
						...answerOf(signIn.account.value, signIn.commandSignIn.value),
						server: remote.server.value,
						name: remote.name.value.chosen,
						// The thing's arrival address (`docs/page.md`, "The address and links"): the page resolves it.
						settings: `/at/w/${await things.pi({}, context)}/t/${thing}/settings`,
					};
				},
			});
		});
	}
	contribute(host, radiusPlugin.id("radius-pis"), (self) => {
		const signIn = self.get(RadiusAccountSignIn, {});
		const access = self.registry(RadiusAccess);
		self.contribute(ServerCommands, {
			name: "radius-pis",
			run: async (context) => {
				const signedIn = signedInAs(signIn.account.value, access.value);
				if (signedIn === undefined) return SIGNED_OUT;
				const listing = await listPis(signedIn.access, context);
				if (listing.kind === "notEnabled") return listing;
				const { gateway, organization } = signedIn.access;
				return { kind: "pis", gateway, organization: { id: organization, name: signedIn.name }, pis: listing.pis };
			},
		});
	});
	contribute(host, radiusPlugin.id("radius-open"), (self) => {
		const signIn = self.get(RadiusAccountSignIn, {});
		const access = self.registry(RadiusAccess);
		self.contribute(ServerCommands, {
			name: "radius-open",
			run: async (context, args) => {
				const { server, path, organization } = checked(args);
				const signedIn = signedInAs(signIn.account.value, access.value);
				if (signedIn === undefined) return SIGNED_OUT;
				return openPi(signedIn.access, organization ?? signedIn.access.organization, server, path, context);
			},
		});
	});
}

/** `account` and the commands' sign-in `command` in the commands' words. */
function answerOf(account: AccountState, command: CommandSignInState): SignInAnswer {
	if (command.kind === "code") {
		return { status: "signingIn", way: "code", code: command.code, uri: command.uri, expiresAt: command.expiresAt };
	}
	if (command.kind === "browser") return { status: "signingIn", way: "browser", url: command.url };
	if (account.status === "signedOut") return { status: "signedOut", problem: command.problem };
	return account;
}

/**
 * The sign-in's access and its organization's name while the Pi is signed in to Radius; none while it is signed out or
 * must sign in again (it then has no access).
 */
function signedInAs(
	account: AccountState,
	access: RadiusAccessValue | undefined,
): { readonly access: RadiusAccessValue; readonly name: string } | undefined {
	return account.status === "signedIn" && access !== undefined ? { access, name: account.organization } : undefined;
}

/** `radius-login`'s arguments for the browser way; none ask for the device code. */
const BrowserArgs = obj({ way: lit("browser") });

/**
 * The way `radius-login`'s `args` ask for: none the device code, `{ "way": "browser" }` the browser; refused otherwise (a
 * trust boundary: the socket's arguments).
 */
function wayOf(args: JsonValue | undefined): CommandWay {
	if (args === undefined) return "code";
	const wrong = checkValue(BrowserArgs, args);
	if (wrong !== undefined) throw invalid("args", `radius-login: ${wrong}`);
	return "browser";
}

/** `radius-open`'s `args` as `OpenArgs` says, refused otherwise (a trust boundary: the socket's arguments). */
function checked(args: JsonValue | undefined): Static<typeof OpenArgs> {
	const wrong = checkValue(OpenArgs, args);
	if (wrong !== undefined) throw invalid("args", `radius-open: ${wrong}`);
	// Checked against `OpenArgs` just now.
	return args as Static<typeof OpenArgs>;
}
