// Here ticks in the answers (`access-rules.ts` `#ticksOn`, `rules.ts` `ticksThrough`; target §11, "A thing from
// above"): a lathe living at Pi (Pi › P › S, and R beside P), its Operate at Editor read at the place it is opened
// through. Through a place below its own a caller gets the capped role's ticks and the here ticks of their role at that
// place: Admin at Pi operates and tunes everywhere; a project's Editor operates through the project and its places; a
// place's Participant only watches; an Editor of one place alone operates there; at its own place nothing changes. A
// None row on the thing, no presence at the place, or a Private place cutting the rows from above give nothing; a
// here tick for agents reaches a new session's own agents (Editor of it).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Caller,
	callerKeyOf,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	editor,
	method,
	type PiRoamPrincipal,
	type PluginFacet,
	participant,
	plugin,
	type Reference,
	type Role,
	type Source,
	type ThingId,
	viewer,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Gives, NEW_AGENTS, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");
const label = (key: string) => ({ namespace: "test", key, params: [] });

/**
 * A machine's shape: Watch (people, Viewer), Operate (people, Editor, read at the place opened through) giving Watch,
 * Drive (agents, Editor, read there too), and Tune (Admin) giving a method: a here tick gives no member.
 */
const Lathe = testNames.thing("lathe", {
	version: 1,
	methods: { doTune: method() },
	ticks: {
		watch: { label: label("watch"), for: "people", atLeast: viewer },
		operate: { label: label("operate"), for: "people", atLeast: editor, here: true, gives: ["watch"] },
		drive: { label: label("drive"), for: "agents", atLeast: editor, here: true },
		tune: { label: label("tune"), gives: ["doTune"] },
	},
});

/** The lathe's plugin as a host loads it. */
const LATHE: PluginFacet<PiRoamPrincipal> = {
	name: "roam-test-lathe",
	facet: defineFacet((host) => thingServer(host, Lathe, { implement: () => ({ doTune: async () => null }) })),
};

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;
let p: WorkspaceId;
let s: WorkspaceId;
let r: WorkspaceId;
let lathe: ThingId;

beforeEach(async () => {
	w = await world(context, [LATHE]);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	p = await area(pi, "P");
	s = await area(p, "S");
	r = await area(pi, "R");
	lathe = ids.thing(await store.make({ kind: Lathe.name, workspace: pi, name: "Lathe", input: {}, by: BY }, context));
});

afterEach(() => w.close(context));

/** A place below `parent`, Private when asked. */
const area = (parent: WorkspaceId, name: string, isPrivate = false) =>
	store.makeWorkspace(
		{ kind: TestArea.name, workspace: parent, name, input: { private: isPrivate }, by: BY },
		context,
	);

/** A person with `role` at `workspace`. */
async function person(name: string, workspace: WorkspaceId, role: Role): Promise<Extract<Caller, { kind: "person" }>> {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const caller = { kind: "person", person: id } as const;
	await store.setRole({ workspace, party: caller, role, source: BY, by: BY }, context);
	return caller;
}

/** `caller`'s ticks on the lathe as seen from `workspace` (`undefined`: no answer at all). */
async function ticksAt(workspace: WorkspaceId, caller: Caller): Promise<readonly string[] | undefined> {
	const answer = await store.answerOf({ workspace, thing: lathe, callerKey: callerKeyOf(caller) }, context);
	return answer?.ticks;
}

describe("here ticks: read by the role at the place a thing is opened through", () => {
	it("Admin at Pi operates and tunes, at the lathe's place and through every place below", async () => {
		const ann = await person("Ann", pi, "admin");
		for (const at of [pi, p, s])
			assert.deepEqual(await ticksAt(at, ann), ["operate", "tune", "watch"], "Ann's ticks everywhere");
	});

	it("a project's Editor with no row at Pi operates through the project and the places below it", async () => {
		const anna = await person("Anna", p, "editor");
		assert.deepEqual(await ticksAt(p, anna), ["operate", "watch"], "Anna operates through P");
		assert.deepEqual(await ticksAt(s, anna), ["operate", "watch"], "Anna operates through S");
		assert.equal(await ticksAt(pi, anna), undefined, "Anna isn't present at Pi: nothing there");
	});

	it("a place's Participant only watches; an Editor of that place alone operates there", async () => {
		const ben = await person("Ben", s, participant);
		assert.deepEqual(await ticksAt(s, ben), ["watch"], "Ben watches through S");
		const eve = await person("Eve", s, editor);
		assert.deepEqual(await ticksAt(s, eve), ["operate", "watch"], "Eve operates through S");
	});

	it("changes nothing at the thing's own place: a Participant at Pi watches, there and through P", async () => {
		const pat = await person("Pat", pi, participant);
		assert.deepEqual(await ticksAt(pi, pat), ["watch"], "Pat at the lathe's place");
		assert.deepEqual(await ticksAt(p, pat), ["watch"], "Pat through P");
	});

	it("follows a change of the role at the place: raised to Editor there, operating; lowered, watching", async () => {
		const ben = await person("Ben", s, participant);
		await store.setRole({ workspace: s, party: ben, role: editor, source: BY, by: BY }, context);
		assert.deepEqual(await ticksAt(s, ben), ["operate", "watch"], "Ben raised");
		await store.setRole({ workspace: s, party: ben, role: viewer, source: BY, by: BY }, context);
		assert.deepEqual(await ticksAt(s, ben), ["watch"], "Ben lowered");
	});

	it("gives nothing to a party a None row on the thing takes out, whatever its role at the place", async () => {
		const nora = await person("Nora", p, editor);
		await store.setRole({ workspace: p, thing: lathe, party: nora, role: "none", source: BY, by: BY }, context);
		assert.equal(await ticksAt(p, nora), undefined, "Nora's None on the lathe through P");
		assert.equal(await ticksAt(s, nora), undefined, "Nora's None on the lathe through S");
	});

	it("gives nothing through a place without presence there, nor through a Private place rows from above stop at", async () => {
		const cid = await person("Cid", r, editor);
		assert.deepEqual(await ticksAt(r, cid), ["operate", "watch"], "Cid operates through R");
		assert.equal(await ticksAt(s, cid), undefined, "Cid isn't present at S");
		const anna = await person("Anna", p, editor);
		const hidden = await area(p, "Hidden", true);
		assert.equal(await ticksAt(hidden, anna), undefined, "Anna's row at P stops at Hidden");
	});

	it("gives a here tick only to its audience: a person's Editor never drives", async () => {
		const anna = await person("Anna", p, editor);
		assert.ok(!(await ticksAt(p, anna))?.includes("drive"));
	});
});

describe("here ticks for agents", () => {
	it("a new session's own agents, Editor of it, drive what comes down from its place", async () => {
		// The agents of a session yet to be made right below P: Participant on what comes down, Editor's here ticks.
		const gives = await w.host.get(Gives, { workspace: p, callerKey: NEW_AGENTS }, context);
		try {
			assert.deepEqual(gives.answers.value[lathe]?.ticks, ["drive"], "a new session's agents drive");
		} finally {
			gives.release();
		}
	});
});
