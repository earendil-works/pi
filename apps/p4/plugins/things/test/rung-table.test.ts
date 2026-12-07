// A kind's rung table (`rung-table.ts`, target §3, §11): per audience and rung the ticks it has (every tick whose
// reach for that audience the rung meets, closed over `gives`), per plugin role the ticks it adds; the table a kind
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
import { ADMIN_REACH, type Reach, RUNGS, type Rung } from "../rungs.ts";
import { isInternalTick, WorkspaceContractKind } from "../workspace.ts";

const forums = plugin("acme.forums");

/** The label every plugin role a reach of these tables names carries (a label is no part of what a tick gives). */
const ROLE_LABEL = { namespace: "acme.forums", key: "role", params: [] };
const label = (key: string) => ({ namespace: "acme.forums", key, params: [] });
const Moderator = forums.role("moderator", { label: label("moderator") });

/**
 * A forum thread: reading, posting, locking (Admin or Moderator), pinning (people at Editor, agents at Admin), an
 * agents' tick and a people-only one.
 */
const Thread = forums.thing("thread", {
	version: 1,
	ticks: {
		read: { label: label("read"), atLeast: viewer },
		post: { label: label("post"), atLeast: participant, gives: ["read"] },
		lock: { label: label("lock"), atLeast: [admin, Moderator], gives: ["post"] },
		pin: { label: label("pin"), atLeast: { people: editor, agents: admin }, gives: ["read"] },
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
			["pin", "post", "read", "rename"],
			["lock", "pin", "post", "read", "rename"],
		]);
		// Pin is the agents' only at Admin: a session's own agents (Editor of it) don't pin.
		assert.deepEqual(rows(table, "agents"), [
			["read", "summarize"],
			["post", "read", "summarize"],
			["post", "read", "summarize"],
			["lock", "pin", "post", "read", "summarize"],
		]);
	});

	it("adds a plugin role's ticks with what they give, at any rung", () => {
		const { table } = Thread.info;
		assert.deepEqual(rows(table, "people", [Moderator.name]), [
			["lock", "post", "read"],
			["lock", "post", "read"],
			["lock", "pin", "post", "read", "rename"],
			["lock", "pin", "post", "read", "rename"],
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
		const reach = (rung: Rung, roles: readonly string[] = []): Reach => ({
			people: { rung, roles: roles.map((name) => ({ name, label: ROLE_LABEL })) },
			agents: { rung, roles: roles.map((name) => ({ name, label: ROLE_LABEL })) },
		});
		const each = (people: Rung, agents: Rung): Reach => ({
			people: { rung: people, roles: [] },
			agents: { rung: agents, roles: [] },
		});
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
					/test\.kind\.ticks\.moderate: at participant for people, gives "export", which is at admin: a rung's ticks are closed/,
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
				refused: /at participant for people, gives "edit", which is at editor/,
			},
			{
				name: "the given tick's plugin roles don't count: Viewer's read gives Participant-or-Moderator's post, refused",
				ticks: [
					{ name: "post", for: "all", atLeast: reach(participant, [MOD]), gives: [] },
					{ name: "read", for: "all", atLeast: reach(viewer), gives: ["post"] },
				],
				refused: /at viewer for people, gives "post", which is at participant/,
			},
			{
				name: "per party kind: people's Editor and agents' Admin configure gives a Viewer read",
				ticks: [
					{ name: "read", for: "all", atLeast: reach(viewer), gives: [] },
					{ name: "configure", for: "all", atLeast: each(editor, admin), gives: ["read"] },
				],
			},
			{
				name: "closed for each party kind: Editor's tick gives one agents have only at Admin, refused",
				ticks: [
					{ name: "configure", for: "all", atLeast: each(editor, admin), gives: [] },
					{ name: "tidy", for: "all", atLeast: reach(editor), gives: ["configure"] },
				],
				refused: /test\.kind\.ticks\.tidy: at editor for agents, gives "configure", which is at admin/,
			},
			{
				name: "a tick for people only declares one atLeast for both, refused otherwise",
				ticks: [{ name: "sign", for: "people", atLeast: each(editor, admin), gives: [] }],
				refused: /test\.kind\.ticks\.sign: for people only, so its atLeast is one for both/,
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
 * ERNDL-1534's matrix: each built-in kind's ticks per rung, a person's and the agents', Viewer to Admin, and the
 * `Workspace` contract's (target §8).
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
		// Editing changes what agents do: theirs only at Admin (a setup agent), not a session's own (Editor).
		agents: [["read"], ["read"], ["read"], ["edit", "read"]],
	},
	{
		kind: ThisDevice,
		people: [["read"], ["read", "use"], ["read", "use"], ["read", "use"]],
		agents: [["work"], ["work"], ["work"], ["work"]],
	},
	...[BUILT_IN_MODEL_PROVIDERS[0]!, FauxModelProvider].map((kind) => ({
		kind,
		people: [["read"], ["read"], ["read"], ["manage", "read"]],
		agents: [["use"], ["use"], ["use"], ["use"]],
	})),
	{
		kind: CodingToolsKind,
		people: [["read"], ["read"], ["edit", "read"], ["edit", "read"]],
		// Switching changes what agents may do: theirs only at Admin (a setup agent), not a session's own (Editor).
		agents: [
			["read", "use"],
			["read", "use"],
			["read", "use"],
			["edit", "read", "use"],
		],
	},
	{ kind: BackupKind, people: [[], [], [], ["manage"]], agents: [[], [], [], []] },
	{
		// The `Workspace` contract (its internal ticks, granted by the admission, apart): Move and Rename at Editor, Hide at
		// Editor for people and Admin for agents (a session's own agents don't hide), Share at Admin.
		kind: WorkspaceContractKind,
		people: [[], [], ["hide", "move", "rename"], ["hide", "move", "rename", "share"]],
		agents: [[], [], ["move", "rename"], ["hide", "move", "rename", "share"]],
	},
	{ kind: FileVaultKind, people: [[], [], [], []], agents: [[], [], [], []] },
];

describe("the built-in kinds' tables (ERNDL-1534)", () => {
	for (const { kind, people, agents } of MATRIX) {
		it(`${kind.name}: a person's and the agents' ticks, Viewer to Admin`, () => {
			// The workspace's internal ticks are the admission's, never a rung's to give: left out.
			const given = (audience: "people" | "agents") =>
				rows(kind.info.table, audience).map((ticks) =>
					kind === WorkspaceContractKind ? ticks.filter((tick) => !isInternalTick(tick)) : ticks,
				);
			assert.deepEqual(given("people"), people);
			assert.deepEqual(given("agents"), agents);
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
			"p4.notes.notes": { atLeast: { people: editor, agents: editor }, for: "all" },
			"p4.sessions.agent": undefined,
			"p4.sessions.defaults": { atLeast: { people: editor, agents: admin }, for: "all" },
			"p4.environments.this-device": undefined,
			[BUILT_IN_MODEL_PROVIDERS[0]!.name]: { atLeast: { people: editor, agents: editor }, for: "people" },
			"p4.test-model-provider.faux": { atLeast: { people: editor, agents: editor }, for: "people" },
			"p4.tools.coding": { atLeast: { people: editor, agents: admin }, for: "all" },
			"p4.backup.backup": undefined,
			"p4.secrets.file": undefined,
			"p4.things.pi": undefined,
			"p4.things.plain": { atLeast: { people: editor, agents: editor }, for: "all" },
			"p4.sessions.session": { atLeast: { people: editor, agents: editor }, for: "all" },
			"p4.coding.project": { atLeast: { people: editor, agents: editor }, for: "all" },
			"p4.coding.coding": undefined,
		});
	});

	it("where each may be: seeded in Pi, overriding", () => {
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
			placed.map(({ name, info }) => [name, info.seed?.name, info.override]),
			[
				["p4.notes.notes", undefined, false],
				["p4.sessions.agent", undefined, false],
				["p4.sessions.defaults", "Defaults", true],
				["p4.environments.this-device", "This device", false],
				["p4.tools.coding", "Coding tools", true],
				["p4.backup.backup", "Backup", false],
				["p4.secrets.file", "Local key vault", false],
			],
		);
	});
});
