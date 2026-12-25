// The sign-ins (`sign-ins.ts`): a token authenticates as a bearer token or as a link's second subprotocol, never by a
// cookie (none is set); a person's sign-ins list in one order, by their last use, the latest first, then by id (also
// two used in one millisecond); a use writes its last use at most once a minute (one write for concurrent uses); a
// rename of its person (also one while the plugin didn't run) has it sign in under the new name, and the base give it
// to their open links, a link opened meanwhile too, closing none; a revoke ends the token and has the base close the
// sign-in's links, and refuses another person's sign-in; a cleanup's sign-outs end every sign-in of its persons; a
// sign-in unused for 400 days ends (at its next use, at a restart, or while the server runs, its links closed); a URL
// token works once, only for its path, and not after 60 s; one asked to last an hour or a day works for every request
// for its path within it, then not, and ends with its sign-in; the link check closes a link it signed in whose sign-in
// ended, and leaves other authenticators' links alone.
//
// Their part of a restore's carry-over, on Pi Roam's real servers: a new Pi (its owner signed in by the owner link and
// through Radius, another person signed in too) and a restored Pi, whose owner is another person:
// - the new Pi exports its owner's sign-ins only, each without its token, under an id made at each export; with none
//   it exports nothing;
// - applied on the restored Pi, the browser's token signs in as the restored owner, under their name; the owner link's
//   identity is the restored owner's, Radius's stays; another person's sign-in is not carried;
// - applying again changes nothing; an id another person's sign-in holds on the restored Pi stays theirs;
// - the carry-over applies first (stage `browser`); a record that is no list of sign-ins fails its schema (the backup
//   plugin drops it);
// - the browser's reconnect right after the restart (`/_pi-roam/signed-in`, with its token from before the restore)
//   signs in as the restored owner, however it races the carry-over's apply; while the record waits in the carry-over
//   file, a request with an unknown token waits for it to apply instead of being refused, past any bound in time and
//   through a look at the file that failed (reported, tried again); a miss read before the apply's commit is read again
//   also when the record is gone from the file by the request's look;
// - a pass run again after its apply committed (the file's checkpoint failed) writes nothing (the record's id marks
//   its import): a carried sign-in revoked in between stays revoked.
//
// One world for the cases on sign-ins: each makes persons and sign-ins of its own and reads only the closes asked
// during it. A case that reloads the plugin, changes its store, moves the clock past a sign-in's 400 days or counts
// the idle routine's timers has a world of its own. A carry-over case that reads a Pi's whole state (an export, the
// restored owner's sign-ins, a carry-over file, a restart) makes Pis of its own; the others share one new Pi and one
// restored Pi, each reading only the sign-ins and persons it made there.

import assert from "node:assert/strict";
import { createHook } from "node:async_hooks";
import fsPromises, { rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, afterEach, before, beforeEach, describe, it, type TestContext } from "node:test";
import {
	checkValue,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PersonId,
	type Reference,
	type SignInId,
	until,
} from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { Authenticators, LinkOpened, OneThing, People, PersonsRemoved } from "@earendil-works/pi-roam/v1/server";
import { CARRY_OVER_FILE, RestoreCarryOvers } from "@earendil-works/pi-roam/v1/server/backup";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { ids, person, type TestServer, testServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "../../../test/until.ts";
import { SignIns } from "../contract.server.ts";
import { OWNER } from "../owner.ts";
import { signInPlugin } from "../plugin.ts";
import { URL_TOKEN_MS, URL_TOKEN_PARAM } from "../sign-ins.ts";
import { request, SIGN_IN, type SignInWorld, signInWorld } from "./support.ts";

/** The file's world, shared by the cases on sign-ins. */
let shared: SignInWorld | undefined;
/** The case's world: the file's, or one of its own. */
let w: SignInWorld;
let signIns: Reference<typeof SignIns>;
/** How many closes `w` was asked for before the case. */
let closedBefore: number;

before(async () => {
	shared = await signInWorld(context);
});

after(async () => {
	await shared?.close(context);
});

beforeEach(async () => {
	w = shared!;
	signIns = await w.host.get(SignIns, {}, context);
	closedBefore = w.closed.length;
});

/** The sign-ins whose links the base was asked to close during the case, in order. */
const closedNow = () => w.closed.slice(closedBefore);

/** A person and a sign-in of theirs: its id and token. */
async function signedIn(name = "Ada") {
	const signedInPerson = (await person(w, { name }, context)).person;
	const issued = await signIns.issue(
		{ person: signedInPerson, name, provider: "test", subject: signedInPerson, label: "a browser", kind: "browser" },
		context,
	);
	return { person: signedInPerson, ...issued };
}

/** The name `token` signs in under. */
const nameOf = async (token: string) => {
	const principal = await signIns.verify(token, context);
	return principal?.kind === "person" ? principal.name : undefined;
};

/** The status `/_pi-roam/signed-in` (a route that needs a principal) answers `request`. */
const status = async (sent: Request) => (await w.fetch(sent)).status;

describe("a sign-in's token", () => {
	it("authenticates as a bearer token and as a link's subprotocol, never by a cookie, and sets none", async () => {
		const { token, signIn, person } = await signedIn();
		assert.equal(await status(request("/_pi-roam/signed-in", { token })), 200);
		assert.equal(await status(request("/_pi-roam/signed-in", { token, carried: "subprotocol" })), 200);
		assert.equal(await status(request("/_pi-roam/signed-in")), 401);
		// Another port's cookie (a browser sends 127.0.0.1's cookies to every port): anonymous here.
		const withCookie = request("/_pi-roam/signed-in");
		withCookie.headers.set("cookie", `p4-sign-in=${token}`);
		assert.equal(await status(withCookie), 401);
		assert.deepEqual(await signIns.verify(token, context), {
			kind: "person",
			person,
			name: "Ada",
			signIn,
		});
		assert.equal(await signIns.verify(`${signIn}.wrong`, context), null);
		assert.equal(await signIns.verify("no-token", context), null);
	});

	it("ends with its revoke, which has the base close the sign-in's links; another person's is never ended", async () => {
		const ada = await signedIn("Ada");
		const kim = await signedIn("Kim");
		assert.equal(await signIns.revoke({ person: kim.person, signIn: ada.signIn }, context), false);
		assert.equal(await signIns.revoke({ person: ada.person, signIn: ada.signIn }, context), true);
		assert.equal(await status(request("/_pi-roam/signed-in", { token: ada.token })), 401);
		assert.equal(await status(request("/_pi-roam/signed-in", { token: kim.token })), 200);
		assert.deepEqual(closedNow(), [ada.signIn]);
	});

	it("signs in under its person's name now after a rename, and has the base give it to their open links", async () => {
		const ada = await signedIn("Ada");
		const kim = await signedIn("Kim");
		const store = await thingsStore(w.host, context);
		await store.renamePerson({ person: ada.person, name: "Ada L." }, context);
		await eventually(async () => assert.equal(await nameOf(ada.token), "Ada L.", "the sign-in's new name"));
		await eventually(() => assert.deepEqual(w.named.at(-1), [ada.person, "Ada L."], "their links' new name"));
		assert.deepEqual(closedNow(), []);
		assert.equal(await nameOf(kim.token), "Kim");
	});

	it("signs in under its person's name now after a rename the plugin missed", async () => {
		const own = await signInWorld(context);
		try {
			w = own;
			signIns = await own.host.get(SignIns, {}, context);
			const ada = await signedIn("Ada");
			await own.reload(
				"pi.sign-in",
				context,
				defineFacet(() => {}),
			);
			await (await thingsStore(own.host, context)).renamePerson({ person: ada.person, name: "Ada L." }, context);
			await own.reload("pi.sign-in", context, SIGN_IN.facet);
			signIns = await own.host.get(SignIns, {}, context);
			await eventually(async () => assert.equal(await nameOf(ada.token), "Ada L."));
		} finally {
			await own.close(context);
		}
	});

	it("ends with its step for removed persons: every sign-in of its persons", async () => {
		const ada = await signedIn("Ada");
		const kim = await signedIn("Kim");
		// The plugin's every step (its device links' too), as the things store's job runs them.
		for (const { value: end } of (await w.host.registry(PersonsRemoved, context)).value.values())
			await end([ada.person], context);
		assert.equal(await status(request("/_pi-roam/signed-in", { token: ada.token })), 401);
		assert.equal(await status(request("/_pi-roam/signed-in", { token: kim.token })), 200);
		assert.deepEqual(closedNow(), [ada.signIn]);
	});

	it("closes a link whose sign-in ended at its open (the link check)", async () => {
		const ada = await signedIn();
		const hook = (await w.host.registry(LinkOpened, context)).value;
		const authenticators = (await w.host.registry(Authenticators, context)).value;
		/** A link's request as the server sees it: authenticated by the plugin first, then checked at the open. */
		const opened = async () => {
			const sent = request("/chord", { token: ada.token, carried: "subprotocol" });
			const asHttp = {
				headers: sent.headers,
				query: new URLSearchParams(),
				provenance: { kind: "local" },
			} as Parameters<typeof hook>[0];
			for (const { authenticate } of authenticators) await authenticate(asHttp, context);
			return asHttp;
		};
		let closed = 0;
		const before = await opened();
		hook(before, () => closed++);
		// Its check reads the row after the open, in order: the closes below are the later opens'.
		// Authenticated, then revoked before its open.
		const racing = await opened();
		await signIns.revoke({ person: ada.person, signIn: ada.signIn }, context);
		hook(racing, () => closed++);
		await eventually(
			() => closed,
			(count) => count === 1,
		);
	});

	it("has the base name a person's links at each open: one authenticated before a rename and opened after it too", async () => {
		const ada = await signedIn("Ada");
		const hook = (await w.host.registry(LinkOpened, context)).value;
		const sent = request("/chord", { token: ada.token, carried: "subprotocol" });
		const asHttp = {
			headers: sent.headers,
			query: new URLSearchParams(),
			provenance: { kind: "local" },
		} as Parameters<typeof hook>[0];
		await signIns.named({ persons: [{ person: ada.person, name: "Ada L." }] }, context);
		const before = w.named.length;
		hook(asHttp, () => {});
		// In the turn it opened: no later rename comes between the read and this.
		assert.deepEqual(w.named.slice(before), [[ada.person, "Ada L."]], "the opened link's name now");
	});

	it("leaves a link another authenticator signed in to that authenticator (a test server's own sign-ins)", async () => {
		const hook = (await w.host.registry(LinkOpened, context)).value;
		const sent = request("/chord", { token: "not-ours", carried: "subprotocol" });
		let closed = 0;
		hook(
			{ headers: sent.headers, query: new URLSearchParams(), provenance: { kind: "local" } } as Parameters<
				typeof hook
			>[0],
			() => closed++,
		);
		assert.equal(closed, 0);
	});

	describe("on a world of its own", () => {
		let own: SignInWorld | undefined;

		beforeEach(async () => {
			own = await signInWorld(context);
			w = own;
			signIns = await w.host.get(SignIns, {}, context);
			closedBefore = 0;
		});

		afterEach(async () => {
			await own?.close(context);
			own = undefined;
		});

		it("writes its last use at most once a minute: of 32 uses at once past the minute one writes, one within it none", async (t: TestContext) => {
			const { token, signIn } = await signedIn();
			// Every write of `lastUsedAt`, counted in the store's file.
			const file = new DatabaseSync(w.path);
			t.after(() => file.close());
			file.exec(
				`CREATE TABLE touches (n INTEGER); CREATE TRIGGER touched AFTER UPDATE OF lastUsedAt ON "pi.sign-in.sign-ins:pi.sign-in.sign-ins" BEGIN INSERT INTO touches VALUES (1); END`,
			);
			const touches = () => (file.prepare("SELECT COUNT(*) AS n FROM touches").get() as { n: number }).n;
			const later = Date.now() + 60_001;
			const now = t.mock.method(Date, "now", () => later);
			const uses = await Promise.all(Array.from({ length: 32 }, () => signIns.verify(token, context)));
			assert.ok(uses.every((principal) => principal?.kind === "person" && principal.signIn === signIn));
			assert.equal(touches(), 1);
			assert.equal(
				(await signIns.rows.all.page({}, 10, context)).items.find((row) => row.signIn === signIn)?.lastUsedAt,
				later,
			);
			now.mock.mockImplementation(() => later + 59_000);
			await signIns.verify(token, context);
			assert.equal(touches(), 1);
		});

		it("ends after 400 days unused, its row gone", async (t: TestContext) => {
			const { token, signIn } = await signedIn();
			const later = Date.now() + 401 * 24 * 60 * 60_000;
			t.mock.method(Date, "now", () => later);
			assert.equal(await status(request("/_pi-roam/signed-in", { token })), 401);
			await eventually(
				async () => (await signIns.rows.all.page({}, 10, context)).items.map((row) => row.signIn),
				(left) => !left.includes(signIn),
			);
		});

		it("ends a device unused for 400 days that never comes back as soon as the plugin starts, its links closed also on a reload (Astra)", async (t: TestContext) => {
			// Signed in 401 days ago and never used since.
			const past = Date.now() - 401 * 24 * 60 * 60_000;
			t.mock.method(Date, "now", () => past);
			const { person, signIn } = await signedIn();
			t.mock.restoreAll();
			await w.reload("pi.sign-in", context);
			const reloaded = await w.host.get(SignIns, {}, context);
			// The token itself is never presented: the idle routine ends it, and a reload keeps the base and its links,
			// which close as on any end.
			await eventually(
				async () => (await reloaded.rows.ofPersonByLastUse.page({ person }, 10, context)).items.length,
				(left) => left === 0,
			);
			assert.deepEqual(closedNow(), [signIn]);
		});

		it("ends a device unused for 400 days while the server runs, its links closed", async (t: TestContext) => {
			// Last used a second short of 400 days ago: still a sign-in when the plugin (re)starts, due a second later.
			const past = Date.now() - 400 * 24 * 60 * 60_000 + 1_000;
			t.mock.method(Date, "now", () => past);
			const unused = await signedIn();
			t.mock.restoreAll();
			await w.reload("pi.sign-in", context);
			const reloaded = await w.host.get(SignIns, {}, context);
			const fresh = await signedIn("Ben");
			const ids = async () => (await reloaded.rows.all.page({}, 10, context)).items.map((row) => row.signIn);
			assert.ok((await ids()).includes(unused.signIn), "not ended at the start");
			// The idle routine waits for the earliest end and ends it then, leaving the fresh one.
			await eventually(ids, (now) => !now.includes(unused.signIn) && now.includes(fresh.signIn));
			assert.deepEqual(closedNow(), [unused.signIn]);
		});

		it("issues leave no timer behind: the idle routine keeps one wait (Opus)", async () => {
			const timers = () => process.getActiveResourcesInfo().filter((name) => name === "Timeout").length;
			const ada = (await person(w, { name: "Ada" }, context)).person;
			const issue = () =>
				signIns.issue(
					{ person: ada, name: "Ada", provider: "test", subject: ada, label: "a browser", kind: "browser" },
					context,
				);
			await issue();
			// The routine read the earliest sign-in and waits for its end.
			await signIns.revokeOf({ persons: [] }, context);
			const before = timers();
			for (let i = 0; i < 200; i++) await issue();
			await signIns.revokeOf({ persons: [] }, context);
			assert.ok(timers() - before < 10, `${timers() - before} timers more after 200 issues`);
		});

		it("keeps at most one long wait across issues, also those issued while it waits with no sign-in (Astra)", async () => {
			const long = new Set<{ _destroyed: boolean }>();
			const hook = createHook({
				init(_id, type, _trigger, resource: { _idleTimeout?: number; _destroyed: boolean }) {
					if (type === "Timeout" && resource._idleTimeout === 2 ** 31 - 1) long.add(resource);
				},
			}).enable();
			try {
				for (let i = 0; i < 8; i++) {
					await signIns.issue(
						{
							person: ids.person("fixture"),
							name: "Test",
							provider: "test",
							subject: "test",
							kind: "device",
							label: "test",
						},
						context,
					);
					// The writer's turn behind the routine's read ends.
					await signIns.revokeOf({ persons: [] }, context);
				}
				// One: the first issue woke the routine from its wait with no sign-in, and it waits for that sign-in's end.
				assert.equal([...long].filter((timer) => !timer._destroyed).length, 1);
			} finally {
				hook.disable();
			}
		});

		it("closes a revoked sign-in's link at its open also when a reload of the plugin came between its authentication and its open (Opus)", async () => {
			const ada = await signedIn();
			const sent = request("/chord", { token: ada.token, carried: "subprotocol" });
			const asHttp = { headers: sent.headers, query: new URLSearchParams(), provenance: { kind: "local" } } as never;
			// Authenticated by the plugin as it runs now, then the plugin reloads and the sign-in is revoked.
			for (const { authenticate } of (await w.host.registry(Authenticators, context)).value) {
				await authenticate(asHttp, context);
			}
			await w.reload("pi.sign-in", context);
			await (await w.host.get(SignIns, {}, context)).revoke({ person: ada.person, signIn: ada.signIn }, context);
			assert.deepEqual(closedNow(), [ada.signIn], "the revoke asked the base to close: nothing was recorded yet");
			// The link opens: the base records it, then the new attempt's check closes it.
			let closed = 0;
			(await w.host.registry(LinkOpened, context)).value(asHttp, () => closed++);
			await eventually(
				() => closed,
				(count) => count === 1,
			);
		});
	});
});

describe("a person's sign-ins", () => {
	it("list by their last use, the latest first, then by id: one order, also for two used in one millisecond", async (t: TestContext) => {
		const ada = (await person(w, { name: "Ada" }, context)).person;
		const at = Date.now();
		t.mock.method(Date, "now", () => at);
		const issuedIds: SignInId[] = [];
		for (let i = 0; i < 6; i++) {
			const issued = await signIns.issue(
				{ person: ada, name: "Ada", provider: "test", subject: ada, label: `device ${i}`, kind: "device" },
				context,
			);
			issuedIds.push(issued.signIn);
		}
		const rows = (await signIns.rows.ofPersonByLastUse.page({ person: ada }, 10, context)).items;
		assert.deepEqual(
			rows.map(({ signIn }) => signIn),
			issuedIds.toSorted().reverse(),
		);
		assert.ok(rows.every(({ lastUsedAt }) => lastUsedAt === at));
	});
});

describe("a URL token", () => {
	it("authenticates once, only for its path, and not after 60 s", async (t: TestContext) => {
		const ada = await signedIn();
		const { url } = await signIns.urlToken({ signIn: ada.signIn, path: "/_pi-roam/signed-in" }, context);
		assert.ok(url.startsWith(`/_pi-roam/signed-in?${URL_TOKEN_PARAM}=`));
		assert.equal(await status(request(url)), 200);
		assert.equal(await status(request(url)), 401, "used up");
		const other = await signIns.urlToken({ signIn: ada.signIn, path: "/elsewhere" }, context);
		const token = other.url.slice(other.url.indexOf("=") + 1);
		assert.equal(await status(request(`/_pi-roam/signed-in?${URL_TOKEN_PARAM}=${token}`)), 401, "another path's");
		const late = await signIns.urlToken({ signIn: ada.signIn, path: "/_pi-roam/signed-in" }, context);
		const after = Date.now() + URL_TOKEN_MS.once;
		t.mock.method(Date, "now", () => after);
		assert.equal(await status(request(late.url)), 401, "expired");
	});

	it("ends with its sign-in", async () => {
		const ada = await signedIn();
		const { url } = await signIns.urlToken({ signIn: ada.signIn, path: "/_pi-roam/signed-in" }, context);
		await signIns.revoke({ person: ada.person, signIn: ada.signIn }, context);
		assert.equal(await status(request(url)), 401);
	});

	for (const [lasts, span] of [
		["hour", "an hour"],
		["day", "a day"],
	] as const) {
		it(`asked to last ${span}, authenticates every request for its path within it, and not after`, async (t: TestContext) => {
			const ada = await signedIn();
			const path = "/_pi-roam/signed-in";
			const issuedAt = Date.now();
			t.mock.method(Date, "now", () => issuedAt);
			const { url } = await signIns.urlToken({ signIn: ada.signIn, path, lasts }, context);
			assert.equal(await status(request(url)), 200);
			assert.equal(await status(request(url)), 200, "used again");
			const other = await signIns.urlToken({ signIn: ada.signIn, path: "/elsewhere", lasts }, context);
			const token = other.url.slice(other.url.indexOf("=") + 1);
			assert.equal(await status(request(`${path}?${URL_TOKEN_PARAM}=${token}`)), 401, "another path's");
			// Issued now, a single-use one expires first: the sweep of one lifetime never drops another's.
			const once = await signIns.urlToken({ signIn: ada.signIn, path }, context);
			t.mock.method(Date, "now", () => issuedAt + URL_TOKEN_MS.once);
			assert.equal(await status(request(once.url)), 401, "the single-use one expired");
			assert.equal(await status(request(url)), 200, `within ${span}`);
			t.mock.method(Date, "now", () => issuedAt + URL_TOKEN_MS[lasts] - 1);
			assert.equal(await status(request(url)), 200, `at the end of ${span}`);
			t.mock.method(Date, "now", () => issuedAt + URL_TOKEN_MS[lasts]);
			assert.equal(await status(request(url)), 401, "expired");
		});

		it(`asked to last ${span}, ends with its sign-in`, async () => {
			const ada = await signedIn();
			const { url } = await signIns.urlToken({ signIn: ada.signIn, path: "/_pi-roam/signed-in", lasts }, context);
			assert.equal(await status(request(url)), 200);
			await signIns.revoke({ person: ada.person, signIn: ada.signIn }, context);
			assert.equal(await status(request(url)), 401);
		});
	}
});

/** The carry-over's name. */
const NAME = signInPlugin.id("owner-sign-ins");

/** Server `t`'s owner: their person and name. */
const ownerOf = (t: TestServer) => t.host.root(async (ctx) => (await ctx.get(People, {})).owner({}, ctx), context);

/** Exports the carry-over's record on `t`. */
async function exported(t: TestServer): Promise<unknown> {
	const entry = (await t.host.registry(RestoreCarryOvers, context)).value.get(NAME)?.value;
	assert.ok(entry !== undefined, "the sign-in plugin contributes its carry-over");
	return t.host.root((ctx) => entry.exported(ctx), context);
}

/** Applies `record` on `t`. */
async function apply(t: TestServer, record: unknown): Promise<void> {
	const entry = (await t.host.registry(RestoreCarryOvers, context)).value.get(NAME)?.value;
	assert.ok(entry !== undefined, "the sign-in plugin contributes its carry-over");
	await t.host.root((ctx) => entry.apply(record, ctx), context);
}

/**
 * Writes `record` into `t`'s data directory as a restore leaves it: the carry-over file, its one record sealed with
 * `t`'s vault key (which lives outside the data directory, so a restore keeps it).
 */
async function carry(t: TestServer, record: unknown): Promise<void> {
	// Sealing needs Pi's vault, made as the server starts.
	const vault = await t.host.get(OneThing, { kind: FileVaultKind.name }, context);
	await until(vault.thing, (thing) => thing !== "", within("the server's vault", context));
	const sealed = await t.host.root(async (ctx) => {
		const secrets = await ctx.get(Secrets, {});
		return secrets.seal({ value: new TextEncoder().encode(JSON.stringify(record)) }, ctx);
	}, context);
	const file = { version: 1, records: [{ name: NAME, stage: "browser", sealed: [sealed] }] };
	await writeFile(join(t.dataDir, CARRY_OVER_FILE), JSON.stringify(file), { mode: 0o600 });
}

/** The status of the browser's check of `token` on `t` before it reconnects (401: it forgets the token). */
async function reconnectStatus(t: TestServer, token: string): Promise<number> {
	const response = await fetch(`http://127.0.0.1:${t.port}/_pi-roam/signed-in`, {
		headers: { Authorization: `Bearer ${token}` },
	});
	await response.body?.cancel();
	return response.status;
}

/** Issues a sign-in on `t` for `who` (named `name`) as identity (`provider`, `subject`). */
async function issueOn(t: TestServer, who: PersonId, name: string, provider: string, subject: string) {
	const signIns = await t.host.get(SignIns, {}, context);
	return signIns.issue({ person: who, name, provider, subject, label: "a browser", kind: "browser" }, context);
}

/** Runs `test` on a new Pi and a restored one, both closed after. */
async function withPis(test: (fresh: TestServer, restored: TestServer) => Promise<void>): Promise<void> {
	const fresh = await testServer({}, context);
	try {
		const restored = await testServer({}, context);
		try {
			await test(fresh, restored);
		} finally {
			await restored.close(context);
		}
	} finally {
		await fresh.close(context);
	}
}

describe("the owner's sign-ins carried over a restore", () => {
	it("are exported without their tokens, only the owner's, and nothing with none", async () => {
		await withPis(async (fresh) => {
			assert.equal(await exported(fresh), null, "no sign-in: nothing to carry");
			const owner = await ownerOf(fresh);
			const browser = await issueOn(fresh, owner.person, owner.name, OWNER, owner.person);
			const other = await person(fresh, { name: "Bea" }, context);
			await issueOn(fresh, other.person, "Bea", "invite", "bea");
			const record = (await exported(fresh)) as { id: string; signIns: { signIn: string }[] };
			assert.match(record.id, /^[0-9a-f]{8}-[0-9a-f]{4}-7/, "the record's id, a UUIDv7 made at the export");
			assert.notEqual(((await exported(fresh)) as { id: string }).id, record.id, "one id per export");
			assert.deepEqual(
				record.signIns.map((row) => row.signIn),
				[browser.signIn],
				"the owner's sign-in only",
			);
			assert.ok(!JSON.stringify(record).includes(browser.token.slice(browser.signIn.length + 1)), "no token");
		});
	});

	it("sign the browser in as the restored owner, again with the same result, never over another's", async () => {
		await withPis(async (fresh, restored) => {
			const owner = await ownerOf(fresh);
			const browser = await issueOn(fresh, owner.person, owner.name, OWNER, owner.person);
			const radius = await issueOn(fresh, owner.person, owner.name, "radius", "principal-1");
			const record = await exported(fresh);
			assert.ok(record !== null);
			const signIns = await restored.host.get(SignIns, {}, context);
			assert.equal(await signIns.verify(browser.token, context), null, "unknown on the restored Pi before");
			await apply(restored, record);
			await apply(restored, record);
			const restoredOwner = await ownerOf(restored);
			assert.notEqual(restoredOwner.person, owner.person, "the two Pis' owners are two persons");
			assert.deepEqual(await signIns.verify(browser.token, context), {
				kind: "person",
				person: restoredOwner.person,
				name: restoredOwner.name,
				signIn: browser.signIn,
			});
			const rows = await signIns.rows.ofPersonByLastUse.page({ person: restoredOwner.person }, 10, context);
			assert.deepEqual(
				rows.items
					.map(({ signIn, provider, subject }) => ({ signIn, provider, subject }))
					.sort((a, b) => a.provider.localeCompare(b.provider)),
				[
					{ signIn: browser.signIn, provider: OWNER, subject: restoredOwner.person },
					{ signIn: radius.signIn, provider: "radius", subject: "principal-1" },
				],
				"applied twice, each once; the owner link's identity the restored owner's, Radius's kept",
			);
		});
	});

	it("sign the browser's reconnect right after the restart in as the restored owner", async () => {
		const fresh = await testServer({}, context);
		let restored = await testServer({}, context);
		try {
			const owner = await ownerOf(fresh);
			const browser = await issueOn(fresh, owner.person, owner.name, OWNER, owner.person);
			await carry(restored, await exported(fresh));
			restored = await restored.restart(context);
			// The page's first request after the restart: its check before it reconnects.
			assert.equal(
				await reconnectStatus(restored, browser.token),
				200,
				"the token from before the restore still signs in",
			);
			const signIns = await restored.host.get(SignIns, {}, context);
			const verified = await signIns.verify(browser.token, context);
			const restoredOwner = await ownerOf(restored);
			assert.equal(verified?.kind === "person" ? verified.person : undefined, restoredOwner.person);
		} finally {
			await restored.close(context);
			await fresh.close(context);
		}
	});

	it("keep a request with an unknown token waiting through a failed look at the file, then sign it in", async (t: TestContext) => {
		await withPis(async (fresh, restored) => {
			const owner = await ownerOf(fresh);
			const browser = await issueOn(fresh, owner.person, owner.name, OWNER, owner.person);
			const record = await exported(fresh);
			// Live first: the carry-overs are contributed, so no pass of the backup plugin reads the file written next.
			await restored.host.get(SignIns, {}, context);
			await carry(restored, record);
			const path = join(restored.dataDir, CARRY_OVER_FILE);
			const readFile = fsPromises.readFile;
			let reads = 0;
			// The request's first look fails as a process out of file descriptors does; the next ones read the file.
			t.mock.method(fsPromises, "readFile", async (...args: Parameters<typeof readFile>) => {
				if (args[0] === path && reads++ === 0)
					throw Object.assign(new Error("EMFILE: too many open files"), { code: "EMFILE" });
				return readFile(...args);
			});
			syncBuiltinESMExports();
			const reported: string[] = [];
			t.mock.method(console, "error", (line: string) => void reported.push(line));
			try {
				let status: number | undefined;
				const checking = reconnectStatus(restored, browser.token).then((answered) => {
					status = answered;
				});
				await eventually(
					() => reads,
					(n) => n >= 2,
				);
				assert.equal(status, undefined, "not refused after the failed look: the record still waits");
				assert.ok(
					reported.some((line) => line.includes("the carried sign-ins") && line.includes("EMFILE")),
					"the failed look reported",
				);
				await apply(restored, record);
				await checking;
				assert.equal(status, 200, "signed in once the record applied");
			} finally {
				t.mock.restoreAll();
				syncBuiltinESMExports();
			}
		});
	});

	it("read a miss again when the record applied and left the file between the read and the look", async (t: TestContext) => {
		await withPis(async (fresh, restored) => {
			const owner = await ownerOf(fresh);
			const browser = await issueOn(fresh, owner.person, owner.name, OWNER, owner.person);
			const record = await exported(fresh);
			await restored.host.get(SignIns, {}, context);
			await carry(restored, record);
			const path = join(restored.dataDir, CARRY_OVER_FILE);
			const readFile = fsPromises.readFile;
			let raced = false;
			// The request's first read missed; before it looks at the file, the pass applies and checkpoints.
			t.mock.method(fsPromises, "readFile", async (...args: Parameters<typeof readFile>) => {
				if (!raced && args[0] === path) {
					raced = true;
					await apply(restored, record);
					await rm(path);
				}
				return readFile(...args);
			});
			syncBuiltinESMExports();
			try {
				assert.equal(await reconnectStatus(restored, browser.token), 200, "read again: signed in");
				assert.ok(raced, "the look came after the apply's commit and checkpoint");
			} finally {
				t.mock.restoreAll();
				syncBuiltinESMExports();
			}
		});
	});

	it("keep a request waiting past 30 s while the record waits (its key not here yet), never refused", async (t: TestContext) => {
		await withPis(async (fresh, restored) => {
			const owner = await ownerOf(fresh);
			const browser = await issueOn(fresh, owner.person, owner.name, OWNER, owner.person);
			const record = await exported(fresh);
			await restored.host.get(SignIns, {}, context);
			await carry(restored, record);
			const signIns = await restored.host.get(SignIns, {}, context);
			const answer: { verified?: Awaited<ReturnType<typeof signIns.verify>> } = {};
			// The test's clock from before the request: any bound it would wait for is one of its timers.
			t.mock.timers.enable({ apis: ["setTimeout"] });
			const checking = signIns.verify(browser.token, context).then((verified) => {
				answer.verified = verified;
			});
			try {
				// Ten minutes of the request's looks, the file still holding the record.
				for (let second = 0; second < 600; second++) {
					await new Promise((resolve) => setImmediate(resolve));
					t.mock.timers.tick(1000);
				}
			} finally {
				t.mock.timers.reset();
			}
			assert.ok(!("verified" in answer), "not refused while the record waits");
			await apply(restored, record);
			await checking;
			const restoredOwner = await ownerOf(restored);
			const { verified } = answer;
			assert.equal(verified?.kind === "person" ? verified.person : undefined, restoredOwner.person, "signed in");
		});
	});

	describe("on one new Pi and one restored Pi", () => {
		let fresh: TestServer | undefined;
		let restored: TestServer | undefined;

		before(async () => {
			fresh = await testServer({}, context);
			restored = await testServer({}, context);
		});

		after(async () => {
			try {
				await restored?.close(context);
			} finally {
				await fresh?.close(context);
			}
		});

		/** Runs `test` on the two Pis the cases share. */
		const onPis = (test: (fresh: TestServer, restored: TestServer) => Promise<void>) => test(fresh!, restored!);

		it("leave an id another person's sign-in holds on the restored Pi to them", async () => {
			await onPis(async (fresh, restored) => {
				const other = await person(restored, { name: "Bea" }, context);
				const theirs = await issueOn(restored, other.person, "Bea", "invite", "bea");
				const owner = await ownerOf(fresh);
				const record = {
					id: "a-restore",
					signIns: [
						{
							signIn: theirs.signIn,
							hash: "0".repeat(64),
							provider: OWNER,
							subject: owner.person,
							label: "a browser",
							kind: "browser",
							createdAt: 1,
							lastUsedAt: 1,
						},
					],
				};
				await apply(restored, record);
				const signIns = await restored.host.get(SignIns, {}, context);
				const verified = await signIns.verify(theirs.token, context);
				assert.equal(verified?.kind === "person" ? verified.person : undefined, other.person, "still Bea's");
			});
		});

		it("apply first, and refuse a record that is no sign-ins under an id: their schema, checked before any apply", async () => {
			await onPis(async (_fresh, restored) => {
				const entry = (await restored.host.registry(RestoreCarryOvers, context)).value.get(NAME)?.value;
				assert.ok(entry !== undefined);
				assert.equal(entry.stage, "browser", "the owner's browser signed in again first");
				assert.notEqual(checkValue(entry.schema, { signIn: "x" }), undefined);
				assert.notEqual(checkValue(entry.schema, []), undefined, "a list without the record's id");
			});
		});

		it("sign in under the owner's name now: renamed between the import's read and its write, or after a pass cut off", async () => {
			await onPis(async (fresh, restored) => {
				const owner = await ownerOf(fresh);
				const browser = await issueOn(fresh, owner.person, owner.name, OWNER, owner.person);
				const record = await exported(fresh);
				const { person: who, name } = await ownerOf(restored);
				// Signed in there already: the rename is told of them before the import, and not again after it.
				const present = await issueOn(restored, who, name, OWNER, who);
				const signIns = await restored.host.get(SignIns, {}, context);
				const store = await thingsStore(restored.host, context);
				const nameNow = async (token = browser.token) => {
					const verified = await signIns.verify(token, context);
					return verified?.kind === "person" ? verified.name : undefined;
				};
				const entry = (await restored.host.registry(RestoreCarryOvers, context)).value.get(NAME)!.value;
				let reads = 0;
				await restored.host.root(async (ctx) => {
					const people = await ctx.get(People, {});
					// The first read answers, then the owner is renamed and their sign-in there is told, before the import.
					const owner = async () => {
						const read = await people.owner({}, ctx);
						if (reads++ === 0) {
							await store.renamePerson({ person: who, name: "Renamed" }, context);
							await eventually(
								() => nameNow(present.token),
								(now) => now === "Renamed",
							);
						}
						return read;
					};
					const racing = {
						get abortSignal() {
							return ctx.abortSignal;
						},
						telemetry: ctx.telemetry,
						value: (key: Parameters<typeof ctx.value>[0]) => ctx.value(key),
						get: async () => ({ owner }),
					} as unknown as typeof ctx;
					await entry.apply(record, racing);
				}, context);
				assert.equal(await nameNow(), "Renamed", "the imported sign-in's name after the race");
				// As a pass leaves it that was cut off between its import and the naming.
				await signIns.named({ persons: [{ person: who, name: "Old" }] }, context);
				await apply(restored, record);
				assert.equal(await nameNow(), "Renamed", "the imported sign-in's name after the pass ran again");
			});
		});

		it("never write again a sign-in revoked after the apply's commit when the pass runs again", async () => {
			await onPis(async (fresh, restored) => {
				const owner = await ownerOf(fresh);
				const browser = await issueOn(fresh, owner.person, owner.name, OWNER, owner.person);
				const kept = await issueOn(fresh, owner.person, owner.name, "radius", "principal-1");
				const record = await exported(fresh);
				await apply(restored, record);
				// The file's checkpoint failed: the record stays, and the owner revokes a carried device meanwhile.
				const restoredOwner = await ownerOf(restored);
				const signIns = await restored.host.get(SignIns, {}, context);
				assert.equal(await signIns.revoke({ person: restoredOwner.person, signIn: browser.signIn }, context), true);
				await apply(restored, record);
				assert.equal(await signIns.verify(browser.token, context), null, "the revoked sign-in stays revoked");
				assert.notEqual(await signIns.verify(kept.token, context), null, "the other carried sign-in kept");
			});
		});
	});
});
