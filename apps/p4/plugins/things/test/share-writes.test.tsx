// The plugin roles a role write keeps (page audit round 2, M2b recheck, Astra musts 1 and 2), through the controls that
// write one: Share's role pick on a party sheet, Add people, and a group's Used in. Each keeps every plugin role the
// party's own row on the target holds (`extrasHere`) and, of those it has from elsewhere, the ones the target offers;
// never one the target doesn't offer (`setRole` refuses it). On page stand-ins at a phone's width (a pick is a sheet),
// the calls recorded. Run with `node --import @earendil-works/p4/v1/testing/page`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type GroupId,
	partyKey,
	type RoleValue,
	type ShareRow,
} from "@earendil-works/p4/v1";
import { ids, PHONE, Place } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	type PageStandInsOptions,
	pageStandIns,
	type StandInPlace,
} from "@earendil-works/p4/v1/testing/page";
import { useLocate } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { AddPeople } from "../add-people.tsx";
import { GroupScreen } from "../group-view.tsx";
import { ShareRows } from "../share-rows.tsx";
import { useShareTicks } from "../share-ticks.ts";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const quiet = ids.workspace("quiet");
const below = ids.workspace("below");
const kim = ids.person("kim");
const leo = ids.person("leo");
const crew = "crew" as GroupId;
const MODERATOR: RoleValue = { name: "test.moderator", label: { namespace: "test", key: "moderator", params: [] } };

/** `party`'s share row, Editor by its own row here, its other fields as given. */
function row(party: ShareRow["party"], name: string, fields: Partial<ShareRow>): ShareRow {
	return {
		partyKey: partyKey(party),
		party,
		name,
		unnamed: false,
		role: "editor",
		extras: [],
		from: null,
		by: { kind: "system", as: "maker" },
		set: "editor",
		rowHere: true,
		opens: true,
		extrasHere: [],
		owner: false,
		...fields,
	};
}

/** Pi > `place` (Share there, the given people and offered roles). */
function tree(place: Partial<StandInPlace>): StandInPlace {
	return {
		workspace: pi,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		children: [{ workspace: team, kind: Place.name, name: "Team", ticks: ["share"], ...place }],
	};
}

/** The `extras` of the page's one `setRole` call, once it was made. */
async function written(page: PageStandIns): Promise<unknown> {
	await waitFor(() =>
		assert.ok(
			page.log.calls.some((call) => call.method === "setRole"),
			"the role written",
		),
	);
	const calls = page.log.calls.filter((call) => call.method === "setRole");
	assert.equal(calls.length, 1);
	return (calls[0]!.args as { readonly extras?: unknown }).extras;
}

/** Waits until `selector` matches something, then presses it. */
async function press(page: PageStandIns, selector: string) {
	await waitFor(() => assert.ok(document.querySelector(selector), selector));
	await page.user.click(document.querySelector(selector)!);
}

describe("the plugin roles a role write keeps", () => {
	let page: PageStandIns | undefined;

	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	const open = async (options: Omit<PageStandInsOptions, "builtIns" | "answers" | "viewport">) => {
		page = await pageStandIns({ builtIns: ["things"], answers: () => null, viewport: PHONE, ...options }, context);
		return page;
	};

	// Kim was Viewer + Moderator, then Admin (which wins outright: no plugin role shown), then Moderator's thing went.
	it("keeps a role the party's own row holds, though Admin showed none and nothing offers it now", async () => {
		const KIM = { kind: "person", person: kim } as const;
		const admin = row(KIM, "Kim", { role: "admin", set: "admin", extras: [], extrasHere: [MODERATOR.name] });
		const page = await open({ tree: tree({ people: [admin] }) });
		page.render(<ShareRows workspace={team} />);
		await press(page, `[data-things-share-row="${admin.partyKey}"]`);
		await press(page, `[data-things-party-role="${admin.partyKey}"]`);
		await press(page, `[data-pick-sheet] [data-pick-option="editor"]`);
		assert.deepEqual(await written(page), [MODERATOR.name], "Admin to Editor keeps Kim's own Moderator");
	});

	// Leo has Moderator from Team and no row of his own on the board.
	for (const [offered, kept] of [
		[[], []],
		[[MODERATOR], [MODERATOR.name]],
	] as const)
		it(`Add people on a thing keeps a role from elsewhere only where the thing offers it (${kept.length})`, async () => {
			const LEO = { kind: "person", person: leo } as const;
			const fromTeam = row(LEO, "Leo", { from: team, rowHere: false, extras: [MODERATOR.name], extrasHere: [] });
			const page = await open({
				tree: tree({}),
				people: [{ person: leo, name: "Leo", owner: false, machineOwner: false, roleCount: 1, firstRole: null }],
			});
			function Add() {
				const share = useShareTicks(team, true);
				return share === undefined ? null : (
					<AddPeople
						home={team}
						onClose={() => {}}
						onInvite={() => {}}
						onMakeGroup={undefined}
						roles={{ people: offered, agents: [] }}
						people={{ kind: "ready", rows: [fromTeam] }}
						share={share}
						thing={ids.thing("board")}
						workspace={team}
					/>
				);
			}
			page.render(<Add />);
			await press(page, `[data-things-pick="${fromTeam.partyKey}"]`);
			await press(page, "[data-things-add-go]");
			assert.deepEqual(await written(page), kept, "Add on the board");
		});

	// M2b recheck 2 (Astra must 3): with Share's list failed, Add took the picked party for one with no row and wrote
	// their rung without the plugin role their own row holds (a role write replaces the row).
	for (const failed of [false, true])
		it(`Add people waits for Share's list: ${failed ? "failed, says so, Add disabled" : "ready, keeps the own row's role"}`, async () => {
			const LEO = { kind: "person", person: leo } as const;
			const own = row(LEO, "Leo", { extras: [MODERATOR.name], extrasHere: [MODERATOR.name] });
			const page = await open({
				tree: tree({ people: [own] }),
				people: [{ person: leo, name: "Leo", owner: false, machineOwner: false, roleCount: 1, firstRole: null }],
			});
			if (failed) page.behavior.failHolds({ name: "pi.things.share-list" }, "Could not read the people here.");
			page.render(<ShareRows workspace={team} />);
			await press(page, "[data-things-add-people]");
			await press(page, `[data-things-pick="${own.partyKey}"]`);
			const go = () => document.querySelector("[data-things-add-go]") as HTMLButtonElement;
			if (!failed) {
				await page.user.click(go());
				assert.deepEqual(await written(page), [MODERATOR.name], "Leo's own Moderator kept");
				return;
			}
			await waitFor(() =>
				assert.ok(
					document
						.querySelector("[data-things-add-people-sheet]")
						?.textContent?.includes("Could not read the people here."),
					"the sheet says Share's list failed",
				),
			);
			assert.equal(go().disabled, true, "Add waits for Share's list");
			assert.deepEqual(
				page.log.calls.filter((call) => call.method === "setRole"),
				[],
			);
		});

	// Crew is Viewer + Moderator at Team, whose Thread Quiet hides: below Quiet nothing offers Moderator.
	for (const [offered, kept] of [
		[[], []],
		[[MODERATOR], [MODERATOR.name]],
	] satisfies [RoleValue[], string[]][])
		it(`a group's Used in keeps a role from above only where the place offers it (${kept.length})`, async () => {
			const CREW = { kind: "group", group: crew } as const;
			const fromTeam = row(CREW, "Crew", {
				role: "viewer",
				set: "viewer",
				from: team,
				rowHere: false,
				extras: [MODERATOR.name],
				extrasHere: [],
			});
			const page = await open({
				tree: tree({
					children: [
						{
							workspace: quiet,
							kind: Place.name,
							name: "Quiet",
							ticks: ["share"],
							children: [
								{
									workspace: below,
									kind: Place.name,
									name: "Below",
									ticks: ["share"],
									people: [fromTeam],
									roles: { people: offered, agents: [] },
								},
							],
						},
					],
				}),
				groups: [
					{ info: { group: crew, name: "Crew", managedBy: { kind: "workspace", workspace: team } }, members: [] },
				],
			});
			function Used() {
				const located = useLocate({ kind: "group", workspace: below, group: crew });
				return located.kind !== "ready" || located.placement !== "people" ? null : (
					<GroupScreen group={crew} located={located} route={ROUTE} workspace={below} />
				);
			}
			page.render(<Used />);
			// The row is a pick (a button) once Share there is read.
			await press(page, `[data-things-group-used-in="${below}"] button[data-things-group-role]`);
			await press(page, `[data-pick-sheet] [data-pick-option="editor"]`);
			assert.deepEqual(await written(page), kept, "Used in at Below");
		});
});

/** A group view's route: no piece. */
const ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };
