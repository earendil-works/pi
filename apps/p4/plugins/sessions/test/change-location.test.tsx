// Change location… (`change-location.tsx`) on page stand-ins, with the commands plugin's and the sessions plugin's real
// page facets: the start screen's holder (`LocationCommand`, kind `start`): its first page the machines (This device
// first, one offline left out), its second the picked machine's home and recent folders, a
// pick handing the holder the location; a typed path from `~` placed by the machine first; a
// conversation's holder (kind `conversation`): offered only with Configure on the session's agent thing, a pick moving
// the conversation through `moveLocation`. Each holder sits in a command scope of its own, as a composer and the start
// screen sit in their view's. The platform is Windows here, so `mod` is Ctrl.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	memberNames,
	ordered,
	type Static,
} from "@earendil-works/p4/v1";
import { type MachineId, MachineRow, Machines, MachineV1, ThisDevice } from "@earendil-works/p4/v1/environments";
import { Files } from "@earendil-works/p4/v1/files";
import type { Location } from "@earendil-works/p4/v1/harness";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInRows,
} from "@earendil-works/p4/v1/testing/page";
import { CommandScope } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import {
	menuClosed,
	openMenu as openMenuWith,
	pickRow as pick,
	piKeysStandIn,
	menuRows as rows,
} from "../../../test/command-menu-rows.ts";
import { onPlatform } from "../../../test/platform.ts";
import { AgentKind, ConversationInfo, ConversationSetting, SessionWorkspace } from "../contract.ts";
import { LocationCommand } from "../contract.web.ts";
import { RecentFolders } from "../own.ts";

const PI = ids.workspace("pi");
const SESSION = ids.session("deploy-fix");
const AGENT = ids.thing("agent", AgentKind);
const MAIN = ids.conversation("1");
const device = ids.thing("device", MachineV1) as MachineId;
const box = ids.thing("box", MachineV1) as MachineId;
const off = ids.thing("off", MachineV1) as MachineId;

/** The machines' order as `Machines` lists them. */
const MachineOrder = ordered(MachineRow, { key: ["machine"], order: ["sortName", "machine"] });

/** The machines (box, This device, off offline), each's home `/home/<name>`, the recent `/home/<name>/recent`. */
const SERVED: StandIn = (() => {
	const rows = [
		{ machine: box, name: "box", status: "available" },
		{ machine: device, name: "this", status: "available" },
		{ machine: off, name: "off", status: "unavailable" },
	].map(
		(row) => ({ ...row, sortName: row.name, usable: true, agentsWork: true }) as never as Static<typeof MachineRow>,
	);
	const machines = standInRows("machines", MachineOrder, rows);
	const name = (machine: MachineId) => rows.find((row) => row.machine === machine)?.name;
	return {
		serve: (host, calls) => {
			machines.serve(host);
			host.serve(
				Machines,
				(_params, _principal, _admitted, self) => ({ machines: machines.list(self, "machines").value }),
				{ admit: () => constant(allow({})) },
			);
			const refused = async () => {
				throw new Error("not asked here");
			};
			host.serve(
				Files,
				(params) =>
					({
						...Object.fromEntries(memberNames(Files).methods.map((each) => [each, refused])),
						home: constant({ kind: "found", home: `/home/${name(params.machine)}` }),
						// Placed: as typed, recorded.
						folder: (args: { readonly path: string }, ctx: never) =>
							calls.answer({ contract: Files.name, params, method: "folder", args }, ctx),
					}) as never,
				{ admit: () => constant(allow({})) },
			);
			host.serve(
				RecentFolders,
				({ machine }) => ({
					folders: constant({ rows: [`/home/${name(machine)}/recent`] as FolderPath[], moreAfter: false }),
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
})();

const CONVERSATIONS = standInRows("conversations", ordered(ConversationInfo, { key: ["conversation"] }), []);
const SETTINGS = standInRows("settings", ordered(ConversationSetting, { key: ["conversation"] }), []);

/** The session's agent thing: its location on box's home; its methods answered by the case. */
const AGENTS = standIn(AgentKind, ({ self, answer }) => ({
	conversations: CONVERSATIONS.list(self, "conversations").value,
	subagents: constant({ rows: [], moreAfter: false }),
	archivedSubagents: constant({ rows: [], moreAfter: false }),
	settings: SETTINGS.list(self, "settings").value,
	model: constant(null),
	location: constant({ machine: box, folder: "/home/box" as FolderPath }),
	main: constant(MAIN),
	setModel: (args, ctx) => answer("setModel", args, ctx),
	moveLocation: (args, ctx) => answer("moveLocation", args, ctx),
	setCompaction: (args, ctx) => answer("setCompaction", args, ctx),
	setMain: (args, ctx) => answer("setMain", args, ctx),
	addAgent: (args, ctx) => answer("addAgent", args, ctx),
	setTools: (args, ctx) => answer("setTools", args, ctx),
	archiveAgent: (args, ctx) => answer("archiveAgent", args, ctx),
}));

/** Pi with This device, and the session with its agent thing, the reader's ticks on it `agentTicks`. */
function opened(agentTicks: readonly string[] = ["read", "configure"]): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: {
				workspace: PI,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: device, kind: ThisDevice.name, name: "This device", ticks: ["work"] }],
				children: [
					{
						workspace: SESSION,
						kind: SessionWorkspace.name,
						name: "Deploy fix",
						things: [{ thing: AGENT, kind: AgentKind.name, name: "Agents", ticks: agentTicks }],
					},
				],
			},
			builtIns: ["commands", "sessions", "mentions", "transcript", "things", "preferences"],
			serve: [piKeysStandIn(), SERVED, CONVERSATIONS, SETTINGS, AGENTS],
			answers: ({ method, args }) =>
				method === "folder"
					? (args as { readonly path: string }).path
					: method === "moveLocation"
						? null
						: undefined,
		},
		context,
	);
}

/** What the start screen's holder was handed. */
const picked: Location[] = [];

/** The start screen's holder of `value`, in a command scope of its own with a button to focus. */
function Start({ value }: { readonly value: Location | null }) {
	return (
		<CommandScope>
			<button data-holder="" type="button" />
			<LocationCommand
				kind="start"
				onChange={(location) => void picked.push(location)}
				value={value}
				workspace={PI}
			/>
		</CommandScope>
	);
}

/** A session composer's holder: the session's main conversation, in a command scope of its own. */
function Conversation() {
	return (
		<CommandScope>
			<button data-holder="" type="button" />
			<LocationCommand conversation={MAIN} kind="conversation" session={SESSION} />
		</CommandScope>
	);
}

/** Puts the focus in the holder, then opens the menu, once its rows are there. */
async function openMenu(page: PageStandIns, title?: string): Promise<void> {
	await waitFor(() => assert.ok(document.querySelector("[data-holder]") !== null, "the holder"));
	document.querySelector<HTMLElement>("[data-holder]")?.focus();
	await openMenuWith(page, title);
}

let page: PageStandIns | undefined;

/** Each Change location suite runs off a Mac and checks and closes only the page its case opened. */
function locationCases(): void {
	onPlatform("Win32");
	afterEach(async () => {
		const done = page;
		page = undefined;
		picked.length = 0;
		if (done === undefined) return;
		try {
			assert.deepEqual(done.errors, []);
		} finally {
			await done.close(context);
		}
	});
}

describe("Change location… on the start screen", () => {
	locationCases();

	it("lists the machines, then the picked one's folders, and hands the holder a pick", async () => {
		page = await opened();
		page.render(<Start value={{ machine: box, folder: "/home/box" as FolderPath }} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(rows(), ["this", "box"], "This device first, the offline one left out"));
		await pick(page, "box");
		await waitFor(() => assert.deepEqual(rows(), ["Home", "~/recent"]));
		await pick(page, "~/recent");
		await waitFor(menuClosed);
		await waitFor(() => assert.equal(picked.length, 1));
		assert.deepEqual(picked, [{ machine: box, folder: "/home/box/recent" }]);
	});

	it("places a typed path from ~ on the machine before handing it over", async () => {
		page = await opened();
		page.render(<Start value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await pick(page, "box");
		await page.user.type(document.querySelector<HTMLElement>("[data-command-menu] input")!, "~/code");
		await pick(page, "Use ~/code");
		await waitFor(menuClosed);
		await waitFor(() => assert.equal(picked.length, 1));
		assert.deepEqual(picked, [{ machine: box, folder: "/home/box/code" }]);
		assert.deepEqual(
			page.log.calls.flatMap(({ method, args }) => (method === "folder" ? [args] : [])),
			[{ path: "/home/box/code" }],
		);
	});
});

describe("Change location… of a session's conversation", () => {
	locationCases();

	it("moves the conversation through its agent thing's moveLocation", async () => {
		page = await opened();
		page.render(<Conversation />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await pick(page, "this");
		await pick(page, "Home");
		await waitFor(menuClosed);
		await waitFor(() =>
			assert.deepEqual(
				page!.log.calls.flatMap(({ method, args }) => (method === "moveLocation" ? [args] : [])),
				[{ conversation: MAIN, location: { machine: device, folder: "/home/this" } }],
			),
		);
	});

	it("is not offered without Configure on the session's agent thing", async () => {
		page = await opened(["read"]);
		page.render(<Conversation />);
		await openMenu(page);
		assert.ok(!rows().includes("Change location…"), rows().join(", "));
	});
});
