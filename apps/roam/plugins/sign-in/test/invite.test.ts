// The invite provider (`invite.ts`, target §10): its page posts the fragment's token with the browser's own sign-in
// as a bearer token when it keeps one; an anonymous browser is asked its name first (the answer `ask` with the
// inviter's note, nothing written), then posts it and gets a new person of that name (trimmed, 1 to 200 characters,
// else 400), put in as the link says and signed in (a token the page keeps, no cookie), the link spent; a browser
// signed in as a person who exists is put in as that person and keeps its sign-in (no token answered, no new
// sign-in); either opens the workspace at its full path from Pi; a one-use link whose new person's sign-in was not
// issued yet signs that same person in on the next post; a refused link answers 403 and writes nothing. The page and
// its post are served under the base routes' old prefix too, the page naming its addresses there.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	INVITE_PATH,
	type Party,
	type PersonId,
	partyKey,
	type Source,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, type TestThings, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { TestArea } from "../../../test/things/kinds.ts";
import { SignIns } from "../contract.server.ts";
import { request, SIGN_IN, type SignInWorld, signInWorld } from "./support.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: SignInWorld;
let store: TestThings;
let family: WorkspaceId;
let pi: WorkspaceId;
let anna: PersonId;

beforeEach(async () => {
	w = await signInWorld(context);
	store = await thingsStore(w.host, context);
	pi = store.pi;
	family = await store.makeWorkspace(
		{ kind: TestArea.name, workspace: pi, name: "Family", input: {}, by: BY },
		context,
	);
	anna = await store.createPerson({ name: "Anna", madeBy: BY }, context);
	const party: Party = { kind: "person", person: anna };
	// An Admin: Share, which making a link takes (and keeps it working).
	await store.setRole({ workspace: family, party, role: "admin", source: BY, by: BY }, context);
});

afterEach(() => w.close(context));

/** The invite address under the base routes' old prefix, served too (`baseRoutes`). */
const OLD_INVITE_PATH = "/_p4/invite/";

/** A trigger failing every new sign-in's row: a sign-in that can't be issued (a full disk, say). */
const FAIL_SIGN_INS = `CREATE TRIGGER fail_sign_ins BEFORE INSERT ON "pi.sign-in.sign-ins:pi.sign-in.sign-ins"
	BEGIN SELECT RAISE(ABORT, 'no sign-in'); END`;

/** A one-use member link into Family, made by Anna with the note "for Leo": its token. */
const link = async () =>
	(
		await store.createInvite(
			{ workspace: family, note: "for Leo", role: "editor", by: { kind: "person", person: anna } },
			context,
		)
	).link;

/** Posts `token` to the invite route with the name a newcomer typed (`name`), signed in with `signIn` when given. */
const post = (token: string, { name, signIn }: { readonly name?: unknown; readonly signIn?: string } = {}) =>
	w.fetch(
		request(INVITE_PATH, {
			method: "POST",
			body: name === undefined ? { token } : { token, name },
			...(signIn === undefined ? {} : { token: signIn }),
		}),
	);

/** The party keys with a role row at Family. */
const putIn = () =>
	w
		.rows("roles")
		.filter((row) => row.at === family)
		.map((row) => row.partyKey);

describe("the invite link's page", () => {
	it("posts the fragment's token to the provider, with the browser's kept sign-in as a bearer token", async () => {
		const page = await w.fetch(request(INVITE_PATH));
		assert.equal(page.status, 200);
		const html = await page.text();
		assert.ok(html.includes("location.hash") && html.includes(JSON.stringify(INVITE_PATH)));
		assert.ok(html.includes("Bearer "));
	});

	it("is served with the token in its path too, which the page reads when there is no fragment", async () => {
		const page = await w.fetch(request(`${INVITE_PATH}inv1.s3cret`));
		assert.equal(page.status, 200);
		const html = await page.text();
		assert.ok(
			html.includes(`location.hash.slice(1) || location.pathname.slice(${JSON.stringify(INVITE_PATH)}.length)`),
		);
	});

	it("has the name form and links the page's stylesheets under its address and its own, served beside it", async () => {
		const html = await (await w.fetch(request(INVITE_PATH))).text();
		assert.ok(html.includes("<form id=join hidden>") && html.includes("Your name"));
		for (const href of [`${INVITE_PATH}tokens.css`, `${INVITE_PATH}fonts/elanor/niphra-sans.css`, "link.css"]) {
			assert.ok(html.includes(`<link rel="stylesheet" href="${href}">`), href);
		}
		const sheet = await w.fetch(request(`${INVITE_PATH}link.css`));
		assert.equal(sheet.status, 200);
		assert.equal(sheet.headers.get("content-type"), "text/css; charset=utf-8");
		assert.ok((await sheet.text()).includes("var(--semantic-color-background-canvas)"));
	});

	it("is served under the old prefix too, naming its post, its token's path and its stylesheets there", async () => {
		const html = await (await w.fetch(request(`${OLD_INVITE_PATH}inv1.s3cret`))).text();
		assert.ok(html.includes(`location.pathname.slice(${JSON.stringify(OLD_INVITE_PATH)}.length)`));
		assert.ok(html.includes(`fetch(${JSON.stringify(OLD_INVITE_PATH)}, { method: 'POST'`));
		assert.ok(html.includes(`<link rel="stylesheet" href="${OLD_INVITE_PATH}tokens.css">`));
		assert.equal((await w.fetch(request(`${OLD_INVITE_PATH}link.css`))).status, 200);
		const posted = await w.fetch(request(OLD_INVITE_PATH, { method: "POST", body: { token: await link() } }));
		assert.deepEqual(await posted.json(), { ask: { note: "for Leo" } });
	});
});

describe("a refused link names its reason", () => {
	/** The answer to posting `token` (as a newcomer named Leo): its status and body. */
	const refusal = async (token: string) => {
		const answer = await post(token, { name: "Leo" });
		return { status: answer.status, body: await answer.json() };
	};

	it("answers 403 with invalid, expired, inviter", async (t) => {
		assert.deepEqual(await refusal("nope.nope"), { status: 403, body: { refused: "invalid" } }, "no such link");
		// Anna no longer Admin (no Share): her links say she may no longer invite.
		const member = await link();
		await store.setRole(
			{ workspace: family, party: { kind: "person", person: anna }, role: "editor", source: BY, by: BY },
			context,
		);
		assert.deepEqual(await refusal(member), { status: 403, body: { refused: "inviter" } }, "the inviter");
		// Expired: said so, and still said so after.
		const { link: short } = await store.createInvite(
			{
				workspace: family,
				role: "editor",
				expires: 60_000,
				by: { kind: "plugin", plugin: ids.plugin("test.maker") },
			},
			context,
		);
		const later = Date.now() + 60_001;
		t.mock.method(Date, "now", () => later);
		assert.deepEqual(await refusal(short), { status: 403, body: { refused: "expired" } }, "expired");
		assert.deepEqual(await refusal(short), { status: 403, body: { refused: "expired" } }, "still expired");
	});

	it("answers 403 with gone while its workspace is out of the tree (archived)", async () => {
		const token = await link();
		await store.setArchived({ parent: pi, workspace: family, archived: true }, context);
		assert.deepEqual(await refusal(token), { status: 403, body: { refused: "gone" } }, "gone");
	});
});

describe("a refused link in a browser still signed in", () => {
	it("names the person besides the reason: a spent link, an expired one", async (t) => {
		const leo = await store.createPerson({ name: "Leo", madeBy: BY }, context);
		const kept = await (await w.host.get(SignIns, {}, context)).issue(
			{ person: leo, name: "Leo", provider: "test", subject: leo, label: "t", kind: "browser" },
			context,
		);
		const refusal = async (token: string) => {
			const answer = await post(token, { signIn: kept.token });
			return { status: answer.status, body: await answer.json() };
		};
		const token = await link();
		assert.equal((await post(token, { name: "Mia" })).status, 200);
		assert.deepEqual(
			await refusal(token),
			{ status: 403, body: { refused: "invalid", signedIn: "Leo" } },
			"a refused invite names the person still signed in",
		);
		const { link: short } = await store.createInvite(
			{ workspace: family, role: "editor", expires: 60_000, by: { kind: "person", person: anna } },
			context,
		);
		const later = Date.now() + 60_001;
		t.mock.method(Date, "now", () => later);
		assert.deepEqual(await refusal(short), { status: 403, body: { refused: "expired", signedIn: "Leo" } });
		assert.ok(!putIn().includes(partyKey({ kind: "person", person: leo })), "Leo is not put in");
	});
});

describe("the newcomer's name", () => {
	it("an anonymous post without a name is asked for one, offered the note: nothing written, no sign-in", async () => {
		const token = await link();
		const persons = w.rows("persons").length;
		const answer = await post(token);
		assert.equal(answer.status, 200);
		assert.deepEqual(await answer.json(), { ask: { note: "for Leo" } });
		assert.equal(w.rows("persons").length, persons);
		assert.deepEqual(
			w.rows("invites").map((row) => row.redeemedBy),
			[""],
		);
	});

	it("makes the person with the name posted, trimmed", async () => {
		const token = await link();
		const answer = await post(token, { name: "  Leonardo " });
		assert.equal(answer.status, 200);
		const body = (await answer.json()) as { token: string };
		const principal = await (await w.host.get(SignIns, {}, context)).verify(body.token, context);
		assert.equal(principal?.kind === "person" ? principal.name : undefined, "Leonardo");
		assert.equal(w.rows("persons").filter((row) => row.name === "Leonardo").length, 1);
	});

	it("never asks a browser signed in as a person: it joins as themself", async () => {
		const leo = await store.createPerson({ name: "Leo", madeBy: BY }, context);
		const kept = await (await w.host.get(SignIns, {}, context)).issue(
			{ person: leo, name: "Leo", provider: "test", subject: leo, label: "t", kind: "browser" },
			context,
		);
		const answer = await post(await link(), { signIn: kept.token });
		assert.deepEqual(await answer.json(), { open: `/w/${pi}/${family}` });
		assert.ok(putIn().includes(partyKey({ kind: "person", person: leo })));
	});

	it("answers 400 to a name that is no text, blank, or over 200 characters: nothing written", async () => {
		const token = await link();
		const persons = w.rows("persons").length;
		for (const [name, why] of [
			[42, "a number"],
			[null, "null"],
			["   ", "a blank name"],
			["x".repeat(201), "201 characters"],
		] as const) {
			assert.equal((await post(token, { name })).status, 400, `${why} is refused`);
		}
		assert.equal(w.rows("persons").length, persons);
		assert.equal((await post(token, { name: ` ${"x".repeat(200)} ` })).status, 200, "200 once trimmed");
	});
});

describe("redeeming through the provider", () => {
	it("signs an anonymous browser in as a new person put in, without a cookie; the link is spent", async () => {
		const token = await link();
		const answer = await post(token, { name: "Leo" });
		assert.equal(answer.status, 200);
		assert.equal(answer.headers.get("set-cookie"), null);
		const body = (await answer.json()) as { token: string; open: string };
		assert.equal(body.open, `/w/${pi}/${family}`);
		const principal = await (await w.host.get(SignIns, {}, context)).verify(body.token, context);
		assert.ok(principal?.kind === "person");
		assert.ok(putIn().includes(partyKey({ kind: "person", person: principal.person })));
		assert.partialDeepStrictEqual(
			w.rows("invites"),
			[{ used: 1, redeemedBy: "" }],
			"spent: kept, used up and unmarked",
		);
		assert.equal((await post(token, { name: "Leo" })).status, 403, "used up");
	});

	it("puts a browser signed in as a person in as themself; it keeps its sign-in, no new one is issued", async () => {
		const leo = await store.createPerson({ name: "Leo", madeBy: BY }, context);
		const signIns = await w.host.get(SignIns, {}, context);
		const kept = await signIns.issue(
			{ person: leo, name: "Leo", provider: "test", subject: leo, label: "t", kind: "browser" },
			context,
		);
		const answer = await post(await link(), { name: "Someone", signIn: kept.token });
		assert.equal(w.rows("persons").filter((row) => row.name === "Someone").length, 0, "the name posted unused");
		assert.equal(answer.status, 200);
		assert.deepEqual(await answer.json(), { open: `/w/${pi}/${family}` });
		assert.ok(putIn().includes(partyKey({ kind: "person", person: leo })));
		assert.equal((await signIns.rows.ofPersonByLastUse.page({ person: leo }, 10, context)).items.length, 1);
		assert.equal(w.rows("persons").filter((row) => row.name === "Leo").length, 1, "no second Leo");
	});

	it("signs in the person a one-use link made before its sign-in was issued, and makes no other", async () => {
		const token = await link();
		const made = await store.redeemInvite({ link: token, name: "Leo" }, context);
		assert.equal(made.kind, "made");
		const answer = await post(token);
		assert.equal(answer.status, 200);
		const body = (await answer.json()) as { token: string };
		const principal = await (await w.host.get(SignIns, {}, context)).verify(body.token, context);
		assert.equal(
			principal?.kind === "person" ? principal.person : undefined,
			made.kind === "made" ? made.person : "",
		);
		assert.equal(w.rows("persons").filter((row) => row.name === "Leo").length, 1);
	});

	it("two completions of a one-use link at once: one signs in and keeps it, the other is refused", async () => {
		const token = await link();
		const answers = await Promise.all([post(token, { name: "Leo" }), post(token, { name: "Leo" })]);
		assert.deepEqual(answers.map((answer) => answer.status).sort(), [200, 403]);
		const person = ids.person(String(w.rows("persons").find((row) => row.name === "Leo")!.person));
		assert.equal(w.rows("persons").filter((row) => row.name === "Leo").length, 1);
		const signIns = await w.host.get(SignIns, {}, context);
		assert.equal((await signIns.rows.ofPersonByLastUse.page({ person }, 10, context)).items.length, 1);
		assert.partialDeepStrictEqual(
			w.rows("invites"),
			[{ used: 1, redeemedBy: "" }],
			"spent once: kept, used up and unmarked",
		);
	});

	it("a retry once restarted after a failed sign-in signs the same person in: nothing was spent", async () => {
		const token = await link();
		const signIns = await w.host.get(SignIns, {}, context);
		await signIns.rows.all.page({}, 1, context);
		const database = new DatabaseSync(w.path);
		try {
			database.exec(FAIL_SIGN_INS);
			assert.equal(
				await post(token, { name: "Leo" }).then(
					(r) => r.ok,
					() => false,
				),
				false,
			);
			assert.equal(w.rows("invites").length, 1, "still there, marked");
			database.exec("DROP TRIGGER fail_sign_ins");
		} finally {
			database.close();
		}
		// A store failure breaks the sign-ins' object until its plugin starts again (a restart, here a reload).
		await w.reload(SIGN_IN.name, context);
		const answer = await post(token);
		assert.equal(answer.status, 200);
		assert.equal(w.rows("persons").filter((row) => row.name === "Leo").length, 1);
		assert.partialDeepStrictEqual(
			w.rows("invites"),
			[{ used: 1, redeemedBy: "" }],
			"spent: kept, used up and unmarked",
		);
	});

	it("revokes a one-use completion's sign-in when its spend fails: no device is left signed in (Astra)", async () => {
		const token = await link();
		const database = new DatabaseSync(w.path);
		try {
			// The spend keeps the row and unmarks it with a put, an `INSERT OR REPLACE` no update trigger sees: the insert of
			// the unmarked row fails, the redemption's (marking it) goes through.
			database.exec(
				`CREATE TRIGGER fail_spend BEFORE INSERT ON "pi.things.store:pi.things.invites"
				WHEN NEW."redeemedBy" = '' BEGIN SELECT RAISE(ABORT, 'no spend'); END`,
			);
			assert.equal(
				await post(token, { name: "Leo" }).then(
					(r) => r.ok,
					() => false,
				),
				false,
			);
		} finally {
			database.close();
		}
		const person = ids.person(String(w.rows("persons").find((row) => row.name === "Leo")!.person));
		assert.partialDeepStrictEqual(
			w.rows("invites"),
			[{ redeemedBy: person }],
			"still marked: a retry signs the same person in",
		);
		const signIns = await w.host.get(SignIns, {}, context);
		assert.equal((await signIns.rows.ofPersonByLastUse.page({ person }, 10, context)).items.length, 0);
	});

	it("a several-use link's failed sign-in leaves a person with none; a retry is a new person (accepted)", async () => {
		const { link: token } = await store.createInvite(
			{ workspace: family, role: "editor", uses: "unlimited", by: { kind: "person", person: anna } },
			context,
		);
		const signIns = await w.host.get(SignIns, {}, context);
		await signIns.rows.all.page({}, 1, context);
		const database = new DatabaseSync(w.path);
		try {
			database.exec(FAIL_SIGN_INS);
			assert.equal(
				await post(token, { name: "Fan" }).then(
					(r) => r.ok,
					() => false,
				),
				false,
			);
			database.exec("DROP TRIGGER fail_sign_ins");
		} finally {
			database.close();
		}
		await w.reload(SIGN_IN.name, context);
		assert.equal((await post(token, { name: "Fan" })).status, 200);
		assert.equal(
			w.rows("persons").filter((row) => row.name === "Fan").length,
			2,
			"each post a distinct person, the failed one's kept without a sign-in",
		);
	});

	it("the sign-in plugin reloaded between redemption and sign-in: the next post signs them in", async () => {
		const token = await link();
		const made = await store.redeemInvite({ link: token, name: "Leo" }, context);
		assert.equal(made.kind, "made");
		await w.reload(SIGN_IN.name, context);
		const answer = await post(token);
		assert.equal(answer.status, 200);
		const body = (await answer.json()) as { token: string };
		const principal = await (await w.host.get(SignIns, {}, context)).verify(body.token, context);
		assert.equal(
			principal?.kind === "person" ? principal.person : undefined,
			made.kind === "made" ? made.person : "",
		);
		assert.equal(w.rows("persons").filter((row) => row.name === "Leo").length, 1);
	});

	it("answers 403 to a wrong token or body, or a link whose maker lost Share: nothing written", async () => {
		const token = await link();
		const persons = w.rows("persons").length;
		assert.equal((await post(`${token}x`, { name: "Leo" })).status, 403);
		assert.equal((await w.fetch(request(INVITE_PATH, { method: "POST", body: { nope: 1 } }))).status, 403);
		await store.setRole(
			{ workspace: family, party: { kind: "person", person: anna }, role: "editor", source: BY, by: BY },
			context,
		);
		assert.equal((await post(token)).status, 403, "asking");
		assert.equal((await post(token, { name: "Leo" })).status, 403);
		assert.equal(w.rows("persons").length, persons);
		assert.equal(w.rows("invites").length, 1);
	});
});

describe("a link to one thing", () => {
	// Astra, step 2 round 1, must 2: the answer named the link's workspace, where a guest of the thing alone is denied.
	it("opens its thing at its home, also for a link made below it, and answers gone while it isn't there", async () => {
		const plan = await store.make(
			{ workspace: family, kind: ids.kind("test.board"), name: "Plan", input: {}, by: BY },
			context,
		);
		const by: Source = { kind: "person", person: anna };
		const { link } = await store.createInvite({ workspace: family, target: plan, role: "viewer", by }, context);
		const opened = async (token: string) =>
			((await (await post(token, { name: "Leo" })).json()) as { open: string }).open;
		assert.equal(await opened(link), `/w/${pi}/${family}/t/${plan}`);
		// Made from a workspace below the thing's home: it opens at the home all the same.
		const kids = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: family, name: "Kids", input: {}, by: BY },
			context,
		);
		const below = await store.createInvite({ workspace: kids, target: plan, role: "viewer", uses: 3, by }, context);
		assert.equal(await opened(below.link), `/w/${pi}/${family}/t/${plan}`);
		// Hidden at the link's workspace: not available there, refused as gone and kept (showing it brings it back).
		await store.setSwitch({ workspace: kids, item: { kind: "thing", thing: plan }, shown: false }, context);
		const answer = await post(below.link, { name: "Mia" });
		assert.deepEqual([answer.status, await answer.json()], [403, { refused: "gone" }]);
		await store.setSwitch({ workspace: kids, item: { kind: "thing", thing: plan }, shown: true }, context);
		assert.equal(await opened(below.link), `/w/${pi}/${family}/t/${plan}`);
	});
});
