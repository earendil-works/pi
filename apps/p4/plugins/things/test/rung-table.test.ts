// A kind's rung table (`rung-table.ts`, target §3, §11): per audience and rung the ticks it has (every tick whose
// reach the rung meets, for that audience, closed over `gives`), per plugin role the ticks it adds; the table a kind
// computes once, and the same table from its record (what an uninstalled kind's things are answered by); then every
// built-in kind's table against ERNDL-1534's matrix: kind × rung × audience → the ticks granted.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	AgentKind,
	admin,
	BackupKind,
	BUILT_IN_MODEL_PROVIDERS,
	CodingToolsKind,
	editor,
	FileVaultKind,
	NotesKind,
	Pi,
	Plain,
	participant,
	plugin,
	SessionDefaultsKind,
	SessionWorkspace,
	ThisDevice,
	viewer,
} from "@earendil-works/p4/v1";
import { FauxModelProvider } from "../../../src/api/v1/faux-model-provider/contract.ts";
import { Coding, Project } from "../../coding/contract.ts";
import { recordedTicksOf } from "../kind-forms.ts";
import { type RungTable, rungTableOf, type TableTick, ticksAt } from "../rung-table.ts";
import { ADMIN_REACH, RUNGS, type Rung } from "../rungs.ts";

const forums = plugin("acme.forums");
const label = (key: string) => ({ namespace: "acme.forums", key, params: [] });
const Moderator = forums.role("moderator", { label: label("moderator") });

/** A forum thread: reading, posting, locking (Admin or Moderator), an agents' tick and a people-only one. */
const Thread = forums.thing("thread", {
	version: 1,
	ticks: {
		read: { label: label("read"), atLeast: viewer },
		post: { label: label("post"), atLeast: participant, gives: ["read"] },
		lock: { label: label("lock"), atLeast: [admin, Moderator], gives: ["post"] },
		summarize: { label: label("summarize"), for: "agents", atLeast: viewer },
		rename: { label: label("rename"), for: "people", atLeast: editor, gives: ["read"] },
	},
});

/** What each rung has, in order Viewer to Admin. */
function rows(table: RungTable, audience: "people" | "agents", extras?: readonly string[]): string[][] {
	return RUNGS.map((rung: Rung) => [...ticksAt(table, rung, audience, extras)].sort());
}

describe("a rung table", () => {
	it("gives each rung the ticks its reach meets, closed over what they give, per audience", () => {
		const { table } = Thread.info;
		assert.deepEqual(rows(table, "people"), [
			["read"],
			["post", "read"],
			["post", "read", "rename"],
			["lock", "post", "read", "rename"],
		]);
		assert.deepEqual(rows(table, "agents"), [
			["read", "summarize"],
			["post", "read", "summarize"],
			["post", "read", "summarize"],
			["lock", "post", "read", "summarize"],
		]);
	});

	it("adds a plugin role's ticks with what they give, at any rung", () => {
		const { table } = Thread.info;
		assert.deepEqual(rows(table, "people", [Moderator.name]), [
			["lock", "post", "read"],
			["lock", "post", "read"],
			["lock", "post", "read", "rename"],
			["lock", "post", "read", "rename"],
		]);
		// A role no tick of the kind names adds nothing, and the rung's own set is answered as it is.
		assert.equal(ticksAt(table, viewer, "people", ["acme.forums.other"]), ticksAt(table, viewer, "people"));
	});

	it("gives a kind whose ticks have no `atLeast` only Admin anything", () => {
		const table = rungTableOf(
			[
				{ name: "manage", for: "people", atLeast: ADMIN_REACH, gives: ["use"] },
				{ name: "use", for: "all", atLeast: ADMIN_REACH, gives: [] },
			],
			"test.kind",
		);
		assert.deepEqual(rows(table, "people"), [[], [], [], ["manage", "use"]]);
		assert.deepEqual(rows(table, "agents"), [[], [], [], ["use"]]);
	});

	describe("refuses a tick giving one at a higher rung: a rung's ticks are closed", () => {
		const reach = (rung: Rung, roles: readonly string[] = []) => ({ rung, roles: [...roles] });
		const MOD = "acme.forums.moderator";
		const CASES: readonly {
			readonly name: string;
			readonly ticks: readonly TableTick[];
			readonly refused?: RegExp;
		}[] = [
			{
				name: "Participant's write gives Viewer's read",
				ticks: [
					{ name: "read", for: "all", atLeast: reach(viewer), gives: [] },
					{ name: "write", for: "all", atLeast: reach(participant), gives: ["read", "add"] },
				],
			},
			{
				name: "Admin's tick gives a lower one",
				ticks: [
					{ name: "manage", for: "all", atLeast: ADMIN_REACH, gives: ["read"] },
					{ name: "read", for: "all", atLeast: reach(viewer), gives: [] },
				],
			},
			{
				name: "a lower tick gives a higher one: refused",
				ticks: [
					{ name: "moderate", for: "all", atLeast: reach(participant), gives: ["export"] },
					{ name: "export", for: "all", atLeast: ADMIN_REACH, gives: [] },
				],
				refused:
					/test\.kind\.ticks\.moderate: at participant, gives "export", which is at admin: a rung's ticks are closed/,
			},
			{
				name: "a plugin role only adds: Admin or Moderator locks, which gives Participant's post",
				ticks: [
					{ name: "post", for: "all", atLeast: reach(participant), gives: [] },
					{ name: "lock", for: "all", atLeast: reach(admin, [MOD]), gives: ["post"] },
				],
			},
			{
				name: "rung entries are compared: Participant or Moderator gives an Editor tick, refused",
				ticks: [
					{ name: "edit", for: "all", atLeast: reach(editor), gives: [] },
					{ name: "lock", for: "all", atLeast: reach(participant, [MOD]), gives: ["edit"] },
				],
				refused: /at participant, gives "edit", which is at editor/,
			},
			{
				name: "the given tick's plugin roles don't count: Viewer's read gives Participant-or-Moderator's post, refused",
				ticks: [
					{ name: "post", for: "all", atLeast: reach(participant, [MOD]), gives: [] },
					{ name: "read", for: "all", atLeast: reach(viewer), gives: ["post"] },
				],
				refused: /at viewer, gives "post", which is at participant/,
			},
		];
		for (const { name, ticks, refused } of CASES) {
			it(name, () => {
				if (refused === undefined) rungTableOf(ticks, "test.kind");
				else assert.throws(() => rungTableOf(ticks, "test.kind"), refused);
			});
		}
	});

	it("is the same from the kind's record as from its declaration", () => {
		const recorded: TableTick[] = recordedTicksOf(Thread.info).ticks;
		assert.deepEqual(rungTableOf(recorded, Thread.name), Thread.info.table);
	});
});

/**
 * ERNDL-1534's matrix (pass 1): each built-in kind's ticks per rung, a person's and the agents', Viewer to Admin. The
 * `Workspace` contract's rows come with its rungs (target §8).
 */
const MATRIX: readonly {
	readonly kind: { readonly name: string; readonly info: { readonly table: RungTable } };
	readonly people: readonly (readonly string[])[];
	readonly agents: readonly (readonly string[])[];
}[] = [
	{
		kind: NotesKind,
		people: [["read"], ["read", "write"], ["read", "write"], ["read", "write"]],
		agents: [["read"], ["read", "write"], ["read", "write"], ["read", "write"]],
	},
	{
		kind: AgentKind,
		people: [
			["read"],
			["read", "send", "stop"],
			["configure", "read", "send", "stop"],
			["configure", "read", "send", "stop"],
		],
		agents: [["read"], ["read"], ["configure", "read"], ["configure", "read"]],
	},
	{
		kind: SessionDefaultsKind,
		people: [["read"], ["read"], ["edit", "read"], ["edit", "read"]],
		agents: [["use"], ["use"], ["use"], ["use"]],
	},
	{
		kind: ThisDevice,
		people: [[], ["use"], ["use"], ["use"]],
		agents: [["work"], ["work"], ["work"], ["work"]],
	},
	...[BUILT_IN_MODEL_PROVIDERS[0]!, FauxModelProvider].map((kind) => ({
		kind,
		people: [[], [], [], ["manage"]],
		agents: [["use"], ["use"], ["use"], ["use"]],
	})),
	{
		kind: CodingToolsKind,
		people: [[], [], [], []],
		agents: [
			["bash", "edit", "read", "write"],
			["bash", "edit", "read", "write"],
			["bash", "edit", "read", "write"],
			["bash", "edit", "read", "write"],
		],
	},
	{ kind: BackupKind, people: [[], [], [], ["manage"]], agents: [[], [], [], []] },
	{ kind: FileVaultKind, people: [[], [], [], []], agents: [[], [], [], []] },
];

describe("the built-in kinds' tables (ERNDL-1534)", () => {
	for (const { kind, people, agents } of MATRIX) {
		it(`${kind.name}: a person's and the agents' ticks, Viewer to Admin`, () => {
			assert.deepEqual(rows(kind.info.table, "people"), people);
			assert.deepEqual(rows(kind.info.table, "agents"), agents);
		});
	}

	it("who may make each built-in kind and workspace kind", () => {
		const made = [
			NotesKind,
			AgentKind,
			SessionDefaultsKind,
			ThisDevice,
			BUILT_IN_MODEL_PROVIDERS[0]!,
			FauxModelProvider,
			CodingToolsKind,
			BackupKind,
			FileVaultKind,
			Pi,
			Plain,
			SessionWorkspace,
			Project,
			Coding,
		].map((kind) => [kind.name, kind.info.make]);
		assert.deepEqual(Object.fromEntries(made), {
			"p4.notes.notes": { atLeast: editor, for: "all" },
			"p4.sessions.agent": undefined,
			"p4.sessions.defaults": { atLeast: editor, for: "people" },
			"p4.environments.this-device": undefined,
			[BUILT_IN_MODEL_PROVIDERS[0]!.name]: { atLeast: editor, for: "people" },
			"p4.test-model-provider.faux": { atLeast: editor, for: "people" },
			"p4.tools.coding": undefined,
			"p4.backup.backup": undefined,
			"p4.secrets.file": undefined,
			"p4.things.pi": undefined,
			"p4.things.plain": { atLeast: editor, for: "all" },
			"p4.sessions.session": { atLeast: editor, for: "all" },
			"p4.coding.project": { atLeast: editor, for: "all" },
			"p4.coding.coding": undefined,
		});
	});

	it("where each may be: seeded in Pi, overriding, linkable", () => {
		const placed = [
			NotesKind,
			AgentKind,
			SessionDefaultsKind,
			ThisDevice,
			CodingToolsKind,
			BackupKind,
			FileVaultKind,
		];
		assert.deepEqual(
			placed.map(({ name, info }) => [name, info.seed?.name, info.override, info.linkable]),
			[
				["p4.notes.notes", undefined, false, true],
				["p4.sessions.agent", undefined, false, false],
				["p4.sessions.defaults", "Defaults", true, true],
				["p4.environments.this-device", "This device", false, true],
				["p4.tools.coding", undefined, true, true],
				["p4.backup.backup", "Backup", false, true],
				["p4.secrets.file", "Local key vault", false, true],
			],
		);
	});
});
