// The host link's relayed identities (`remote-identities.ts`, over `remote-mark.ts`) on Pi Roam's real server against a
// fake relay (`remote-world.ts`), through the sign-in plugin's route for them (`/_pi-roam/sign-in/radius/`): a relayed
// visit signs the owner in (its page, then its post), also at the route's old address Radius's shell still opens
// (`/_p4/sign-in/radius/`); a Radius user signs in as the person with their roster identity
// when that person has a role, else is told whom to ask; a request not relayed is refused, also one carrying marks or
// forwarded without the secret. A token is honoured only under the identity it was issued to (Rule 2), and signing out
// through the relay names where the page leaves to. Signing in as the owner does not take over a roster member's
// identity or erase their direct grants. The owner's `/chord` link ends when the host link drops.
// A link followed without an account: the invite page and its post reach Pi Roam under the join prefix as an anonymous
// joiner (nothing else does); the post that signs a newcomer in admits its own channel's id (`x-radius-admit`), never
// the page's or the asking post's; the guest of that admission is signed in by the token, another guest is not; the
// access report names the admission while its sign-in lives; once it ended the route makes no sign-in of it again.
// A link followed with a Radius account (a join grant): redeemed for the user's roster identity, asking no name, and
// answered only once Radius took the access report naming them; a user unknown here is asked a name and becomes a
// person with their Radius identity.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	INVITE_PATH,
	LINK_PROTOCOL,
	Me,
	type PersonId,
	type PiRoamPrincipal,
	SIGN_IN_STORAGE,
	SIGN_OUT_PATH,
	TOKEN_PROTOCOL,
	until,
	type WebSocketLike,
	webSocketLink,
} from "@earendil-works/pi-roam/v1";
import { SignInFlow, SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { ids, owner as machineOwner, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { ORGANIZATION } from "../../../test/radius-stand-in.ts";
import { eventually } from "../../../test/until.ts";
import { messages } from "../messages.ts";
import { rosterProvider } from "../remote-identities.ts";
import { type HttpAnswer, type HttpOptions, named, OWNER, PUBLIC_ORIGIN, SHELL } from "./fake-relay.ts";
import { OLD_SIGN_IN_ROUTE, type RemoteWorld, remoteWorld, SIGN_IN_ROUTE } from "./remote-world.ts";

let w: RemoteWorld;

beforeEach(async () => {
	w = await remoteWorld();
});

afterEach(() => w?.close());

/** A Radius user of the Pi's organization, as the relay names a channel's principal. */
const USER = { kind: "user", id: "usr_4mB9xQ", organization_id: ORGANIZATION } as const;

/** A channel opened by `USER`. */
const AS_USER: HttpOptions = { open: { principal: USER } };

/** The browser the cases sign in with, and the label its sign-ins get. */
const USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130.0 Safari/537.36";

const LABEL = "Chrome · Mac";

/** The answer's body as JSON. */
function json(answer: HttpAnswer): unknown {
	return JSON.parse(answer.kind === "response" ? answer.body.toString("utf8") : "null");
}

/** The answer's status (`undefined`: the Pi closed the channel). */
function status(answer: HttpAnswer): number | undefined {
	return answer.kind === "response" ? answer.status : undefined;
}

/**
 * Enrolls `USER` with their roster identity (the fake gateway's provider), with a viewer role on the Pi when `role`.
 * In a scope of its own: the plugin's roster sync of the organization would take them out again.
 */
async function enrollUser(role: boolean): Promise<PersonId> {
	const flow = await w.t.host.get(SignInFlow, {}, context);
	const provider = rosterProvider(w.relay.gateway);
	const source = { plugin: ids.plugin("pi.radius"), provider, scope: "test-roster" };
	await flow.syncPeople({ source, members: [{ subject: USER.id, name: "Ada Member" }] }, context);
	const store = await thingsStore(w.t.host, context);
	const identity = (await store.persons(context)).find((row) => row.name === "Ada Member")?.person;
	assert.ok(identity !== undefined);
	if (role) {
		const owner = await machineOwner(w.t, context);
		const by = { kind: "person", person: owner.person } as const;
		const party = { kind: "person", person: identity } as const;
		await store.setRole({ workspace: store.pi, party, role: "viewer", source: by, by }, context);
	}
	return identity;
}

/** A link to Pi for any number of uses, giving a viewer role, made by the owner: its token. */
async function link(): Promise<string> {
	const store = await thingsStore(w.t.host, context);
	const by = { kind: "person", person: (await machineOwner(w.t, context)).person } as const;
	return (await store.createInvite({ workspace: store.pi, role: "viewer", uses: "unlimited", by }, context)).link;
}

/** Who `token` is on a channel `options` opens: the probe's answer, or the status. */
const whoIs = async (token: string, options: HttpOptions) => {
	const answer = await w.relay.http(
		{ method: "GET", path: "/_probe/principal", headers: [["Authorization", `Bearer ${token}`]] },
		options,
	);
	return status(answer) === 200 ? (json(answer) as { person: string }).person : status(answer);
};

describe("the sign-in through Radius", () => {
	/** Who `token` (none: no sign-in) is, through the relay on a channel `options` opens. */
	const principal = async (token?: string, options?: HttpOptions) =>
		w.relay.http(
			{
				method: "GET",
				path: "/_probe/principal",
				headers: token === undefined ? [] : [["Authorization", `Bearer ${token}`]],
			},
			options,
		);

	/** The route's page at `route`, served through the relay on a channel `options` opens. */
	async function signInPage(options?: HttpOptions, route = SIGN_IN_ROUTE): Promise<string> {
		const visit = await w.relay.http(
			{
				method: "GET",
				path: route,
				headers: [
					["Accept", "text/html"],
					["X-Radius-Shell-Origin", SHELL],
				],
			},
			options,
		);
		assert.equal(status(visit), 200);
		const page = visit.kind === "response" ? visit.body.toString("utf8") : "";
		assert.match(
			visit.kind === "response" ? (visit.headers.get("content-security-policy") ?? "") : "",
			/frame-ancestors http:\/\/radius\.localhost:8787(;|$)/,
		);
		const script = page.match(/<script nonce="[^"]+">([\s\S]+?)<\/script>/)?.[1];
		assert.ok(script);
		return script;
	}

	/**
	 * Runs the served page with a browser's fragment and the post's answer (`status`, `answer`), the page posting to
	 * `route`: where it goes after keeping the token, and the status it shows.
	 */
	async function open(
		script: string,
		hash: string,
		answer: unknown,
		answered = 200,
		route = SIGN_IN_ROUTE,
	): Promise<{ loads: string[]; shown: string | undefined }> {
		const storage = new Map<string, string>();
		const loads: string[] = [];
		const shown: { textContent?: string } = {};
		await runInNewContext(script, {
			URL,
			URLSearchParams,
			document: { getElementById: () => shown },
			localStorage: { setItem: (key: string, value: string) => storage.set(key, value) },
			location: {
				origin: PUBLIC_ORIGIN,
				hash,
				replace(url: string) {
					assert.equal(storage.get(SIGN_IN_STORAGE), (answer as { token: string }).token);
					loads.push(new URL(url, PUBLIC_ORIGIN).href);
				},
			},
			fetch: async (path: string, init: RequestInit) => {
				assert.equal(path, route);
				assert.equal(init.method, "POST");
				return Response.json(answer, { status: answered });
			},
		});
		// The script's promise chain: one turn per step.
		for (let turn = 0; turn < 5; turn++) await new Promise((resolve) => setImmediate(resolve));
		return { loads, shown: shown.textContent };
	}

	/** The page's post to `route` on a channel `options` opens. */
	const post = (options?: HttpOptions, route = SIGN_IN_ROUTE) =>
		w.relay.http(
			{
				method: "POST",
				path: route,
				headers: [
					["Origin", PUBLIC_ORIGIN],
					["User-Agent", USER_AGENT],
				],
			},
			options,
		);

	/**
	 * Signs in as the page at `route` does on channels `options` opens: its visit, then its post; the token it keeps.
	 */
	async function relayedSignIn(options?: HttpOptions, route = SIGN_IN_ROUTE): Promise<string> {
		const script = await signInPage(options, route);
		const posted = await post(options, route);
		assert.equal(status(posted), 200);
		const answer = json(posted) as { readonly token: string; readonly open: string };
		assert.deepEqual((await open(script, "", answer, 200, route)).loads, [`${PUBLIC_ORIGIN}/`]);
		return answer.token;
	}

	it("opens the shell's deep link without opening / first, falling back to / for an unsafe hint", async () => {
		await w.online();
		const script = await signInPage();
		const visit = async (route: string) =>
			(await open(script, `#${new URLSearchParams({ route })}`, { token: "token", open: "/" })).loads;
		for (const route of ["/w/abc/settings", "/w/abc?view=a%2Fb&filter=c+d", "/?app=home.app&modal=pi.chrome.me"]) {
			assert.deepEqual(await visit(route), [PUBLIC_ORIGIN + route]);
		}
		for (const route of ["//evil.test", "/\\evil.test", "https://evil.test", "/a/%2e%2e/b", "/a#b", SIGN_IN_ROUTE]) {
			assert.deepEqual(await visit(route), [`${PUBLIC_ORIGIN}/`]);
		}
	});

	it("signs the owner in through a relayed visit of its route", async () => {
		await w.online();
		const owner = await machineOwner(w.t, context);
		assert.equal(status(await principal()), 401);
		const token = await relayedSignIn();
		assert.deepEqual(json(await principal(token)), {
			kind: "person",
			person: owner.person,
			name: owner.name,
			signIn: token.slice(0, token.indexOf(".")),
		});
		await w.t.host.root(
			async (ctx) => {
				const mine = await ctx.get(MySignIns, {});
				const { rows } = await until(mine.list, ({ rows }) => rows.length > 0, within("the Radius sign-in", ctx));
				assert.equal(rows[0]?.label, LABEL);
				assert.deepEqual(rows[0]?.via, messages.message("remoteSignIn"));
			},
			context,
			{ principal: owner },
		);
	});

	// Radius's shell still opens the old address until it signs in at the new one.
	it("signs in at the old address Radius's shell opens, its page posting back there", async () => {
		const person = await enrollUser(true);
		await w.online();
		const token = await relayedSignIn(AS_USER, OLD_SIGN_IN_ROUTE);
		assert.equal((json(await principal(token, AS_USER)) as { person: string }).person, person);
	});

	it("signs a Radius user with a role in as the person with their roster identity", async () => {
		const person = await enrollUser(true);
		await w.online();
		const token = await relayedSignIn(AS_USER);
		assert.deepEqual(json(await principal(token, AS_USER)), {
			kind: "person",
			person,
			name: "Ada Member",
			signIn: token.slice(0, token.indexOf(".")),
		});
	});

	it("tells a Radius user without a role, or unknown here, whom to ask, and signs no one in", async () => {
		await w.online();
		const owner = await machineOwner(w.t, context);
		const script = await signInPage(AS_USER);
		const refused = { refused: "no-access", owner: owner.name };
		const unknown = await post(AS_USER);
		assert.equal(status(unknown), 403);
		assert.deepEqual(json(unknown), refused);
		const person = await enrollUser(false);
		const roleless = await post(AS_USER);
		assert.equal(status(roleless), 403);
		assert.deepEqual(json(roleless), refused);
		await w.t.host.root(
			async (ctx) => {
				const { rows } = await until((await ctx.get(MySignIns, {})).list, () => true, ctx);
				assert.deepEqual(rows, [], "the sign-in made before the role check is ended");
			},
			context,
			{ principal: { kind: "person", person, name: "Ada Member" } },
		);
		const page = await open(script, "", refused, 403);
		assert.deepEqual(page.loads, []);
		assert.ok(page.shown?.includes(owner.name), `the page names the owner: ${page.shown}`);
	});

	it("honours a token only under the identity it was issued to", async () => {
		await enrollUser(true);
		await w.online();
		const ownerToken = await relayedSignIn();
		const userToken = await relayedSignIn(AS_USER);
		assert.equal(status(await principal(ownerToken, AS_USER)), 401, "the owner's token under a user's channel");
		assert.equal(status(await principal(userToken)), 401, "a user's token under the owner's channel");
		const direct = await fetch(`http://127.0.0.1:${w.t.port}/_probe/principal`, {
			headers: { Authorization: `Bearer ${userToken}` },
		});
		assert.equal(direct.status, 200, "a request not relayed keeps its token");
	});

	it("names the relay's leave path when a page signs out through it", async () => {
		await w.online();
		const token = await relayedSignIn();
		const out = await w.relay.http({
			method: "POST",
			path: SIGN_OUT_PATH,
			headers: [
				["Origin", PUBLIC_ORIGIN],
				["Authorization", `Bearer ${token}`],
			],
		});
		assert.equal(status(out), 200);
		assert.deepEqual(json(out), { leave: "/__leave" });
		assert.equal(status(await principal(token)), 401);
	});

	it("keeps a default Radius roster member and their direct grant after that account opens the owner's link", async () => {
		const flow = await w.t.host.get(SignInFlow, {}, context);
		// The fake relay is on loopback. Apply the default gateway's verified roster through the real flow so its
		// provider is exactly `radius`, not the fake gateway's separate namespace.
		const source = { plugin: ids.plugin("pi.radius"), provider: "radius", scope: ORGANIZATION };
		const member = { subject: OWNER.id, name: "Roster member" };
		const snapshot = { source, members: [member] };
		const signInMember = () =>
			flow.complete(
				{ provider: source.provider, ...member, makes: "none", label: "a browser", kind: "browser" },
				context,
			);
		await flow.syncPeople(snapshot, context);
		const enrolled = await signInMember();
		assert.ok(enrolled.kind === "signed-in");
		const store = await thingsStore(w.t.host, context);
		const owner = await machineOwner(w.t, context);
		const by = { kind: "person", person: owner.person } as const;
		const party = { kind: "person", person: enrolled.person } as const;
		await store.setRole({ workspace: store.pi, party, role: "viewer", source: by, by }, context);
		const grants = await store.rolesOf(party, context);
		assert.equal(grants.length, 1);

		await w.online();
		await flow.syncPeople({ ...snapshot, exclude: member.subject }, context);
		const token = await relayedSignIn();
		const whileConnected = await signInMember();
		assert.ok(whileConnected.kind === "signed-in");
		assert.equal(whileConnected.person, enrolled.person, "the owner's POST does not take over the roster identity");

		// The account stopped connecting the Pi, so the next verified roster includes it again.
		await flow.syncPeople(snapshot, context);
		assert.equal((await store.person(enrolled.person, context))?.name, member.name, "the roster person stays");
		assert.deepEqual(await store.rolesOf(party, context), grants, "the roster person's direct grant stays");
		const signed = await signInMember();
		assert.ok(signed.kind === "signed-in");
		assert.equal(signed.person, enrolled.person);

		await flow.revokeIdentity({ provider: source.provider, subject: member.subject }, context);
		const signIns = await w.t.host.get(SignIns, {}, context);
		assert.equal(await signIns.verify(signed.issued.token, context), null);
		const remote = await signIns.verify(token, context);
		assert.ok(remote?.kind === "person");
		assert.equal(remote.person, owner.person, "revoking the roster identity does not end the owner's sign-in");
	});

	it("refuses its route to a request not relayed: direct, or forwarded without the secret", async () => {
		await w.online();
		// Marks without the relay's admission: a request on loopback carrying them is no relayed one.
		const marks = { "x-pi-radius-principal": "owner" };
		const forwarded = {
			"x-forwarded-host": "pi-test.radius.localhost:8787",
			"x-pi-radius-origin": PUBLIC_ORIGIN,
			"x-pi-radius-principal": "user",
			"x-pi-radius-subject": USER.id,
		};
		for (const headers of [{}, marks, forwarded, { ...forwarded, "x-pi-radius-secret": "0".repeat(64) }]) {
			for (const method of ["GET", "POST"]) {
				const response = await fetch(`http://127.0.0.1:${w.t.port}${SIGN_IN_ROUTE}`, { method, headers });
				assert.equal(response.status, 403, `${method} ${JSON.stringify(headers)}`);
			}
		}
	});

	it("keeps the owner's /chord link open as the owner, and ends it when the host link drops", async () => {
		await w.online();
		const token = await relayedSignIn();
		const client = createHost<PiRoamPrincipal>({ onError: (error) => console.error(error) });
		try {
			// The subprotocols the page's link offers: Pi Roam's, then its sign-in's token.
			const answer = await w.relay.socket("/chord", [
				["Origin", PUBLIC_ORIGIN],
				["Sec-WebSocket-Protocol", `${LINK_PROTOCOL}, ${TOKEN_PROTOCOL}${token}`],
			]);
			assert.equal(answer.kind, "paired");
			const socket = (answer as Extract<typeof answer, { kind: "paired" }>).socket;
			socket.binaryType = "arraybuffer";
			// `ws`'s socket is the browser's WebSocket as Chord's link reads it.
			client.connect(webSocketLink(socket as unknown as WebSocketLike), { principal: { kind: "server" } }, context);
			await named(client.load([], context), "the client's load");
			const owner = await machineOwner(w.t, context);
			const me = await until((await named(client.get(Me, {}, context), "Me")).me, () => true, within("Me", context));
			assert.deepEqual(me, { kind: "person", person: owner.person, name: owner.name, owner: true });
			const held = w.t.host.references(Me);
			assert.equal((await until(held, (all) => all.length === 1, within("the hold", context))).length, 1);
			w.relay.drop();
			await until(held, (all) => all.length === 0, within("the link's end on Pi Roam", context));
		} finally {
			await named(client.close(context), "the client's close");
		}
	});
});

describe("joining by link without an account", () => {
	/** The invite page's post of `body` by an anonymous joiner, on a channel of its own. */
	const redeem = (body: object) =>
		w.relay.http(
			{
				method: "POST",
				path: INVITE_PATH,
				headers: [
					["Origin", PUBLIC_ORIGIN],
					["Content-Type", "application/json"],
					["User-Agent", USER_AGENT],
				],
				body: Buffer.from(JSON.stringify(body)),
			},
			{ joining: true },
		);

	/** The admission the answer asks the relay to admit, `null` for none. */
	const admitOf = (answer: HttpAnswer) => (answer.kind === "response" ? answer.headers.get("x-radius-admit") : null);

	/** A channel opened by the guest of admission `admission`. */
	const asGuest = (admission: string): HttpOptions => ({ open: { principal: { kind: "guest", id: admission } } });

	it("admits the channel of the post that signed a newcomer in, and reports its admission while it lives", async () => {
		await w.online();
		const token = await link();
		const page = await w.relay.http({ method: "GET", path: `${INVITE_PATH}${token}` }, { joining: true });
		assert.equal(status(page), 200);
		assert.equal(admitOf(page), null, "the page load admits no one");
		assert.equal(status(await w.relay.http({ method: "GET", path: "/" }, { joining: true })), undefined);
		const asked = await redeem({ token });
		assert.deepEqual(json(asked), { ask: { note: "" } });
		assert.equal(admitOf(asked), null, "asking a name admits no one");
		const made = await redeem({ token, name: "Ida" });
		assert.equal(status(made), 200);
		assert.equal(admitOf(made), made.id, "the post's own channel");
		const signIn = (json(made) as { token: string }).token;
		const people = await (await thingsStore(w.t.host, context)).persons(context);
		const person = people.find((row) => row.name === "Ida")?.person;
		assert.equal(await whoIs(signIn, asGuest(made.id)), person);
		assert.equal(await whoIs(signIn, asGuest(asked.id)), 401, "another admission's guest");
		const reported = (admissions: readonly string[]) =>
			eventually(
				() => w.relay.reports.at(-1)?.admissions ?? [],
				(now) => now.length === admissions.length && now.every((id, at) => id === admissions[at]),
			);
		await reported([made.id]);
		const out = await w.relay.http(
			{
				method: "POST",
				path: SIGN_OUT_PATH,
				headers: [
					["Origin", PUBLIC_ORIGIN],
					["Authorization", `Bearer ${signIn}`],
				],
			},
			asGuest(made.id),
		);
		assert.deepEqual(json(out), { leave: "/__leave" });
		await reported([]);
		const again = await w.relay.http(
			{ method: "POST", path: SIGN_IN_ROUTE, headers: [["Origin", PUBLIC_ORIGIN]] },
			asGuest(made.id),
		);
		assert.equal(status(again), 403, "an ended admission is not signed in again");
	});
});

describe("joining by link with a Radius account", () => {
	/** A Radius user with a join grant: valid under the join prefix alone. */
	const JOINING: HttpOptions = { open: { principal: { ...USER, joining: true } } };

	/** The invite page's post of `body` on a channel `JOINING` opens. */
	const redeem = (body: object) =>
		w.relay.http(
			{
				method: "POST",
				path: INVITE_PATH,
				headers: [
					["Origin", PUBLIC_ORIGIN],
					["Content-Type", "application/json"],
				],
				body: Buffer.from(JSON.stringify(body)),
			},
			JOINING,
		);

	it("redeems for the roster identity, answered once Radius took the report naming them", async () => {
		const person = await enrollUser(false);
		await w.online();
		assert.deepEqual((await w.relay.report(0)).users, [], "no role yet");
		const token = await link();
		const held = Promise.withResolvers<void>();
		w.relay.reportsHeld = held.promise;
		let answered = false;
		const posted = redeem({ token }).then((answer) => {
			answered = true;
			return answer;
		});
		await eventually(
			() => w.relay.reports.at(-1)?.users ?? [],
			(users) => users.includes(USER.id),
		);
		// Long enough for an answer that did not wait to come.
		await new Promise((resolve) => setTimeout(resolve, 300));
		assert.equal(answered, false, "answered before Radius took the report");
		held.resolve();
		const answer = await posted;
		assert.equal(status(answer), 200);
		assert.equal(await whoIs((json(answer) as { token: string }).token, AS_USER), person);
		assert.equal(status(await w.relay.http({ method: "GET", path: "/" }, JOINING)), undefined, "a join grant at /");
	});

	it("answers a join grant once Radius took the report of the link kept now, not an earlier one's", async () => {
		await enrollUser(true);
		await w.online();
		assert.deepEqual((await w.relay.report(0)).users, [USER.id]);
		await w.setRemote(false);
		await w.relay.report(1);
		const held = Promise.withResolvers<void>();
		w.relay.reportsHeld = held.promise;
		await w.online();
		let answered = false;
		const posted = redeem({ token: await link() }).then((answer) => {
			answered = true;
			return answer;
		});
		await w.relay.report(2);
		await new Promise((resolve) => setTimeout(resolve, 300));
		assert.equal(answered, false, "answered before Radius took the new link's report");
		held.resolve();
		assert.equal(status(await posted), 200);
	});

	it("asks a Radius user unknown here a name, and makes them a person with their Radius identity", async () => {
		await w.online();
		const token = await link();
		assert.deepEqual(json(await redeem({ token })), { ask: { note: "" } });
		const made = await redeem({ token, name: "Jo" });
		assert.equal(status(made), 200);
		const people = await (await thingsStore(w.t.host, context)).persons(context);
		const jo = people.find((row) => row.name === "Jo")?.person;
		assert.equal(await whoIs((json(made) as { token: string }).token, AS_USER), jo);
	});
});
