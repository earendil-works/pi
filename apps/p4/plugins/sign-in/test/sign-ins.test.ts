// The sign-ins (`sign-ins.ts`): a token authenticates as a bearer token or as a link's second subprotocol, never by a
// cookie (none is set); a person's sign-ins list in one order, by their last use, the latest first, then by id (also
// two used in one millisecond); a use writes its last use at most once a minute (one write for concurrent uses); a
// revoke ends the token and has the base close the sign-in's links, and refuses another person's sign-in; a cleanup's
// sign-outs end every sign-in of its persons; a sign-in unused for 400 days ends (at its next use, at a restart, or
// while the server runs, its links closed); a URL token works once, only for its path, and not after 60 s; one asked
// to last an hour or a day works for every request for its path within it, then not, and ends with its sign-in; the link
// check closes a link it signed in whose sign-in ended, and leaves other authenticators' links alone.

import assert from "node:assert/strict";
import { createHook } from "node:async_hooks";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference, type SignInId } from "@earendil-works/p4/v1";
import { Authenticators, LinkOpened } from "@earendil-works/p4/v1/server";
import { ids, person } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { SignOuts } from "../../things/contract.server.ts";
import { SignIns } from "../contract.server.ts";
import { URL_TOKEN_MS, URL_TOKEN_PARAM } from "../sign-ins.ts";
import { request, type SignInWorld, signInWorld } from "./support.ts";

let w: SignInWorld;
let signIns: Reference<typeof SignIns>;

beforeEach(async () => {
	w = await signInWorld(context);
	signIns = await w.host.get(SignIns, {}, context);
});

afterEach(() => w.close(context));

/** A person and a sign-in of theirs: its id and token. */
async function signedIn(name = "Ada") {
	const signedInPerson = (await person(w, { name }, context)).person;
	const issued = await signIns.issue(
		{ person: signedInPerson, name, provider: "test", subject: signedInPerson, label: "a browser", kind: "browser" },
		context,
	);
	return { person: signedInPerson, ...issued };
}

/** The status `/_p4/signed-in` (a route that needs a principal) answers `request`. */
const status = async (sent: Request) => (await w.fetch(sent)).status;

describe("a sign-in's token", () => {
	it("authenticates as a bearer token and as a link's subprotocol, never by a cookie, and sets none", async () => {
		const { token, signIn, person } = await signedIn();
		assert.equal(await status(request("/_p4/signed-in", { token })), 200);
		assert.equal(await status(request("/_p4/signed-in", { token, carried: "subprotocol" })), 200);
		assert.equal(await status(request("/_p4/signed-in")), 401);
		// Another port's cookie (a browser sends 127.0.0.1's cookies to every port): anonymous here.
		const withCookie = request("/_p4/signed-in");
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
		assert.equal(await status(request("/_p4/signed-in", { token: ada.token })), 401);
		assert.equal(await status(request("/_p4/signed-in", { token: kim.token })), 200);
		assert.deepEqual(w.closed, [ada.signIn]);
	});

	it("ends with a cleanup's sign-outs: every sign-in of its persons", async () => {
		const ada = await signedIn("Ada");
		const kim = await signedIn("Kim");
		const end = (await w.host.registry(SignOuts, context)).value!;
		await end([ada.person], context);
		assert.equal(await status(request("/_p4/signed-in", { token: ada.token })), 401);
		assert.equal(await status(request("/_p4/signed-in", { token: kim.token })), 200);
		assert.deepEqual(w.closed, [ada.signIn]);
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
		assert.equal(await status(request("/_p4/signed-in", { token })), 401);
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
		assert.deepEqual(w.closed, [signIn]);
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
		assert.deepEqual(w.closed, [unused.signIn]);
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

	it("closes a link whose sign-in ended at its open (the link check)", async () => {
		const ada = await signedIn();
		const hook = (await w.host.registry(LinkOpened, context)).value;
		const authenticators = (await w.host.registry(Authenticators, context)).value;
		/** A link's request as the server sees it: authenticated by the plugin first, then checked at the open. */
		const opened = async () => {
			const sent = request("/chord", { token: ada.token, carried: "subprotocol" });
			const asHttp = { headers: sent.headers, query: new URLSearchParams() } as Parameters<typeof hook>[0];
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

	it("closes a revoked sign-in's link at its open also when a reload of the plugin came between its authentication and its open (Opus)", async () => {
		const ada = await signedIn();
		const sent = request("/chord", { token: ada.token, carried: "subprotocol" });
		const asHttp = { headers: sent.headers, query: new URLSearchParams() } as never;
		// Authenticated by the plugin as it runs now, then the plugin reloads and the sign-in is revoked.
		for (const { authenticate } of (await w.host.registry(Authenticators, context)).value) {
			await authenticate(asHttp, context);
		}
		await w.reload("pi.sign-in", context);
		await (await w.host.get(SignIns, {}, context)).revoke({ person: ada.person, signIn: ada.signIn }, context);
		assert.deepEqual(w.closed, [ada.signIn], "the revoke asked the base to close: nothing was recorded yet");
		// The link opens: the base records it, then the new attempt's check closes it.
		let closed = 0;
		(await w.host.registry(LinkOpened, context)).value(asHttp, () => closed++);
		await eventually(
			() => closed,
			(count) => count === 1,
		);
	});

	it("leaves a link another authenticator signed in to that authenticator (a test server's own sign-ins)", async () => {
		const hook = (await w.host.registry(LinkOpened, context)).value;
		const sent = request("/chord", { token: "not-ours", carried: "subprotocol" });
		let closed = 0;
		hook({ headers: sent.headers, query: new URLSearchParams() } as Parameters<typeof hook>[0], () => closed++);
		assert.equal(closed, 0);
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
		const { url } = await signIns.urlToken({ signIn: ada.signIn, path: "/_p4/signed-in" }, context);
		assert.ok(url.startsWith(`/_p4/signed-in?${URL_TOKEN_PARAM}=`));
		assert.equal(await status(request(url)), 200);
		assert.equal(await status(request(url)), 401, "used up");
		const other = await signIns.urlToken({ signIn: ada.signIn, path: "/elsewhere" }, context);
		const token = other.url.slice(other.url.indexOf("=") + 1);
		assert.equal(await status(request(`/_p4/signed-in?${URL_TOKEN_PARAM}=${token}`)), 401, "another path's");
		const late = await signIns.urlToken({ signIn: ada.signIn, path: "/_p4/signed-in" }, context);
		const after = Date.now() + URL_TOKEN_MS.once;
		t.mock.method(Date, "now", () => after);
		assert.equal(await status(request(late.url)), 401, "expired");
	});

	it("ends with its sign-in", async () => {
		const ada = await signedIn();
		const { url } = await signIns.urlToken({ signIn: ada.signIn, path: "/_p4/signed-in" }, context);
		await signIns.revoke({ person: ada.person, signIn: ada.signIn }, context);
		assert.equal(await status(request(url)), 401);
	});

	for (const [lasts, span] of [
		["hour", "an hour"],
		["day", "a day"],
	] as const) {
		it(`asked to last ${span}, authenticates every request for its path within it, and not after`, async (t: TestContext) => {
			const ada = await signedIn();
			const path = "/_p4/signed-in";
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
			const { url } = await signIns.urlToken({ signIn: ada.signIn, path: "/_p4/signed-in", lasts }, context);
			assert.equal(await status(request(url)), 200);
			await signIns.revoke({ person: ada.person, signIn: ada.signIn }, context);
			assert.equal(await status(request(url)), 401);
		});
	}
});
