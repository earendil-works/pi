// The Radius plugin's server commands (`ServerCommands`), for `pi-roam` and the desktop apps. They are the owner's,
// over the data directory's socket. The sign-in's: `radius-status`, `radius-login` (by device code; with `{
// "attempt", "remote" }` under an id its command follows it by, also turning remote access on once approved; with `{ "way":
// "browser" }` by the system browser, which Radius returns to the Pi's own callback), `radius-logout` and `radius-remote`
// (turns remote access on or off, for one sign-in alone when the arguments name it). The owner's
// Pis, and the Pis others share with the owner, through this Pi's sign-in, so a desktop app lists and opens them
// without a sign-in of its own and the bearer never leaves the Pi: `radius-pis` and `radius-open` (in the Pi's
// organization: the sign-in's own unless the arguments name another, a shared Pi's).
//
// `radius-status` also names what a desktop app needs beside the sign-in: the Radius server id this Pi registered as
// and the name an owner gave it at Radius (an app shows one Pi, by that name, where it reaches it through the socket
// and Radius lists it too) and the address of the Radius thing's Settings face (where an app sends the owner to sign
// in), and what `pi-roam login` prints: whether remote access is on and how it stands (its status names the Pi's page
// in Radius once online), the sign-in the Pi has, also while a new one waits, and how the command's own one ended.

import {
	bool,
	type Context,
	checkValue,
	contribute,
	type FacetHost,
	invalid,
	type JsonValue,
	lit,
	obj,
	opt,
	type PiRoamPrincipal,
	type Problem,
	type Reference,
	type Static,
	str,
	union,
	until,
} from "@earendil-works/pi-roam/v1";
import { OneThing, ServerCommands, Things } from "@earendil-works/pi-roam/v1/server";
import { RadiusAccountSignIn } from "./account-sign-in.ts";
import type { CommandAttempt, CommandSignInState, CommandStart } from "./command-sign-in.ts";
import { RadiusAccess } from "./contract.server.ts";
import { type AccountState, RadiusAccount, RadiusServerId, type RemoteStatus } from "./contract.ts";
import { messages } from "./messages.ts";
import { radiusPlugin } from "./plugin.ts";
import { listPis, openPi, signedInAs } from "./radius-api.ts";
import { RadiusRemote } from "./remote.ts";

/** What the sign-in's commands act on. */
type SignInParts = {
	readonly signIn: Reference<typeof RadiusAccountSignIn>;
	readonly remote: Reference<typeof RadiusRemote>;
};

/** A command over the sign-in: its name and what it does with its arguments before the sign-in is answered. */
type SignInCommand = {
	readonly name: string;
	act(parts: SignInParts, context: Context, args: JsonValue | undefined): Promise<unknown>;
};

/** The sign-in's commands. */
const SIGN_IN_COMMANDS: readonly SignInCommand[] = [
	{ name: "radius-status", act: async () => null },
	{ name: "radius-login", act: ({ signIn }, context, args) => login(signIn, args, context) },
	{ name: "radius-logout", act: ({ signIn }, context) => signIn.signOut({}, context) },
	{ name: "radius-remote", act: (parts, context, args) => setRemote(parts, switchOf(args), context) },
];

/** The sign-in as a command answers it (see the file's head): a sign-in under way says its way and what it shows. */
type SignInAnswer =
	| { readonly status: "signedOut"; readonly problem: Problem | null }
	| {
			readonly status: "signingIn";
			readonly way: "code";
			readonly code: string;
			readonly uri: string;
			/** `uri` with the code filled in; `null` when Radius named none. */
			readonly link: string | null;
			readonly expiresAt: number;
	  }
	| { readonly status: "signingIn"; readonly way: "browser"; readonly url: string }
	| Exclude<AccountState, { readonly status: "signedOut" }>;

/**
 * What a sign-in command answers: the sign-in, the Radius server id this Pi last registered as (`null`: none yet), the
 * name an owner gave the Pi at Radius (`null`: none, Radius has the device's name, which an app doesn't show), the
 * address of the Radius thing's Settings face on this Pi's page, the sign-in the Pi has and works with (its id, whose it
 * is; a sign-in under way hides it in `status`), the last sign-in started with an id (`CommandAttempt`) and remote access:
 * its switch, how it stands and why it is offline, in English for a terminal (`null`: it isn't).
 */
type StatusAnswer = SignInAnswer & {
	readonly server: string | null;
	readonly name: string | null;
	readonly settings: string;
	readonly signedIn: { readonly signIn: string; readonly user: string | null; readonly organization: string } | null;
	readonly attempt: CommandAttempt;
	readonly remote: { readonly on: boolean; readonly status: RemoteStatus; readonly reason: string | null };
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
export function serveCommands(host: FacetHost<PiRoamPrincipal>): void {
	for (const command of SIGN_IN_COMMANDS) {
		contribute(host, radiusPlugin.id(command.name), (self) => {
			const signIn = self.get(RadiusAccountSignIn, {});
			const remote = self.get(RadiusRemote, {});
			const things = self.get(Things, {});
			const account = self.get(OneThing, { kind: RadiusAccount.name });
			self.contribute(ServerCommands, {
				name: command.name,
				run: async (context, args): Promise<StatusAnswer> => {
					await command.act({ signIn, remote }, context, args);
					const thing = await until(account.thing, (id) => id !== "", context);
					// The thing's arrival address (`docs/page.md`, "The address and links"): the page resolves it.
					const settings = `/at/w/${await things.pi({}, context)}/t/${thing}/settings`;
					// All read at once from here: one account's name never comes with another's address.
					const status = remote.status.value;
					return {
						...answerOf(signIn.account.value, signIn.commandSignIn.value),
						server: remote.server.value,
						name: remote.name.value.chosen,
						settings,
						signedIn: signedInOf(signIn),
						attempt: signIn.commandAttempt.value,
						remote: {
							on: remote.on.value,
							status,
							reason: reasonOf(status.status === "offline" ? status.problem : null),
						},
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
		const { code, uri, link, expiresAt } = command;
		return { status: "signingIn", way: "code", code, uri, link, expiresAt };
	}
	if (command.kind === "browser") return { status: "signingIn", way: "browser", url: command.url };
	if (account.status === "signedOut") return { status: "signedOut", problem: command.problem };
	return account;
}

/** The sign-in `signIn` has and works with; `null` signed out or to sign in again. */
function signedInOf(signIn: Reference<typeof RadiusAccountSignIn>): StatusAnswer["signedIn"] {
	const account = signIn.account.value;
	const access = signIn.access.value;
	if (account.status !== "signedIn" || access === null) return null;
	return { signIn: access.signIn, user: account.user, organization: account.organization };
}

/** Turns remote access on or off, refused when the arguments name another sign-in than the Pi has now. */
async function setRemote(
	{ signIn, remote }: SignInParts,
	{ on, signIn: only }: Static<typeof SwitchArgs>,
	context: Context,
): Promise<void> {
	if (only === undefined) {
		await remote.setOn({ on }, context);
		return;
	}
	const access = signIn.access.value;
	if (access?.signIn !== only) throw invalid("args", "radius-remote: the Pi's Radius account changed meanwhile");
	const { principal, organization } = access;
	await remote.setOn({ on, account: { principal, organization } }, context);
}

/**
 * Starts the sign-in `args` ask for. One that renews another (`renews`) starts only while that one is the last and its
 * code ran out: a newer sign-in, another terminal's or the page's, is not ended by a command that polls.
 */
async function login(
	signIn: Reference<typeof RadiusAccountSignIn>,
	args: JsonValue | undefined,
	context: Context,
): Promise<void> {
	const { renews, ...start } = startOf(args);
	const last = signIn.commandAttempt.value;
	if (renews !== null && (last?.id !== renews || last.outcome !== "expired")) return;
	await signIn.startCommandSignIn(start, context);
}

/** What `problem` says in English, with its details; `null` for none. */
function reasonOf(problem: Problem | null): string | null {
	if (problem === null) return null;
	const text = messages.render(problem.message);
	return problem.details === "" ? text : `${text} (${problem.details})`;
}

/** An attempt's id, as its command makes it. */
const AttemptId = str({ min: 1, max: 64 });

/** The device code under an id, turning remote access on too or not, in place of the attempt whose code ran out. */
const ATTEMPT_ARGS = obj({ attempt: AttemptId, remote: bool(), renews: opt(AttemptId) });

/** `radius-login`'s arguments: the browser way, or the device code's (`ATTEMPT_ARGS`); none ask for the device code alone. */
const LoginArgs = union([obj({ way: lit("browser") }), ATTEMPT_ARGS]);

/** The sign-in `radius-login`'s `args` ask for; refused otherwise (a trust boundary: the socket's arguments). */
function startOf(args: JsonValue | undefined): CommandStart & { readonly renews: string | null } {
	if (args === undefined) return { way: "code", remote: false, attempt: null, renews: null };
	const wrong = checkValue(LoginArgs, args);
	if (wrong !== undefined) throw invalid("args", `radius-login: ${wrong}`);
	// Checked against `LoginArgs` just now: the browser's fields, or the device code's.
	const { way = "code", attempt = null, remote = false, renews = null } = args as Partial<ReturnType<typeof startOf>>;
	return { way, attempt, remote, renews };
}

/** `radius-remote`'s arguments. */
const SwitchArgs = obj({ on: bool(), signIn: opt(str({ min: 1 })) });

/** `radius-remote`'s `args` as `SwitchArgs` says, refused otherwise (a trust boundary: the socket's arguments). */
function switchOf(args: JsonValue | undefined): Static<typeof SwitchArgs> {
	const wrong = checkValue(SwitchArgs, args);
	if (wrong !== undefined) throw invalid("args", `radius-remote: ${wrong}`);
	// Checked against `SwitchArgs` just now.
	return args as Static<typeof SwitchArgs>;
}

/** `radius-open`'s `args` as `OpenArgs` says, refused otherwise (a trust boundary: the socket's arguments). */
function checked(args: JsonValue | undefined): Static<typeof OpenArgs> {
	const wrong = checkValue(OpenArgs, args);
	if (wrong !== undefined) throw invalid("args", `radius-open: ${wrong}`);
	// Checked against `OpenArgs` just now.
	return args as Static<typeof OpenArgs>;
}
