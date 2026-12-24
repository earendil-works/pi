// `pi-roam login [--radius | --link]`: how a person gets into a Pi from its machine's terminal, run as often as they
// like. Two ways, asked for on a terminal: signing the Pi in to Radius with remote access on, which opens it from any
// browser, or a fresh owner link, which works on this machine alone. A Pi signed in already asks whether to keep that
// account, which says the Pi's address, or to sign in again; without a terminal it keeps it. Either way through Radius
// shows a QR code on a terminal: the Pi's address, or the sign-in to approve. `pi-roam restore` signs in to Radius
// through the same steps, without remote access. `pi-roam logout` signs the Pi out of Radius; browsers signed in to the
// Pi itself stay so.
//
// It only talks to the running server, by the plugins' commands (`radius-*`, `owner-link`), so it works wherever the
// data directory's socket is reached: another terminal, over SSH, `docker exec`. The server finishes an approved
// sign-in and turns remote access on by itself: a command stopped after the approval loses nothing.
//
// A sign-in is followed by the id the command gave it, never read off the account: the account from before stays signed
// in while a new sign-in waits, and also when that one fails or another takes its place.

import { randomUUID } from "node:crypto";
import type { JsonValue } from "@earendil-works/pi-roam/v1";
import { terminalQr } from "./terminal-qr.ts";

/** How to get into the Pi: through Radius, or by a link on this machine. */
export type LoginWay = "radius" | "link";

/** What the command does: a link, or Radius with the account the Pi is signed in to or by a new sign-in. */
type Step = "link" | "keep" | "signIn";

/** How the command reaches the running Pi and the person. */
export type LoginPi = {
	/** The flags naming this Pi, as typed after a command this one prints (` --pi dev`; empty for the default Pi). */
	readonly which: string;
	/** The host name a proxy forwards to this Pi (`--public-host`), when the command was given one. */
	readonly publicHost: string | undefined;
	/** Runs the server's command `name`: its answer, `undefined` when no plugin offers it; throws when it failed. */
	run(name: string, args?: JsonValue): Promise<unknown>;
	/** Asks the person `question`: the index of the option they pick; `undefined` when nobody answers on a terminal. */
	readonly choose: ((question: string, options: readonly string[]) => Promise<number>) | undefined;
	/** Prints a line. */
	say(line: string): void;
	/** The width of the terminal the lines go to; `undefined` when they go elsewhere (a log): no QR code then. */
	readonly columns: number | undefined;
	/** Waits `ms`. */
	sleep(ms: number): Promise<void>;
};

/** How often the command asks how a sign-in or remote access stands. */
const POLL_MS = 1000;

/** How long remote access may take to come online before the command says why it isn't. */
const ONLINE_MS = 20_000;

/** Gets the person into the Pi `way`, asked for when `undefined` (see the file's head). */
export async function loginCommand(way: LoginWay | undefined, pi: LoginPi): Promise<void> {
	// First, and without asking about Radius: the link is the way in when Radius isn't.
	if (way === "link") return sayLink(pi);
	const account = await statusOf(pi);
	const step = await stepFor(way, account, pi);
	if (step === "link") return sayLink(pi);
	if (step === "signIn") return sayOpen(await online(await radiusSignIn(true, pi), pi), undefined, pi);
	// The code to scan here is the Pi's address; after a sign-in it was the sign-in's, and one code is enough.
	sayOpen(await online(await kept(signedInOf(account), pi), pi), pi.columns, pi);
}

/** Signs the Pi out of Radius, ending a sign-in under way too, and says which of the two there was. */
export async function logoutCommand(pi: LoginPi): Promise<void> {
	const before = await radiusOf(pi);
	// Always sent: a sign-in still asking Radius for its first code shows no sign of itself yet.
	asAccount(await pi.run("radius-logout"), pi);
	if (before.signedIn !== null || before.status === "signInAgain") {
		pi.say("Signed out of Radius. Its models, tools, machines and remote access stop until you sign in again.");
		pi.say(`\`${again(pi)}\` signs in again, or makes a link for this machine.`);
	} else if (before.status === "signingIn" || before.attempt?.outcome === "waiting") {
		pi.say("Ended the Radius sign-in that was waiting.");
	} else pi.say("Not signed in to Radius.");
}

/** What to do for `way`, asking the person on a terminal what it leaves open. */
async function stepFor(way: "radius" | undefined, account: Account | undefined, pi: LoginPi): Promise<Step> {
	if (account === undefined) {
		if (way === "radius") throw noRadius();
		if (pi.choose === undefined) throw new Error("pi-roam: not interactive: add --link (opens on this machine)");
		return "link";
	}
	const link: Choice = ["link", "A link for this machine: works once, for 10 minutes"];
	if (account.signedIn !== null) {
		if (pi.choose === undefined) return "keep";
		return ask(`Signed in to Radius as ${nameOf(account.signedIn)}. How do you want to open this Pi?`, pi.choose, [
			["keep", "Keep this account: open it from any browser"],
			["signIn", "Sign in to Radius again, with this account or another"],
			...(way === undefined ? [link] : []),
		]);
	}
	if (way === "radius") return "signIn";
	if (pi.choose === undefined)
		throw new Error("pi-roam: not interactive: add --radius (open it from any browser) or --link (on this machine)");
	return ask("How do you want to open this Pi?", pi.choose, [
		["signIn", "Sign in with Radius: open it from any browser"],
		link,
	]);
}

/** A step to offer, with its words. */
type Choice = readonly [Step, string];

/** The step the person picks among `choices`, asked as `question`. */
async function ask(
	question: string,
	choose: NonNullable<LoginPi["choose"]>,
	choices: readonly Choice[],
): Promise<Step> {
	const picked = await choose(
		question,
		choices.map(([, words]) => words),
	);
	return choices[picked]![0];
}

/** Prints a fresh owner link. */
async function sayLink(pi: LoginPi): Promise<void> {
	const link = await pi.run("owner-link");
	if (typeof link !== "string") throw new Error("pi-roam: this Pi makes no sign-in links: its sign-in plugin is off");
	pi.say(`Open ${link}`);
	if (pi.publicHost !== undefined) pi.say(throughProxy(link, pi.publicHost));
	pi.say(`It works once, for 10 minutes. \`${again(pi)}\` makes a new one.`);
}

/** The line with owner link `link` at the host name a proxy forwards: its one-time token signs in at either, once. */
export function throughProxy(link: string, publicHost: string): string {
	const { pathname, hash } = new URL(link);
	return `or through the proxy: https://${publicHost}${pathname}${hash}`;
}

/** A sign-in the Pi has: the account as it stood then, and which sign-in it is. */
type SignedIn = { readonly account: Account; readonly signedIn: NonNullable<Account["signedIn"]> };

/** `account` with the sign-in it must have. */
function signedInOf(account: Account | undefined): SignedIn {
	if (account === undefined || account.signedIn === null) throw changed();
	return { account, signedIn: account.signedIn };
}

/** The sign-in `chosen` as it stands after the person's answer, remote access turned on for it and no other. */
async function kept({ signedIn }: SignedIn, pi: LoginPi): Promise<SignedIn> {
	const account = await radiusOf(pi);
	if (account.signedIn?.signIn !== signedIn.signIn) throw changed();
	if (account.remote.on) return { account, signedIn };
	try {
		return { account: asAccount(await pi.run("radius-remote", { on: true, signIn: signedIn.signIn }), pi), signedIn };
	} catch (error) {
		throw remoteOff(signedIn, error instanceof Error ? error.message : String(error), pi);
	}
}

/** The account once the Pi is online at Radius under the sign-in given; throws why when it isn't in time. */
async function online({ account: first, signedIn }: SignedIn, pi: LoginPi): Promise<Account> {
	let account = first;
	for (let waited = 0; ; waited += POLL_MS) {
		if (account.signedIn?.signIn !== signedIn.signIn) throw changed();
		if (!account.remote.on) throw remoteOff(signedIn, account.attempt?.reason ?? null, pi);
		if (account.remote.status.status === "online") return account;
		if (waited >= ONLINE_MS) break;
		await pi.sleep(POLL_MS);
		account = await radiusOf(pi);
	}
	const why = account.remote.reason === null ? "" : `: ${account.remote.reason}`;
	throw new Error(
		`pi-roam: signed in to Radius as ${nameOf(signedIn)}, but this Pi isn't online there yet${why}\nIt keeps trying. \`${again(pi)}\` says how it stands; \`${again(pi)} --link\` opens it on this machine.`,
	);
}

/** Says whom the Pi is signed in as and its address at Radius, as a QR code too where `columns` hold it. */
function sayOpen({ signedIn, remote }: Account, columns: number | undefined, pi: LoginPi): void {
	if (signedIn !== null) pi.say(`Signed in to Radius as ${nameOf(signedIn)}. Remote access is on.`);
	const { status } = remote;
	// A gateway other than Radius's own may name no page.
	if (status.status !== "online" || status.url === null) return;
	const scanned = sayQr(status.url, columns, pi);
	pi.say(
		scanned
			? "Scan this with your phone, or open it in any browser, with the same Radius account:"
			: "Open this Pi from any browser, with the same Radius account:",
	);
	pi.say(`  ${status.url}`);
}

/** Prints `text` as a QR code between blank lines where `columns` hold it; whether it did. */
function sayQr(text: string, columns: number | undefined, pi: LoginPi): boolean {
	const lines = columns === undefined ? undefined : terminalQr(text, columns);
	if (lines === undefined) return false;
	for (const line of ["", ...lines, ""]) pi.say(line);
	return true;
}

/**
 * Signs the Pi in to Radius by device code, with `remote` turning remote access on too: shows each code and where to
 * approve it, a new one when one ran out, until it is approved; the sign-in made then. Throws why when it failed or
 * another sign-in or a sign-out took its place.
 */
export async function radiusSignIn(remote: boolean, pi: LoginPi): Promise<SignedIn> {
	pi.say(
		remote
			? "Approve this Pi at Radius. That also turns on remote access: you, and people you share with, can open it from any browser."
			: "Approve this Pi at Radius.",
	);
	for (let last: string | undefined; ; ) {
		const id = randomUUID();
		// A renewal names the one that ran out: the server starts none over a newer sign-in.
		const args = { attempt: id, remote, ...(last === undefined ? {} : { renews: last }) };
		let account = asAccount(await pi.run("radius-login", args), pi);
		if (account.attempt?.id === id && isCode(account)) sayCode(account, pi);
		while (account.attempt?.id === id && account.attempt.outcome === "waiting") {
			await pi.sleep(POLL_MS);
			account = await radiusOf(pi);
		}
		const { attempt } = account;
		if (attempt?.id !== id)
			throw new Error(
				`pi-roam: this sign-in ended before it was approved: another one or a sign-out took its place, or the Pi restarted. Try again.`,
			);
		if (attempt.outcome === "done") return signedInOf(account);
		if (attempt.outcome === "failed")
			throw new Error(
				`pi-roam: the Radius sign-in did not finish: ${attempt.reason ?? "it was denied, or Radius couldn't be reached."} Try again.`,
			);
		pi.say("That code ran out. Here is a new one:");
		last = id;
	}
}

/**
 * Prints device code `code`: its address as a QR code where the terminal holds it (the address with the code filled
 * in where Radius names one, else the plain one, which still saves typing it), the address, and the code to enter or
 * compare.
 */
function sayCode({ code, uri, link }: Code, pi: LoginPi): void {
	const scanned = sayQr(link ?? uri, pi.columns, pi);
	if (!scanned) pi.say("");
	pi.say(scanned ? "To approve, scan this with your phone or open:" : "To approve, open:");
	pi.say(`  ${link ?? uri}`);
	pi.say(`Code: ${code}`);
	pi.say("");
	pi.say("Waiting for you to approve it…");
}

/** The Pi's Radius sign-in; fails while its Radius plugin is off. */
export async function radiusOf(pi: LoginPi): Promise<Account> {
	const account = await statusOf(pi);
	if (account === undefined) throw noRadius();
	return account;
}

/** The Pi's Radius sign-in; `undefined` when no plugin offers it. */
async function statusOf(pi: LoginPi): Promise<Account | undefined> {
	const answer = await pi.run("radius-status");
	return answer === undefined ? undefined : asAccount(answer, pi);
}

/**
 * The Radius plugin's sign-in as its commands answer it (`plugins/radius/commands.ts`), as far as the command reads it.
 */
type Account = {
	/** The sign-in under way before the account: a waiting one hides that the Pi is signed in (`signedIn` says). */
	readonly status: string;
	/** The sign-in the Pi has and works with: its id, new with each sign-in, and whose it is. */
	readonly signedIn: {
		readonly signIn: string;
		readonly user: string | null;
		readonly organization: string;
	} | null;
	/** The last sign-in a command gave an id, until another one or a sign-out takes its place. */
	readonly attempt: {
		readonly id: string;
		readonly outcome: "waiting" | "done" | "expired" | "failed";
		/** Why it failed, or why remote access stayed off once done; `null`: nothing to say. */
		readonly reason: string | null;
	} | null;
	readonly remote: {
		readonly on: boolean;
		readonly status:
			| { readonly status: "online"; readonly url: string | null }
			| { readonly status: "off" | "connecting" | "offline" };
		/** Why it is offline, for a person. */
		readonly reason: string | null;
	};
};

/** A sign-in under way by device code. */
type Code = Account & { readonly code: string; readonly uri: string; readonly link: string | null };

/** Whether the sign-in under way shows a device code (a desktop app's goes by the browser). */
function isCode(account: Account): account is Code {
	return (account as { readonly way?: string }).way === "code";
}

/**
 * `answer` as the Radius plugin's of this version. The command may be newer than the server it asks (upgraded, not
 * restarted yet): an answer without attempts is refused with what to do. None means the plugin went meanwhile.
 */
function asAccount(answer: unknown, pi: LoginPi): Account {
	if (answer === undefined) throw noRadius();
	if ((answer as Partial<Account>).attempt === undefined)
		throw new Error(
			`pi-roam: the running Pi is older than this command: \`pi-roam restart${pi.which}\`, then try again`,
		);
	return answer as Account;
}

/** Whom the Pi is signed in as: the person with their organization, or it alone where Radius names nobody. */
function nameOf({ user, organization }: SignedIn["signedIn"]): string {
	return user === null ? organization : `${user} (${organization})`;
}

/** The command that comes back here, for this Pi. */
function again(pi: LoginPi): string {
	return `pi-roam login${pi.which}`;
}

/** The failure of a Pi whose Radius plugin is off. */
function noRadius(): Error {
	return new Error("pi-roam: this Pi has no Radius sign-in: its Radius plugin is off");
}

/** The failure of an account that is no longer the one the person chose. */
function changed(): Error {
	return new Error("pi-roam: the Pi's Radius account changed meanwhile: try again");
}

/** The failure of a sign-in that stands with remote access off, for `why` when it is known (a lock, say). */
function remoteOff(signedIn: SignedIn["signedIn"], why: string | null, pi: LoginPi): Error {
	const because = why === null ? "" : `: ${why.replace(/^pi-roam: /, "")}`;
	return new Error(
		`pi-roam: signed in to Radius as ${nameOf(signedIn)}, but remote access is off${because}\n\`${again(pi)} --link\` opens the Pi on this machine.`,
	);
}
