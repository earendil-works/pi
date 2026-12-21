// The broker's accepted sends (`broker.ts`) on a real World, every session's `SessionControl` a stand-in recording each
// send and answering it as the case says (placed, refused, its answer lost): a message's input (its request id
// `a2a:<S>:<task>`, the agents' author, `followUp` by default and `steer` when asked); its grant written only once the
// message was placed; a reply spending the pair's oldest grant and granting nothing back; a refused reply's grant back
// (and one failing before it was sent), a lost reply's spent and its outcome unknown, also when seen again; a reply
// seen again while it is placed reporting no success; a request seen again answering what it was, granting and spending
// nothing again; and a session removed while a send was under way leaving no row behind.
// One server for the file: each case's sessions and places are its own; the stand-ins' outcome is set per case.

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, type ThingId, Workspace } from "@earendil-works/pi-roam/v1";
import { eventually } from "../../../test/until.ts";
import { A2AStore } from "../own.server.ts";
import { type A2AWorld, a2aWorld, type Controls, controls } from "./a2a-world.ts";

let w: A2AWorld;
let control: Controls;

before(async () => {
	control = controls();
	w = await a2aWorld(context, control);
});

after(() => w?.close());

beforeEach(() => {
	control.outcome = "placed";
	control.during = undefined;
	control.sends.length = 0;
});

/** A place of its own with an override (its network) and sessions `names` in it, Private where named so. */
async function network(name: string, ...names: string[]): Promise<{ thing: ThingId; sessions: SessionId[] }> {
	const place = await w.place(name);
	const thing = await w.override(place);
	const sessions = [];
	for (const each of names) sessions.push(await w.session(each, place, { private: each.startsWith("private") }));
	return { thing, sessions };
}

/** `from`'s agents send `message` to `to` through `thing`, as call `call`. */
function send(from: SessionId, thing: ThingId, to: SessionId, call: string, steer?: boolean) {
	return w.asAgents(from, thing, (ref, ctx) =>
		ref.send!({ session: to, message: `hi from ${call}`, call, ...(steer === undefined ? {} : { steer }) }, ctx),
	);
}

/** Whether `to` may still answer `from` once (a grant left). */
const owes = (from: SessionId, to: SessionId) =>
	w.s.n.host.root(async (ctx) => (await ctx.get(A2AStore, {})).owes({ from, to }, ctx), context);

describe("a message", () => {
	it("goes as the agents' input: its request id a2a:<S>:<task>, their author, followUp unless it steers", async () => {
		const { thing, sessions } = await network("Inputs", "S", "T");
		const [s, t] = sessions as [SessionId, SessionId];
		const name = await w.s.n.host.root(
			async (ctx) => (await ctx.get(Workspace, { workspace: s })).info.value.name,
			context,
		);
		assert.deepEqual(await send(s, thing, t, "41"), { as: "message" });
		assert.deepEqual(await send(s, thing, t, "42", true), { as: "message" });
		assert.deepEqual(
			control.sends.map(({ session, input }) => [session, input.requestId, input.author, input.whenBusy]),
			[
				[t, `a2a:${s}:41`, { kind: "agent", session: s, name }, "followUp"],
				[t, `a2a:${s}:42`, { kind: "agent", session: s, name }, "steer"],
			],
		);
	});

	it("grants a reply only once it was placed: refused or lost, nothing is granted", async () => {
		const { thing, sessions } = await network("Granting", "S", "T");
		const [s, t] = sessions as [SessionId, SessionId];
		for (const outcome of ["refused", "lost"] as const) {
			control.outcome = outcome;
			await assert.rejects(send(s, thing, t, outcome));
			assert.equal(await owes(s, t), false, outcome);
		}
		control.outcome = "placed";
		await send(s, thing, t, "placed");
		assert.equal(await owes(s, t), true);
	});

	it("seen again answers what it was, not sent again, granting once", async () => {
		const { thing, sessions } = await network("Again", "S", "T");
		const [s, t] = sessions as [SessionId, SessionId];
		await send(s, thing, t, "7");
		assert.deepEqual(await send(s, thing, t, "7"), { as: "message" });
		assert.equal(control.sends.length, 1, "known: not sent again");
		// One grant: T's first reply spends it, a second finds none.
		const spends = await w.s.n.host.root(async (ctx) => {
			const store = await ctx.get(A2AStore, {});
			return [
				(await store.replied({ request: "x1", from: t, to: s }, ctx)).kind,
				(await store.replied({ request: "x2", from: t, to: s }, ctx)).kind,
			];
		}, context);
		assert.deepEqual(spends, ["spent", "none"]);
	});
});

describe("a reply", () => {
	it("spends the pair's oldest grant once and grants nothing back", async () => {
		const { thing, sessions } = await network("Replies", "S", "privateT");
		const [s, t] = sessions as [SessionId, SessionId];
		// T (Private) writes to S twice: S may answer twice, oldest first.
		await send(t, thing, s, "1");
		await send(t, thing, s, "2");
		assert.deepEqual(await send(s, thing, t, "a"), { as: "reply" });
		assert.deepEqual(await send(s, thing, t, "a"), { as: "reply" }, "the same request: nothing spent again");
		assert.equal(await owes(t, s), true, "the second grant stays");
		assert.deepEqual(await send(s, thing, t, "b"), { as: "reply" });
		assert.equal(await owes(t, s), false);
		assert.equal(await owes(s, t), false, "a reply grants nothing back");
		await assert.rejects(send(s, thing, t, "c"), /takes only replies/);
	});

	it("gets its grant back when the session refused it, and leaves it spent when its answer was lost", async () => {
		const { thing, sessions } = await network("Lost", "S", "privateT");
		const [s, t] = sessions as [SessionId, SessionId];
		await send(t, thing, s, "1");
		control.outcome = "refused";
		await assert.rejects(send(s, thing, t, "a"), /refused the input/);
		assert.equal(await owes(t, s), true, "refused: the grant is back");
		control.outcome = "lost";
		await assert.rejects(send(s, thing, t, "b"), /outcome is unknown/);
		assert.equal(await owes(t, s), false, "lost: a reply may have been placed, never twice");
		await assert.rejects(send(s, thing, t, "b"), /outcome is unknown/, "seen again: still no success");
	});

	it("gets its grant back when it failed before it was sent", async () => {
		const { thing, sessions } = await network("Unreachable", "S", "privateT");
		const [s, t] = sessions as [SessionId, SessionId];
		await send(t, thing, s, "1");
		control.outcome = "unreachable";
		await assert.rejects(send(s, thing, t, "a"), /could not be reached/);
		assert.equal(await owes(t, s), true);
	});

	it("seen again while it is being placed reports no success", async () => {
		const { thing, sessions } = await network("Pending", "S", "privateT");
		const [s, t] = sessions as [SessionId, SessionId];
		await send(t, thing, s, "1");
		const again = Promise.withResolvers<unknown>();
		control.during = async () => {
			control.during = undefined;
			again.resolve(await send(s, thing, t, "a").catch((error: Error) => error.message));
		};
		assert.deepEqual(await send(s, thing, t, "a"), { as: "reply" });
		assert.match(String(await again.promise), /under way or its outcome is unknown/);
		assert.deepEqual(await send(s, thing, t, "a"), { as: "reply" }, "placed: now it answers what it was");
	});
});

describe("a session removed while a send is under way", () => {
	it("leaves no row of it: the grant and record written after its removal are taken back", async () => {
		const { thing, sessions } = await network("Removed", "S", "T");
		const [s, t] = sessions as [SessionId, SessionId];
		// T is removed for good while its stand-in takes the message, its cleanup run (the runner removed its data).
		control.during = async () => {
			await w.s.n.things.removeWorkspace({ workspace: t }, context);
			await eventually(
				() => w.s.removed(),
				(removed) => removed.includes(t),
			);
		};
		assert.deepEqual(await send(s, thing, t, "1"), { as: "message" });
		assert.equal(await owes(s, t), false, "no grant of a removed session");
		const record = await w.s.n.host.root(
			async (ctx) => (await ctx.get(A2AStore, {})).sent({ request: `a2a:${s}:1` }, ctx),
			context,
		);
		assert.equal(record, null, "no record naming it");
	});
});
