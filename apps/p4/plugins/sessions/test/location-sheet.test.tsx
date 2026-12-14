// The folder picker's choices (`location-sheet.tsx`) on page stand-ins: with no This device, the machine the person may
// use shows with its folders (never a blank sheet); a value on a machine gone offline never shows that machine's folders
// nor names This device for them; the choices of none say so; recent folders and a home that can't be read say so,
// never "none" or "Connecting…" for good.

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
	type StandInPlace,
	standInRows,
} from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { LocationChoices } from "../location-sheet.tsx";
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
				({ ...row, sortName: row.name.toLowerCase(), usable: true, agentsWork: true }) as never as Static<
					typeof MachineRow
				>,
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
				{ admit: () => constant(allow({})) },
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
						home: constant(
							options.homes === false
								? { kind: "failed", details: "the machine's home can't be read" }
								: { kind: "found", home: `/home/${rows.find((row) => row.machine === machine)?.name}` },
						),
					}) as never,
				{ admit: () => constant(allow({})) },
			);
			host.serve(
				RecentFolders,
				({ machine }) => {
					if (options.recent === false) throw new Error("the recent folders are broken");
					return { folders: constant({ rows: [`/home/${machine}/recent`] as FolderPath[], moreAfter: false }) };
				},
				{ admit: () => constant(allow({})) },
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

/** The choices over `value` at Pi, each pick kept in `picked`. */
function Choices({ value }: { readonly value: Location | null }) {
	return <LocationChoices nullIsHome onPick={(location) => picked.push(location)} value={value} workspace={pi} />;
}

const text = (selector: string) => document.querySelector(selector)?.textContent ?? null;

describe("the folder picker's choices", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		picked.length = 0;
		await page?.close(context);
	});

	// Page audit round 2 (sessions-subagents-1 P1): with no This device the sheet drew nothing.
	it("shows the machine the person may use, with its folders, where there is no This device", async () => {
		page = await pageStandIns(
			{
				builtIns: ["things"],
				tree: tree(false),
				serve: [served([{ machine: box, name: "box", status: "available" }])],
			},
			context,
		);
		page.render(<Choices value={null} />);
		await waitFor(() => assert.ok(document.querySelector(`[data-sessions-location-machine="${box}"]`) !== null));
		await waitFor(() => assert.ok(text("[data-sessions-location-home]")?.includes("/home/box")));
		assert.deepEqual(page.errors, []);
	});

	// P1: the offline machine's folders stayed clickable, under "Folder on This device", and a pick sent that machine.
	it("never shows an offline machine's folders: This device's are, named so", async () => {
		page = await pageStandIns(
			{
				builtIns: ["things"],
				tree: tree(true),
				serve: [
					served([
						{ machine: device, name: "laptop", status: "available" },
						{ machine: box, name: "box", status: "unavailable" },
					]),
				],
			},
			context,
		);
		page.render(<Choices value={{ machine: box, folder: "/home/box/work" as FolderPath }} />);
		await waitFor(() => assert.ok(text("[data-sessions-location-home]")?.includes("/home/laptop")));
		assert.ok(document.querySelector(`[data-sessions-location-recent="/home/${box}/recent"]`) === null);
		await page.user.click(
			document.querySelector<HTMLElement>(`[data-sessions-location-recent="/home/${device}/recent"]`)!,
		);
		assert.deepEqual(picked, [{ machine: device, folder: `/home/${device}/recent` }]);
		assert.deepEqual(page.errors, []);
	});

	it("says so when no machine the person may use is online", async () => {
		page = await pageStandIns(
			{
				builtIns: ["things"],
				tree: tree(false),
				serve: [served([{ machine: box, name: "box", status: "unavailable" }])],
			},
			context,
		);
		page.render(<Choices value={null} />);
		await waitFor(() => assert.ok(document.querySelector("[data-sessions-location-none]") !== null));
		assert.ok(document.querySelector("[data-sessions-location-home]") === null);
		assert.deepEqual(page.errors, []);
	});

	// P5: a failed home read said "Connecting…" for good, failed recent folders showed as none.
	it("says why a home and the recent folders can't be read", async () => {
		page = await pageStandIns(
			{
				builtIns: ["things"],
				tree: tree(true),
				serve: [
					served([{ machine: device, name: "laptop", status: "available" }], { homes: false, recent: false }),
				],
			},
			context,
		);
		page.render(<Choices value={null} />);
		await waitFor(() => assert.ok(text("[data-sessions-location-home]")?.includes("can't be read")));
		await waitFor(() => assert.ok(document.querySelector("[data-error-line]") !== null));
	});
});
