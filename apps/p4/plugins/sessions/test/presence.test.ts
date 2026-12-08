// Who has a session open now (`presence.ts`, target §9 "Who is here"): pages held over links of their own, as a
// browser tab's: two people holding a session's `SessionPresence` both see both, a person's second tab lists them once,
// a released hold and a dropped link take them out, a lost access (their role removed) denies their hold and takes
// them out for everyone; another session's presence is its own, and its change leaves this one's row the same array;
// a worker is never let in. `bySession` (pure): people only, once per person, by name, an unchanged session's row kept.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	type Host,
	memoryLinkPair,
	type P4Principal,
	type PersonId,
	type Presence,
	type Reference,
	type SessionId,
	SessionPresence,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { BY } from "../../things/test/kind-server.ts";
import { bySession } from "../presence.ts";
import { type SessionsServer, sessionsServer, WITH_MACHINES, WITH_MODELS } from "./sessions.ts";

let s: SessionsServer;
const opened: Host<P4Principal>[] = [];

beforeEach(async () => {
	s = await sessionsServer(context, [...WITH_MACHINES, ...WITH_MODELS]);
});

afterEach(async () => {
	await Promise.all(opened.splice(0).map((host) => host.close(context)));
	await s.close();
});

/** A person named `name` with a role (`participant`) in `workspace`; their principal. */
async function person(name: string, workspace: WorkspaceId): Promise<Extract<P4Principal, { kind: "person" }>> {
	const made = await s.n.things.createPerson({ name, madeBy: BY }, context);
	await s.n.things.setRole(
		{ workspace, party: { kind: "person", person: made }, role: "participant", source: BY, by: BY },
		context,
	);
	return { kind: "person", person: made, name };
}

/** A tab of `principal`'s: a host of its own linked to the server (as a page's), its `SessionPresence` of `session`. */
async function tab(principal: P4Principal, session: SessionId) {
	const [toServer, fromClient] = memoryLinkPair();
	const page = createHost<P4Principal>({ onError: () => {} });
	opened.push(page);
	s.n.host.accept(fromClient, { principal }, context);
	page.connect(toServer, { principal: { kind: "server" } }, context);
	await page.load([], context);
	const presence = page.hold(SessionPresence, { session }, context);
	return { page, presence };
}

/** Waits until `presence` lists exactly `names`. */
async function lists(presence: Reference<typeof SessionPresence>, names: readonly string[]): Promise<void> {
	await until(
		presence.here,
		(here) => here !== undefined && here.length === names.length && here.every((row, i) => row.name === names[i]),
		within(`here: ${names.join(", ")}`, context),
	);
}

describe("who is here", () => {
	it("lists the people holding it, once per person, until they release or their link drops", async () => {
		const session = await s.session("Deploy fix");
		const anna = await person("Anna", session);
		const leo = await person("Leo", session);
		const first = await tab(anna, session);
		await lists(first.presence, ["Anna"]);
		const second = await tab(leo, session);
		await lists(first.presence, ["Anna", "Leo"]);
		await lists(second.presence, ["Anna", "Leo"]);
		// Anna's second tab: still one Anna.
		const again = await tab(anna, session);
		await lists(again.presence, ["Anna", "Leo"]);
		again.presence.release();
		await lists(first.presence, ["Anna", "Leo"]);
		// Leo closes his tab: his link drops.
		await second.page.close(context);
		await lists(first.presence, ["Anna"]);
		first.presence.release();
	});

	it("takes out a person who lost access: their hold denied, gone for everyone", async () => {
		const session = await s.session("Deploy fix");
		const anna = await person("Anna", session);
		const leo = await person("Leo", session);
		const annas = await tab(anna, session);
		const leos = await tab(leo, session);
		await lists(annas.presence, ["Anna", "Leo"]);
		await s.n.things.unsetRole({ workspace: session, party: { kind: "person", person: leo.person } }, context);
		await until(leos.presence.state, (state) => state.kind !== "live", within("Leo's hold denied", context));
		await lists(annas.presence, ["Anna"]);
	});

	it("keeps each session's own, a change elsewhere leaving this row the same array; never lets a worker in", async () => {
		const fix = await s.session("Deploy fix");
		const other = await s.session("Other");
		const anna = await person("Anna", fix);
		const leo = await person("Leo", other);
		const annas = await tab(anna, fix);
		await lists(annas.presence, ["Anna"]);
		const row = annas.presence.here.value;
		const leos = await tab(leo, other);
		await lists(leos.presence, ["Leo"]);
		assert.equal(annas.presence.here.value, row, "a change in another session tells this one nothing");
		const worker = await tab({ kind: "worker", session: fix }, fix);
		await until(
			worker.presence.state,
			(state) => state.kind !== "live" && state.kind !== "loading",
			within("refused", context),
		);
		assert.equal(annas.presence.here.value, row);
	});
});

describe("bySession", () => {
	const session = (id: string) => ids.session(id);
	const ref = (id: string, principal?: P4Principal): Presence<typeof SessionPresence, P4Principal> => ({
		params: { session: session(id) },
		...(principal === undefined ? {} : { principal }),
		incarnation: "i",
	});
	const p = (person: string, name: string) => ({ kind: "person", person: person as PersonId, name }) as const;

	it("lists people only, once per person, by name; keeps an unchanged session's row", () => {
		const first = bySession(
			[
				ref("s1", p("2", "Leo")),
				ref("s1", p("1", "Anna")),
				ref("s1", p("1", "Anna")),
				ref("s1"),
				ref("s2", p("3", "Kim")),
			],
			{},
		);
		assert.deepEqual(first, {
			s1: [
				{ person: "1", name: "Anna" },
				{ person: "2", name: "Leo" },
			],
			s2: [{ person: "3", name: "Kim" }],
		});
		const next = bySession([ref("s1", p("1", "Anna")), ref("s1", p("2", "Leo"))], first);
		assert.equal(next.s1, first.s1, "the same people: the same array");
		assert.equal(next.s2, undefined, "a session nobody holds has no row");
	});
});
