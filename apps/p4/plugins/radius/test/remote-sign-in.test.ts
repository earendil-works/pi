// The `radius` sign-in provider (`remote-sign-in.ts`, over `remote-mark.ts`) on p4's real server against a fake relay
// (`remote-world.ts`): a relayed visit signs the owner in (its page, then its post); a request not relayed is refused,
// also one carrying marks or forwarded without the secret. Signing in as the owner does not take over a roster
// member's identity or erase their direct grants. The owner's `/chord` link ends when the host link drops.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	LINK_PROTOCOL,
	Me,
	type P4Principal,
	SIGN_IN_STORAGE,
	TOKEN_PROTOCOL,
	until,
	type WebSocketLike,
	webSocketLink,
} from "@earendil-works/p4/v1";
import { SignInFlow, SignIns } from "@earendil-works/p4/v1/server/sign-in";
import { MySignIns } from "@earendil-works/p4/v1/sign-in";
import { ids, owner as machineOwner, thingsStore, within } from "@earendil-works/p4/v1/testing";
import { ORGANIZATION } from "../../../test/radius-stand-in.ts";
import { messages } from "../messages.ts";
import { named, OWNER, PUBLIC_ORIGIN, SHELL } from "./fake-relay.ts";
import { type RemoteWorld, remoteWorld, SIGN_IN_ROUTE } from "./remote-world.ts";

let w: RemoteWorld;

beforeEach(async () => {
	w = await remoteWorld();
});

afterEach(() => w?.close());

describe("the sign-in through Radius", () => {
	/** Who `token` (none: no sign-in) is, through the w.relay. */
	const principal = (token?: string) =>
		w.relay.http({
			method: "GET",
			path: "/_probe/principal",
			headers: token === undefined ? [] : [["Authorization", `Bearer ${token}`]],
		});

	/** The provider's page, served through the relay. */
	async function signInPage(): Promise<string> {
		const visit = await w.relay.http({
			method: "GET",
			path: SIGN_IN_ROUTE,
			headers: [
				["Accept", "text/html"],
				["X-Radius-Shell-Origin", SHELL],
			],
		});
		assert.equal(visit.kind === "response" && visit.status, 200);
		const page = visit.kind === "response" ? visit.body.toString("utf8") : "";
		assert.match(
			visit.kind === "response" ? (visit.headers.get("content-security-policy") ?? "") : "",
			/frame-ancestors http:\/\/radius\.localhost:8787(;|$)/,
		);
		const script = page.match(/<script nonce="[^"]+">([\s\S]+?)<\/script>/)?.[1];
		assert.ok(script);
		return script;
	}

	/** Runs the served page with a browser's fragment, recording where it goes after keeping the token. */
	async function open(script: string, hash: string, answer: { token: string; open: string }): Promise<string[]> {
		const storage = new Map<string, string>();
		const loads: string[] = [];
		await runInNewContext(script, {
			URL,
			URLSearchParams,
			document: { getElementById: () => ({}) },
			localStorage: { setItem: (key: string, value: string) => storage.set(key, value) },
			location: {
				origin: PUBLIC_ORIGIN,
				hash,
				replace(url: string) {
					assert.equal(storage.get(SIGN_IN_STORAGE), answer.token);
					loads.push(new URL(url, PUBLIC_ORIGIN).href);
				},
			},
			fetch: async (path: string, init: RequestInit) => {
				assert.equal(path, SIGN_IN_ROUTE);
				assert.equal(init.method, "POST");
				return Response.json(answer);
			},
		});
		return loads;
	}

	/** Signs the owner in as the provider's page does: its visit, then its post; the token it keeps. */
	async function relayedSignIn(): Promise<string> {
		const script = await signInPage();
		const posted = await w.relay.http({ method: "POST", path: SIGN_IN_ROUTE, headers: [["Origin", PUBLIC_ORIGIN]] });
		assert.equal(posted.kind === "response" && posted.status, 200);
		const answer = JSON.parse(posted.kind === "response" ? posted.body.toString("utf8") : "null") as {
			readonly token: string;
			readonly open: string;
		};
		assert.deepEqual(await open(script, "", answer), [`${PUBLIC_ORIGIN}/`]);
		return answer.token;
	}

	it("opens the shell's deep link without opening / first, falling back to / for an unsafe hint", async () => {
		await w.online();
		const script = await signInPage();
		const visit = (route: string) =>
			open(script, `#${new URLSearchParams({ route })}`, { token: "token", open: "/" });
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
		const nobody = await principal();
		assert.equal(nobody.kind === "response" && nobody.status, 401);
		const token = await relayedSignIn();
		const answer = await principal(token);
		assert.deepEqual(JSON.parse(answer.kind === "response" ? answer.body.toString("utf8") : "null"), {
			kind: "person",
			person: owner.person,
			name: owner.name,
			signIn: token.slice(0, token.indexOf(".")),
		});
		await w.t.host.root(
			async (ctx) => {
				const mine = await ctx.get(MySignIns, {});
				const { rows } = await until(mine.list, ({ rows }) => rows.length > 0, within("the Radius sign-in", ctx));
				assert.equal(rows[0]?.label, "Radius");
				assert.deepEqual(rows[0]?.via, messages.message("remoteSignIn"));
			},
			context,
			{ principal: owner },
		);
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
		const marks = { "x-pi-radius-principal": OWNER.id, "x-pi-radius-organization": ORGANIZATION };
		const forwarded = {
			"x-forwarded-host": "pi-test.radius.localhost:8787",
			"x-pi-radius-origin": PUBLIC_ORIGIN,
			"x-pi-radius-principal": OWNER.id,
			"x-pi-radius-organization": ORGANIZATION,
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
		const client = createHost<P4Principal>({ onError: (error) => console.error(error) });
		try {
			// The subprotocols the page's link offers: p4's, then its sign-in's token.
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
			await until(held, (all) => all.length === 0, within("the link's end on p4", context));
		} finally {
			await named(client.close(context), "the client's close");
		}
	});
});
