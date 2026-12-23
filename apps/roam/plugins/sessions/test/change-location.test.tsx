// Change location… (`change-location.tsx`) and its location page (`location-page.tsx`) in a page, with the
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

// roam-test: plugins test/plugins/folder-box

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	appendedPath,
	BACKGROUND_CONTEXT as context,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Machine, type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import { ids, ROOT_CONVERSATION as MAIN } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { CommandScope, useHeld } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { menuClosed, openMenu as openMenuWith, pickRow as pick, menuRows as rows } from "../../../test/command-menu.ts";
import { homeFolder } from "../../../test/component-world.node.ts";
import { onPlatform } from "../../../test/platform.ts";
import { FolderBox, OfflineBox } from "../../../test/plugins/folder-box/contract.ts";
import { worldPage } from "../../../test/world-page.tsx";
import {
	AgentKind,
	FIRST_DEFAULTS,
	type LocationChoice,
	type LocationChoiceOrNull,
	SessionDefaultsKind,
	SessionWorkspace,
} from "../contract.ts";
import { LocationCommand } from "../contract.web.ts";
import { messages } from "../messages.ts";
import { aliasOf, bigFolder, fileAt, reachOffline } from "./folder-box.node.ts";

// A fresh document for each case. Its two online machines, their homes, Team and (for conversation cases) its session.
let device: MachineId;
let box: MachineId;
let home: string;
let remote: string;
let team: WorkspaceId;
let session: SessionId;

/** A start screen in Team, or a session on box at its home. Each recent folder is a session the reader made there. */
async function opened(
	at: "start" | "recent" | "conversation" | "defaults" | "scratch" | "viewer" | "read" = "start",
): Promise<ComponentPage> {
	const { page } = await worldPage(
		{
			builtIns: ["commands", "sessions", "mentions", "transcript", "things", "preferences", "environments", "files"],
		},
		async ({ pi, team: placeId, person, things, role, thing, place }) => {
			team = placeId;
			home = await homeFolder("");
			remote = await homeFolder("box");
			device = ids.thing((await things.placesIn(pi)).find((row) => row.kind === ThisDevice.name)!.thing, Machine);
			box = ids.thing(await thing(FolderBox, "box"), Machine);
			await reachOffline(ids.thing(await thing(OfflineBox, "off"), Machine));
			if (at === "read") await role(team, "viewer", { thing: box });
			if (at === "recent") {
				for (const [machine, path] of [
					[box, "box/recent"],
					[device, "recent"],
				] as const) {
					const folder = ids.folder(await homeFolder(path));
					await things.makeWorkspace({
						kind: SessionWorkspace.name,
						workspace: team,
						name: machine === device ? "Here" : "There",
						input: { location: { kind: "folder", location: { machine, folder } } },
						by: { kind: "person", person },
					});
				}
			}
			if (at === "conversation" || at === "defaults" || at === "scratch" || at === "viewer") {
				if (at === "defaults" || at === "scratch") {
					const location = at === "defaults" ? folderOn(box, await homeFolder("box/proj")) : null;
					await thing(SessionDefaultsKind, "Defaults", team, { defaults: { ...FIRST_DEFAULTS, location } });
				}
				session = sessionOf(await place("Deploy fix", team, SessionWorkspace, { location: folderOn(box, remote) }));
				if (at === "viewer") {
					const agent = (await things.placesIn(session)).find((row) => row.kind === AgentKind.name)!.thing;
					await role(session, "viewer", { thing: agent });
				}
			}
			return {};
		},
	);
	return page;
}

const ACCESS = ["access"] as const;

/** The box is readable, not missing, when the picker leaves it out. */
function BoxReach() {
	const files = useHeld(Files, { workspace: team, machine: box }, ACCESS);
	return <output>{files.kind === "ready" ? files.held.data.access.kind : files.kind}</output>;
}

/** A prior prefix can find the same folder. Wait for the answer to the whole query before picking it. */
async function foundFolder(...titles: string[]): Promise<void> {
	await waitFor(() => {
		assert.deepEqual(rows(), titles);
		assert.ok(document.querySelector("[data-command-menu] [data-command-row][data-disabled]") === null);
	});
}

/** One edit, so the first call is for this path, not a prefix of it. */
async function paste(page: ComponentPage, path: string) {
	await page.user.click(field());
	await navigator.clipboard.writeText(path);
	await page.user.keyboard("{Control>}v{/Control}");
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
function asked(page: ComponentPage, method: string): readonly unknown[] {
	return page.calls.log.flatMap((call) => (call.method === method ? [call.args[0]] : []));
}

/** What the start screen's holder was handed. */
const picked: LocationChoice[] = [];

/** The choice of folder `folder` on `machine`. */
function folderOn(machine: MachineId, folder: string): LocationChoice {
	return { kind: "folder", location: { machine, folder: ids.folder(folder) } };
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
				workspace={team}
			/>
		</CommandScope>
	);
}

/** A session composer's holder: the session's main conversation, in a command scope of its own. */
function Conversation() {
	return (
		<CommandScope>
			<button data-holder="" type="button" />
			<LocationCommand conversation={MAIN} kind="conversation" session={session} />
		</CommandScope>
	);
}

/** Puts the focus in the holder, then opens the menu, once its rows are there. */
async function openMenu(page: ComponentPage, title?: string): Promise<void> {
	await waitFor(() => assert.ok(document.querySelector("[data-holder]") !== null, "the holder"));
	document.querySelector<HTMLElement>("[data-holder]")?.focus();
	await page.loaded();
	await openMenuWith(page, title);
}

describe("Change location… on the start screen", () => {
	onPlatform("Win32");

	it("opens on the location's machine: its home, recent folders, Browse…, the other machines; a pick hands it over", async () => {
		const page = await opened("recent");
		page.render(<Start value={folderOn(box, remote)} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() =>
			assert.deepEqual(rows(), ["Scratch folder", "Home", "~/recent", "Browse…", "This device", "off"]),
		);
		assert.deepEqual(chips(), ["page:Change location", "own:box"], "the page's title, then its machine");
		await pick(page, "off");
		assert.deepEqual(chips(), ["page:Change location", "own:box"], "an offline machine is not picked");
		await pick(page, "~/recent");
		await waitFor(menuClosed);
		await waitFor(() => assert.equal(picked.length, 1));
		assert.deepEqual(picked, [folderOn(box, appendedPath(remote, "recent")!)]);
	});

	it("lists the machines once Backspace took the machine's chip away; a pick of one shows its folders", async () => {
		const page = await opened("recent");
		page.render(<Start value={folderOn(box, remote)} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:box"]));
		await page.user.click(field());
		await page.user.keyboard("{Backspace}");
		await waitFor(() => assert.deepEqual(rows(), ["This device", "box", "off"], "This device first, box checked"));
		assert.deepEqual(chips(), ["page:Change location"]);
		await pick(page, "This device");
		await waitFor(() => assert.deepEqual(rows(), ["Scratch folder", "Home", "~/recent", "Browse…", "box", "off"]));
		assert.deepEqual(chips(), ["page:Change location", "own:This device"]);
		await page.loaded();
		await pick(page, "Home");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(picked, [folderOn(device, home)]));
	});

	it("searches the machine's folders by words, a folder found placed before handing it over", async () => {
		const page = await opened();
		await homeFolder("box/dev/proj");
		page.render(<Start value={folderOn(box, remote)} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await page.user.type(field(), "proj");
		await foundFolder("~/dev/proj");
		assert.deepEqual(asked(page, "search").at(-1), { folder: remote, query: "proj", only: "folders" });
		await pick(page, "~/dev/proj");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(picked, [folderOn(box, appendedPath(remote, "dev/proj")!)]));
		assert.deepEqual(asked(page, "folder"), [{ path: appendedPath(remote, "dev/proj")! }], "placed by the machine");
	});

	it("lists a typed path's subfolders under Use, placing a typed path from ~ before handing it over", async () => {
		const page = await opened();
		await homeFolder("code");
		page.render(<Start value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() =>
			assert.deepEqual(chips(), ["page:Change location", "own:This device"], "This device's for null"),
		);
		await page.user.type(field(), "~/co");
		await waitFor(() => assert.deepEqual(rows(), ["~/code", "Create ~/co"], "its folders, then the path's Create"));
		assert.deepEqual(asked(page, "complete").at(-1), { folder: home, prefix: "co" });
		await page.user.clear(field());
		await page.user.type(field(), "~/code");
		await pick(page, "Use ~/code");
		await waitFor(menuClosed);
		await waitFor(() => assert.equal(picked.length, 1));
		assert.deepEqual(picked, [folderOn(device, appendedPath(home, "code")!)]);
		assert.deepEqual(asked(page, "folder"), [{ path: appendedPath(home, "code")! }]);
	});

	it("keeps the previous listing disabled until the machine answers, even when typing back to the same path", async () => {
		const page = await opened();
		await homeFolder("code");
		page.render(<Start value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await page.user.type(field(), "~/co");
		const listing = ["~/code", "Create ~/co"];
		await waitFor(() => assert.deepEqual(rows(), listing));
		const longer = page.calls.hold(Files, "nearestFolder");
		const again = page.calls.hold(Files, "nearestFolder");
		const disabled = () => document.querySelectorAll("[data-command-menu] [data-command-row][data-disabled]").length;
		try {
			await page.user.keyboard("d");
			await waitFor(() =>
				assert.deepEqual(asked(page, "nearestFolder").at(-1), { path: appendedPath(home, "cod")! }),
			);
			assert.deepEqual(rows(), listing, "neither a speculative Use nor Create for the new path");
			assert.equal(disabled(), 2);
			const listingAgain = page.calls.hold(Files, "complete");
			await page.user.keyboard("{Backspace}");
			await waitFor(() =>
				assert.deepEqual(asked(page, "nearestFolder").at(-1), { path: appendedPath(home, "co")! }),
			);
			assert.deepEqual(rows(), listing);
			assert.equal(disabled(), 2, "the earlier Create is still stale");
			// The second listing should see the folder too, not race its creation.
			await homeFolder("co");
			listingAgain.release();
		} finally {
			// The folder appeared in the meantime. The superseded answer must not replace this listing.
			again.release();
			longer.release();
		}
		await waitFor(() => assert.deepEqual(rows(), ["Use ~/co", "~/co", "~/code"]));
		await page.loaded();
		assert.deepEqual(rows(), ["Use ~/co", "~/co", "~/code"], "the superseded answer never replaces this listing");
		assert.equal(disabled(), 0);
		await pick(page, "~/code");
		await waitFor(() => assert.deepEqual(picked, [folderOn(device, appendedPath(home, "code")!)]));
		assert.deepEqual(asked(page, "makeFolder"), []);
	});

	it("offers Create for a typed path not there, after the folders its start names; a pick makes it, then hands it over", async () => {
		const page = await opened();
		await homeFolder("code");
		page.render(<Start value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await page.user.type(field(), "~/co");
		await waitFor(() => assert.deepEqual(rows(), ["~/code", "Create ~/co"]));
		assert.equal(hint("Create ~/co"), undefined, "one folder: no count");
		await pick(page, "Create ~/co");
		await waitFor(() =>
			assert.deepEqual(asked(page, "makeFolder"), [{ path: appendedPath(home, "co")! }], "made by the machine"),
		);
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(picked, [folderOn(device, appendedPath(home, "co")!)]));
		assert.deepEqual(asked(page, "folder"), [], "nothing placed apart");
	});

	it("offers Create alone, no failure said, where the folder above isn't there either", async () => {
		const page = await opened();
		page.render(<Start value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await page.user.type(field(), "~/new/deeper");
		await waitFor(() => assert.deepEqual(rows(), ["Create ~/new/deeper"]));
		assert.equal(hint("Create ~/new/deeper"), "2 new folders", "new and deeper");
		assert.deepEqual(
			asked(page, "nearestFolder").at(-1),
			{ path: appendedPath(home, "new/deeper")! },
			"the machine told",
		);
		assert.ok(document.querySelector("[data-command-menu] [data-error-line]") === null, "the listing's failure");
		await pick(page, "Create ~/new/deeper");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(picked, [folderOn(device, appendedPath(home, "new/deeper")!)]));
		assert.deepEqual(asked(page, "makeFolder"), [{ path: appendedPath(home, "new/deeper")! }]);
	});

	it("keeps Use for a path the machine has, also one it spells otherwise than its listing names it", async () => {
		const page = await opened();
		await homeFolder("code");
		page.render(<Start value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await page.user.type(field(), "~/code");
		await waitFor(() => assert.deepEqual(rows(), ["Use ~/code", "~/code"], "Use for the typed path there"));
		await page.user.clear(field());
		// The parent is a link: the machine has the path as typed, but its listing spells it otherwise.
		await aliasOf("code-parent", "alias");
		await page.user.type(field(), "~/alias/code");
		await waitFor(() => assert.deepEqual(rows(), ["Use ~/alias/code", "~/code-parent/code"], "the machine has it"));
	});

	it("offers Create for a path a listing cut by its bounds can't tell about, as the machine says", async () => {
		const page = await opened();
		page.render(<Start value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		const big = await bigFolder();
		// The read stops at 5,000 entries. At least one of the two matching folders must be among them.
		const listing = await (await page.host.get(Files, { workspace: team, machine: device }, context)).complete(
			{ folder: big, prefix: "x" },
			context,
		);
		assert.equal(listing.partial, true);
		const found = listing.entries.filter((entry) => entry.kind === "directory").map((entry) => `~/big/${entry.name}`);
		assert.ok(found.length > 0);
		await page.user.type(field(), "~/big/x");
		await waitFor(() => assert.deepEqual(rows(), [...found, "Create ~/big/x"]));
	});

	it("keeps Use and the listing's failure for a folder there that can't be listed", async () => {
		const page = await opened();
		page.render(<Start value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await homeFolder("locked/a");
		page.calls.refuse(Files, "complete", new Error("the folder cannot be listed"));
		await paste(page, "~/locked/a");
		await waitFor(() =>
			assert.ok(document.querySelector("[data-command-menu] [data-error-line]") !== null, "the listing's failure"),
		);
		assert.deepEqual(rows(), ["Use ~/locked/a"]);
	});

	// Machines and Files read the same ticks. With Read alone the machine never reaches Folders,
	// so there is no listing, not even a Use in place of Create.
	it("offers neither the machine nor Create to a person with Read alone on it", async () => {
		const page = await opened("read");
		page.render(
			<>
				<BoxReach />
				<Start value={folderOn(box, remote)} />
			</>,
		);
		await page.screen.findByText("read");
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:This device"]));
		await page.user.click(field());
		await page.user.keyboard("{Backspace}");
		await waitFor(() => assert.deepEqual(rows(), ["This device", "off"]));
		await page.user.type(field(), "~/co");
		await page.loaded();
		assert.ok(!rows().some((row) => row.startsWith("Create")), "no Create");
		assert.deepEqual(asked(page, "nearestFolder"), [], "never asked what it may not make");
	});

	it("shows the location's own folder first, marked current, before Home; not repeated among the recent ones", async () => {
		const page = await opened("recent");
		page.render(<Start value={folderOn(box, appendedPath(remote, "recent")!)} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() =>
			assert.deepEqual(rows(), ["Scratch folder", "~/recent", "Home", "Browse…", "This device", "off"]),
		);
		assert.ok(checked("~/recent"), "the current folder marked");
		await page.user.type(field(), "rec");
		await waitFor(() => assert.deepEqual(rows().slice(0, 1), ["~/recent"], "a search ranks it as any other"));
	});

	it("offers a new scratch folder first on the machine shown, checked for a scratch choice there; a pick hands it over", async () => {
		const page = await opened("recent");
		page.render(<Start value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() =>
			assert.deepEqual(chips(), ["page:Change location", "own:This device"], "This device's for null"),
		);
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
		const page = await opened("recent");
		page.render(
			<Start
				preset={folderOn(box, appendedPath(remote, "proj")!)}
				value={folderOn(box, appendedPath(remote, "other")!)}
			/>,
		);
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
				"This device",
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
		const page = await opened();
		await homeFolder("box/proj/dev/proj");
		page.render(
			<Start
				preset={folderOn(box, appendedPath(remote, "proj")!)}
				value={folderOn(box, appendedPath(remote, "proj")!)}
			/>,
		);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:box", "own:proj"]));
		await page.user.type(field(), "dev");
		await foundFolder("dev", "dev/proj", "This device");
		assert.deepEqual(asked(page, "search").at(-1), {
			folder: appendedPath(remote, "proj")!,
			query: "dev",
			only: "folders",
		});
		await page.user.clear(field());
		await homeFolder("box/proj/dev/code");
		await fileAt("box/proj/dev/c");
		await page.user.type(field(), "dev/c");
		await waitFor(() => assert.deepEqual(rows(), ["Use dev/c", "dev/code"]));
		assert.deepEqual(asked(page, "complete").at(-1), { folder: appendedPath(remote, "proj/dev")!, prefix: "c" });
		await pick(page, "dev/code");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(picked, [folderOn(box, appendedPath(remote, "proj/dev/code")!)]));
		assert.deepEqual(
			asked(page, "folder"),
			[{ path: appendedPath(remote, "proj/dev/code")! }],
			"placed by the machine",
		);
	});

	it("searches the home once Backspace took the place's folder's chip away, the machine's kept", async () => {
		const page = await opened();
		await homeFolder("box/dev/proj");
		page.render(
			<Start
				preset={folderOn(box, appendedPath(remote, "proj")!)}
				value={folderOn(box, appendedPath(remote, "proj")!)}
			/>,
		);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:box", "own:proj"]));
		await page.user.click(field());
		await page.user.keyboard("{Backspace}");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:box"]));
		await page.user.type(field(), "dev");
		await foundFolder("~/dev", "~/dev/proj", "This device");
		assert.deepEqual(asked(page, "search").at(-1), { folder: remote, query: "dev", only: "folders" });
	});

	it("shows no folder chip for a place's own folder on another machine than the one shown", async () => {
		const page = await opened();
		await homeFolder("dev/proj");
		page.render(<Start preset={folderOn(box, appendedPath(remote, "proj")!)} value={null} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:This device"]));
		await page.user.type(field(), "proj");
		await foundFolder("~/proj at box", "~/dev/proj");
		assert.deepEqual(asked(page, "search").at(-1), { folder: home, query: "proj", only: "folders" });
	});

	it("searches below the folder it works in outside the place's own (a worktree)", async () => {
		const page = await opened();
		await homeFolder("box/proj-wt/dev/proj");
		page.render(
			<Start
				preset={folderOn(box, appendedPath(remote, "proj")!)}
				value={folderOn(box, appendedPath(remote, "proj-wt")!)}
			/>,
		);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:box", "own:proj-wt"]));
		await page.user.type(field(), "dev");
		await foundFolder("dev", "dev/proj", "This device");
		assert.deepEqual(asked(page, "search").at(-1), {
			folder: appendedPath(remote, "proj-wt")!,
			query: "dev",
			only: "folders",
		});
	});

	it("searches below the place for a subfolder of it", async () => {
		const page = await opened();
		page.render(
			<Start
				preset={folderOn(box, appendedPath(remote, "proj")!)}
				value={folderOn(box, appendedPath(remote, "proj/dev")!)}
			/>,
		);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:box", "own:proj"]));
	});

	it("searches below the folder it works in without a place's own", async () => {
		const page = await opened();
		page.render(<Start value={folderOn(box, appendedPath(remote, "code")!)} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:box", "own:code"]));
	});

	it("never searches below a scratch folder", async () => {
		const page = await opened();
		await homeFolder("box/dev/proj");
		page.render(<Start value={folderOn(box, appendedPath(remote, "scratch/deploy-fix")!)} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.ok(rows().includes("Home"), rows().join(", ")));
		assert.deepEqual(chips(), ["page:Change location", "own:box"], "a scratch folder is no base");
		await page.user.type(field(), "dev");
		await foundFolder("~/dev", "~/dev/proj", "This device");
		assert.deepEqual(asked(page, "search").at(-1), { folder: remote, query: "dev", only: "folders" });
	});

	it("says a path typed from ~ by its home's words below the base folder too", async () => {
		const page = await opened();
		await homeFolder("box/proj/code");
		await fileAt("box/proj/c");
		page.render(
			<Start
				preset={folderOn(box, appendedPath(remote, "proj")!)}
				value={folderOn(box, appendedPath(remote, "proj")!)}
			/>,
		);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:box", "own:proj"]));
		await page.user.type(field(), "~/proj/c");
		await waitFor(() => assert.deepEqual(rows(), ["Use ~/proj/c", "~/proj/code"]));
		assert.deepEqual(asked(page, "complete").at(-1), { folder: appendedPath(remote, "proj")!, prefix: "c" });
	});

	it("lists the current folder's subfolders at Browse…, its path typed", async () => {
		const page = await opened("recent");
		await homeFolder("box/recent/code");
		page.render(<Start value={folderOn(box, appendedPath(remote, "recent")!)} />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await pick(page, "Browse…");
		await waitFor(() => assert.equal(field().value, "~/recent/", "the folder shown's subfolders"));
		assert.ok(document.querySelector("[data-command-menu]") !== null, "the menu stays open");
		await waitFor(() => assert.deepEqual(rows(), ["Use ~/recent/", "~/recent/code"]));
		assert.deepEqual(asked(page, "complete").at(-1), { folder: appendedPath(remote, "recent")!, prefix: "" });
		await pick(page, "~/recent/code");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(picked, [folderOn(box, appendedPath(remote, "recent/code")!)]));
	});
});

describe("Change location… of a session's conversation", () => {
	onPlatform("Win32");

	it("moves the conversation through its agent thing's moveLocation", async () => {
		const page = await opened("conversation");
		page.render(<Conversation />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await page.loaded();
		await pick(page, "This device");
		await waitFor(() => assert.deepEqual(chips(), ["page:Change location", "own:This device"]));
		await page.loaded();
		await pick(page, "Home");
		await waitFor(menuClosed);
		await waitFor(() =>
			assert.deepEqual(
				page.calls.log.flatMap(({ method, args }) => (method === "moveLocation" ? [args[0]] : [])),
				[{ conversation: MAIN, location: { machine: device, folder: home } }],
			),
		);
	});

	it("offers the place's default folder first, a pick moving the conversation back there", async () => {
		const page = await opened("defaults");
		page.render(<Conversation />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.equal(rows()[0], "~/proj at box"));
		await pick(page, "~/proj at box");
		await waitFor(menuClosed);
		await waitFor(() =>
			assert.deepEqual(
				page.calls.log.flatMap(({ method, args }) => (method === "moveLocation" ? [args[0]] : [])),
				[{ conversation: MAIN, location: { machine: box, folder: appendedPath(remote, "proj")! } }],
			),
		);
	});

	it("offers no scratch folder as the place's default: a running session can't move into one", async () => {
		const page = await opened("scratch");
		page.render(<Conversation />);
		await openMenu(page, "Change location…");
		await pick(page, "Change location…");
		await waitFor(() => assert.ok(rows().includes("Home"), rows().join(", ")));
		assert.ok(!rows().some((row) => row.startsWith("Scratch folder")), rows().join(", "));
	});

	it("is not offered without Configure on the session's agent thing", async () => {
		const page = await opened("viewer");
		page.render(<Conversation />);
		await openMenu(page, "Restore session…");
		assert.ok(!rows().includes("Change location…"), rows().join(", "));
	});
});
