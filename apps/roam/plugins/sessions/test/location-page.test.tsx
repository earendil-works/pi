// The folder picker (`location-picker.tsx`) opening the menu on its location page (`location-page.tsx`), with the
// commands and sessions plugins' page facets: with no This device, the machine the person may use shows with
// its folders (never a blank page); a value on a machine gone offline never shows that machine's folders nor names This
// device for them; with none online the machines say so; recent folders and a home that can't be read say so, never
// "none" or "Connecting…" for good. The platform is Windows here, so `mod` is Ctrl.

// roam-test: plugins test/plugins/folder-box test/plugins/box-machine

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { appendedPath } from "@earendil-works/pi-roam/v1";
import { Machine, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { menuRows as rows } from "../../../test/command-menu.ts";
import { homeFolder } from "../../../test/component-world.node.ts";
import { onPlatform } from "../../../test/platform.ts";
import { EditBox } from "../../../test/plugins/box-machine/contract.ts";
import { FolderBox, OfflineBox } from "../../../test/plugins/folder-box/contract.ts";
import { present, worldPage } from "../../../test/world-page.tsx";
import { LocationPickerView } from "../location-picker.tsx";
import { RecentFolders } from "../own.ts";
import { reachOffline } from "./folder-box.node.ts";

/** The picker in Team. The last folder on its online machine is the one the reader made a session in. */
async function opened(on: "box" | "offline" | "laptop" | "unreachable") {
	const { page, device, home, box } = await worldPage(
		{
			builtIns: ["commands", "sessions", "mentions", "transcript", "things", "preferences", "files", "environments"],
		},
		async ({ pi, team, thing, things, person }) => {
			const home = await homeFolder("");
			const device = ids.thing(
				(await things.placesIn(pi)).find((row) => row.kind === ThisDevice.name)!.thing,
				Machine,
			);
			if (on !== "laptop")
				await things.setSwitch({ workspace: team, item: { kind: "thing", thing: device }, shown: false });
			else await things.rename({ thing: device, name: "laptop" });
			// A box with no connector keeps its row while its home read fails. An offline box's failed connect
			// removes it from the usable ones.
			const kind = on === "box" ? FolderBox : on === "unreachable" ? EditBox : OfflineBox;
			const box = ids.thing(await thing(kind, "box"), Machine);
			if (on === "offline" || on === "laptop") await reachOffline(box);
			if (on === "box" || on === "laptop") {
				const machine = on === "box" ? box : device;
				const folder = ids.folder(await homeFolder(on === "box" ? "box/recent" : "recent"));
				await things.makeWorkspace({
					kind: SessionWorkspace.name,
					workspace: team,
					name: "Recent",
					input: { location: { kind: "folder", location: { machine, folder } } },
					by: { kind: "person", person },
				});
			}
			return { home, device, box };
		},
	);
	const picked: Location[] = [];
	if (on === "unreachable") page.calls.refuseHolds(RecentFolders, "the recent folders are broken");
	const value = on === "laptop" ? { machine: box, folder: ids.folder(appendedPath(home, "box/work")!) } : null;
	page.render(
		<LocationPickerView
			look="pill"
			onChange={(location) => picked.push(location)}
			value={value}
			workspace={page.team}
		/>,
	);
	await page.user.click(await present("[data-sessions-location]"));
	await present("[data-command-menu]");
	await page.loaded();
	return { page, home, device, picked };
}

/** The hint of the menu's row titled `title`. */
const hint = (title: string) =>
	document.querySelector(`[data-command-menu] [data-command-row="${title}"]`)?.textContent ?? null;

describe("the folder picker's page", () => {
	onPlatform("Win32");

	// Page audit round 2 (sessions-subagents-1 P1): with no This device the sheet drew nothing.
	it("shows the machine the person may use, with its folders, where there is no This device", async () => {
		const { home } = await opened("box");
		await waitFor(() => assert.equal(hint("Home"), `Home${appendedPath(home, "box")}`));
		assert.deepEqual(rows(), ["Home", "~/recent", "Browse…"]);
	});

	// P1: the offline machine's folders stayed clickable, under "Folder on This device", and a pick sent that machine.
	it("never shows an offline machine's folders: This device's are, named so", async () => {
		const { page, home, device, picked } = await opened("laptop");
		await waitFor(() => assert.equal(hint("Home"), `Home${home}`));
		assert.deepEqual(rows(), ["Home", "~/recent", "Browse…", "box"], "none of box's folders");
		assert.equal(document.querySelector("[data-command-group]")?.firstElementChild?.textContent, "Folder on laptop");
		await page.user.click(await present('[data-command-row="~/recent"]'));
		await waitFor(() => assert.deepEqual(picked, [{ machine: device, folder: appendedPath(home, "recent") }]));
	});

	it("says so when no machine the person may use is online", async () => {
		await opened("offline");
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-command-menu] [data-error-line]")?.textContent,
				"No machine you may work on here is online.",
			),
		);
		assert.deepEqual(rows(), ["box"], "the machine shown, not picked");
		assert.ok(hint("Home") === null);
	});

	// P5: a failed home read said "Connecting…" for good, failed recent folders showed as none.
	it("says why a home and the recent folders can't be read", async () => {
		await opened("unreachable");
		await waitFor(() => assert.ok(hint("Home")?.includes("This machine can't be reached now.")));
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-command-menu] [data-error-line]")?.textContent,
				"the recent folders are broken",
			),
		);
	});
});
