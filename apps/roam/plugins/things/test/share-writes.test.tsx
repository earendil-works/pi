// What the controls writing a role send (target §11, "Writes and reads"): each only what it names, the server keeping
// the rest on the row as stored. Share's role pick and Add people send the rung alone (`setRole`, no plugin roles), a
// plugin role's check `setRoleExtra` with that one role on or off, and a group's Used in the group's rung alone. Add
// sends without waiting for Share's list. In a page at a phone's width: the calls, and the rows they leave.
// roam-test: plugins test/plugins/people-role

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Party, partyKey, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useLocate } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { DeskKind, Moderator } from "../../../test/plugins/people-role/contract.ts";
import peopleRoleWeb from "../../../test/plugins/people-role/web.tsx";
import { BY, present, type Tree, worldPage } from "../../../test/world-page.tsx";
import { AddPeople } from "../add-people.tsx";
import { GroupScreen } from "../group-view.tsx";
import { ShareRows } from "../share-rows.tsx";
import { useShareTicks } from "../share-ticks.ts";
import { personParty } from "./share-steps.tsx";

/** The arguments of the page's one call of `method`, once it was made and answered. */
async function written(page: ComponentPage, method: string): Promise<unknown> {
	await waitFor(() =>
		assert.ok(
			page.calls.log.some((call) => call.method === method),
			`${method} called`,
		),
	);
	await page.loaded();
	const calls = page.calls.log.filter((call) => call.method === method);
	assert.equal(calls.length, 1);
	assert.equal(calls[0]!.args.length, 1);
	return calls[0]!.args[0];
}

/** Presses what `selector` finds, once there. */
const press = async (page: ComponentPage, selector: string) => page.user.click(await present(selector));

/** `party`'s role rows on the server: where, the rung, the plugin roles. */
const rowsOf = async (page: ComponentPage, party: Party) =>
	(await page.things.rolesOf(party)).map(({ at, role, extras }) => ({ at, role, extras }));

describe("what a role control sends", () => {
	/** A phone's page for an Admin of Team, a desk there (its Moderator is offered where one is), over what `made` makes. */
	const open = <T extends object>(made: (at: Tree) => Promise<T>) =>
		worldPage(
			{
				as: "admin",
				builtIns: ["things"],
				viewport: PHONE,
				facets: [{ name: "people-role", facet: peopleRoleWeb }],
			},
			async (at) => {
				await at.thing(DeskKind, "Desk");
				return made(at);
			},
		);

	/** Kim, an Editor of Team, a Moderator there too with `extras`. */
	const kimIn = async ({ team, things, someone }: Tree, extras: readonly (typeof Moderator)["name"][]) => {
		const kim = personParty(await someone("Kim"));
		await things.setRole({ workspace: team, party: kim, role: "editor", extras: [...extras], source: BY, by: BY });
		return { kim, key: partyKey(kim) };
	};

	it("a role pick sends the rung alone, though the row holds a plugin role", async () => {
		const { page, kim, key } = await open((at) => kimIn(at, [Moderator.name]));
		page.render(<ShareRows workspace={page.team} />);
		await press(page, `[data-things-share-row="${key}"]`);
		await press(page, `[data-things-party-role="${key}"] [role="combobox"]`);
		await press(page, `[data-open] [data-pick-option="viewer"]`);
		assert.deepEqual(await written(page, "setRole"), { party: kim, role: "viewer" }, "Kim to Viewer");
		assert.deepEqual(await rowsOf(page, kim), [{ at: page.team, role: "viewer", extras: [Moderator.name] }], "kept");
	});

	for (const held of [false, true])
		it(`a plugin role's check sends that one role ${held ? "off" : "on"}`, async () => {
			const { page, kim, key } = await open((at) => kimIn(at, held ? [Moderator.name] : []));
			page.render(<ShareRows workspace={page.team} />);
			await press(page, `[data-things-share-row="${key}"]`);
			await press(page, `[data-things-party-extra="${Moderator.name}"]`);
			assert.deepEqual(
				await written(page, "setRoleExtra"),
				{ party: kim, extra: Moderator.name, on: !held },
				"Kim's Moderator",
			);
			assert.deepEqual(
				page.calls.log.filter((call) => call.method === "setRole"),
				[],
			);
			assert.deepEqual(await rowsOf(page, kim), [
				{ at: page.team, role: "editor", extras: held ? [] : [Moderator.name] },
			]);
		});

	/** Add people for `thing` in `workspace`. */
	function Add({ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: ThingId }) {
		const share = useShareTicks(workspace, true);
		return share === undefined ? null : (
			<AddPeople
				home={workspace}
				onClose={() => {}}
				onInvite={() => {}}
				onMakeGroup={undefined}
				share={share}
				thing={thing}
				workspace={workspace}
			/>
		);
	}

	// Share's list failed: Add no longer reads it, the server keeping what a party's row holds.
	it("Add people sends the rung alone, also with Share's list failed", async () => {
		const { page, kim, key, board } = await open(async (at) => ({
			...(await kimIn(at, [Moderator.name])),
			board: await at.thing(DocumentKind, "Board"),
		}));
		page.calls.refuseHolds({ name: "pi.things.share-list" }, "Could not read the people here.");
		page.render(<Add thing={board} workspace={page.team} />);
		await press(page, `[data-things-pick="${key}"]`);
		await press(page, "[data-things-add-go]");
		assert.deepEqual(
			await written(page, "setRole"),
			{ party: kim, role: "participant", thing: board },
			"Add on the board",
		);
	});

	/** The group `group`'s page seen from `workspace`. */
	function Used({ workspace, group }: Pick<Parameters<typeof GroupScreen>[0], "workspace" | "group">) {
		const located = useLocate({ kind: "group", workspace, group });
		return located.kind !== "ready" || located.placement !== "people" ? null : (
			<GroupScreen group={group} located={located} route={ROUTE} workspace={workspace} />
		);
	}

	it("a group's Used in sends the group's rung alone", async () => {
		const { page, crew, below } = await open(async ({ team, things, place }) => {
			const crew = await things.makeWorkspaceGroup({ workspace: team, name: "Crew" });
			const party = { kind: "group", group: crew } as const;
			const extras = [Moderator.name];
			await things.setRole({ workspace: team, party, role: "viewer", extras, source: BY, by: BY });
			return { crew, below: await place("Below") };
		});
		const party = { kind: "group", group: crew } as const;
		page.render(<Used group={crew} workspace={below} />);
		// The row is a pick (a button) once Share there is read.
		await press(page, `[data-things-group-used-in="${below}"] button[data-things-group-role]`);
		await press(page, `[data-pick-sheet] [data-pick-option="editor"]`);
		assert.deepEqual(await written(page, "setRole"), { party, role: "editor" }, "Used in at Below");
		assert.deepEqual(
			page.calls.log.find(({ method }) => method === "setRole")?.params,
			{ workspace: below },
			"at Below",
		);
	});
});

/** A group view's route: no piece. */
const ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };
