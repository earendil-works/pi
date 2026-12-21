// The agent to agent rules (`rules.ts`), one case per rule and then the brief's two examples as tables: the decision
// for each fact that decides it (the caller's own session; a gone target; no thing at the target, for Admin agents
// too; another network; an inbox of replies only; Admin agents passing network and inbox; a grant turning a refused
// send into a reply, never an answer or a stop, and never past a gone target), and a session's inbox in effect (set
// while as Private as now, else the default). Whether the call came through the caller's thing in effect is the
// broker's check (`server.test.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { Inbox } from "../contract.ts";
import { type Decision, decide, type Facts, inboxState, type Target, type Verb } from "../rules.ts";

const GLOBAL = ids.thing("global");
const WEBSHOP = ids.thing("webshop");

/** A live target in network `network` with inbox `inbox`, its caller's agents Admin there when `admin`. */
function live(network: ThingId | undefined, inbox: Inbox = "open", admin = false): Target {
	return { kind: "live", name: "T", network, inbox, admin };
}

/** The facts of a `verb` through Global's thing, in effect, at a live target in Global's network, changed by `change`. */
function facts(verb: Verb, change: Partial<Facts> = {}): Facts {
	return {
		verb,
		network: GLOBAL,
		self: false,
		target: live(GLOBAL),
		grant: false,
		...change,
	};
}

const START: Decision = { kind: "start" };
const REPLY: Decision = { kind: "reply" };
const refused = (why: string): Decision => ({ kind: "refused", why }) as Decision;

describe("starting", () => {
	it("starts with a session in the same network whose inbox is open, by every verb", () => {
		for (const verb of ["send", "answer", "stop"] as const) assert.deepEqual(decide(facts(verb)), START, verb);
	});

	it("refuses the caller's own session", () => {
		assert.deepEqual(decide(facts("send", { self: true })), refused("self"));
	});

	it("refuses a target that is no live session, a grant notwithstanding", () => {
		assert.deepEqual(decide(facts("send", { target: { kind: "gone" }, grant: true })), refused("gone"));
	});

	it("refuses a session with no thing in effect, also for Admin agents", () => {
		assert.deepEqual(decide(facts("send", { target: live(undefined) })), refused("no-thing"));
		assert.deepEqual(decide(facts("stop", { target: live(undefined, "open", true) })), refused("no-thing"));
	});

	it("refuses a session of another network: an Override here fences its place both ways", () => {
		assert.deepEqual(decide(facts("answer", { target: live(WEBSHOP) })), refused("other-network"));
	});

	it("refuses a session whose inbox takes replies only, for reads and stops alike", () => {
		for (const verb of ["send", "answer", "stop"] as const)
			assert.deepEqual(decide(facts(verb, { target: live(GLOBAL, "replies") })), refused("replies-only"), verb);
	});

	it("starts with any session with a thing in effect where the caller's agents are Admin: network and inbox passed", () => {
		assert.deepEqual(decide(facts("stop", { target: live(WEBSHOP, "replies", true) })), START);
	});
});

describe("replies", () => {
	it("turns a send refused by network or inbox into a reply while a grant is left", () => {
		assert.deepEqual(decide(facts("send", { target: live(GLOBAL, "replies"), grant: true })), REPLY);
		assert.deepEqual(decide(facts("send", { target: live(WEBSHOP), grant: true })), REPLY);
		assert.deepEqual(
			decide(facts("send", { target: live(undefined), grant: true })),
			REPLY,
			"the sender lost its thing",
		);
	});

	it("never lets a grant answer or stop", () => {
		for (const verb of ["answer", "stop"] as const)
			assert.deepEqual(
				decide(facts(verb, { target: live(GLOBAL, "replies"), grant: true })),
				refused("replies-only"),
			);
	});

	it("starts rather than replies where starting is allowed: the grant is kept", () => {
		assert.deepEqual(decide(facts("send", { grant: true })), START);
	});
});

describe("a session's inbox", () => {
	it("is open by default, replies while Private", () => {
		assert.deepEqual(inboxState(undefined, false), { inbox: "open", set: false, private: false });
		assert.deepEqual(inboxState(undefined, true), { inbox: "replies", set: false, private: true });
	});

	it("is what was set while as Private as now", () => {
		assert.deepEqual(inboxState({ inbox: "replies", whilePrivate: false }, false), {
			inbox: "replies",
			set: true,
			private: false,
		});
		assert.deepEqual(inboxState({ inbox: "open", whilePrivate: true }, true), {
			inbox: "open",
			set: true,
			private: true,
		});
	});

	it("reads as replies once Private turned on over an open one, and open again once it turned off", () => {
		const set = { inbox: "open", whilePrivate: false } as const;
		assert.equal(inboxState(set, true).inbox, "replies");
		assert.equal(inboxState(set, false).inbox, "open");
	});
});

/** A session of an example: its thing in effect (`undefined`: none) and its inbox. */
type Session = { readonly network: ThingId | undefined; readonly inbox: Inbox };

/**
 * An example's world: its sessions, the sessions whose agents are Admin where (by the target's name), and the grants
 * left (a replier's name to the names it may reply to).
 */
type World = {
	readonly sessions: Readonly<Record<string, Session>>;
	readonly admins?: Readonly<Record<string, readonly string[]>>;
	readonly grants?: Readonly<Record<string, readonly string[]>>;
};

/** What a `send` from `from` to `to` decides in `world`. */
function sendIn(world: World, from: string, to: string): Decision {
	const mine = world.sessions[from]!;
	const theirs = world.sessions[to]!;
	return decide({
		verb: "send",
		// A session with no thing in effect has no tools: none of the examples calls from one.
		network: mine.network!,
		self: from === to,
		target: live(theirs.network, theirs.inbox, world.admins?.[from]?.includes(to) === true),
		grant: world.grants?.[from]?.includes(to) === true,
	});
}

/** Each row of `rows` (`[from, to, decision]`) decided in `world`. */
function assertRows(world: World, rows: readonly (readonly [string, string, Decision])[]): void {
	for (const [from, to, decision] of rows) assert.deepEqual(sendIn(world, from, to), decision, `${from} → ${to}`);
}

describe("the brief's example: Global, webshop, docs, Setup", () => {
	// Global ⚙ (seeded); Setup Private, its agents Admin at Global; journal Private; S1, S2; webshop ⚙ (Override here)
	// with S4; docs (Disable here on Global's) with S7.
	const sessions: Record<string, Session> = {
		Setup: { network: GLOBAL, inbox: "replies" },
		journal: { network: GLOBAL, inbox: "replies" },
		S1: { network: GLOBAL, inbox: "open" },
		S2: { network: GLOBAL, inbox: "open" },
		S4: { network: WEBSHOP, inbox: "open" },
		S7: { network: undefined, inbox: "open" },
	};
	const world: World = { sessions, admins: { Setup: ["journal", "S1", "S2", "S4", "S7"] } };

	it("decides each pair by the rules as built", () => {
		assertRows(world, [
			["S1", "S2", START],
			["S1", "S4", refused("other-network")],
			["S4", "S1", refused("other-network")],
			["S1", "journal", refused("replies-only")],
			["Setup", "S1", START],
			["S1", "Setup", refused("replies-only")],
			["S1", "S7", refused("no-thing")],
			["Setup", "S7", refused("no-thing")],
			["Setup", "S4", START],
			["Setup", "journal", START],
		]);
	});

	it("lets S1 reply once Setup wrote to it", () => {
		assertRows({ ...world, grants: { S1: ["Setup"] } }, [["S1", "Setup", REPLY]]);
	});
});

describe("the brief's example: a Discord server", () => {
	const ACME = ids.thing("acme");
	const SALES = ids.thing("sales");
	const ENG = ids.thing("eng");
	/** The channels with the server's one network, Sales and Eng overriding it where `split`. */
	const channels = (split: boolean): Record<string, Session> => ({
		"#ceo": { network: ACME, inbox: "replies" },
		"#sales": { network: split ? SALES : ACME, inbox: "open" },
		"#deals": { network: split ? SALES : ACME, inbox: "open" },
		"#eng": { network: split ? ENG : ACME, inbox: "open" },
		"#ops": { network: split ? ENG : ACME, inbox: "open" },
	});

	it("is one network for every channel without overrides, #ceo taking replies only", () => {
		assertRows({ sessions: channels(false) }, [
			["#ceo", "#sales", START],
			["#sales", "#deals", START],
			["#sales", "#eng", START],
			["#sales", "#ceo", refused("replies-only")],
		]);
	});

	it("fences each category with its Override here", () => {
		assertRows({ sessions: channels(true) }, [
			["#ceo", "#sales", refused("other-network")],
			["#sales", "#deals", START],
			["#sales", "#eng", refused("other-network")],
			["#eng", "#ops", START],
			["#sales", "#ceo", refused("other-network")],
		]);
	});

	it("lets #sales reply once #ceo wrote to it", () => {
		assertRows({ sessions: channels(false), grants: { "#sales": ["#ceo"] } }, [["#sales", "#ceo", REPLY]]);
	});
});
