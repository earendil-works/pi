// What the controls writing a role send (target §11, "Writes and reads"): each only what it names, the server keeping
// the rest on the row as stored. Share's role pick and Add people send the rung alone (`setRole`, no plugin roles), a
// plugin role's check `setRoleExtra` with that one role on or off, and a group's Used in the group's rung alone. Add
// sends without waiting for Share's list. On page stand-ins at a phone's width, the calls
// recorded. Run with `node --import @earendil-works/pi-roam/v1/testing/page`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type GroupId,
	partyKey,
	type RoleValue,
	type ShareRow,
} from "@earendil-works/pi-roam/v1";
import { ids, PHONE, Place } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	type PageStandInsOptions,
	pageStandIns,
	type StandInPlace,
} from "@earendil-works/pi-roam/v1/testing/page";
import { useLocate } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import agentKitWeb from "../../../test/plugins/agent-kit/web.tsx";
import { AddPeople } from "../add-people.tsx";
import { GroupScreen } from "../group-view.tsx";
import { ShareRows } from "../share-rows.tsx";
import { useShareTicks } from "../share-ticks.ts";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const below = ids.workspace("below");
const kim = ids.person("kim");
const leo = ids.person("leo");
const crew = "crew" as GroupId;
/** A plugin role for people, with words: the agent kit's Operator (its page facet below says it). */
const MODERATOR: RoleValue = {
	name: "roam-test-agent-kit.operator",
	label: { namespace: "roam-test-agent-kit", key: "operator", params: [] },
};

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
		elevation: null,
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

/** The arguments of the page's one call of `method`, once it was made. */
async function written(page: PageStandIns, method: string): Promise<unknown> {
	await waitFor(() =>
		assert.ok(
			page.log.calls.some((call) => call.method === method),
			`${method} called`,
		),
	);
	const calls = page.log.calls.filter((call) => call.method === method);
	assert.equal(calls.length, 1);
	return calls[0]!.args;
}

/** Waits until `selector` matches something, then presses it. */
async function press(page: PageStandIns, selector: string) {
	await waitFor(() => assert.ok(document.querySelector(selector), selector));
	await page.user.click(document.querySelector(selector)!);
}

describe("what a role control sends", () => {
	let page: PageStandIns | undefined;

	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	const open = async (options: Omit<PageStandInsOptions, "builtIns" | "answers" | "viewport">) => {
		page = await pageStandIns(
			{
				builtIns: ["things"],
				answers: () => null,
				viewport: PHONE,
				facets: [{ name: "agent-kit", facet: agentKitWeb }],
				...options,
			},
			context,
		);
		return page;
	};

	const KIM = { kind: "person", person: kim } as const;

	it("a role pick sends the rung alone, though the row holds a plugin role", async () => {
		const own = row(KIM, "Kim", { extras: [MODERATOR.name], extrasHere: [MODERATOR.name] });
		const page = await open({ tree: tree({ people: [own], roles: { people: [MODERATOR], agents: [] } }) });
		page.render(<ShareRows workspace={team} />);
		await press(page, `[data-things-share-row="${own.partyKey}"]`);
		await press(page, `[data-things-party-role="${own.partyKey}"] [role="combobox"]`);
		await press(page, `[data-open] [data-pick-option="viewer"]`);
		assert.deepEqual(await written(page, "setRole"), { party: KIM, role: "viewer" }, "Kim to Viewer");
	});

	for (const held of [false, true])
		it(`a plugin role's check sends that one role ${held ? "off" : "on"}`, async () => {
			const extras = held ? [MODERATOR.name] : [];
			const own = row(KIM, "Kim", { extras, extrasHere: extras });
			const page = await open({ tree: tree({ people: [own], roles: { people: [MODERATOR], agents: [] } }) });
			page.render(<ShareRows workspace={team} />);
			await press(page, `[data-things-share-row="${own.partyKey}"]`);
			await press(page, `[data-things-party-extra="${MODERATOR.name}"]`);
			assert.deepEqual(
				await written(page, "setRoleExtra"),
				{ party: KIM, extra: MODERATOR.name, on: !held },
				"Kim's Moderator",
			);
			assert.deepEqual(
				page.log.calls.filter((call) => call.method === "setRole"),
				[],
			);
		});

	// Share's list failed: Add no longer reads it, the server keeping what a party's row holds.
	it("Add people sends the rung alone, also with Share's list failed", async () => {
		const LEO = { kind: "person", person: leo } as const;
		const own = row(LEO, "Leo", { extras: [MODERATOR.name], extrasHere: [MODERATOR.name] });
		const page = await open({
			tree: tree({ people: [own] }),
			people: [{ person: leo, name: "Leo", owner: false, machineOwner: false, roleCount: 1, firstRole: null }],
		});
		page.behavior.failHolds({ name: "pi.things.share-list" }, "Could not read the people here.");
		function Add() {
			const share = useShareTicks(team, true);
			return share === undefined ? null : (
				<AddPeople
					home={team}
					onClose={() => {}}
					onInvite={() => {}}
					onMakeGroup={undefined}
					share={share}
					thing={ids.thing("board")}
					workspace={team}
				/>
			);
		}
		page.render(<Add />);
		await press(page, `[data-things-pick="${own.partyKey}"]`);
		await press(page, "[data-things-add-go]");
		assert.deepEqual(
			await written(page, "setRole"),
			{ party: LEO, role: "participant", thing: ids.thing("board") },
			"Add on the board",
		);
	});

	it("a group's Used in sends the group's rung alone", async () => {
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
						workspace: below,
						kind: Place.name,
						name: "Below",
						ticks: ["share"],
						people: [fromTeam],
						roles: { people: [MODERATOR], agents: [] },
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
		assert.deepEqual(await written(page, "setRole"), { party: CREW, role: "editor" }, "Used in at Below");
	});
});

/** A group view's route: no piece. */
const ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };
