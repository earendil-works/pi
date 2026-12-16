// This Pi's remote access through Radius (`remote.ts`) on p4's real server, connected through the real plugin to a fake
// relay (`remote-world.ts`): the switch is off until an owner turns it on (an Admin who is no owner may not); on, the
// Pi connects as a v6 host with its name, the bridge, its join prefix and `replace=1`, and the Radius thing shows it
// online with the Pi's page in the shell; turned off or signed out, the link closes. One server id is kept across
// reconnects, a restart and a reload of the plugin, a new one made for another account; `radius-status` names it from
// the first link on, also once the switch is off; each connect has a fresh bearer. The Pi's addresses the relay names
// are its public addresses while remote access is on: invite links start at its join URL, also after a restart before
// the link is up; turned off, they are the Pi's own again.

import assert from "node:assert/strict";
import { hostname } from "node:os";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, INVITE_PATH, until, Workspace, withTicks } from "@earendil-works/p4/v1";
import { ServerCommands, Things } from "@earendil-works/p4/v1/server";
import { owner, person, within } from "@earendil-works/p4/v1/testing";
import { ORGANIZATION, signInRadius } from "../../../test/radius-stand-in.ts";
import { onlyBuiltIns } from "../../../test/support.ts";
import { kindE2E } from "../../../test/things/kind-e2e.ts";
import { eventually } from "../../../test/until.ts";
import { type FakeRelay, JOIN_URL, SHELL, startRelay } from "./fake-relay.ts";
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

	it("are kept across a restart, before the link is up again", async () => {
		await w.online();
		w.relay.refusing = { status: 403 };
		w.t = await w.t.restart(context);
		assert.ok((await invite()).startsWith(`${JOIN_URL}/`), "the join URL kept");
	});
});

describe("a reload of the Radius plugin", () => {
	let relay: FakeRelay;

	beforeEach(async () => {
		relay = await startRelay();
		process.env.P4_RADIUS_GATEWAY = relay.gateway;
		process.env.P4_RADIUS_SHELL = SHELL;
	});

	afterEach(async () => {
		await relay?.close();
		delete process.env.P4_RADIUS_GATEWAY;
		delete process.env.P4_RADIUS_SHELL;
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
