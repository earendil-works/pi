// This Pi's remote access through Radius (`remote.ts`) on Pi Roam's real server, connected through the real plugin to a
// fake relay (`remote-world.ts`): the switch is off until an owner turns it on (an Admin who is no owner may not); on,
// the Pi connects as a v6 host with its name, the bridge, its join prefix and `replace=1`, and the Radius thing shows
// it online with the Pi's page in the shell; turned off or signed out, the link closes, and while a lock on the account
// is held closed, until it is in force; a lock from pi.json survives a reload of the plugin while the owner holds the
// account (in force again for the new registration, the owner's turn refused). One server id is kept across
// reconnects, a restart and a reload of the plugin, a new one made for another account; `radius-status` names it from
// the first link on, also once the switch is off; each connect has a fresh bearer. The Pi's addresses the relay names
// are its public addresses while remote access is on: invite links start at its join URL, also after a restart before
// the link is up, and a copied address at the Pi's page in the Radius shell; turned off, they are the Pi's own again. Who may reach the Pi is reported at every connect and
// change (the roster identities with a role, the owner's left out), no one once turned off (last, after a report under
// way); a failed report is logged and repaired by the next change. Nothing of the report is followed while remote
// access is off. The Pi's name at Radius is the device's until an owner names it (one line, within Radius's bound):
// a connect carries it, a rename while online is sent at once without a reconnect, one Radius refused is logged and
// goes with the next connect; `radius-status` names the one an owner gave, none while the device's stands. The commands'
// sign-in turns remote access on when asked to, once approved and not before, shown as under way until it is on; a lock
// that keeps it off leaves the sign-in standing. `pi-roam login`'s own steps run over the plugin: a sign-in that another
// one or a sign-out replaced, or that was denied, never reads as the account from before.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	INVITE_PATH,
	isChordError,
	type JsonValue,
	type PersonId,
	PublicBase,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { RolePersons, ServerCommands, Things } from "@earendil-works/pi-roam/v1/server";
import { SignInFlow } from "@earendil-works/pi-roam/v1/server/sign-in";
import { ids, owner, person, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { signInOver } from "../../../test/login-over.ts";
import { ORGANIZATION, signInRadius, USER_CODE } from "../../../test/radius-stand-in.ts";
import { onlyBuiltIns } from "../../../test/support.ts";
import { kindE2E } from "../../../test/things/kind-e2e.ts";
import { heldClosedOn, lockedAnewOn, lockedOn, lockRegistration } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { RadiusAccount } from "../contract.ts";
import { RadiusRemote } from "../remote.ts";
import { rosterProvider } from "../remote-identities.ts";
import { type FakeRelay, JOIN_URL, OWNER, SHELL, startRelay } from "./fake-relay.ts";
import { RADIUS_BUILT_INS } from "./radius-world.ts";
import { managing, type RemoteWorld, remoteWorld, serverOf } from "./remote-world.ts";

const leaveOut = onlyBuiltIns(...RADIUS_BUILT_INS);
let w: RemoteWorld;

/** A fresh Pi for each case: its switch, registration and sign-in are the case's own. */
function eachCase(): void {
	beforeEach(async () => {
		w = await remoteWorld({ leaveOut });
	});
	afterEach(() => w?.close());
}

describe("the registration's switch", () => {
	eachCase();

	it("is off until an owner turns it on; then the Pi connects as a v6 host with its name, the bridge, its join prefix and replace=1", async () => {
		assert.equal(await w.managing(async (account) => account.remote.value), false, "the switch reads off at first");
		assert.deepEqual(await w.statusUntil(() => true, "the status"), { status: "off" });
		assert.equal(w.relay.attempts.length, 0, "no connect while off");
		await w.online();
		const first = await w.relay.attempt(0);
		assert.equal(first.protocols, "pi-server.host.v6");
		assert.equal(first.url.searchParams.get("bridge"), "pi-host");
		assert.equal(first.url.searchParams.get("join_prefix"), INVITE_PATH);
		assert.equal(first.url.searchParams.get("replace"), "1");
		assert.equal(first.url.searchParams.get("name"), hostname());
		assert.ok(w.relay.oauth.valid.has(first.bearer), "the sign-in's bearer");
		const status = await w.statusUntil((now) => now.status === "online", "online");
		assert.deepEqual(status, { status: "online", url: `${SHELL}/pi/${ORGANIZATION}/${serverOf(first.url)}` });
		await w.relay.ping();
	});

	it("is an owner's to turn", async () => {
		const pi = await w.t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const admin = await person(w.t, { name: "Ada", in: [pi], role: "admin" }, context);
		await assert.rejects(
			w.managing((account, ctx) => account.setRemote({ on: true }, ctx), admin),
			(error: { code?: string; details?: { message?: { key?: string } } }) =>
				error.code === "forbidden" && error.details?.message?.key === "ownerOnlyRemote",
			"only an owner registers the Pi",
		);
		assert.equal(await w.managing(async (account) => account.remote.value), false);
	});

	it("closes the link when turned off, and when the Pi signs out", async () => {
		await w.online();
		const closed = w.relay.hostClosed();
		await w.setRemote(false);
		await closed;
		await w.statusUntil((now) => now.status === "off", "off");
		await w.online();
		const again = w.relay.hostClosed();
		await (await w.t.host.registry(ServerCommands, context)).value.get("radius-logout")?.run(context);
		await again;
		await w.statusUntil((now) => now.status === "off", "off once signed out");
	});
});

describe("the registration's switch under device policy", () => {
	let admin: string;
	beforeEach(async () => {
		admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-radius-admin-")));
		w = await remoteWorld({ leaveOut, admin: { folder: admin } });
	});
	afterEach(async () => {
		await w?.close();
		await rm(admin, { recursive: true, force: true });
	});

	it("stays off when a sign-in asks for it against a lock, the sign-in standing", async () => {
		await writeFile(
			join(admin, "pi.json"),
			JSON.stringify({ kinds: { [RadiusAccount.name]: { value: { remote: false }, lock: true } } }),
			{ mode: 0o600 },
		);
		await lockedOn(w.t.host, RadiusAccount.name, "in force");
		await run("radius-logout");
		await run("radius-login", { attempt: "a", remote: true });
		const done = await ended("a");
		assert.deepEqual([done.status, done.attempt?.outcome, done.remote.on], ["signedIn", "done", false]);
		assert.match(done.attempt?.reason ?? "", /locked/);
		await assert.rejects(run("radius-remote", { on: true }), "and says so to who asks");
	});

	it("closes the link while a lock on the account is held closed, and connects again once it is in force", async () => {
		await w.online();
		const lock = (value: object) =>
			writeFile(join(admin, "pi.json"), JSON.stringify({ kinds: { [RadiusAccount.name]: { value, lock: true } } }), {
				mode: 0o600,
			});
		const closed = w.relay.hostClosed();
		await lock({ remote: "yes" });
		await heldClosedOn(w.t.host, RadiusAccount.name, "held closed");
		// The account itself is closed to its owner meanwhile (held closed): the relay sees the link go.
		await closed;
		await lock({ remote: true });
		await lockedOn(w.t.host, RadiusAccount.name, "in force");
		await w.relay.connected();
		await w.statusUntil((now) => now.status === "online", "online once in force");
	});
});

/** What the cases read of a sign-in command's answer. */
type Answer = {
	readonly status: string;
	readonly link?: string;
	readonly signedIn: { readonly signIn: string } | null;
	readonly attempt: { readonly id: string; readonly outcome: string; readonly reason: string | null } | null;
	readonly remote: { readonly on: boolean; readonly status: { readonly status: string; readonly url?: string } };
};

/** Runs the owner's command `name` with `args` on the world's server: its answer. */
async function run(name: string, args?: JsonValue): Promise<Answer> {
	return (await (await w.t.host.registry(ServerCommands, context)).value.get(name)!.run(context, args)) as Answer;
}

/** The answer once the sign-in started as `attempt` waits no more. */
function ended(attempt: string): Promise<Answer> {
	return eventually(
		() => run("radius-status"),
		(now) => now.attempt?.id === attempt && now.attempt.outcome !== "waiting",
	);
}

describe("remote access through the commands", () => {
	eachCase();

	it("turns on with a sign-in that asked for it, once approved, and names the Pi's page in Radius", async () => {
		await run("radius-logout");
		w.relay.oauth.approveAtOnce = false;
		const started = await run("radius-login", { attempt: "a", remote: true });
		assert.equal(started.status, "signingIn");
		assert.equal(started.link, `${w.relay.gateway}/device?code=${USER_CODE}`);
		assert.deepEqual([started.attempt?.outcome, started.signedIn, started.remote.on], ["waiting", null, false]);
		w.relay.oauth.approve();
		const done = await ended("a");
		assert.deepEqual([done.attempt?.outcome, done.status, done.remote.on], ["done", "signedIn", true]);
		const online = await eventually(
			() => run("radius-status"),
			(now) => now.remote.status.status === "online",
		);
		assert.equal(online.remote.status.url?.startsWith(`${SHELL}/pi/`), true);
	});

	it("moves to the new account's address with a sign-in again, and keeps the account when that one fails", async () => {
		await w.online();
		const first = await run("radius-status");
		w.relay.oauth.failDevice = "no";
		const failed = await run("radius-login", { attempt: "a", remote: true });
		assert.deepEqual([failed.attempt?.outcome, failed.signedIn], ["failed", first.signedIn]);
		w.relay.oauth.failDevice = undefined;
		w.relay.oauth.organization = "org-2";
		await run("radius-login", { attempt: "b", remote: true });
		const again = await ended("b");
		assert.equal(again.attempt?.outcome, "done");
		assert.notEqual(again.signedIn?.signIn, first.signedIn?.signIn);
		assert.notEqual(again.remote.status.url, first.remote.status.url, "never the address from before");
	});

	it("stays off with a sign-in that didn't ask, until radius-remote turns it on; refuses other arguments", async () => {
		await run("radius-logout");
		await signInRadius(w.t.host, context);
		assert.equal((await run("radius-status")).remote.on, false);
		const wrong: readonly (JsonValue | undefined)[] = [undefined, {}, { on: "yes" }];
		for (const args of wrong) await assert.rejects(run("radius-remote", args));
		assert.equal((await run("radius-remote", { on: true })).remote.on, true);
		assert.equal((await run("radius-remote", { on: false })).remote.on, false);
	});

	it("turns on for the sign-in the arguments name alone", async () => {
		const { signedIn } = await run("radius-status");
		assert.notEqual(signedIn, null);
		await assert.rejects(run("radius-remote", { on: true, signIn: "another" }), { code: "invalid" });
		assert.equal((await run("radius-status")).remote.on, false);
		assert.equal((await run("radius-remote", { on: true, signIn: signedIn!.signIn })).remote.on, true);
	});
});

describe("pi-roam login over the plugin", () => {
	eachCase();

	/** A sign-in again as the command does it, `during` run while it waits for an approval that doesn't come. */
	const signInAgain = (during: () => Promise<unknown>, say?: (line: string) => void) => {
		w.relay.oauth.approveAtOnce = false;
		return signInOver(run, during, say);
	};

	it("never takes the account from before for a sign-in replaced, signed out of or lost in a restart", async () => {
		await w.online();
		for (const during of [
			() => run("radius-login", { attempt: "other", remote: false }),
			() => run("radius-login", { way: "browser" }),
			async () => {
				w.t = await w.t.restart(context);
			},
			() => run("radius-logout"),
		])
			await assert.rejects(signInAgain(during), /ended before it was approved/);
	});

	it("shows a new code once one ran out, and signs in with that one", async () => {
		const said: string[] = [];
		w.relay.oauth.deviceExpiresIn = 1;
		await signInAgain(
			async () => {
				w.relay.oauth.deviceExpiresIn = 600;
				w.relay.oauth.approveAtOnce = true;
			},
			(line) => said.push(line),
		);
		assert.equal(said.filter((line) => line.startsWith("Code: ")).length, 2);
	});

	it("renews no sign-in but the last one, once its code ran out", async () => {
		w.relay.oauth.approveAtOnce = false;
		await run("radius-login", { attempt: "newer", remote: false });
		for (const renews of ["older", "newer"]) {
			const { attempt } = await run("radius-login", { attempt: "late", remote: true, renews });
			assert.deepEqual([attempt?.id, attempt?.outcome], ["newer", "waiting"]);
		}
	});

	it("turns remote access on for the account it was asked for alone, checked as the switch is written", async () => {
		await assert.rejects(
			w.t.host.root(
				async (ctx) =>
					(await ctx.get(RadiusRemote, {})).setOn(
						{ on: true, account: { principal: "someone-else", organization: ORGANIZATION } },
						ctx,
					),
				context,
			),
			{ code: "invalid" },
		);
		assert.equal((await run("radius-status")).remote.on, false);
	});

	it("reads a denied sign-in as failed, the account from before standing", async () => {
		await w.online();
		const before = (await run("radius-status")).signedIn;
		await assert.rejects(
			signInAgain(async () => w.relay.oauth.deny()),
			/did not finish: it was denied/,
		);
		assert.deepEqual((await run("radius-status")).signedIn, before);
	});

	it("ends a sign-in still asking Radius for its code with a sign-out", async () => {
		await run("radius-logout");
		const held = Promise.withResolvers<void>();
		w.relay.oauth.holdDevice = held.promise;
		const starting = run("radius-login", { attempt: "a", remote: true });
		await eventually(
			() => run("radius-status"),
			(now) => now.attempt?.outcome === "waiting",
		);
		await run("radius-logout");
		held.resolve();
		const answer = await starting;
		assert.deepEqual([answer.status, answer.attempt], ["signedOut", null]);
	});
});

describe("the registration", () => {
	eachCase();

	// Both drop the real socket: the next connect waits out RETRY_MIN_MS (1 s).
	it("keeps one server id across reconnects and a restart, and makes a new one for another account (slow)", async () => {
		await w.online();
		const first = serverOf((await w.relay.attempt(0)).url);
		w.relay.drop();
		assert.equal(serverOf((await w.relay.attempt(1)).url), first, "a reconnect");
		await w.relay.connected();
		const before = w.relay.attempts.length;
		w.t = await w.t.restart(context);
		assert.equal(serverOf((await w.relay.attempt(before)).url), first, "after a restart");
		assert.equal(await w.managing(async (account) => account.remote.value), true, "the switch kept");
		await w.relay.connected();
		w.relay.oauth.organization = "org-2";
		const from = w.relay.attempts.length;
		await signInRadius(w.t.host, context);
		const other = await eventually(
			() => w.relay.attempts.slice(from).find((attempt) => serverOf(attempt.url) !== first),
			(attempt) => attempt !== undefined,
		);
		assert.match(serverOf(other!.url), /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
	});

	it("is named by radius-status from its first link on, also once the switch is off", async () => {
		const status = async () =>
			(await (await w.t.host.registry(ServerCommands, context)).value.get("radius-status")!.run(context)) as {
				server: string | null;
			};
		assert.equal((await status()).server, null, "none before the first link");
		await w.online();
		const server = serverOf((await w.relay.attempt(0)).url);
		assert.equal((await status()).server, server);
		await w.setRemote(false);
		assert.equal((await status()).server, server, "kept while off: Radius still lists the Pi");
	});

	it("connects with a fresh bearer each time (slow)", async () => {
		// A login whose access token is stale half a second after it came: each connect refreshes it.
		await (await w.t.host.registry(ServerCommands, context)).value.get("radius-logout")?.run(context);
		w.relay.oauth.expiresIn = 1;
		await signInRadius(w.t.host, context);
		await w.online();
		const first = (await w.relay.attempt(w.relay.attempts.length - 1)).bearer;
		const from = w.relay.attempts.length;
		w.relay.drop();
		const next = await w.relay.attempt(from);
		assert.notEqual(next.bearer, first);
		assert.ok(w.relay.oauth.valid.has(next.bearer));
	});
});

describe("the Pi's addresses at Radius", () => {
	eachCase();

	/** An invite link to Pi as its owner makes it. */
	const invite = async () =>
		w.t.host.root(
			async (ctx) => {
				const pi = await (await ctx.get(Things, {})).pi({}, ctx);
				const share = withTicks(await ctx.get(Workspace, { workspace: pi }), "share");
				if (share === undefined) throw new Error("test: the owner has no Share at Pi");
				return (await share.invite({ role: "viewer" }, ctx)).url;
			},
			context,
			{ principal: await owner(w.t, context) },
		);

	/** A link's token: `<invite>.<secret>`. */
	const TOKEN = /^[0-9a-f-]{36}\.[\w-]+$/;

	it("start every invite link once the relay named them, and leave them on the Pi's own address once turned off", async () => {
		const local = await invite();
		assert.ok(local.startsWith(`${INVITE_PATH}#`), "before remote access: the Pi's own address");
		await w.online();
		const linked = await invite();
		assert.ok(linked.startsWith(`${JOIN_URL}/`), `at the join URL: ${linked}`);
		assert.match(linked.slice(JOIN_URL.length + 1), TOKEN, "the token in the path");
		await w.setRemote(false);
		assert.ok((await invite()).startsWith(`${INVITE_PATH}#`), "turned off: the Pi's own address");
	});

	it("start a copied address at the Pi's page in the Radius shell, where Radius signs the reader in", async () => {
		await w.online();
		const base = await w.t.host.root(
			async (ctx) => until((await ctx.get(PublicBase, {})).base, (now) => now !== null, within("the base", ctx)),
			context,
			{ principal: await owner(w.t, context) },
		);
		assert.match(base ?? "", new RegExp(`^${SHELL}/pi/${ORGANIZATION}/[0-9a-f-]{36}$`), "the shell's page of the Pi");
	});

	it("are kept across a restart, before the link is up again", async () => {
		await w.online();
		w.relay.refusing = { status: 403 };
		w.t = await w.t.restart(context);
		assert.ok((await invite()).startsWith(`${JOIN_URL}/`), "the join URL kept");
	});
});

describe("the access report", () => {
	eachCase();

	/**
	 * Enrolls a person for each `[subject, name]` with that roster identity (the fake gateway's provider), in a scope of
	 * its own (the plugin's roster sync of the organization would take them out again); their ids by subject.
	 */
	async function enroll(members: readonly (readonly [string, string])[]): Promise<Map<string, PersonId>> {
		const flow = await w.t.host.get(SignInFlow, {}, context);
		const provider = rosterProvider(w.relay.gateway);
		const source = { plugin: ids.plugin("pi.radius"), provider, scope: "test-roster" };
		await flow.syncPeople({ source, members: members.map(([subject, name]) => ({ subject, name })) }, context);
		const store = await thingsStore(w.t.host, context);
		const persons = await store.persons(context);
		return new Map(members.map(([subject, name]) => [subject, persons.find((row) => row.name === name)!.person]));
	}

	/** Gives `person` role `role` at Pi (`undefined`: takes it). */
	async function roleAtPi(person: PersonId, role: "viewer" | "editor" | undefined): Promise<void> {
		const store = await thingsStore(w.t.host, context);
		const party = { kind: "person", person } as const;
		if (role === undefined) {
			await store.unsetRole({ workspace: store.pi, party }, context);
			return;
		}
		const by = { kind: "person", person: (await owner(w.t, context)).person } as const;
		await store.setRole({ workspace: store.pi, party, role, source: by, by }, context);
	}

	it("names the roster identities with a role, the owner's left out, at each connect and each change (slow)", async () => {
		const people = await enroll([
			["usr_ada", "Ada"],
			["usr_bob", "Bob"],
			[OWNER.id, "The owner's roster identity"],
		]);
		await roleAtPi(people.get("usr_ada")!, "viewer");
		await roleAtPi(people.get(OWNER.id)!, "viewer");
		await w.online();
		const server = serverOf((await w.relay.attempt(0)).url);
		const first = await w.relay.report(0);
		assert.deepEqual(
			first,
			{ server, bearer: first.bearer, users: ["usr_ada"], admissions: [] },
			"reported: the identities with a role but the owner's",
		);
		assert.ok(w.relay.oauth.valid.has(first.bearer), "the sign-in's bearer");
		const changed = (users: readonly string[]) =>
			eventually(
				() => w.relay.reports.at(-1)!.users,
				(now) => now.length === users.length && now.every((id, at) => id === users[at]),
			);
		await roleAtPi(people.get("usr_bob")!, "viewer");
		await changed(["usr_ada", "usr_bob"]);
		// Another role of one who had one: the same people, no report.
		await roleAtPi(people.get("usr_ada")!, "editor");
		await roleAtPi(people.get("usr_bob")!, undefined);
		await changed(["usr_ada"]);
		assert.deepEqual(
			w.relay.reports.map(({ users }) => users),
			[["usr_ada"], ["usr_ada", "usr_bob"], ["usr_ada"]],
			"one report per change of the set",
		);
		// A reconnect waits out RETRY_MIN_MS (1 s).
		w.relay.drop();
		const again = await w.relay.report(3);
		assert.deepEqual([again.server, again.users, again.admissions], [server, ["usr_ada"], []], "after a reconnect");
	});

	it("names no one once turned off", async () => {
		const people = await enroll([["usr_ada", "Ada"]]);
		await roleAtPi(people.get("usr_ada")!, "viewer");
		await w.online();
		assert.deepEqual((await w.relay.report(0)).users, ["usr_ada"]);
		await w.setRemote(false);
		const off = await w.relay.report(1);
		assert.deepEqual([off.users, off.admissions], [[], []]);
	});

	it("turning remote access off reports no one last, after the report under way", async () => {
		const people = await enroll([
			["usr_ada", "Ada"],
			["usr_bob", "Bob"],
			["usr_cy", "Cy"],
		]);
		await roleAtPi(people.get("usr_ada")!, "viewer");
		await w.online();
		await w.relay.report(0);
		const held = Promise.withResolvers<void>();
		w.relay.reportsHeld = held.promise;
		await roleAtPi(people.get("usr_bob")!, "viewer");
		await w.relay.report(1);
		await w.setRemote(false);
		await roleAtPi(people.get("usr_cy")!, "viewer");
		// Long enough for a report not waiting for the one under way to come.
		await new Promise((resolve) => setTimeout(resolve, 300));
		held.resolve();
		await w.relay.report(2);
		// Long enough for a report sent after it to come.
		await new Promise((resolve) => setTimeout(resolve, 300));
		assert.deepEqual(
			w.relay.reports.map(({ users }) => users),
			[["usr_ada"], ["usr_ada", "usr_bob"], []],
			"no one, last",
		);
		assert.equal(w.relay.pendingAt[2], 0, "sent after the report under way was answered");
	});

	it("follows no roles, identities or sign-ins while remote access is off", async () => {
		const held = w.t.host.references(RolePersons);
		assert.equal(held.value.length, 0, "never on");
		await w.online();
		await until(held, (all) => all.length === 1, within("held while kept", context));
		await w.setRemote(false);
		await until(held, (all) => all.length === 0, within("let go once off", context));
	});

	it("logs a failed report and repairs it with the next change", async (t) => {
		const logged = t.mock.method(console, "error", () => {});
		const people = await enroll([
			["usr_ada", "Ada"],
			["usr_bob", "Bob"],
		]);
		await roleAtPi(people.get("usr_ada")!, "viewer");
		w.relay.reportStatus = 500;
		await w.online();
		await w.relay.report(0);
		const failed = () =>
			logged.mock.calls.filter(({ arguments: [line] }) => String(line).includes("reporting who may reach this Pi"));
		await eventually(failed, (calls) => calls.length > 0);
		assert.equal(failed().length, 1);
		w.relay.reportStatus = 204;
		await roleAtPi(people.get("usr_bob")!, "viewer");
		assert.deepEqual((await w.relay.report(1)).users, ["usr_ada", "usr_bob"]);
	});
});

describe("the Pi's name at Radius", () => {
	eachCase();

	/** The Pi's name at Radius as the Radius thing shows it. */
	const shown = () => w.managing(async (account) => account.remoteName.value);
	/** Names the Pi `name` at Radius as the owner. */
	const rename = (name: string | null) => w.managing((account, ctx) => account.setRemoteName({ name }, ctx));

	it("is the device's until an owner names it, one line within Radius's bound, carried by the next connect", async () => {
		assert.deepEqual(await shown(), { chosen: null, device: hostname() });
		await rename("  Studio\n\tMac  ");
		assert.deepEqual(await shown(), { chosen: "Studio Mac", device: hostname() }, "one line, trimmed");
		await rename("x".repeat(70));
		assert.equal((await shown()).chosen, "x".repeat(63), "clipped to Radius's bound");
		await rename("Studio");
		await w.online();
		assert.equal((await w.relay.attempt(0)).url.searchParams.get("name"), "Studio", "the connect names the Pi");
		await w.relay.ping();
		assert.deepEqual(w.relay.renames, [], "the connect carried it");
	});

	it("is named by radius-status when an owner gave it, none while the device's stands", async () => {
		const status = async () =>
			(await (await w.t.host.registry(ServerCommands, context)).value.get("radius-status")!.run(context)) as {
				name: string | null;
			};
		assert.equal((await status()).name, null, "the device's name is not named");
		await rename("Studio");
		assert.equal((await status()).name, "Studio");
		await rename("   ");
		assert.equal((await status()).name, null, "emptied: the device's again");
	});

	it("is sent at once when renamed while online, without a reconnect; emptied, the device's is", async () => {
		await w.online();
		const first = await w.relay.attempt(0);
		await rename("Desk");
		const sent = await w.relay.rename(0);
		assert.deepEqual({ server: sent.server, name: sent.name }, { server: serverOf(first.url), name: "Desk" });
		assert.ok(w.relay.oauth.valid.has(sent.bearer), "the sign-in's bearer");
		await rename("   ");
		assert.deepEqual(await shown(), { chosen: null, device: hostname() });
		assert.equal((await w.relay.rename(1)).name, hostname());
		assert.equal(w.relay.attempts.length, 1, "no reconnect");
	});

	it("goes with the next connect when Radius refused the rename, which is logged", async (t) => {
		const logged = t.mock.method(console, "error", () => {});
		await w.online();
		w.relay.renameStatus = 500;
		await rename("Desk");
		await w.relay.rename(0);
		const failed = () =>
			logged.mock.calls.filter(({ arguments: [line] }) => String(line).includes("sending the Pi's name"));
		await eventually(failed, (calls) => calls.length > 0);
		w.relay.drop();
		assert.equal((await w.relay.attempt(1)).url.searchParams.get("name"), "Desk");
	});

	it("is an owner's to change", async () => {
		const pi = await w.t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const admin = await person(w.t, { name: "Ada", in: [pi], role: "admin" }, context);
		await assert.rejects(
			w.managing((account, ctx) => account.setRemoteName({ name: "Desk" }, ctx), admin),
			(error: { code?: string; details?: { message?: { key?: string } } }) =>
				error.code === "forbidden" && error.details?.message?.key === "ownerOnlyName",
			"only an owner renames the Pi",
		);
		assert.equal((await shown()).chosen, null);
	});
});

describe("a reload of the Radius plugin", () => {
	let relay: FakeRelay;

	beforeEach(async () => {
		relay = await startRelay();
		process.env.PI_ROAM_RADIUS_GATEWAY = relay.gateway;
		process.env.PI_ROAM_RADIUS_SHELL = SHELL;
	});

	afterEach(async () => {
		await relay?.close();
		delete process.env.PI_ROAM_RADIUS_GATEWAY;
		delete process.env.PI_ROAM_RADIUS_SHELL;
	});

	it("keeps a lock from pi.json while the owner holds the account: in force again, remote access still refused", async () => {
		const e = await kindE2E(["radius"], context, [], { leaveOut, bases: "installed" });
		try {
			const kinds = { [RadiusAccount.name]: { value: { remote: false }, lock: true } };
			await writeFile(join(e.t.dataDir, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
			await lockedOn(e.t.host, RadiusAccount.name, "in force");
			const before = await lockRegistration(e.t.host, RadiusAccount.name);
			const turned = await managing(e.t, async (account, ctx) => {
				const reloaded = await e.reload("radius");
				assert.equal(reloaded.stopped, undefined, "the reload applied");
				await lockedAnewOn(e.t.host, RadiusAccount.name, before, "in force again for the new registration");
				await until(account.state, (state) => state.kind === "live", within("the account live again", ctx));
				return account.setRemote({ on: true }, ctx).then(
					() => "turned on",
					(error: unknown) => (isChordError(error) ? error.code : String(error)),
				);
			});
			assert.equal(turned, "forbidden", "the owner's turn refused by the lock");
			assert.deepEqual(e.t.errors, []);
		} finally {
			await e.close();
		}
	});

	it("connects again as the same server, the old link closed", async () => {
		const e = await kindE2E(["radius"], context, [], { leaveOut, bases: "installed" });
		try {
			await signInRadius(e.t.host, context);
			await managing(e.t, (account, ctx) => account.setRemote({ on: true }, ctx));
			const first = await relay.attempt(0);
			await relay.connected();
			const closed = relay.hostClosed();
			const reloaded = await e.reload("radius");
			assert.equal(reloaded.stopped, undefined, "the reload applied");
			await closed;
			const next = await relay.attempt(1);
			assert.equal(serverOf(next.url), serverOf(first.url));
			await relay.connected();
			await managing(e.t, (account, ctx) =>
				until(account.remoteStatus, (now) => now.status === "online", within("online", ctx)),
			);
			assert.deepEqual(e.t.errors, []);
		} finally {
			await e.close();
		}
	});
});
