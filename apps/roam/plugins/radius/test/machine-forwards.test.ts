// The Radius machine's forward carrier (`machine-forwards.ts`) on Pi Roam's real server connected to a stand-in Radius
// (`radius-world.ts`) whose machine runs a scripted pi-env agent (`pi-env-agent.ts`): a port opened on the machine is
// the agent's forward, tagged as this Pi's with how it was opened, at the agent's addresses; one forward per port
// (opening it again changes it and keeps its opener); a forward this Pi didn't open (by hand, another Pi's) shows with
// no opener; making one public and closing it reach the agent and every follower, told only what changed (an answer
// that changes nothing tells nothing); signed out, offline or with an agent too old to forward, the machine can't
// forward and says why.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type FollowObserver } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { ForwardId, MachineForwards, Opened } from "@earendil-works/pi-roam/v1/ports";
import { type ForwardCarrier, ForwardCarriers } from "@earendil-works/pi-roam/v1/server/ports";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { RadiusMachine } from "../contract.ts";
import { named } from "./fake-relay.ts";
import { type ScriptedAgent, scriptedAgent } from "./pi-env-agent.ts";
import { type RadiusWorld, radiusWorld } from "./radius-world.ts";

let w: RadiusWorld;
let agent: ScriptedAgent;
let carrier: ForwardCarrier;
let machine: MachineId;

beforeEach(async () => {
	w = await radiusWorld();
	await w.signIn();
	agent = scriptedAgent();
	machine = await w.machineOf(w.radius.add("Build box", "online", agent));
	carrier = (await w.t.host.registry(ForwardCarriers, context)).value.get(RadiusMachine.name)!.value;
});

afterEach(() => w?.close());

const BY_PERSON: Opened = { kind: "person", person: ids.person("p1") };

const BY_AGENT: Opened = { kind: "agent", session: ids.session("s1"), conversation: ids.conversation("1") };

/** The carrier's forwards of the machine once they pass `done`, as a follower sees them. */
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

describe("a Radius machine's forwards", () => {
	it("open on the machine, tagged as this Pi's, at the agent's addresses", async () => {
		const opened = await carrier.open(machine, { port: 5173, name: "web", opened: BY_PERSON }, context);
		assert.deepEqual(opened, {
			forward: agent.forwards[0]!.id,
			port: 5173,
			name: "web",
			public: false,
			opened: BY_PERSON,
			url: `https://fwd--machine1--${agent.forwards[0]!.id}.rdtun.example`,
			publicUrl: null,
		});
		assert.deepEqual(agent.forwards[0]!.tag, { p4: 1, pi: w.pi, opened: BY_PERSON }, "tagged as this Pi's");
		assert.deepEqual((await carrier.read(machine, context)).forwards, [opened]);
	});

	it("are one per port: opening it again changes it and keeps its opener", async () => {
		const first = await carrier.open(machine, { port: 5173, opened: BY_AGENT }, context);
		const again = await carrier.open(machine, { port: 5173, public: true, opened: BY_PERSON }, context);
		assert.equal(agent.forwards.length, 1, "one forward per port");
		assert.deepEqual(again, {
			...first,
			public: true,
			publicUrl: `https://pub--machine1--${first.forward}.rdtun.example`,
		});
		assert.deepEqual(again.opened, BY_AGENT, "its first opener kept");
	});

	it("show one this Pi didn't open with no opener, and close it", async () => {
		agent.forwards.push(
			{ id: "byhand1", port: 3000, public: false },
			{ id: "other1", port: 4000, public: false, tag: { p4: 1, pi: "another-pi", opened: BY_PERSON } },
		);
		const listed = await carrier.read(machine, context);
		assert.deepEqual(
			listed.forwards.map((row) => [row.forward, row.opened]),
			[
				["byhand1", null],
				["other1", null],
			],
			"another Pi's forward has no opener",
		);
		// The agent's own id, made by hand.
		await carrier.close(machine, "byhand1" as ForwardId, context);
		assert.deepEqual(
			agent.forwards.map((row) => row.id),
			["other1"],
		);
	});

	it("tell every follower a forward made public and one closed", async () => {
		const { forward } = await carrier.open(machine, { port: 8080, opened: BY_PERSON }, context);
		await carrier.setPublic(machine, { forward, public: true }, context);
		assert.equal(agent.forwards[0]!.public, true);
		await forwardsUntil((now) => now.forwards[0]?.public === true, "made public");
		await carrier.close(machine, forward, context);
		await forwardsUntil((now) => now.forwards.length === 0, "closed");
	});
});

describe("what a Radius machine's followers are told", () => {
	it("is nothing for an answer that changes nothing, and only the forward that changed for one that does", async () => {
		// Page audit round 2: every refresh (any machine's connect anywhere) replaced every followed machine's forwards.
		const web = await carrier.open(machine, { port: 5173, name: "web", opened: BY_PERSON }, context);
		await carrier.open(machine, { port: 8080, name: "api", opened: BY_PERSON }, context);
		const calls: { readonly value: MachineForwards; readonly ops: readonly unknown[] }[] = [];
		const attached = await carrier.follow(
			machine,
			{
				advance: (call) => {
					// The carrier's follower gets its values.
					if (call.kind === "value") calls.push({ value: call.value as MachineForwards, ops: call.ops });
				},
				end: () => {},
			},
			context,
		);
		try {
			const [first, second] = (attached.value as MachineForwards).forwards;
			// The same forward written again: the agent's answer is what the followers have.
			await carrier.open(machine, { port: 5173, name: "web", opened: BY_PERSON }, context);
			assert.equal(calls.length, 0, "nothing told for an answer that changes nothing");
			await carrier.setPublic(machine, { forward: web.forward, public: true }, context);
			assert.equal(calls.length, 1);
			const [told] = calls;
			assert.ok(told!.value.forwards[1] === second, "the unchanged forward keeps its object");
			assert.ok(told!.value.forwards[0] !== first);
			assert.deepEqual(told!.ops, [["p", ["forwards"], 0, 1, [told!.value.forwards[0]]]], "only the changed one");
		} finally {
			attached.detach();
		}
	});
});

describe("a Radius machine that can't forward", () => {
	it("says so signed out, offline, or with an agent too old", async () => {
		agent.withForwards = false;
		const old = await carrier.read(machine, context);
		assert.deepEqual(
			old.status.kind === "unavailable" && old.status.problem.message.key,
			"machineNoForwards",
			"the old agent refused",
		);
		await w.managing((account, ctx) => account.signOut({}, ctx));
		const out = await carrier.read(machine, context);
		assert.deepEqual(out.status.kind === "unavailable" && out.status.problem.message.key, "forwardsSignedOut");
		assert.deepEqual(out.forwards, []);
	});

	it("says so while the machine is offline", async () => {
		w.radius.machines[0]!.status = "offline";
		w.radius.drop();
		const offline = await forwardsUntil((now) => now.status.kind === "unavailable", "offline");
		assert.equal(offline.status.kind, "unavailable");
		assert.deepEqual(offline.forwards, []);
	});
});
