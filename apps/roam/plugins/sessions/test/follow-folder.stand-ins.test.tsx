// The sessions plugin's folder option in a move's dialog (`follow-folder.ts`, the page registry's `MoveOption`) on page
// stand-ins, its offer asked as the move dialog asks it, on the page's host: a session already working in the folder
// the destination's nearest session defaults name is offered nothing; one whose main conversation alone works
// elsewhere is offered that folder; a destination whose default is a scratch folder offers nothing; nothing without
// Configure on the session's agents (a real World has no such mover: moving needs Share in the session, Admin there,
// which passes any row on its agent thing). The dialog drawing the offer, its step after the move and the offer's
// check of the machine rule through the real World stay the browser's (`follow-folder.test.ts`, ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, ordered, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, MachineRow, Machines } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import {
	AgentKind,
	ConversationInfo,
	ConversationSetting,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { type SessionDefaults, SessionDefaultsKind } from "../contract.ts";
import { followFolder } from "../follow-folder.ts";

const pi = ids.workspace("pi");
const a = ids.workspace("a");
const b = ids.workspace("b");
const session = ids.workspace("session");
const agent = ids.thing("agent", AgentKind);
const defaultsThing = ids.thing("defaults", SessionDefaultsKind);
const machine = "slayer" as MachineId;
const main = ids.conversation("1");

/** A location on the machine at `folder`. */
const at = (folder: string) => ({ machine, folder }) as Location;

/** B's session defaults with location `location`. */
const defaultsAt = (location: SessionDefaults["location"]): SessionDefaults => ({
	model: null,
	location,
	shared: true,
	opensWith: null,
});

/** B's session defaults: their location is `/srv/b` unless a case sets another. */
const defaults = standInValue<SessionDefaults>(defaultsAt({ kind: "folder", location: at("/srv/b") }));

/** The session's default location and its main conversation's own: sources a case sets. */
const own = standInValue<Location | null>(null);
const settings = standInRows("settings", ordered(ConversationSetting, { key: ["conversation"] }), []);
const conversations = standInRows("conversations", ordered(ConversationInfo, { key: ["conversation"] }), []);

/** The machine, usable to the mover and the agents at B. */
const MACHINES = standInRows("machines", ordered(MachineRow, { key: ["machine"], order: ["sortName", "machine"] }), [
	{ machine, name: "slayer", sortName: "slayer", access: "use", agentsWork: true, status: "ready" },
]);
const MACHINE: StandIn = {
	serve: (host) => {
		MACHINES.serve(host);
		host.serve(
			Machines,
			(_params, _principal, _admitted, self) => ({ machines: MACHINES.list(self, "machines").value }),
			{ admit: () => constant(allow({})) },
		);
	},
};

/** Pi > A > the session (its agent thing, Configure) and Pi > B (its session defaults, Read). */
function opened(): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				children: [
					{
						workspace: a,
						kind: ids.kind("pi.things.folder"),
						name: "A",
						children: [
							{
								workspace: session,
								kind: SessionWorkspace.name,
								name: "S",
								things: [{ thing: agent, kind: AgentKind.name, name: "Agents", ticks: ["read", "configure"] }],
							},
						],
					},
					{
						workspace: b,
						kind: ids.kind("pi.things.folder"),
						name: "B",
						things: [{ thing: defaultsThing, kind: SessionDefaultsKind.name, name: "Defaults", ticks: ["read"] }],
					},
				],
			},
			serve: [
				settings,
				conversations,
				MACHINE,
				standIn(SessionDefaultsKind, ({ self, answer }) => ({
					// Granted by Read: a builder.
					defaults: () => defaults.watch(self),
					setFields: (args, ctx) => answer("setFields", args, ctx),
				})),
				standIn(AgentKind, ({ self, answer }) => ({
					conversations: conversations.list(self, "conversations").value,
					subagents: constant({ rows: [], moreAfter: false }),
					archivedSubagents: constant({ rows: [], moreAfter: false }),
					settings: settings.list(self, "settings").value,
					model: constant(null),
					location: own.watch(self),
					main: constant(main),
					setModel: (args, ctx) => answer("setModel", args, ctx),
					moveLocation: (args, ctx) => answer("moveLocation", args, ctx),
					setCompaction: (args, ctx) => answer("setCompaction", args, ctx),
					setMain: (args, ctx) => answer("setMain", args, ctx),
					addAgent: (args, ctx) => answer("addAgent", args, ctx),
					setTools: (args, ctx) => answer("setTools", args, ctx),
					archiveAgent: (args, ctx) => answer("archiveAgent", args, ctx),
				})),
			],
		},
		context,
	);
}

/** The folder option's offer for moving the session to `to`, asked on the page's host: its label's words, or none. */
async function offered(page: PageStandIns, to: WorkspaceId): Promise<string | undefined> {
	const offer = await followFolder.offer(
		{ workspace: session, kind: SessionWorkspace.name, to, host: page.host },
		context,
	);
	return offer === undefined ? undefined : JSON.stringify(offer.label);
}

describe("the folder option", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		own.set(at("/srv/b"));
		settings.set([]);
		defaults.set(defaultsAt({ kind: "folder", location: at("/srv/b") }));
		page = await opened();
	});

	afterEach(() => page.close(context));

	it("offers nothing to a session already working in that folder", async () => {
		settings.set([{ conversation: main, name: "main", location: at("/srv/b") }] as never);
		assert.equal(
			await offered(page, b),
			undefined,
			"nothing offered: the session and its main conversation work there",
		);
		assert.deepEqual(page.errors, []);
	});

	// Astra, ERNDL-1343 round 1: the main conversation moved on its own was missed.
	it("offers the destination when only the main conversation works elsewhere", async () => {
		settings.set([{ conversation: main, name: "main", location: at("/old") }] as never);
		const label = await offered(page, b);
		assert.ok(label?.includes("/srv/b") === true, "the folder is offered when the main conversation works elsewhere");
		assert.deepEqual(page.errors, []);
	});

	it("offers nothing without Configure on the session's agents", async () => {
		settings.set([{ conversation: main, name: "main", location: at("/old") }] as never);
		page.behavior.setTicks(agent, ["read"]);
		assert.equal(await offered(page, b), undefined, "no folder offered without Configure on the session's agents");
		assert.deepEqual(page.errors, []);
	});

	it("offers nothing where the destination's default is a scratch folder: one is made only for a new session", async () => {
		settings.set([{ conversation: main, name: "main", location: at("/old") }] as never);
		defaults.set(defaultsAt({ kind: "scratch", machine }));
		assert.equal(await offered(page, b), undefined, "no offer for a scratch folder on a machine");
		defaults.set(defaultsAt(null));
		assert.equal(await offered(page, b), undefined, "no offer for the first choice, a scratch folder on This device");
		assert.deepEqual(page.errors, []);
	});
});
