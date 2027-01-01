// The relays' identities (`relayed.ts`, `RelayedIdentities`) on Pi Roam's real server, with a test relay that names
// them (`test/plugins/relayed-probe`) and one that does not (`test/plugins/relay-probe`). The relay's route signs in
// the owner, and the person with a relayed identity when they have a role; a known or unknown identity without one is
// told whom to ask, a joining identity, no identity, a request not relayed or another relay's are refused. On a relayed
// request a token is honoured only when its sign-in is of the identity the relay names (Rule 2); a relay without
// identities, and a request not relayed, keep every token. Signing out through the relay names where the page leaves.
// An invite redeemed on a relayed request is for the identity the relay names: a joiner becomes a newcomer with its
// identity (asked a name first), a joining identity someone has joins as that person (the relay told before the
// answer), and the owner or no identity is refused. Its page draws its words centred in the page's colours before
// any stylesheet arrives (an inline style its CSP allows by hash). An admission (an identity that lasts as long as its sign-ins) is signed in again by the route only while one
// of its sign-ins lives. An icon on a home screen (`home-screen.ts`) gets no start through the relay, and one without a
// sign-in goes on to the relay's route.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	HOME_SCREEN_PATH,
	INVITE_PATH,
	type PersonId,
	SIGN_OUT_PATH,
	until,
} from "@earendil-works/pi-roam/v1";
import { ids, owner, type TestServer, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import {
	RELAY_HEADER as OTHER_RELAY_HEADER,
	SECRET as OTHER_SECRET,
} from "../../../test/plugins/relay-probe/server.ts";
import {
	ADMISSION_PROVIDER,
	IDENTITY_HEADER,
	JOINED_PATH,
	LEAVE,
	PROVIDER,
	RELAY_HEADER,
	ROUTE,
	SECRET,
	SUBJECT_HEADER,
} from "../../../test/plugins/relayed-probe/server.ts";
import { SignInFlow, SignIns } from "../contract.server.ts";
import { MySignIns } from "../contract.ts";

const plugin = (name: string) => fileURLToPath(new URL(`../../../test/plugins/${name}/`, import.meta.url));

let t: TestServer;

before(async () => {
	t = await testServer({ plugins: [plugin("probe"), plugin("relay-probe"), plugin("relayed-probe")] }, context);
});

after(() => t?.close(context));

/** The route's path. */
const ROUTE_PATH = `/_pi-roam/sign-in/${ROUTE}/`;

/** Who stands behind a request: as the relay names someone, through the other relay, or not relayed. */
type Via =
	| {
			readonly kind: "relayed";
			readonly identity: "owner" | "identity" | "admission" | "joining" | "joiner";
			readonly subject: string;
	  }
	| { readonly kind: "relayed-anonymous" }
	| { readonly kind: "other-relay" }
	| { readonly kind: "direct" };

const AS_OWNER: Via = { kind: "relayed", identity: "owner", subject: "owner-1" };

/** The headers of a request `via`, carrying `token` (none: no sign-in). */
function headersOf(via: Via, token?: string): Record<string, string> {
	const headers: Record<string, string> = token === undefined ? {} : { authorization: `Bearer ${token}` };
	switch (via.kind) {
		case "relayed":
			return {
				...headers,
				"x-forwarded-for": "203.0.113.9",
				[RELAY_HEADER]: SECRET,
				[IDENTITY_HEADER]: via.identity,
				[SUBJECT_HEADER]: via.subject,
			};
		case "relayed-anonymous":
			return { ...headers, "x-forwarded-for": "203.0.113.9", [RELAY_HEADER]: SECRET };
		case "other-relay":
			return { ...headers, "x-forwarded-for": "203.0.113.9", [OTHER_RELAY_HEADER]: OTHER_SECRET };
		case "direct":
			return headers;
	}
}

/** `method` of `path` on the server `via`, carrying `token` and `body` (JSON). */
const call = (method: string, path: string, via: Via, token?: string, body?: unknown) =>
	fetch(`http://127.0.0.1:${t.port}${path}`, {
		method,
		headers: { ...headersOf(via, token), ...(body === undefined ? {} : { "content-type": "application/json" }) },
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
	});

/** The route's post `via`: its status and answer. */
async function signIn(via: Via): Promise<{ status: number; answer: unknown }> {
	const response = await call("POST", ROUTE_PATH, via);
	return { status: response.status, answer: await response.json().catch(() => null) };
}

/** A token the route's post `via` answered with. */
async function tokenOf(via: Via): Promise<string> {
	const { status, answer } = await signIn(via);
	assert.equal(status, 200);
	return (answer as { token: string }).token;
}

/** Who `token` is on a request `via`: the probe's answer, or the status when it refused. */
async function principal(via: Via, token: string): Promise<unknown> {
	const response = await call("GET", "/_probe/principal", via, token);
	return response.status === 200 ? ((await response.json()) as { person?: string }).person : response.status;
}

/** Makes a person `name` with identity `subject` of the relay's provider, with a viewer role at Pi when `role`. */
async function enrolled(subject: string, name: string, role: boolean): Promise<PersonId> {
	const flow = await t.host.get(SignInFlow, {}, context);
	const source = { plugin: ids.plugin("roam-test-relayed-probe"), provider: PROVIDER, scope: subject };
	await flow.syncPeople({ source, members: [{ subject, name }] }, context);
	const store = await thingsStore(t.host, context);
	const person = (await store.persons(context)).find((row) => row.name === name)?.person;
	assert.ok(person !== undefined);
	if (role) {
		const by = { kind: "person", person: (await owner(t, context)).person } as const;
		const party = { kind: "person", person } as const;
		await store.setRole({ workspace: store.pi, party, role: "viewer", source: by, by }, context);
	}
	return person;
}

describe("the relay's sign-in route", () => {
	it("serves its page to the owner and an identity, and to no one else", async () => {
		for (const via of [AS_OWNER, { kind: "relayed", identity: "identity", subject: "usr-x" } as const]) {
			assert.equal((await call("GET", ROUTE_PATH, via)).status, 200, JSON.stringify(via));
		}
		const refused: Via[] = [
			{ kind: "relayed", identity: "joining", subject: "usr-x" },
			{ kind: "relayed-anonymous" },
			{ kind: "other-relay" },
			{ kind: "direct" },
		];
		for (const via of refused) {
			assert.equal((await call("GET", ROUTE_PATH, via)).status, 403, `GET ${JSON.stringify(via)}`);
			assert.equal((await signIn(via)).status, 403, `POST ${JSON.stringify(via)}`);
		}
	});

	it("draws its words centred in the page's colours before any stylesheet: its inline style, allowed by its hash", async () => {
		const response = await call("GET", ROUTE_PATH, AS_OWNER);
		const html = await response.text();
		const style = /<style>([^<]*)<\/style>/.exec(html)?.[1];
		assert.ok(style !== undefined, "an inline stylesheet");
		assert.ok(html.indexOf("<style>") < html.indexOf("<p id=status>"), "before the words");
		assert.ok(html.indexOf("<p id=status>") < html.indexOf('<link rel="stylesheet"'), "the words before the links");
		assert.match(style, /place-items:center/);
		assert.match(style, /prefers-color-scheme:dark/);
		assert.match(html, /<meta name="color-scheme" content="light dark">/);
		const hash = `'sha256-${createHash("sha256").update(style).digest("base64")}'`;
		const styles = /style-src ([^;]*)/.exec(response.headers.get("content-security-policy") ?? "")?.[1] ?? "";
		assert.ok(styles.split(" ").includes(hash), `the CSP allows it (${styles})`);
	});

	it("signs the owner in as the machine's owner", async () => {
		const token = await tokenOf(AS_OWNER);
		assert.equal(await principal(AS_OWNER, token), (await owner(t, context)).person);
	});

	it("signs in the person with the identity when they have a role", async () => {
		const ada = await enrolled("usr-ada", "Ada", true);
		const via: Via = { kind: "relayed", identity: "identity", subject: "usr-ada" };
		assert.equal(await principal(via, await tokenOf(via)), ada);
	});

	it("tells an identity without a role, or unknown, whom to ask, and leaves no sign-in", async () => {
		const refused = { refused: "no-access", owner: (await owner(t, context)).name };
		const unknown = await signIn({ kind: "relayed", identity: "identity", subject: "usr-nobody" });
		assert.deepEqual(unknown, { status: 403, answer: refused });
		const bob = await enrolled("usr-bob", "Bob", false);
		assert.deepEqual(await signIn({ kind: "relayed", identity: "identity", subject: "usr-bob" }), {
			status: 403,
			answer: refused,
		});
		await t.host.root(
			async (ctx) => {
				const { rows } = await until((await ctx.get(MySignIns, {})).list, () => true, ctx);
				assert.deepEqual(rows, [], "the sign-in made before the role check is ended");
			},
			context,
			{ principal: { kind: "person", person: bob, name: "Bob" } },
		);
	});
});

describe("an icon on a home screen", () => {
	it("gets no start through the relay, where a start's sign-in counts for nothing", async () => {
		const start = (via: Via, token: string) => call("POST", `${HOME_SCREEN_PATH}start`, via, token, {});
		const relayed = await start(AS_OWNER, await tokenOf(AS_OWNER));
		assert.deepEqual([relayed.status, await relayed.json()], [200, {}], "a start it has no use for");
		const me = await owner(t, context);
		const signIns = await t.host.get(SignIns, {}, context);
		const own = await signIns.issue({ ...me, provider: "x", subject: "x", label: "", kind: "browser" }, context);
		const direct = (await (await start({ kind: "direct" }, own.token)).json()) as { readonly start?: string };
		assert.equal(typeof direct.start, "string");
		assert.equal((await start(AS_OWNER, own.token)).status, 403, "no sign-in there");
	});

	it("goes on to the relay's sign-in when it has none, and elsewhere says how to get one that has", async () => {
		const open = (via: Via, path = `${HOME_SCREEN_PATH}open`) =>
			fetch(`http://127.0.0.1:${t.port}${path}`, { headers: headersOf(via), redirect: "manual" });
		const relayed = await open(AS_OWNER);
		assert.deepEqual([relayed.status, relayed.headers.get("location")], [302, ROUTE_PATH]);
		for (const via of [
			{ kind: "direct" },
			{ kind: "other-relay" },
			{ kind: "relayed-anonymous" },
			{ kind: "relayed", identity: "joining", subject: "usr-x" },
		] as const)
			assert.equal((await open(via)).status, 200, JSON.stringify(via));
	});
});

describe("a token on a relayed request (Rule 2)", () => {
	it("is honoured only under the identity its sign-in is of", async () => {
		const cy = await enrolled("usr-cy", "Cy", true);
		const asCy: Via = { kind: "relayed", identity: "identity", subject: "usr-cy" };
		const ownerToken = await tokenOf(AS_OWNER);
		const cyToken = await tokenOf(asCy);
		assert.equal(await principal(asCy, ownerToken), 401, "the owner's token under Cy's identity");
		assert.equal(await principal(AS_OWNER, cyToken), 401, "Cy's token under the owner's identity");
		assert.equal(await principal({ kind: "relayed", identity: "owner", subject: "owner-2" }, ownerToken), 401);
		assert.equal(await principal({ kind: "relayed-anonymous" }, cyToken), 401, "under no identity");
		assert.equal(await principal({ kind: "direct" }, cyToken), cy, "not relayed");
		assert.equal(await principal({ kind: "other-relay" }, cyToken), cy, "a relay without identities");
	});
});

describe("signing out through the relay", () => {
	it("names where the page leaves to; through another relay it answers 204", async () => {
		const relayed = await call("POST", SIGN_OUT_PATH, AS_OWNER, await tokenOf(AS_OWNER));
		assert.equal(relayed.status, 200);
		assert.deepEqual(await relayed.json(), { leave: LEAVE });
		const other = await call("POST", SIGN_OUT_PATH, { kind: "other-relay" }, await tokenOf(AS_OWNER));
		assert.equal(other.status, 204);
	});
});

describe("redeeming an invite on a relayed request", () => {
	/** A link to Pi for any number of uses, giving a viewer role, made by the owner: its token. */
	async function link(): Promise<string> {
		const store = await thingsStore(t.host, context);
		const by = { kind: "person", person: (await owner(t, context)).person } as const;
		return (await store.createInvite({ workspace: store.pi, role: "viewer", uses: "unlimited", by }, context)).link;
	}

	/** The invite post `via` with `body`: its status and answer. */
	async function redeem(via: Via, body: object): Promise<{ status: number; answer: Record<string, unknown> }> {
		const response = await call("POST", INVITE_PATH, via, undefined, body);
		return { status: response.status, answer: (await response.json().catch(() => null)) as Record<string, unknown> };
	}

	/** A joiner's redemption of `token`, named `name`, on the request of admission `admission`: the token answered. */
	async function joined(token: string, admission: string, name: string): Promise<string> {
		const { status, answer } = await redeem(
			{ kind: "relayed", identity: "joiner", subject: admission },
			{ token, name },
		);
		assert.equal(status, 200, JSON.stringify(answer));
		assert.equal(typeof answer.token, "string");
		return answer.token as string;
	}

	it("makes a joiner a newcomer with the identity of the request that named them, asking a name first", async () => {
		const token = await link();
		const asked = await redeem({ kind: "relayed", identity: "joiner", subject: "adm-page" }, { token });
		assert.deepEqual(asked, { status: 200, answer: { ask: { note: "" } } });
		const signIn = await joined(token, "adm-1", "Eve");
		const flow = await t.host.get(SignInFlow, {}, context);
		const eve = await flow.personOf({ provider: ADMISSION_PROVIDER, subject: "adm-1" }, context);
		assert.ok(eve !== null, "the identity of the post's request is the newcomer's");
		assert.equal(await flow.personOf({ provider: ADMISSION_PROVIDER, subject: "adm-page" }, context), null);
		assert.equal(await principal({ kind: "relayed", identity: "admission", subject: "adm-1" }, signIn), eve);
		assert.equal(await principal({ kind: "relayed", identity: "admission", subject: "adm-2" }, signIn), 401);
	});

	it("joins a joining identity someone has as that person, asking no name", async () => {
		const fay = await enrolled("usr-fay", "Fay", false);
		const { status, answer } = await redeem(
			{ kind: "relayed", identity: "joining", subject: "usr-fay" },
			{
				token: await link(),
			},
		);
		assert.equal(status, 200, JSON.stringify(answer));
		const asFay: Via = { kind: "relayed", identity: "identity", subject: "usr-fay" };
		assert.equal(await principal(asFay, answer.token as string), fay);
		const joined = await (await call("GET", JOINED_PATH, { kind: "direct" })).json();
		assert.deepEqual(
			(joined as { subject: string }[]).filter(({ subject }) => subject === "usr-fay"),
			[{ kind: "joining", provider: PROVIDER, subject: "usr-fay" }],
			"the relay was told",
		);
		assert.equal(await principal(asFay, await tokenOf(asFay)), fay, "with the link's role the route signs her in");
	});

	it("refuses the owner and a request naming no one: nothing written", async () => {
		const token = await link();
		const store = await thingsStore(t.host, context);
		const before = (await store.persons(context)).length;
		for (const via of [AS_OWNER, { kind: "relayed-anonymous" } as const]) {
			const { status } = await redeem(via, { token, name: "Gus" });
			assert.equal(status, 403, JSON.stringify(via));
		}
		assert.equal((await store.persons(context)).length, before);
	});

	it("signs no admission in again whose last sign-in ended as the new one was made", async () => {
		await joined(await link(), "adm-race", "Ida");
		const asIda: Via = { kind: "relayed", identity: "admission", subject: "adm-race" };
		// Its sign-ins ended (signed out, End sign-ins) between the route's check and its issue: as the new row is written.
		const database = new DatabaseSync(join(t.dataDir, "server", "store.sqlite"));
		try {
			database.exec(`CREATE TRIGGER end_admission AFTER INSERT ON "pi.sign-in.sign-ins:pi.sign-in.sign-ins"
				WHEN NEW.subject = 'adm-race'
				BEGIN DELETE FROM "pi.sign-in.sign-ins:pi.sign-in.sign-ins"
					WHERE subject = 'adm-race' AND "signIn" != NEW."signIn"; END`);
		} finally {
			database.close();
		}
		assert.equal((await signIn(asIda)).status, 403, "the sign-in made as its admission ended stands");
		const signIns = await t.host.get(SignIns, {}, context);
		const left = await signIns.rows.ofIdentity.page(
			{ provider: ADMISSION_PROVIDER, subject: "adm-race" },
			5,
			context,
		);
		assert.deepEqual(left.items, [], "none left");
	});

	it("signs an admission in again only while one of its sign-ins lives", async () => {
		const first = await joined(await link(), "adm-3", "Hal");
		const asHal: Via = { kind: "relayed", identity: "admission", subject: "adm-3" };
		const again = await tokenOf(asHal);
		const signIns = await t.host.get(SignIns, {}, context);
		for (const token of [first, again]) {
			assert.equal((await call("POST", SIGN_OUT_PATH, asHal, token)).status, 200);
			assert.equal(await signIns.verify(token, context), null);
		}
		// Checked before anything is written: a sign-in of it written (and then revoked) fails here.
		const database = new DatabaseSync(join(t.dataDir, "server", "store.sqlite"));
		try {
			database.exec(`CREATE TRIGGER no_ended_admission BEFORE INSERT ON "pi.sign-in.sign-ins:pi.sign-in.sign-ins"
				WHEN NEW.subject = 'adm-3' BEGIN SELECT RAISE(ABORT, 'written'); END`);
		} finally {
			database.close();
		}
		assert.equal((await signIn(asHal)).status, 403, "the route makes no sign-in of an ended admission");
		const { status } = await redeem(asHal, { token: await link() });
		assert.equal(status, 403, "nor does a link");
	});
});
