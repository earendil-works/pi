// The `radius` sign-in provider (`remote-sign-in.ts`, over `remote-mark.ts`) on p4's real server against a fake relay
// (`remote-world.ts`): a relayed visit signs the owner in (its page, then its post); a request not relayed is refused,
// also one carrying marks or forwarded without the secret; the owner's `/chord` link stays open as the owner and ends
// when the host link drops.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	type P4Principal,
	TOKEN_PROTOCOL,
	until,
	type WebSocketLike,
	webSocketLink,
} from "@earendil-works/p4/v1";
import { owner as machineOwner } from "@earendil-works/p4/v1/testing";
import { LINK_PROTOCOL } from "../../../src/app.ts";
import { Me } from "../../../src/things/me.ts";
import { within } from "../../../test/until.ts";
import { named, OWNER, PUBLIC_ORIGIN, SHELL } from "./fake-relay.ts";
import { ORGANIZATION } from "./oauth-stand-in.ts";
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

	/** Signs the owner in as the provider's page does: its visit, then its post; the token it keeps. */
	async function relayedSignIn(): Promise<string> {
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
		assert.match(page, /fetch\("\/_p4\/sign-in\/radius\/", \{ method: 'POST' \}\)/);
		assert.match(
			visit.kind === "response" ? (visit.headers.get("content-security-policy") ?? "") : "",
			/frame-ancestors http:\/\/radius\.localhost:8787(;|$)/,
		);
		const posted = await w.relay.http({ method: "POST", path: SIGN_IN_ROUTE, headers: [["Origin", PUBLIC_ORIGIN]] });
		assert.equal(posted.kind === "response" && posted.status, 200);
		const answer = JSON.parse(posted.kind === "response" ? posted.body.toString("utf8") : "null") as {
			readonly token: string;
			readonly open: string;
		};
		assert.equal(answer.open, "/");
		return answer.token;
	}

	it("signs the owner in through a relayed visit of its route", async () => {
		await w.connected();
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
	});

	it("refuses its route to a request not relayed: direct, or forwarded without the secret", async () => {
		await w.connected();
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
		await w.connected();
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
