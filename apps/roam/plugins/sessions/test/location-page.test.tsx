// The folder picker (`location-picker.tsx`) opening the command menu on its location page (`location-page.tsx`) on page
// stand-ins, with the commands plugin's and the sessions plugin's real page facets: with no This device, the machine the person may use shows with
// its folders (never a blank page); a value on a machine gone offline never shows that machine's folders nor names This
// device for them; with none online the machines say so; recent folders and a home that can't be read say so, never
// "none" or "Connecting…" for good. The platform is Windows here, so `mod` is Ctrl.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	memberNames,
	ordered,
	type Static,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, MachineRow, Machines, MachineV1, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInPlace,
	standInRows,
} from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { piKeysStandIn, menuRows as rows } from "../../../test/command-menu-rows.ts";
import { LocationPickerView } from "../location-picker.tsx";
import { RecentFolders } from "../own.ts";

const pi = ids.workspace("pi");
const device = ids.thing("device", MachineV1) as MachineId;
const box = ids.thing("box", MachineV1) as MachineId;

/** The machines' order as `Machines` lists them. */
const MachineOrder = ordered(MachineRow, { key: ["machine"], order: ["sortName", "machine"] });

type Row = { readonly machine: MachineId; readonly name: string; readonly status: "available" | "unavailable" };

/** The machines, each machine's home (`/home/<name>`, or refused) and the person's recent folders (or refused). */
function served(rows: readonly Row[], options: { readonly homes?: false; readonly recent?: false } = {}): StandIn {
	// The rows as `Machines` lists them: by folded name, then id.
	const listed = rows
		.map(
			(row) =>
				({
					...row,
					sortName: row.name.toLowerCase(),
					access: "use",
					agentsWork: true,
				}) as never as Static<typeof MachineRow>,
		)
		.sort((a, b) => MachineOrder.compare(a, b));
	const machines = standInRows("machines", MachineOrder, listed);
	return {
		serve: (host) => {
			machines.serve(host);
			host.serve(
				Machines,
				(_params, _principal, _admitted, self) => ({
					machines: machines.list(self, "machines").value,
				}),
				{ admit: () => constant(allow({ access: "use" })) },
			);
			const refused = async () => {
				throw new Error("not asked here");
			};
			host.serve(
				Files,
				({ machine }) =>
					({
						...Object.fromEntries(memberNames(Files).methods.map((name) => [name, refused])),
						// The home's read: found, or failed (a followed read's failure is its value).
						access: constant({ kind: "use" }),
						home: constant(
							options.homes === false
								? { kind: "failed", details: "the machine's home can't be read" }
								: {
										kind: "found",
										home: `/home/${rows.find((row) => row.machine === machine)?.name}`,
										scratch: `/data/${rows.find((row) => row.machine === machine)?.name}/scratch`,
									},
						),
					}) as never,
				{ admit: () => constant(allow({ access: "use" })) },
			);
			host.serve(
				RecentFolders,
				({ machine }) => {
					if (options.recent === false) throw new Error("the recent folders are broken");
					return { folders: constant({ rows: [`/home/${machine}/recent`] as FolderPath[], moreAfter: false }) };
				},
				{ admit: () => constant(allow({ access: "use" })) },
			);
		},
	};
}

/** Pi, This device in it or none. */
function tree(withDevice: boolean): StandInPlace {
	return {
		workspace: pi,
		kind: ids.kind("pi.things.pi"),
		name: "Pi",
		things: withDevice ? [{ thing: device, kind: ThisDevice.name, name: "This device", ticks: ["work"] }] : [],
	};
}

const picked: Location[] = [];

/** The picker over `value` at Pi as a pill, each pick kept in `picked`. */
function Picker({ value }: { readonly value: Location | null }) {
	return (
		<LocationPickerView look="pill" onChange={(location) => picked.push(location)} value={value} workspace={pi} />
	);
}

/** The page with the commands plugin, the picker over `value` drawn and pressed: the menu open on its page. */
async function opened(withDevice: boolean, serve: StandIn, value: Location | null): Promise<PageStandIns> {
	const page = await pageStandIns(
		{
			builtIns: ["commands", "sessions", "mentions", "transcript", "things", "preferences"],
			tree: tree(withDevice),
			serve: [piKeysStandIn(), serve],
		},
		context,
	);
	page.render(<Picker value={value} />);
	const pill = await waitFor(() => {
		const found = document.querySelector<HTMLElement>("[data-sessions-location]");
		if (found === null) throw new Error("no pill yet");
		return found;
	});
	await page.user.click(pill);
	await waitFor(() => assert.ok(document.querySelector("[data-command-menu]") !== null, "the menu opened"));
	return page;
}

/** The hint of the menu's row titled `title`. */
const hint = (title: string) =>
	document.querySelector(`[data-command-menu] [data-command-row="${title}"]`)?.textContent ?? null;

describe("the folder picker's page", () => {
	let page: PageStandIns | undefined;
	beforeEach(() => {
		Object.defineProperty(navigator, "platform", { value: "Win32", configurable: true });
	});
	afterEach(async () => {
		picked.length = 0;
		await page?.close(context);
	});

	// Page audit round 2 (sessions-subagents-1 P1): with no This device the sheet drew nothing.
	it("shows the machine the person may use, with its folders, where there is no This device", async () => {
		page = await opened(false, served([{ machine: box, name: "box", status: "available" }]), null);
		await waitFor(() => assert.ok(hint("Home")?.includes("/home/box")));
		assert.deepEqual(rows(), ["Home", "~/recent", "Browse…"]);
		assert.deepEqual(page.errors, []);
	});

	// P1: the offline machine's folders stayed clickable, under "Folder on This device", and a pick sent that machine.
	it("never shows an offline machine's folders: This device's are, named so", async () => {
		page = await opened(
			true,
			served([
				{ machine: device, name: "laptop", status: "available" },
				{ machine: box, name: "box", status: "unavailable" },
			]),
			{ machine: box, folder: "/home/box/work" as FolderPath },
		);
		await waitFor(() => assert.ok(hint("Home")?.includes("/home/laptop")));
		assert.ok(!rows().includes(`/home/${box}/recent`), "none of box's folders");
		assert.equal(document.querySelector("[data-command-group]")?.firstElementChild?.textContent, "Folder on laptop");
		await page.user.click(document.querySelector<HTMLElement>(`[data-command-row="/home/${device}/recent"]`)!);
		await waitFor(() => assert.deepEqual(picked, [{ machine: device, folder: `/home/${device}/recent` }]));
		assert.deepEqual(page.errors, []);
	});

	it("says so when no machine the person may use is online", async () => {
		page = await opened(false, served([{ machine: box, name: "box", status: "unavailable" }]), null);
		await waitFor(() => assert.ok(document.querySelector("[data-command-menu] [data-error-line]") !== null));
		assert.deepEqual(rows(), ["box"], "the machine shown, not picked");
		assert.ok(hint("Home") === null);
		assert.deepEqual(page.errors, []);
	});

	// P5: a failed home read said "Connecting…" for good, failed recent folders showed as none.
	it("says why a home and the recent folders can't be read", async () => {
		page = await opened(
			true,
			served([{ machine: device, name: "laptop", status: "available" }], { homes: false, recent: false }),
			null,
		);
		await waitFor(() => assert.ok(hint("Home")?.includes("can't be read")));
		await waitFor(() => assert.ok(document.querySelector("[data-command-menu] [data-error-line]") !== null));
	});
});
