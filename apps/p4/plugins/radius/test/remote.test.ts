// This Pi's registration with Radius (`remote.ts`) on p4's real server, signed in through the real plugin to a fake
// relay (`remote-world.ts`): the switch is off until an owner turns it on (an Admin who is no owner may not); on, the
// Pi connects as a v5 host with its name, the bridge and `replace=1`, and the Radius thing shows it connected with the
// Pi's page in the shell; turned off or signed out, the link closes. One server id is kept across reconnects, a restart
// and a reload of the plugin, a new one made for another account; each connect has a fresh bearer.

import assert from "node:assert/strict";
import { hostname } from "node:os";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { ServerCommands, Things } from "@earendil-works/p4/v1/server";
import { person, within } from "@earendil-works/p4/v1/testing";
import { kindE2E } from "../../../test/things/kind-e2e.ts";
import { eventually } from "../../../test/until.ts";
import { SHELL } from "./fake-relay.ts";
import { ORGANIZATION, signInRadius } from "./oauth-stand-in.ts";
import { type RemoteWorld, remoteWorld, serverOf } from "./remote-world.ts";

let w: RemoteWorld;

beforeEach(async () => {
	w = await remoteWorld();
});

afterEach(() => w?.close());

describe("the registration's switch", () => {
	it("is off until an owner turns it on; then the Pi connects as a v5 host with its name, the bridge and replace=1", async () => {
		assert.equal(await w.managing(async (account) => account.remote.value), false, "the switch reads off at first");
		assert.deepEqual(await w.linkUntil(() => true, "the link"), { status: "off" });
		assert.equal(w.relay.attempts.length, 0, "no connect while off");
		await w.connected();
		const first = await w.relay.attempt(0);
		assert.equal(first.protocols, "pi-server.host.v5");
		assert.equal(first.url.searchParams.get("bridge"), "pi-host");
		assert.equal(first.url.searchParams.get("replace"), "1");
		assert.equal(first.url.searchParams.get("name"), hostname());
		assert.ok(w.relay.oauth.valid.has(first.bearer), "the sign-in's bearer");
		const link = await w.linkUntil((now) => now.status === "connected", "connected");
		assert.deepEqual(link, { status: "connected", url: `${SHELL}/pi/${ORGANIZATION}/${serverOf(first.url)}` });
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
		await w.connected();
		const closed = w.relay.hostClosed();
		await w.setRemote(false);
		await closed;
		await w.linkUntil((link) => link.status === "off", "off");
		await w.connected();
		const again = w.relay.hostClosed();
		await (await w.t.host.registry(ServerCommands, context)).value.get("radius-logout")?.run(context);
		await again;
		await w.linkUntil((link) => link.status === "off", "off once signed out");
	});
});

describe("the registration", () => {
	it("keeps one server id across reconnects and a restart, and makes a new one for another account", async () => {
		await w.connected();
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
		assert.match(serverOf(other!.url), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
	});

	it("connects with a fresh bearer each time", async () => {
		// A sign-in whose access token is stale half a second after it came: each connect refreshes it.
		await (await w.t.host.registry(ServerCommands, context)).value.get("radius-logout")?.run(context);
		w.relay.oauth.expiresIn = 1;
		await signInRadius(w.t.host, context);
		await w.connected();
		const first = (await w.relay.attempt(w.relay.attempts.length - 1)).bearer;
		const from = w.relay.attempts.length;
		w.relay.drop();
		const next = await w.relay.attempt(from);
		assert.notEqual(next.bearer, first);
		assert.ok(w.relay.oauth.valid.has(next.bearer));
	});
});

/** A case whose work is builds (a copy of the built-ins, an apply): about 20 s alone, past 120 s under the suite's load. */
const BUILDS = { timeout: 600_000 };

describe("a reload of the Radius plugin", () => {
	it("connects again as the same server, the old link closed", BUILDS, async () => {
		const e = await kindE2E(context);
		try {
			await signInRadius(e.t.host, context);
			await w.managing((account, ctx) => account.setRemote({ on: true }, ctx), undefined, e.t);
			const first = await w.relay.attempt(0);
			await w.relay.connected();
			const closed = w.relay.hostClosed();
			const reloaded = await e.reload("radius");
			assert.equal(reloaded.stopped, undefined, "the reload applied");
			await closed;
			const next = await w.relay.attempt(1);
			assert.equal(serverOf(next.url), serverOf(first.url));
			await w.relay.connected();
			await w.managing(
				(account, ctx) => until(account.link, (link) => link.status === "connected", within("connected", ctx)),
				undefined,
				e.t,
			);
			// A slow build's note that the apply still waits is no failure.
			assert.deepEqual(
				e.t.errors.filter((error) => error.kind !== "apply_waiting"),
				[],
			);
		} finally {
			await e.close();
		}
	});
});
