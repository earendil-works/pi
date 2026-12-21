// Who has a session open now (`presence.ts`, target §9 "Who is here"): pages held over links of their own, as a
// browser tab's: two people holding a session's `SessionPresence` both count both, a person's second tab counts them
// once, a released hold and a dropped link take them out, a lost access (their role removed) denies their hold and
// takes them out for everyone; another session's presence is its own, and its change leaves this one's first ones the
// same array; a worker is never let in. A join past the first four tells the holders only the count (`first` the same
// array). `SessionHere` lists everyone by name, whole (60 people: 60 at once), live, in Chord's order of the list (mixed
// case by code unit, ties by id); a join or a leave tells the list that row alone, the others keeping their objects.
// `bySession` (pure): people only, once per person, by name, an unchanged session's row kept.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	type Host,
	memoryLinkPair,
	type PersonId,
	type PiRoamPrincipal,
	type Presence,
	type Reference,
	type SessionId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { FIRST_HERE, SessionHere, SessionPresence } from "../contract.ts";
import { bySession } from "../presence.ts";
import { type SessionsServer, sessionsServer, withMachines, withModels } from "./sessions.ts";

let s: SessionsServer;
const opened: Host<PiRoamPrincipal>[] = [];

beforeEach(async () => {
	s = await sessionsServer(context, [...(await withMachines(context)), ...(await withModels(context))]);
});

afterEach(async () => {
	await Promise.all(opened.splice(0).map((host) => host.close(context)));
	await s.close();
});

/** A person named `name` with a role (`participant`) in `workspace`; their principal. */
async function person(name: string, workspace: WorkspaceId): Promise<Extract<PiRoamPrincipal, { kind: "person" }>> {
	const made = await s.n.things.createPerson({ name, madeBy: BY }, context);
	await s.n.things.setRole(
		{ workspace, party: { kind: "person", person: made }, role: "participant", source: BY, by: BY },
		context,
	);
	return { kind: "person", person: made, name };
}

/** A tab of `principal`'s: a host of its own linked to the server (as a page's), its `SessionPresence` of `session`. */
async function tab(principal: PiRoamPrincipal, session: SessionId) {
	const [toServer, fromClient] = memoryLinkPair();
	const page = createHost<PiRoamPrincipal>({ onError: () => {} });
	opened.push(page);
	s.n.host.accept(fromClient, { principal }, context);
	page.connect(toServer, { principal: { kind: "server" } }, context);
	await page.load([], context);
	const presence = page.hold(SessionPresence, { session }, context);
	return { page, presence };
}

/** Waits until `presence` counts `names.length` people, the first ones of `names` by name. */
async function lists(presence: Reference<typeof SessionPresence>, names: readonly string[]): Promise<void> {
	const first = names.slice(0, FIRST_HERE);
	await until(presence.count, (count) => count === names.length, within(`${names.length} here`, context));
	await until(
		presence.first,
		(rows) => rows !== undefined && rows.length === first.length && rows.every((row, i) => row.name === first[i]),
		within(`first: ${first.join(", ")}`, context),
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
		const row = annas.presence.first.value;
		const leos = await tab(leo, other);
		await lists(leos.presence, ["Leo"]);
		assert.equal(annas.presence.first.value, row, "a change in another session tells this one nothing");
		const worker = await tab({ kind: "worker", session: fix }, fix);
		await until(
			worker.presence.state,
			(state) => state.kind !== "live" && state.kind !== "loading",
			within("refused", context),
		);
		assert.equal(annas.presence.first.value, row);
	});

	it("tells a join past the first four as a count, and lists everyone by name, whole", async () => {
		const session = await s.session("Deploy fix");
		const names = Array.from({ length: 60 }, (_, i) => `Guest ${String(i).padStart(2, "0")}`);
		const people = await Promise.all(names.map((name) => person(name, session)));
		const watcher = await tab(people[0]!, session);
		for (const each of people.slice(1, FIRST_HERE)) await tab(each, session);
		await lists(watcher.presence, names.slice(0, FIRST_HERE));
		const first = watcher.presence.first.value;
		await Promise.all(people.slice(FIRST_HERE).map((each) => tab(each, session)));
		await lists(watcher.presence, names);
		assert.equal(watcher.presence.first.value, first, "the first ones unchanged: the same array");
		// Followed while the test reads it, as a page's list is while it shows.
		const here = watcher.page.hold(SessionHere, { session }, context, { follow: ["list"] });
		const all = await until(here.list, (list) => list?.rows.length === 60, within("everyone", context));
		assert.deepEqual([all.rows.map((row) => row.name), all.moreAfter], [names, false]);
		here.release();
	});

	it("lists in Chord's order (mixed case, ties by id); a join or a leave tells its row, the others stay the same objects", async () => {
		const session = await s.session("Names");
		const names = ["a1", "a2", "Same", "Same", "b", "C1", "C2"];
		const people = await Promise.all(names.map((name) => person(name, session)));
		// By UTF-16 code unit ("C" before "a"), then by id: the declared order.
		const inOrder = (rows: readonly { readonly name: string; readonly person: string }[]) =>
			[...rows].sort((x, y) =>
				x.name !== y.name ? (x.name < y.name ? -1 : 1) : x.person < y.person ? -1 : x.person > y.person ? 1 : 0,
			);
		const watcher = await tab(people[0]!, session);
		const tabs = await Promise.all(people.slice(1).map((each) => tab(each, session)));
		await until(watcher.presence.count, (count) => count === names.length, within("all here", context));
		const here = watcher.page.hold(SessionHere, { session }, context, { follow: ["list"] });
		const before = await until(here.list, (list) => list?.rows.length === names.length, within("everyone", context));
		assert.deepEqual(
			before.rows.map((row) => row.person),
			inOrder(people).map((each) => each.person),
		);
		// "B" joins in the middle (before the "C"s), "b"'s tab closes.
		const joined = await person("B", session);
		await tab(joined, session);
		await tabs[names.indexOf("b") - 1]!.page.close(context);
		const now = [...people.filter((each) => each.name !== "b"), joined];
		const after = await until(
			here.list,
			(list) => list?.rows.length === now.length && list.rows.some((row) => row.name === "B"),
			within("B in, b out", context),
		);
		assert.deepEqual(
			after.rows.map((row) => row.person),
			inOrder(now).map((each) => each.person),
		);
		const kept = after.rows.filter((row) => row.name !== "B");
		assert.ok(
			kept.every((row) => before.rows.includes(row)),
			"the rows that stayed are the same objects: the join and the leave told their own rows",
		);
		here.release();
	});
});

describe("bySession", () => {
	const session = (id: string) => ids.session(id);
	const ref = (id: string, principal?: PiRoamPrincipal): Presence<typeof SessionPresence, PiRoamPrincipal> => ({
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
