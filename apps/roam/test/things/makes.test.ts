// `makes` (`makes.ts`, target §8; things-decisions 168, 229), the rule alone over a catalog of the test kinds: a kind
// is offered when the caller's rung reaches its `make` for their party kind and its `for` covers them; never a kind
// without `make` (only its plugin makes it), a workspace kind or a kind that only shapes workspaces made below
// (`appliesOnlyBelow`) where workspaces aren't held (a leaf, an unregistered kind), an `override` kind with one living
// here, or, for agents, a kind that gives agents no tick, or a kind a lock fixes (requested or in force, refused by the
// lock's layer, another catalog); `makes` a sorted list of kind names; `mayMake`; catalogs and offers compared field by
// field.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	admin,
	editor,
	type KindInfo,
	type KindName,
	mayMake,
	obj,
	oneOf,
	Pi,
	participant,
	plugin,
	type Role,
	type TableItem,
	viewer,
} from "@earendil-works/pi-roam/v1";
import type { KindFacts } from "../../src/things/kind-facts.ts";
import { catalogOf, makesOf, mayMakeKind, sameCatalog, sameMakes } from "../../src/things/makes.ts";
import type { LockGate } from "../../src/things/policy.ts";
import type { WorkspaceKindInfo } from "../../src/things/workspace.ts";
import { Board, Defaults, Login, TestArea, TestLeaf, TestSession, Tools } from "./kinds.ts";
import { lockOf, now, OPEN_POLICY, withFacts } from "./policies.ts";

const testNames = plugin("test");

const label = (key: string) => ({ namespace: "test", key, params: [] });

/** A workspace kind holding workspaces, made by Editors (people and agents), registered from the start. */
const Space = testNames.workspace("space", { leaf: false, make: { atLeast: editor }, input: obj({}) });

/** A kind only for people (no tick for agents), made by Participants. */
const Note = testNames.thing("note", {
	version: 1,
	make: { atLeast: participant },
	ticks: { read: { label: label("read"), for: "people", atLeast: viewer } },
});

/** A machine interface (Use for agents), and a kind implementing it made by people Editors only. */
const Machine = testNames.interface("machine", {
	version: 1,
	state: { status: oneOf("ready", "unavailable") },
	ticks: { use: { label: label("use"), for: "agents", atLeast: viewer } },
});
const Ssh = testNames.thing("ssh", {
	implements: Machine,
	version: 1,
	make: { atLeast: editor, for: "people" },
	ticks: {},
});

/** Session defaults' shape: an `override` kind whose things only shape workspaces made below (`appliesOnlyBelow`). */
const Preset = testNames.thing("preset", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	appliesOnlyBelow: true,
	ticks: { use: { label: label("use"), atLeast: viewer } },
});

const item = <T>(value: T, plugin = "test"): TableItem<T> => ({ plugin, value });

/** The kinds' table: the board, the login (people), the tools (no make), the note, the machine, the defaults. */
const KINDS = new Map<KindName, TableItem<KindInfo & { readonly policy: KindFacts }>>(
	[Board, Login, Tools, Note, Ssh, Defaults].map((kind) => [kind.name, item(withFacts(kind.info))] as const),
);

/** The registered workspace kinds: Pi, the space, the leaf, the session, and more when asked. */
function workspaceKinds(...more: { readonly name: KindName; readonly info: WorkspaceKindInfo }[]) {
	return new Map([Pi, Space, TestLeaf, TestSession, ...more].map((kind) => [kind.name, item(kind.info)] as const));
}

const CATALOG = catalogOf(KINDS, workspaceKinds(), OPEN_POLICY);

/** What a caller of `audience` with `role` may make in a workspace of kind `here` (no override thing living there). */
const makes = (role: Role, audience: "people" | "agents", here: KindName = Space.name, lives: KindName[] = []) =>
	makesOf(CATALOG, here, role, audience, (kind) => lives.includes(kind));

describe("what a caller may make", () => {
	it("follows the caller's rung against each kind's make, for people", () => {
		assert.deepEqual(makes("none", "people"), []);
		assert.deepEqual(makes(viewer, "people"), []);
		assert.deepEqual(makes(participant, "people"), [Note.name]);
		// Sorted by name; Pi's and the tools' have no make (only their plugin's).
		assert.deepEqual(makes(editor, "people"), [
			Board.name,
			Defaults.name,
			TestLeaf.name,
			Login.name,
			Note.name,
			TestSession.name,
			Space.name,
			Ssh.name,
		]);
		assert.deepEqual(makes(admin, "people"), makes(editor, "people"));
	});

	it("for agents: their own rung per kind, only kinds for all that give agents a tick", () => {
		// The login and the machine are for people (`for: "people"`); the note gives agents no tick.
		assert.deepEqual(makes(editor, "agents"), [Board.name, TestLeaf.name, TestSession.name, Space.name]);
		// The defaults: an agent at Admin (configuring is people's Editor and agents' Admin).
		assert.deepEqual(makes(admin, "agents"), [
			Board.name,
			Defaults.name,
			TestLeaf.name,
			TestSession.name,
			Space.name,
		]);
	});

	it("offers no workspace kind in a leaf, nor in a workspace whose kind no plugin registers", () => {
		const inLeaf = makes(editor, "people", TestLeaf.name);
		assert.ok(!inLeaf.includes(Space.name) && !inLeaf.includes(TestLeaf.name) && inLeaf.includes(Board.name));
		const unknown = makes(editor, "people", "test.gone" as KindName);
		assert.ok(!unknown.includes(Space.name) && unknown.includes(Board.name));
	});

	it("offers a kind that only shapes workspaces made below only where workspaces are held", () => {
		const withPreset = catalogOf(
			new Map([...KINDS, [Preset.name, item(withFacts(Preset.info))]]),
			workspaceKinds(),
			OPEN_POLICY,
		);
		const offered = (here: KindName, audience: "people" | "agents" = "people", role: Role = editor) =>
			makesOf(withPreset, here, role, audience, () => false).includes(Preset.name);
		assert.equal(offered(Space.name), true);
		assert.equal(offered(Space.name, "agents", admin), true);
		for (const here of [TestSession.name, TestLeaf.name, "test.gone" as KindName]) {
			assert.equal(offered(here), false, `people in ${here}`);
			assert.equal(offered(here, "agents", admin), false, `agents in ${here}`);
		}
	});

	it("offers an override kind only where none of it lives", () => {
		assert.ok(makes(editor, "people").includes(Defaults.name));
		assert.ok(!makes(editor, "people", Space.name, [Defaults.name]).includes(Defaults.name));
	});

	it("offers no kind a lock fixes, requested or in force: its catalog entry is refused by the lock's layer", () => {
		const gated = now([], {
			gates: new Map([[Note.name, { ...lockOf(""), kind: "applying", since: 0 } as LockGate]]),
		});
		const inForce = now([], { locked: new Map([[Note.name, lockOf("seed")]]) });
		for (const policy of [gated, inForce]) {
			const catalog = catalogOf(KINDS, workspaceKinds(), policy);
			const note = catalog.kinds.find((kind) => kind.name === Note.name);
			assert.deepEqual(note?.policy, { key: "policyLocked", by: "admin" }, "the lock refuses the make");
			assert.ok(!makesOf(catalog, Space.name, editor, "people", () => false).includes(Note.name));
			assert.equal(sameCatalog(CATALOG, catalog), false, "another catalog: the workspaces' makes asked again");
		}
	});

	it("offers a workspace kind registered later once the catalog has it", () => {
		const withArea = catalogOf(KINDS, workspaceKinds(TestArea), OPEN_POLICY);
		assert.ok(makesOf(withArea, Space.name, editor, "people", () => false).includes(TestArea.name));
		assert.ok(!makes(editor, "people").includes(TestArea.name));
	});
});

describe("mayMakeKind", () => {
	it("is the per-kind rule a make's commit checks: rung, party kind, agents' ticks, held workspaces", () => {
		const kind = (name: KindName) => CATALOG.kind(name)!;
		assert.equal(mayMakeKind(kind(Board.name), editor, "people", true), true);
		assert.equal(mayMakeKind(kind(Board.name), participant, "people", true), false);
		assert.equal(mayMakeKind(kind(Login.name), admin, "agents", true), false);
		assert.equal(mayMakeKind(kind(Note.name), admin, "agents", true), false);
		assert.equal(mayMakeKind(kind(Defaults.name), editor, "agents", true), false);
		assert.equal(mayMakeKind(kind(Defaults.name), admin, "agents", true), true);
		assert.equal(mayMakeKind(kind(Space.name), editor, "people", false), false);
		assert.equal(mayMakeKind(kind(Tools.name), admin, "people", true), false);
		assert.equal(mayMakeKind(kind(Board.name), "none", "people", true), false);
		const preset = catalogOf(
			new Map([[Preset.name, item(withFacts(Preset.info))]]),
			workspaceKinds(),
			OPEN_POLICY,
		).kind(Preset.name)!;
		assert.equal(mayMakeKind(preset, editor, "people", true), true);
		assert.equal(mayMakeKind(preset, admin, "people", false), false);
	});
});

describe("mayMake and comparisons", () => {
	it("mayMake reads a kind's name in `makes`", () => {
		assert.equal(mayMake([Board.name], Board), true);
		assert.equal(mayMake([Board.name], Login), false);
	});

	it("compares catalogs field by field and offers by value", () => {
		assert.equal(sameCatalog(CATALOG, catalogOf(KINDS, workspaceKinds(), OPEN_POLICY)), true);
		assert.equal(sameCatalog(CATALOG, catalogOf(KINDS, workspaceKinds(TestArea), OPEN_POLICY)), false);
		const fewer = new Map(KINDS);
		fewer.delete(Note.name);
		assert.equal(sameCatalog(CATALOG, catalogOf(fewer, workspaceKinds(), OPEN_POLICY)), false);
		// A kind changed only in `appliesOnlyBelow` (a reload of its plugin): another catalog.
		const below = new Map(KINDS);
		below.set(Defaults.name, item(withFacts({ ...Defaults.info, appliesOnlyBelow: true })));
		assert.equal(sameCatalog(CATALOG, catalogOf(below, workspaceKinds(), OPEN_POLICY)), false);
		// A kind changed only in `override` (one per place, then not): another catalog.
		const additive = new Map(KINDS);
		additive.set(Defaults.name, item(withFacts({ ...Defaults.info, override: false })));
		assert.equal(sameCatalog(CATALOG, catalogOf(additive, workspaceKinds(), OPEN_POLICY)), false);
		assert.equal(sameMakes([Board.name], [Board.name]), true);
		assert.equal(sameMakes([Board.name], [Login.name]), false);
		assert.equal(sameMakes([], [Board.name]), false);
	});
});
