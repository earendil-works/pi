// A kind's rung table (`rung-table.ts`, target §3, §11): per audience and rung the ticks it has (every tick whose
// reach for that audience the rung meets, closed over `gives`), per plugin role the ticks it adds, per rung the `here`
// ticks it has (read by the role at the place a thing is opened through) and the refusal of a here tick giving a
// member; the table a kind computes once, and the same table from its record (what an uninstalled kind's things are
// answered by); then every built-in kind's table against ERNDL-1534's matrix: kind × rung × audience → the ticks
// granted, and the here ticks.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { admin, editor, method, Pi, participant, plugin, RUNGS, type Rung, viewer } from "@earendil-works/pi-roam/v1";
import { BackupKind } from "@earendil-works/pi-roam/v1/backup";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { builtInModelProviders } from "@earendil-works/pi-roam/v1/providers";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { AgentKind, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { FauxModelProvider } from "../../src/api/v1/testing/faux-model-provider/contract.ts";
import { recordedTicksOf } from "../../src/things/kind-forms.ts";
import { type RungTable, rungTableOf, type TableTick, ticksAt } from "../../src/things/rung-table.ts";
import { ADMIN_REACH, type Reach } from "../../src/things/rungs.ts";
import { isInternalTick, WorkspaceContractKind } from "../../src/things/workspace.ts";

const forums = plugin("acme.forums");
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

/** The here ticks each rung has, in order Viewer to Admin. */
function hereRows(table: RungTable, audience: "people" | "agents"): string[][] {
	return RUNGS.map((rung: Rung) => [...table.here[audience][rung]].sort());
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
				{ name: "manage", for: "people", atLeast: ADMIN_REACH, here: false, gives: ["use"] },
				{ name: "use", for: "all", atLeast: ADMIN_REACH, here: false, gives: [] },
			],
			"test.kind",
		);
		assert.deepEqual(rows(table, "people"), [[], [], [], ["manage", "use"]]);
		assert.deepEqual(rows(table, "agents"), [[], [], [], ["use"]]);
	});

	describe("refuses a tick giving one at a higher rung: a rung's ticks are closed", () => {
		const reach = (rung: Rung, roles: readonly string[] = []): Reach => ({
			people: { rung, roles: [...roles] },
			agents: { rung, roles: [...roles] },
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
					{ name: "read", for: "all", atLeast: reach(viewer), here: false, gives: [] },
					{ name: "write", for: "all", atLeast: reach(participant), here: false, gives: ["read", "add"] },
				],
			},
			{
				name: "Admin's tick gives a lower one",
				ticks: [
					{ name: "manage", for: "all", atLeast: ADMIN_REACH, here: false, gives: ["read"] },
					{ name: "read", for: "all", atLeast: reach(viewer), here: false, gives: [] },
				],
			},
			{
				name: "a lower tick gives a higher one: refused",
				ticks: [
					{ name: "moderate", for: "all", atLeast: reach(participant), here: false, gives: ["export"] },
					{ name: "export", for: "all", atLeast: ADMIN_REACH, here: false, gives: [] },
				],
				refused:
					/test\.kind\.ticks\.moderate: at participant for people, gives "export", which is at admin: a rung's ticks are closed/,
			},
			{
				name: "a plugin role only adds: Admin or Moderator locks, which gives Participant's post",
				ticks: [
					{ name: "post", for: "all", atLeast: reach(participant), here: false, gives: [] },
					{ name: "lock", for: "all", atLeast: reach(admin, [MOD]), here: false, gives: ["post"] },
				],
			},
			{
				name: "rung entries are compared: Participant or Moderator gives an Editor tick, refused",
				ticks: [
					{ name: "edit", for: "all", atLeast: reach(editor), here: false, gives: [] },
					{ name: "lock", for: "all", atLeast: reach(participant, [MOD]), here: false, gives: ["edit"] },
				],
				refused: /at participant for people, gives "edit", which is at editor/,
			},
			{
				name: "the given tick's plugin roles don't count: Viewer's read gives Participant-or-Moderator's post, refused",
				ticks: [
					{ name: "post", for: "all", atLeast: reach(participant, [MOD]), here: false, gives: [] },
					{ name: "read", for: "all", atLeast: reach(viewer), here: false, gives: ["post"] },
				],
				refused: /at viewer for people, gives "post", which is at participant/,
			},
			{
				name: "per party kind: people's Editor and agents' Admin configure gives a Viewer read",
				ticks: [
					{ name: "read", for: "all", atLeast: reach(viewer), here: false, gives: [] },
					{ name: "configure", for: "all", atLeast: each(editor, admin), here: false, gives: ["read"] },
				],
			},
			{
				name: "closed for each party kind: Editor's tick gives one agents have only at Admin, refused",
				ticks: [
					{ name: "configure", for: "all", atLeast: each(editor, admin), here: false, gives: [] },
					{ name: "tidy", for: "all", atLeast: reach(editor), here: false, gives: ["configure"] },
				],
				refused: /test\.kind\.ticks\.tidy: at editor for agents, gives "configure", which is at admin/,
			},
			{
				name: "a tick for people only declares one atLeast for both, refused otherwise",
				ticks: [{ name: "sign", for: "people", atLeast: each(editor, admin), here: false, gives: [] }],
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

	describe("here ticks: read at the place a thing is opened through", () => {
		const reach = (rung: Rung): Reach => ({ people: { rung, roles: [] }, agents: { rung, roles: [] } });
		const MOD = "acme.forums.moderator";

		it("gives each rung its here ticks, closed over the ticks they give; plugin roles add none", () => {
			const table = rungTableOf(
				[
					{ name: "watch", for: "people", atLeast: reach(viewer), here: false, gives: [] },
					{ name: "steer", for: "people", atLeast: reach(editor), here: true, gives: ["watch"] },
					{ name: "drive", for: "agents", atLeast: reach(participant), here: true, gives: [] },
					{
						name: "tune",
						for: "all",
						atLeast: { people: { rung: admin, roles: [MOD] }, agents: { rung: admin, roles: [MOD] } },
						here: false,
						gives: ["doTune"],
					},
				],
				"test.kind",
			);
			// A rung's own ticks are as without `here`: a here tick is a tick of its rung where the thing lives.
			assert.deepEqual(rows(table, "people"), [
				["watch"],
				["watch"],
				["steer", "watch"],
				["steer", "tune", "watch"],
			]);
			assert.deepEqual(hereRows(table, "people"), [[], [], ["steer", "watch"], ["steer", "watch"]]);
			assert.deepEqual(hereRows(table, "agents"), [[], ["drive"], ["drive"], ["drive"]]);
		});

		it("a kind without here ticks has none at any rung", () => {
			assert.deepEqual(hereRows(Thread.info.table, "people"), [[], [], [], []]);
			assert.deepEqual(hereRows(Thread.info.table, "agents"), [[], [], [], []]);
		});

		it("refuses a here tick giving a member of its kind: it gives only other ticks", () => {
			assert.throws(
				() =>
					rungTableOf(
						[
							{ name: "read", for: "all", atLeast: reach(viewer), here: false, gives: [] },
							{ name: "steer", for: "all", atLeast: reach(editor), here: true, gives: ["read", "setName"] },
						],
						"test.kind",
					),
				/test\.kind\.ticks\.steer: a here tick gives no members of its kind, only other ticks; it gives "setName"/,
			);
		});

		it("refuses a here tick naming a plugin role: the role at a place below is read by its rung alone", () => {
			assert.throws(
				() =>
					rungTableOf(
						[
							{
								name: "steer",
								for: "all",
								atLeast: { people: { rung: editor, roles: [MOD] }, agents: { rung: editor, roles: [MOD] } },
								here: true,
								gives: [],
							},
						],
						"test.kind",
					),
				/test\.kind\.ticks\.steer: a here tick names no plugin role \(it names "acme\.forums\.moderator"\): only rungs/,
			);
		});

		it("plugin roles cannot give here indirectly", () => {
			// Admin or a Moderator locks; Lock gives Steer (Admin's, read at the place): a Moderator would get Steer by a
			// plugin role, which a place below never reads.
			const moderated: Reach = { people: { rung: admin, roles: [MOD] }, agents: { rung: admin, roles: [MOD] } };
			const ticks = (lockGives: string): TableTick[] => [
				{ name: "steer", for: "all", atLeast: reach(admin), here: true, gives: [] },
				{ name: "pin", for: "all", atLeast: reach(admin), here: false, gives: ["steer"] },
				{ name: "lock", for: "all", atLeast: moderated, here: false, gives: [lockGives] },
			];
			assert.throws(
				() => rungTableOf(ticks("steer"), "test.kind"),
				/test\.kind\.ticks\.lock: names the plugin role "acme\.forums\.moderator" and gives the here tick "steer": a here tick is reached by rungs only/,
			);
			assert.throws(
				() => rungTableOf(ticks("pin"), "test.kind"),
				/test\.kind\.ticks\.lock: names the plugin role "acme\.forums\.moderator" and gives the here tick "steer" through "pin"/,
			);
		});

		it("refuses a here tick giving a member through a tick it gives", () => {
			assert.throws(
				() =>
					rungTableOf(
						[
							{ name: "edit", for: "all", atLeast: reach(editor), here: false, gives: ["setName"] },
							{ name: "steer", for: "all", atLeast: reach(editor), here: true, gives: ["edit"] },
						],
						"test.kind",
					),
				/test\.kind\.ticks\.steer: a here tick gives no members of its kind, only other ticks; it gives "setName" through "edit"/,
			);
		});

		it("refuses it in a kind's declaration and in an interface's", () => {
			assert.throws(
				() =>
					forums.thing("lathe", {
						version: 1,
						methods: { spin: method() },
						ticks: { run: { label: label("run"), atLeast: editor, here: true, gives: ["spin"] } },
					}),
				/acme\.forums\.lathe\.ticks\.run: a here tick gives no members of its kind, only other ticks; it gives "spin"/,
			);
			assert.throws(
				() =>
					forums.interface("tool", {
						version: 1,
						methods: { spin: method() },
						ticks: { run: { label: label("run"), atLeast: editor, here: true, gives: ["spin"] } },
					}),
				/acme\.forums\.tool v1\.ticks\.run: a here tick gives no members of its kind, only other ticks; it gives "spin"/,
			);
		});
	});

	it("is the same from the kind's record as from its declaration", () => {
		const recorded: TableTick[] = recordedTicksOf(Thread.info).ticks;
		assert.deepEqual(rungTableOf(recorded, Thread.name), Thread.info.table);
		// A kind with a here tick: its record keeps it.
		assert.deepEqual(rungTableOf(recordedTicksOf(ThisDevice.info).ticks, ThisDevice.name), ThisDevice.info.table);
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
	/** The here ticks per rung, a person's and the agents' (none when left out). */
	readonly here?: { readonly people: readonly (readonly string[])[]; readonly agents: readonly (readonly string[])[] };
}[] = [
	{
		kind: DocumentKind,
		people: [["read"], ["read", "write"], ["read", "write"], ["read", "write"]],
		agents: [["read"], ["read", "write"], ["read", "write"], ["read", "write"]],
	},
	{
		kind: AgentKind,
		people: [
			["read"],
			["archive", "read", "send", "stop"],
			["archive", "configure", "read", "send", "stop"],
			["archive", "configure", "read", "send", "stop"],
		],
		// Archive is for all from Participant: the session's own agents archive their subagents through their Editor role.
		// Spawn is the agents' only, at Editor: the session's own agents register subagents and choose their tools.
		agents: [
			["read"],
			["archive", "read"],
			["archive", "configure", "read", "spawn"],
			["archive", "configure", "read", "spawn"],
		],
	},
	{
		kind: SessionDefaultsKind,
		people: [["read"], ["read"], ["edit", "read"], ["edit", "read"]],
		// Editing changes what agents do: theirs only at Admin (a setup agent), not a session's own (Editor).
		agents: [["read"], ["read"], ["read"], ["edit", "read"]],
	},
	{
		kind: ThisDevice,
		// Use is hands-on, an Editor's, read at the place the machine is opened through.
		people: [["read"], ["read"], ["read", "use"], ["read", "use"]],
		agents: [["work"], ["work"], ["work"], ["work"]],
		here: { people: [[], [], ["read", "use"], ["read", "use"]], agents: [[], [], [], []] },
	},
	{
		// A built-in model provider's version 8: Configure (Admin's, for all) and Sign in (Admin's, people).
		kind: builtInModelProviders()[0]!,
		people: [["read"], ["read"], ["read"], ["configure", "manage", "read", "signIn"]],
		agents: [["use"], ["use"], ["use"], ["configure", "use"]],
	},
	{
		kind: FauxModelProvider,
		people: [["read"], ["read"], ["read"], ["manage", "read"]],
		agents: [["use"], ["use"], ["use"], ["use"]],
	},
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
		// Request at Participant only for people; Move and Rename at Editor; Hide at Editor for people, Admin for agents;
		// Share at Admin. The admission grants the internal ticks separately.
		kind: WorkspaceContractKind,
		people: [[], ["request"], ["hide", "move", "rename", "request"], ["hide", "move", "rename", "request", "share"]],
		agents: [[], [], ["move", "rename"], ["hide", "move", "rename", "share"]],
	},
	{ kind: FileVaultKind, people: [[], [], [], []], agents: [[], [], [], []] },
];

/** No here ticks at any rung, a person's and the agents'. */
const NO_HERE = { people: [[], [], [], []], agents: [[], [], [], []] };

describe("the built-in kinds' tables (ERNDL-1534)", () => {
	for (const { kind, people, agents, here = NO_HERE } of MATRIX) {
		it(`${kind.name}: a person's and the agents' ticks, Viewer to Admin`, () => {
			// The workspace's internal ticks are the admission's, never a rung's to give: left out.
			const given = (audience: "people" | "agents") =>
				rows(kind.info.table, audience).map((ticks) =>
					kind === WorkspaceContractKind ? ticks.filter((tick) => !isInternalTick(tick)) : ticks,
				);
			assert.deepEqual(given("people"), people);
			assert.deepEqual(given("agents"), agents);
			assert.deepEqual(hereRows(kind.info.table, "people"), here.people);
			assert.deepEqual(hereRows(kind.info.table, "agents"), here.agents);
		});
	}

	it("who may make each built-in kind and workspace kind", () => {
		const made = [
			DocumentKind,
			AgentKind,
			SessionDefaultsKind,
			ThisDevice,
			builtInModelProviders()[0]!,
			FauxModelProvider,
			CodingToolsKind,
			BackupKind,
			FileVaultKind,
			Pi,
			SessionWorkspace,
			Project,
		].map((kind) => [kind.name, kind.info.make]);
		assert.deepEqual(Object.fromEntries(made), {
			"pi.markdown-documents.document": { atLeast: { people: editor, agents: editor }, for: "all" },
			"pi.sessions.agent": undefined,
			"pi.sessions.defaults": { atLeast: { people: editor, agents: admin }, for: "all" },
			"pi.environments.this-device": undefined,
			[builtInModelProviders()[0]!.name]: { atLeast: { people: editor, agents: editor }, for: "people" },
			"pi.test-model-provider.faux": { atLeast: { people: editor, agents: editor }, for: "people" },
			"pi.tools.coding": { atLeast: { people: editor, agents: admin }, for: "all" },
			"pi.backup.backup": undefined,
			"pi.secrets.file": undefined,
			"pi.things.pi": undefined,
			"pi.sessions.session": { atLeast: { people: editor, agents: editor }, for: "all" },
			"pi.coding.project": { atLeast: { people: editor, agents: editor }, for: "all" },
		});
	});

	it("where each may be: seeded in Pi, overriding", () => {
		const placed = [
			DocumentKind,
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
				["pi.markdown-documents.document", undefined, false],
				["pi.sessions.agent", undefined, false],
				["pi.sessions.defaults", "Session defaults", true],
				["pi.environments.this-device", "This device", false],
				["pi.tools.coding", "Coding tools", true],
				["pi.backup.backup", "Backup", false],
				["pi.secrets.file", "Built-in key vault", false],
			],
		);
	});
});
