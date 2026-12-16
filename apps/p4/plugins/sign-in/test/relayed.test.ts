// The relays' identities (`relayed.ts`, `RelayedIdentities`) on p4's real server, with a test relay that names them
// (`test/plugins/relayed-probe`) and one that does not (`test/plugins/relay-probe`). The relay's route signs in the
// owner, and the person with a relayed identity when they have a role; a known or unknown identity without one is told
// whom to ask, a joining identity, no identity, a request not relayed or another relay's are refused. On a relayed
// request a token is honoured only when its sign-in is of the identity the relay names (Rule 2); a relay without
// identities, and a request not relayed, keep every token. Signing out through the relay names where the page leaves.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type PersonId, SIGN_OUT_PATH, until } from "@earendil-works/p4/v1";
import { ids, owner, type TestServer, testServer, thingsStore } from "@earendil-works/p4/v1/testing";
import {
	RELAY_HEADER as OTHER_RELAY_HEADER,
	SECRET as OTHER_SECRET,
} from "../../../test/plugins/relay-probe/server.ts";
import {
	IDENTITY_HEADER,
	LEAVE,
	PROVIDER,
	RELAY_HEADER,
	ROUTE,
	SECRET,
	SUBJECT_HEADER,
} from "../../../test/plugins/relayed-probe/server.ts";
import { SignInFlow } from "../contract.server.ts";
import { MySignIns } from "../contract.ts";

const plugin = (name: string) => fileURLToPath(new URL(`../../../test/plugins/${name}/`, import.meta.url));

let t: TestServer;

before(async () => {
	t = await testServer({ plugins: [plugin("probe"), plugin("relay-probe"), plugin("relayed-probe")] }, context);
});

after(() => t?.close(context));

/** The route's path. */
const ROUTE_PATH = `/_p4/sign-in/${ROUTE}/`;

/** Who stands behind a request: as the relay names someone, through the other relay, or not relayed. */
type Via =
	| { readonly kind: "relayed"; readonly identity: "owner" | "identity" | "joining"; readonly subject: string }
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

/** `method` of `path` on the server `via`, carrying `token`. */
const call = (method: string, path: string, via: Via, token?: string) =>
	fetch(`http://127.0.0.1:${t.port}${path}`, { method, headers: headersOf(via, token) });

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
	const source = { plugin: ids.plugin("p4-test-relayed-probe"), provider: PROVIDER, scope: subject };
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
