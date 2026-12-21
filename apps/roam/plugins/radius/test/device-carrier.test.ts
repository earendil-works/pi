// This device's forward carrier (`device-carrier.ts`, over `device-forwards.ts`) on Pi Roam's real server against a
// fake relay (`remote-world.ts`): it forwards only while signed in to Radius with remote access on, saying why not
// otherwise (its forwards still listed and closed, its refusal saying what to do); a forward's addresses are unknown
// until a link naming the origins connected, then the relay's templates with its id, the public one only while public;
// opening a port again changes what it names and keeps how it was opened; Pi Roam's own port and more than
// `MAX_FORWARDS` are refused; a follower sees each change, an unchanged forward keeping its object; a close of one gone
// does nothing.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type FollowObserver, type ThingId, until } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { MachineForwards, Opened } from "@earendil-works/pi-roam/v1/ports";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { type ForwardCarrier, ForwardCarriers } from "@earendil-works/pi-roam/v1/server/ports";
import { ids, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { MAX_FORWARDS } from "../device-forwards.ts";
import { forwardOrigin, named } from "./fake-relay.ts";
import { type RemoteWorld, remoteWorld } from "./remote-world.ts";

let w: RemoteWorld;
let carrier: ForwardCarrier;
let machine: MachineId;

beforeEach(async () => {
	w = await remoteWorld();
	carrier = (await w.t.host.registry(ForwardCarriers, context)).value.get(ThisDevice.name)!.value;
	const thing: ThingId = await w.t.host.root(
		async (ctx) =>
			until(
				(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
				(id) => id !== "",
				within("This device", ctx),
			),
		context,
	);
	// This device's id, as the things layer made it.
	machine = thing as MachineId;
});

afterEach(() => w?.close());

const BY_PERSON: Opened = { kind: "person", person: ids.person("p1") };

const BY_AGENT: Opened = { kind: "agent", session: ids.session("s1"), conversation: ids.conversation("1") };

/** The carrier's forwards once they pass `done`. */
async function forwardsUntil(done: (now: MachineForwards) => boolean, what: string): Promise<MachineForwards> {
	const seen: MachineForwards[] = [];
	let wake = () => {};
	const observer: FollowObserver<unknown> = {
		advance: (call) => {
			// The carrier's follower gets its values.
			if (call.kind === "value") seen.push(call.value as MachineForwards);
			wake();
		},
		end: () => {},
	};
	const attached = await carrier.follow(machine, observer, context);
	try {
		let now = attached.value;
		while (!done(now)) {
			if (seen.length === 0) {
				await named(
					new Promise<void>((resolve) => {
						wake = resolve;
					}),
					what,
				);
			}
			now = seen.shift() ?? now;
		}
		return now;
	} finally {
		attached.detach();
	}
}

describe("whether it forwards", () => {
	it("says why not while registration is off or signed out, and still lists and closes", async () => {
		const off = await carrier.read(machine, context);
		assert.deepEqual(
			off.status.kind === "unavailable" && off.status.problem.message.key,
			"forwardsRemoteOff",
			"unavailable while remote access is off",
		);
		await refused(carrier.open(machine, { port: 5173, opened: BY_PERSON }, context), "invalid", "forwardsRemoteOff");
		await assert.rejects(
			carrier.open(machine, { port: 5173, opened: BY_PERSON }, context),
			/Remote access is off\. An owner turns it on under Global → Radius connection/,
			"an agent reads what to do",
		);
		await w.online();
		const { forward } = await carrier.open(machine, { port: 5173, opened: BY_PERSON }, context);
		await w.managing((account, ctx) => account.signOut({}, ctx));
		const out = await forwardsUntil((now) => now.status.kind === "unavailable", "signed out");
		assert.deepEqual(out.status.kind === "unavailable" && out.status.problem.message.key, "forwardsSignedOut");
		await assert.rejects(
			carrier.open(machine, { port: 5173, opened: BY_PERSON }, context),
			/isn't signed in to Radius\. An owner signs it in under Global → Radius connection/,
		);
		assert.deepEqual(
			out.forwards.map((row) => row.forward),
			[forward],
			"still listed",
		);
		await carrier.close(machine, forward, context);
		assert.deepEqual((await carrier.read(machine, context)).forwards, []);
	});

	it("keeps an unchanged forward's object when only whether it forwards changes", async () => {
		// Page audit round 2: every change of the switch, a sign-in or another row made every forward afresh.
		await w.online();
		await carrier.open(machine, { port: 5173, opened: BY_PERSON }, context);
		const before = await forwardsUntil((now) => now.status.kind === "ready" && now.forwards.length === 1, "open");
		await w.setRemote(false);
		const after = await forwardsUntil((now) => now.status.kind === "unavailable", "remote access off");
		assert.ok(after.forwards[0] === before.forwards[0], "the same forward's object");
	});

	it("refuses Pi Roam's own port, and more than the most forwards", async () => {
		await w.online();
		await refused(carrier.open(machine, { port: w.t.port, opened: BY_PERSON }, context), "invalid", "ownPort");
		for (let port = 10_000; port < 10_000 + MAX_FORWARDS; port++) {
			await carrier.open(machine, { port, opened: BY_PERSON }, context);
		}
		await refused(carrier.open(machine, { port: 20_000, opened: BY_PERSON }, context), "invalid", "tooManyForwards");
	});
});

describe("a forward", () => {
	it("has no addresses until a link names the origins, then the relay's with its id", async () => {
		w.relay.origins = undefined;
		await w.online();
		const unknown = await carrier.open(machine, { port: 5173, public: true, opened: BY_PERSON }, context);
		assert.deepEqual([unknown.url, unknown.publicUrl], [null, null]);
		w.relay.origins = {
			forward: "http://fwd--0123456789abcdef0123456789abcdef--{forward}.radius.localhost:8787",
			publicForward: "http://pub--0123456789abcdef0123456789abcdef--{forward}.radius.localhost:8787",
		};
		w.relay.drop();
		const known = await forwardsUntil((now) => now.forwards[0]?.url !== null, "the origins named");
		assert.deepEqual(known.forwards, [
			{
				...unknown,
				url: forwardOrigin(unknown.forward),
				publicUrl: forwardOrigin(unknown.forward, "public"),
			},
		]);
		const hidden = await carrier.setPublic(machine, { forward: unknown.forward, public: false }, context);
		assert.equal(hidden.publicUrl, null, "no public address while private");
	});

	it("is one per port: opening it again changes what it names and keeps how it was opened", async () => {
		await w.online();
		const first = await carrier.open(machine, { port: 5173, name: "web", opened: BY_AGENT }, context);
		const again = await carrier.open(machine, { port: 5173, public: true, opened: BY_PERSON }, context);
		assert.deepEqual(again, { ...first, public: true, publicUrl: forwardOrigin(first.forward, "public") });
		assert.deepEqual(again.opened, BY_AGENT);
		assert.match(first.forward, /^[a-z0-9]{1,24}$/);
		const listed = await forwardsUntil((now) => now.forwards.length === 1 && now.forwards[0]!.public, "the change");
		assert.deepEqual(listed.forwards, [again]);
	});

	it("closes once; a close of one gone does nothing", async () => {
		await w.online();
		const { forward } = await carrier.open(machine, { port: 5173, opened: BY_PERSON }, context);
		await carrier.close(machine, forward, context);
		await carrier.close(machine, forward, context);
		await refused(carrier.setPublic(machine, { forward, public: true }, context), "invalid", "noForward");
	});
});
