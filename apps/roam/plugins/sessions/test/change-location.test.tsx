// Change location… (`change-location.tsx`) and its location page (`location-page.tsx`) on page stand-ins, with the
// commands plugin's and the sessions plugin's real page facets: the start screen's holder (`LocationCommand`, kind
// `start`): the page titled in the field, the location's machine its chip, below an empty query a new scratch folder
// (checked for a scratch choice there, `null` one on This device), the machine's home, recent folders, Browse… and the
// other machines (an offline one shown, not picked), a pick handing the holder the location; Backspace taking the
// machine's chip away (the machines, This device first, a pick of one its folders); words searching the machine's
// folders (`Files.search`, folders alone), a found one placed first; a typed path from `~` listing its folder's
// subfolders (`Files.complete`) under "Use", placed by the machine first, or, for a path the machine says isn't there
// (`Files.nearestFolder`, asked only for a person with Use on it: a name spelled otherwise or a listing cut by its
// bounds never decides), after them "Create", its hint how many folders it makes past one, made by the machine
// (`Files.makeFolder`); a folder there that can't be listed keeps Use and its failure; the base folder a search runs
// below and a relative path is read in (the folder it works in, the place's own, a start holder's `preset`, for a
// subfolder of it; never a scratch folder), a chip after the machine's that Backspace takes away (the home then);
// Browse… going into the current folder (its path typed; Tab on a folder is the browser test's,
// `location-picker.test.ts`); a conversation's holder (kind `conversation`): offered only with Configure on the
// session's agent thing, a pick moving the conversation through `moveLocation`; the place's own folder (the nearest
// session defaults' folder; a start holder's `preset`) offered first in a group of its own, a pick going back there,
// none for a scratch folder a running session can't move into. Each holder sits in a command scope of its own, as a
// composer and the start screen sit in their view's. The platform is Windows here, so `mod` is Ctrl.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	lastName,
	memberNames,
	ordered,
	parentPath,
	type Static,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, MachineRow, Machines, MachineV1, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files, type FilesReach, type NearestFolder } from "@earendil-works/pi-roam/v1/files";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInRows,
} from "@earendil-works/pi-roam/v1/testing/page";
import { CommandScope } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import {
	menuClosed,
	openMenu as openMenuWith,
	pickRow as pick,
	piKeysStandIn,
	menuRows as rows,
} from "../../../test/command-menu-rows.ts";
import { onPlatform } from "../../../test/platform.ts";
import {
	AgentKind,
	ConversationInfo,
	ConversationSetting,
	FIRST_DEFAULTS,
	type LocationChoice,
	type LocationChoiceOrNull,
	SessionDefaultsKind,
	SessionWorkspace,
} from "../contract.ts";
import { LocationCommand } from "../contract.web.ts";
import { messages } from "../messages.ts";
import { RecentFolders } from "../own.ts";

const PI = ids.workspace("pi");
const SESSION = ids.session("deploy-fix");
const AGENT = ids.thing("agent", AgentKind);
const MAIN = ids.conversation("1");
const DEFAULTS = ids.thing("defaults", SessionDefaultsKind);
const device = ids.thing("device", MachineV1) as MachineId;
const box = ids.thing("box", MachineV1) as MachineId;
const off = ids.thing("off", MachineV1) as MachineId;

/** The machines' order as `Machines` lists them. */
const MachineOrder = ordered(MachineRow, { key: ["machine"], order: ["sortName", "machine"] });

/**
 * The machines (box, This device, off offline), each's home `/home/<name>`, the recent `/home/<name>/recent`, each
 * reached as `access` says.
 */
function served(access: FilesReach): StandIn {
	const rows = [
		{ machine: box, name: "box", status: "available" },
		{ machine: device, name: "this", status: "available" },
		{ machine: off, name: "off", status: "unavailable" },
	].map(
		(row) => ({ ...row, sortName: row.name, access: "use", agentsWork: true }) as never as Static<typeof MachineRow>,
	);
	const machines = standInRows("machines", MachineOrder, rows);
	const name = (machine: MachineId) => rows.find((row) => row.machine === machine)?.name;
	return {
		serve: (host, calls) => {
			machines.serve(host);
			host.serve(
				Machines,
				(_params, _principal, _admitted, self) => ({ machines: machines.list(self, "machines").value }),
				{ admit: () => constant(allow({ access: "use" })) },
			);
			const refused = async () => {
				throw new Error("not asked here");
			};
			host.serve(
				Files,
				(params) =>
					({
						...Object.fromEntries(memberNames(Files).methods.map((each) => [each, refused])),
						access: constant(access),
						home: constant({
							kind: "found",
							home: `/home/${name(params.machine)}`,
							scratch: `/data/${name(params.machine)}/scratch`,
						}),
						// Placed or made: as typed, recorded; the searches and listings answered by the case's `answers`.
						folder: (args: { readonly path: string }, ctx: never) =>
							calls.answer({ contract: Files.name, params, method: "folder", args }, ctx),
						makeFolder: (args: { readonly path: string }, ctx: never) =>
							calls.answer({ contract: Files.name, params, method: "makeFolder", args }, ctx),
						// Read alone: refused, as the server refuses it.
						nearestFolder: (args: { readonly path: string }, ctx: never) =>
							access.kind === "read"
								? refused()
								: calls.answer({ contract: Files.name, params, method: "nearestFolder", args }, ctx),
						search: (args: object, ctx: never) =>
							calls.answer({ contract: Files.name, params, method: "search", args }, ctx),
						complete: (args: object, ctx: never) =>
							calls.answer({ contract: Files.name, params, method: "complete", args }, ctx),
					}) as never,
				{ admit: () => constant(allow({ access: "use" })) },
			);
			host.serve(
				RecentFolders,
				({ machine }) => ({
					folders: constant({ rows: [`/home/${name(machine)}/recent`] as FolderPath[], moreAfter: false }),
				}),
				{ admit: () => constant(allow({ access: "use" })) },
			);
		},
	};
}

/** The machines as a person with Use on them reaches them. */
const SERVED = served({ kind: "use" });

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

/**
 * Pi with This device (and session defaults working at `location`, given), and the session with its agent thing, the
 * reader's ticks on it `agentTicks`; the machines as `machines` serves them.
 */
function opened(
	agentTicks: readonly string[] = ["read", "configure"],
	location?: LocationChoiceOrNull,
	machines: StandIn = SERVED,
	nearest: (path: string) => NearestFolder | Promise<NearestFolder> = nearestOf,
): Promise<PageStandIns> {
	const defaults =
		location === undefined
			? []
			: [
					standIn(SessionDefaultsKind, () => ({
						defaults: () => constant({ ...FIRST_DEFAULTS, location }),
						setFields: async () => FIRST_DEFAULTS,
					})),
				];
	return pageStandIns(
		{
			tree: {
				workspace: PI,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [
					{ thing: device, kind: ThisDevice.name, name: "This device", ticks: ["work"] },
					...(location === undefined
						? []
						: [{ thing: DEFAULTS, kind: SessionDefaultsKind.name, name: "Defaults", ticks: ["read"] }]),
				],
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
			serve: [piKeysStandIn(), machines, CONVERSATIONS, SETTINGS, AGENTS, ...defaults],
			answers: ({ method, args }) => {
				switch (method) {
					case "folder":
						return placed(args as { readonly path: string });
					case "makeFolder":
						return (args as { readonly path: string }).path;
					case "nearestFolder":
						return nearest((args as { readonly path: string }).path);
					case "moveLocation":
						return null;
					case "search":
						return FOUND;
					case "complete":
						return completed(args as { readonly folder: string });
					default:
						return undefined;
				}
			},
		},
		context,
	);
}

/** What a search for folders finds on any machine: one folder below its home. */
const FOUND = { files: [{ path: "dev/proj", kind: "directory", score: 50 }], partial: false };

/** The names of the folders that aren't there, wherever they are: every other folder is. */
const MISSING = new Set(["new", "co", "x"]);

/** Whether folder `path` is there: no folder on its way is missing. */
function there(path: string): boolean {
	for (let at: string | undefined = path; at !== undefined && at !== "/"; at = parentPath(at))
		if (MISSING.has(lastName(at))) return false;
	return true;
}

/** Folder `path` placed: as typed; refused (`undefined`) where it isn't there. */
function placed({ path }: { readonly path: string }) {
	return there(path) ? path : undefined;
}

/** What `nearestFolder` answers for `path`: the names below the nearest folder there, on the way to it, that aren't. */
function nearestOf(path: string) {
	const missing: string[] = [];
	for (let folder = path; !there(folder); folder = parentPath(folder) ?? "/") missing.unshift(lastName(folder));
	return { missing };
}

/**
 * What a listing of `folder` finds: a folder `code` and a file, the read cut by its bounds in a folder named `big`;
 * refused for a folder not there and for one named `locked` (there, but it can't be listed).
 */
function completed({ folder }: { readonly folder: string }) {
	if (!there(folder) || lastName(folder) === "locked") return undefined;
	return {
		folder,
		entries: [
			{ name: "code", kind: "directory" },
			{ name: "notes.txt", kind: "file" },
		],
		partial: lastName(folder) === "big",
	};
}

/** A prior prefix can find the same folder. Wait for the answer to the whole query before picking it. */
async function foundFolder(title: string): Promise<void> {
	await waitFor(() => {
		assert.deepEqual(rows(), [title]);
		assert.ok(document.querySelector("[data-command-menu] [data-command-row][data-disabled]") === null);
	});
}

/** The menu's field. */
function field(): HTMLInputElement {
	return document.querySelector<HTMLInputElement>("[data-command-menu] input")!;
}

/** The field's chips, each its kind and label. */
function chips(): readonly string[] {
	return Array.from(
		document.querySelectorAll("[data-command-menu] [data-command-chip]"),
		(chip) => `${chip.getAttribute("data-command-chip")}:${chip.textContent}`,
	);
}

/** The hint of the menu's row titled `title`. */
function hint(title: string): string | undefined {
	return (
		document.querySelector(`[data-command-menu] [data-command-row="${title}"] [data-command-hint]`)?.textContent ??
		undefined
	);
}

/** Whether the menu's row titled `title` is marked current (its hint). */
function checked(title: string): boolean {
	const row = document.querySelector(`[data-command-menu] [data-command-row="${title}"]`);
	return row?.textContent?.includes("Current") === true;
}

/** The `Files` calls of `method` made so far, their args. */
function asked(page: PageStandIns, method: string): readonly unknown[] {
	return page.log.calls.flatMap((call) => (call.method === method ? [call.args] : []));
}

/** What the start screen's holder was handed. */
const picked: LocationChoice[] = [];

/** The choice of folder `folder` on `machine`. */
function folderOn(machine: MachineId, folder: string): LocationChoice {
	// Test code: the stand-in machines place every folder as it is asked.
	return { kind: "folder", location: { machine, folder: folder as FolderPath } };
}

/** How many times the start screen's holder went back to its preset. */
const presetPicks: number[] = [];

/**
 * The start screen's holder of `value` (its place's own location `preset`, given), in a command scope of its own with a
 * button to focus.
 */
function Start({ value, preset }: { readonly value: LocationChoiceOrNull; readonly preset?: LocationChoiceOrNull }) {
	return (
		<CommandScope>
			<button data-holder="" type="button" />
			<LocationCommand
				kind="start"
				onChange={(location) => void picked.push(location)}
				preset={
					preset === undefined
						? undefined
						: {
								title: messages.message("placeFolder", "Webshop"),
								value: preset,
								onPick: () => void presetPicks.push(1),
							}
				}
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
		presetPicks.length = 0;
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

	it("opens on the location's machine: its home, recent folders, Browse…, the other machines; a pick hands it over", async () => {
		page = await opened();
		page.render(<Start value={folderOn(box, "/home/box")} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(rows(), ["Scratch folder", "Home", "~/recent", "Browse…", "this", "off"]));
		assert.deepEqual(chips(), ["page:Change location", "own:box"], "the page's title, then its machine");
		await pick(page, "off");
		assert.deepEqual(chips(), ["page:Change location", "own:box"], "an offline machine is not picked");
		await pick(page, "~/recent");
		await waitFor(menuClosed);
		await waitFor(() => assert.equal(picked.length, 1));
		assert.deepEqual(picked, [folderOn(box, "/home/box/recent")]);
	});

	it("lists the machines once Backspace took the machine's chip away; a pick of one shows its folders", async () => {
		page = await opened();
		page.render(<Start value={folderOn(box, "/home/box")} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:box"]));
		await page.user.click(field());
		await page.user.keyboard("{Backspace}");
		await waitFor(() => assert.deepEqual(rows(), ["this", "box", "off"], "This device first, box checked"));
		assert.deepEqual(chips(), ["page:Change location"]);
		await pick(page, "this");
		await waitFor(() => assert.deepEqual(rows(), ["Scratch folder", "Home", "~/recent", "Browse…", "box", "off"]));
		assert.deepEqual(chips(), ["page:Change location", "own:this"]);
		await pick(page, "Home");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(picked, [folderOn(device, "/home/this")]));
	});

	it("searches the machine's folders by words, a folder found placed before handing it over", async () => {
		page = await opened();
		page.render(<Start value={folderOn(box, "/home/box")} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await page.user.type(field(), "proj");
		await foundFolder("~/dev/proj");
		assert.deepEqual(asked(page, "search").at(-1), { folder: "/home/box", query: "proj", only: "folders" });
		await pick(page, "~/dev/proj");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(picked, [folderOn(box, "/home/box/dev/proj")]));
		assert.deepEqual(asked(page, "folder"), [{ path: "/home/box/dev/proj" }], "placed by the machine");
	});

	it("lists a typed path's subfolders under Use, placing a typed path from ~ before handing it over", async () => {
		page = await opened();
		page.render(<Start value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:this"], "This device's for null"));
		await page.user.type(field(), "~/co");
		await waitFor(() => assert.deepEqual(rows(), ["~/code", "Create ~/co"], "its folders, then the path's Create"));
		assert.deepEqual(asked(page, "complete").at(-1), { folder: "/home/this", prefix: "co" });
		await page.user.clear(field());
		await page.user.type(field(), "~/code");
		await pick(page, "Use ~/code");
		await waitFor(menuClosed);
		await waitFor(() => assert.equal(picked.length, 1));
		assert.deepEqual(picked, [folderOn(device, "/home/this/code")]);
		assert.deepEqual(asked(page, "folder"), [{ path: "/home/this/code" }]);
	});

	it("keeps the previous listing disabled until the machine answers, even when typing back to the same path", async () => {
		const longer = Promise.withResolvers<NearestFolder>();
		const again = Promise.withResolvers<NearestFolder>();
		let repeated = false;
		page = await opened(undefined, undefined, SERVED, (path) => {
			if (path === "/home/this/cod") return longer.promise;
			if (path === "/home/this/co" && repeated) return again.promise;
			return nearestOf(path);
		});
		page.render(<Start value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await page.user.type(field(), "~/co");
		const listing = ["~/code", "Create ~/co"];
		await waitFor(() => assert.deepEqual(rows(), listing));
		repeated = true;
		const disabled = () => document.querySelectorAll("[data-command-menu] [data-command-row][data-disabled]").length;
		try {
			await page.user.keyboard("d");
			await waitFor(() => assert.deepEqual(asked(page!, "nearestFolder").at(-1), { path: "/home/this/cod" }));
			assert.deepEqual(rows(), listing, "neither a speculative Use nor Create for the new path");
			assert.equal(disabled(), 2);
			await page.user.keyboard("{Backspace}");
			await waitFor(() => assert.deepEqual(asked(page!, "nearestFolder").at(-1), { path: "/home/this/co" }));
			assert.deepEqual(rows(), listing);
			assert.equal(disabled(), 2, "the earlier Create is still stale");
		} finally {
			// The folder appeared in the meantime. The superseded answer must not replace this listing.
			again.resolve({ missing: [] });
			longer.resolve({ missing: ["cod"] });
		}
		await waitFor(() => assert.deepEqual(rows(), ["Use ~/co", "~/code"]));
		assert.equal(disabled(), 0);
		await pick(page, "~/code");
		await waitFor(() => assert.deepEqual(picked, [folderOn(device, "/home/this/code")]));
		assert.deepEqual(asked(page, "makeFolder"), []);
	});

	it("offers Create for a typed path not there, after the folders its start names; a pick makes it, then hands it over", async () => {
		page = await opened();
		page.render(<Start value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await page.user.type(field(), "~/co");
		await waitFor(() => assert.deepEqual(rows(), ["~/code", "Create ~/co"]));
		assert.equal(hint("Create ~/co"), undefined, "one folder: no count");
		await pick(page, "Create ~/co");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(picked, [folderOn(device, "/home/this/co")]));
		assert.deepEqual(asked(page, "makeFolder"), [{ path: "/home/this/co" }], "made by the machine");
		assert.deepEqual(asked(page, "folder"), [], "nothing placed apart");
	});

	it("offers Create alone, no failure said, where the folder above isn't there either", async () => {
		page = await opened();
		page.render(<Start value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await page.user.type(field(), "~/new/deeper");
		await waitFor(() => assert.deepEqual(rows(), ["Create ~/new/deeper"]));
		assert.equal(hint("Create ~/new/deeper"), "2 new folders", "new and deeper");
		assert.deepEqual(asked(page, "nearestFolder").at(-1), { path: "/home/this/new/deeper" }, "the machine told");
		assert.ok(document.querySelector("[data-command-menu] [data-error-line]") === null, "the listing's failure");
		await pick(page, "Create ~/new/deeper");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(picked, [folderOn(device, "/home/this/new/deeper")]));
		assert.deepEqual(asked(page, "makeFolder"), [{ path: "/home/this/new/deeper" }]);
	});

	it("keeps Use for a path the machine has, also one it spells otherwise than its listing names it", async () => {
		page = await opened();
		page.render(<Start value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await page.user.type(field(), "~/code");
		await waitFor(() => assert.deepEqual(rows(), ["Use ~/code", "~/code"]));
		await page.user.clear(field());
		// A machine whose disk folds case has ~/CODE: it is ~/code.
		await page.user.type(field(), "~/CODE");
		await waitFor(() => assert.deepEqual(rows(), ["Use ~/CODE", "~/code"], "the machine has it"));
	});

	it("offers Create for a path a listing cut by its bounds can't tell about, as the machine says", async () => {
		page = await opened();
		page.render(<Start value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await page.user.type(field(), "~/big/x");
		await waitFor(() => assert.deepEqual(rows(), ["~/big/code", "Create ~/big/x"]));
	});

	it("keeps Use and the listing's failure for a folder there that can't be listed", async () => {
		page = await opened();
		page.render(<Start value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await page.user.type(field(), "~/locked/a");
		await waitFor(() =>
			assert.ok(document.querySelector("[data-command-menu] [data-error-line]") !== null, "the listing's failure"),
		);
		assert.deepEqual(rows(), ["Use ~/locked/a"]);
	});

	it("offers no Create to a person with Read alone on the machine: Use, and the listing's failure", async () => {
		page = await opened(undefined, undefined, served({ kind: "read", folders: ["/home/this"] }));
		page.render(<Start value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await page.user.type(field(), "~/co");
		await waitFor(() => assert.deepEqual(rows(), ["Use ~/co", "~/code"]));
		await page.user.clear(field());
		await page.user.type(field(), "~/new/deeper");
		await waitFor(() => assert.deepEqual(rows(), ["Use ~/new/deeper"]));
		await waitFor(() =>
			assert.ok(document.querySelector("[data-command-menu] [data-error-line]") !== null, "the listing's failure"),
		);
		assert.deepEqual(asked(page, "nearestFolder"), [], "never asked what it may not make");
	});

	it("shows the location's own folder first, marked current, before Home; not repeated among the recent ones", async () => {
		page = await opened();
		page.render(<Start value={folderOn(box, "/home/box/recent")} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(rows(), ["Scratch folder", "~/recent", "Home", "Browse…", "this", "off"]));
		await page.user.type(field(), "rec");
		await waitFor(() => assert.deepEqual(rows().slice(0, 1), ["~/recent"], "a search ranks it as any other"));
	});

	it("offers a new scratch folder first on the machine shown, checked for a scratch choice there; a pick hands it over", async () => {
		page = await opened();
		page.render(<Start value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:this"], "This device's for null"));
		await waitFor(() => assert.deepEqual(rows(), ["Scratch folder", "Home", "~/recent", "Browse…", "box", "off"]));
		assert.ok(checked("Scratch folder"), "null is a scratch folder on This device");
		await page.user.click(field());
		await page.user.keyboard("{Backspace}");
		await pick(page, "box");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:box"]));
		assert.ok(!checked("Scratch folder"), "not chosen on box");
		await pick(page, "Scratch folder");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(picked, [{ kind: "scratch", machine: box }]));
	});

	it("offers the place's own location first in a group of its own, checked while chosen; a pick goes back to it", async () => {
		page = await opened();
		page.render(<Start preset={folderOn(box, "/home/box/proj")} value={folderOn(box, "/home/box/other")} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() =>
			assert.deepEqual(rows(), [
				"~/proj at box",
				"Scratch folder",
				"~/other",
				"Home",
				"~/recent",
				"Browse…",
				"this",
				"off",
			]),
		);
		assert.ok(!checked("~/proj at box"), "another folder chosen");
		await pick(page, "~/proj at box");
		await waitFor(menuClosed);
		assert.deepEqual(presetPicks, [1], "the holder went back to its own");
		assert.deepEqual(picked, [], "no choice handed over");
	});

	// In a project the person points the session at one of its subfolders: a search of the whole home missed them.
	it("searches below the place's own folder, its chip after the machine's; a relative path is read in it", async () => {
		page = await opened();
		page.render(<Start preset={folderOn(box, "/home/box/proj")} value={folderOn(box, "/home/box/proj")} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:box", "own:proj"]));
		await page.user.type(field(), "dev");
		await foundFolder("dev/proj");
		assert.deepEqual(asked(page, "search").at(-1), { folder: "/home/box/proj", query: "dev", only: "folders" });
		await page.user.clear(field());
		await page.user.type(field(), "dev/c");
		await waitFor(() => assert.deepEqual(rows(), ["Use dev/c", "dev/code"]));
		assert.deepEqual(asked(page, "complete").at(-1), { folder: "/home/box/proj/dev", prefix: "c" });
		await pick(page, "dev/code");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(picked, [folderOn(box, "/home/box/proj/dev/code")]));
		assert.deepEqual(asked(page, "folder"), [{ path: "/home/box/proj/dev/code" }], "placed by the machine");
	});

	it("searches the home once Backspace took the place's folder's chip away, the machine's kept", async () => {
		page = await opened();
		page.render(<Start preset={folderOn(box, "/home/box/proj")} value={folderOn(box, "/home/box/proj")} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:box", "own:proj"]));
		await page.user.click(field());
		await page.user.keyboard("{Backspace}");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:box"]));
		await page.user.type(field(), "dev");
		await foundFolder("~/dev/proj");
		assert.deepEqual(asked(page, "search").at(-1), { folder: "/home/box", query: "dev", only: "folders" });
	});

	it("shows no folder chip for a place's own folder on another machine than the one shown", async () => {
		page = await opened();
		page.render(<Start preset={folderOn(box, "/home/box/proj")} value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:this"]));
		await page.user.type(field(), "dev");
		await foundFolder("~/dev/proj");
		assert.deepEqual(asked(page, "search").at(-1), { folder: "/home/this", query: "dev", only: "folders" });
	});

	it("searches below the folder it works in outside the place's own (a worktree), below the place's for a subfolder of it", async () => {
		page = await opened();
		page.render(<Start preset={folderOn(box, "/home/box/proj")} value={folderOn(box, "/home/box/proj-wt")} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:box", "own:proj-wt"]));
		await page.user.type(field(), "dev");
		await foundFolder("dev/proj");
		assert.deepEqual(asked(page, "search").at(-1), { folder: "/home/box/proj-wt", query: "dev", only: "folders" });
		await page.close(context);
		page = await opened();
		page.render(<Start preset={folderOn(box, "/home/box/proj")} value={folderOn(box, "/home/box/proj/dev")} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:box", "own:proj"]));
	});

	it("searches below the folder it works in without a place's own, never below a scratch folder", async () => {
		page = await opened();
		page.render(<Start value={folderOn(box, "/home/box/code")} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:box", "own:code"]));
		await page.close(context);
		page = await opened();
		page.render(<Start value={folderOn(box, "/data/box/scratch/deploy-fix")} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.ok(rows().includes("Home"), rows().join(", ")));
		assert.deepEqual(chips(), ["page:Change location", "own:box"], "a scratch folder is no base");
		await page.user.type(field(), "dev");
		await foundFolder("~/dev/proj");
		assert.deepEqual(asked(page, "search").at(-1), { folder: "/home/box", query: "dev", only: "folders" });
	});

	it("says a path typed from ~ by its home's words below the base folder too", async () => {
		page = await opened();
		page.render(<Start preset={folderOn(box, "/home/box/proj")} value={folderOn(box, "/home/box/proj")} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:box", "own:proj"]));
		await page.user.type(field(), "~/proj/c");
		await waitFor(() => assert.deepEqual(rows(), ["Use ~/proj/c", "~/proj/code"]));
		assert.deepEqual(asked(page, "complete").at(-1), { folder: "/home/box/proj", prefix: "c" });
	});

	it("lists the current folder's subfolders at Browse…, its path typed", async () => {
		page = await opened();
		page.render(<Start value={folderOn(box, "/home/box/recent")} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await pick(page, "Browse…");
		await waitFor(() => assert.equal(field().value, "~/recent/", "the folder shown's subfolders"));
		assert.ok(document.querySelector("[data-command-menu]") !== null, "the menu stays open");
		await waitFor(() => assert.deepEqual(rows(), ["Use ~/recent/", "~/recent/code"]));
		assert.deepEqual(asked(page, "complete").at(-1), { folder: "/home/box/recent", prefix: "" });
		await pick(page, "~/recent/code");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(picked, [folderOn(box, "/home/box/recent/code")]));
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
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:this"]));
		await pick(page, "Home");
		await waitFor(menuClosed);
		await waitFor(() =>
			assert.deepEqual(
				page!.log.calls.flatMap(({ method, args }) => (method === "moveLocation" ? [args] : [])),
				[{ conversation: MAIN, location: { machine: device, folder: "/home/this" } }],
			),
		);
	});

	it("offers the place's default folder first, a pick moving the conversation back there", async () => {
		page = await opened(undefined, folderOn(box, "/home/box/proj"));
		page.render(<Conversation />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.equal(rows()[0], "~/proj at box"));
		await pick(page, "~/proj at box");
		await waitFor(menuClosed);
		await waitFor(() =>
			assert.deepEqual(
				page!.log.calls.flatMap(({ method, args }) => (method === "moveLocation" ? [args] : [])),
				[{ conversation: MAIN, location: { machine: box, folder: "/home/box/proj" } }],
			),
		);
	});

	it("offers no scratch folder as the place's default: a running session can't move into one", async () => {
		page = await opened(undefined, null);
		page.render(<Conversation />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.ok(rows().includes("Home"), rows().join(", ")));
		assert.ok(!rows().some((row) => row.startsWith("Scratch folder")), rows().join(", "));
	});

	it("is not offered without Configure on the session's agent thing", async () => {
		page = await opened(["read"]);
		page.render(<Conversation />);
		await openMenu(page);
		assert.ok(!rows().includes("Change location…"), rows().join(", "));
	});
});
