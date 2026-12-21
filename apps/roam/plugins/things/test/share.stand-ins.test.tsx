// Share as rows (`share-rows.tsx`, `share-why.tsx`, `add-people.tsx`, `private-switch.tsx`; target §11, §14, §18) on
// page stand-ins (`things-stand-ins.tsx`: the things probe's `share` and `share-thing`) at the desktop's width, the rows
// as the things layer lists them and each write answered as it lists them after it: the Why line of a party's sheet
// for each kind of setter (a plugin, a person, the system as an owner and as a maker, an invite link and its maker);
// Add people (a person, a group, a session's agents, the rung picked) and a role on one thing, each its write;
// Private's question naming who stops coming in, then its write; a refused add in words. In a browser
// (`share.test.ts`): the phone's run of each, on the real store, its sheets fitting the viewport (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	invalid,
	type Party,
	type PiPersonRow,
	partyKey,
	type ShareRow,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids } from "@earendil-works/pi-roam/v1/testing";
import type {
	PageStandIns,
	PageStandInsOptions,
	StandInAnswers,
	StandInPlace,
	StandInShareRow,
} from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { sheetOf } from "./share-page.ts";
import { shareRow } from "./share-stand-ins.ts";
import { ANNA, PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const lab = ids.workspace("lab");
const chat = ids.workspace("chat");
const board = ids.thing("board", DocumentKind);
const anna = { kind: "person", person: ANNA } as const;
const kim = { kind: "person", person: ids.person("kim") } as const;
const leo = { kind: "person", person: ids.person("leo") } as const;
const max = { kind: "person", person: ids.person("max") } as const;
const ben = { kind: "person", person: ids.person("ben") } as const;
const ozzy = { kind: "person", person: ids.person("ozzy") } as const;
const crew = { kind: "group", group: ids.group("crew") } as const;
const agents = { kind: "agent", session: sessionOf(chat) } as const;

/** Anna's own row in a place: an Admin there. */
const ANNAS = shareRow(anna, "Anna", "admin", null);

/** A person of the Pi as All people lists them. */
const piPerson = (person: Party & { readonly kind: "person" }, name: string): PiPersonRow => ({
	person: person.person,
	name,
	owner: false,
	machineOwner: false,
	firstRole: null,
	roleCount: 0,
});

let page: PageStandIns | undefined;

afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** Pi > Team, where Anna is an Admin with Share, its people `people`, with `more` of Team's parts. */
function tree(people: readonly StandInShareRow[], more: Partial<StandInPlace> = {}): StandInPlace {
	return {
		workspace: PI,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		children: [
			{
				workspace: TEAM,
				kind: PLACE,
				name: "Team",
				role: "admin",
				ticks: ["move", "rename", "hide", "share"],
				people,
				...more,
			},
		],
	};
}

/** The probe `probe` with `params` at the desktop's width on `options`. */
async function opened(
	probe: string,
	params: Readonly<Record<string, string>>,
	options: Omit<Parameters<typeof thingsProbe>[2], "viewport">,
): Promise<PageStandIns> {
	page = await thingsProbe(probe, params, { ...options, viewport: DESKTOP });
	return page;
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Clicks what `selector` finds, once there. */
async function press(selector: string): Promise<void> {
	await page!.user.click(await present(selector));
}

/** Picks `option` from the `PickRow` `row`. */
async function pick(row: string, option: string): Promise<void> {
	await press(`${row} [role="combobox"]`);
	await press(`[data-open] [data-pick-option="${option}"]`);
	await waitFor(() => assert.ok(document.querySelector('[role="combobox"][aria-expanded="true"]') === null, "picked"));
}

/** Party `key`'s Why line, its sheet opened and closed again. */
async function why(key: string): Promise<string> {
	await press(`[data-things-share] [data-things-share-row="${key}"]`);
	const line = await present(`[data-things-why-line="${key}"]`);
	const words = line.textContent ?? "";
	await page!.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(document.querySelector(sheetOf(key)) === null, "closed"));
	return words;
}

/** Waits until party `key`'s row ends with `text`: its role and where it is set. */
const reads = (key: string, text: string) =>
	waitFor(() =>
		assert.equal(document.querySelector(`[data-things-share-row="${key}"]`)?.lastElementChild?.textContent, text),
	);

/** The writes the page called, as their method, target and arguments. */
const writes = () => page!.log.calls.map(({ method, params, args }) => ({ method, params, args }));

/** Party `party`'s row `role` here, set by `by`. */
const setBy = (party: Party, name: string, role: ShareRow["role"], by: ShareRow["by"]): StandInShareRow => ({
	...shareRow(party, name, role, null),
	by,
});

describe("Share on stand-ins (desktop)", () => {
	it("says why: who set the deciding row, the system, a plugin, an invite link and its maker", async () => {
		const kimByPlugin = setBy(kim, "Kim", "editor", { kind: "plugin", plugin: ids.plugin("test.maker") });
		const people = [
			ANNAS,
			kimByPlugin,
			shareRow(ozzy, "Ozzy", "admin", PI, { owner: true }),
			setBy(ben, "Ben", "viewer", { kind: "link", maker: { kind: "person", person: ANNA, name: "Anna" } }),
		];
		// Lab, below Team: Kim made it (her maker's row there).
		const labbed = tree(people, {
			children: [
				{
					workspace: lab,
					kind: PLACE,
					name: "Lab",
					people: [ANNAS, setBy(kim, "Kim", "admin", { kind: "system", as: "maker" })],
				},
			],
		});
		await opened(
			"share",
			{},
			{
				tree: labbed,
				answers: ({ method }) => {
					if (method !== "setRole") return undefined;
					const byAnna = setBy(kim, "Kim", "participant", { kind: "person", person: ANNA, name: "Anna" });
					page!.behavior.setPeople(
						TEAM,
						people.map((row) => (row === kimByPlugin ? byAnna : row)),
					);
					return null;
				},
			},
		);
		const kimKey = kimByPlugin.partyKey;
		// Kim's row: set by the test's plugin; then by Anna on this page.
		assert.equal(await why(kimKey), "Editor, set here by the plugin test.maker");
		await press(`[data-things-share] [data-things-share-row="${kimKey}"]`);
		await pick(`[data-things-party-role="${kimKey}"]`, "participant");
		await page!.user.keyboard("{Escape}");
		await reads(kimKey, "Participant");
		assert.equal(await why(kimKey), "Participant, set here by Anna");
		assert.equal(
			await why(shareRow(ozzy, "Ozzy", "admin", PI).partyKey),
			"Admin, set at Global by the system, as an owner",
		);
		assert.equal(
			await why(shareRow(ben, "Ben", "viewer", null).partyKey),
			"Viewer, set here through an invite link from Anna",
		);
		await page!.close(context);
		page = undefined;
		await opened("share", { w: lab }, { tree: labbed });
		assert.equal(await why(kimKey), "Admin, set here by the system, as its maker");
	});

	it("adds a person, a group and a session's agents with the rung picked; a role on one thing", async () => {
		/** Team's people and Board's, as the things layer lists them after each write. */
		let teamPeople: StandInShareRow[] = [ANNAS];
		let boardPeople: StandInShareRow[] = [];
		const named: Readonly<Record<string, string>> = { kim: "Kim", crew: "Crew", leo: "Leo" };
		const answers: StandInAnswers = ({ method, args }) => {
			if (method !== "setRole") return undefined;
			const { party, role, thing } = args as {
				readonly party: Party;
				readonly role: ShareRow["role"];
				readonly thing?: string;
			};
			const name = party.kind === "agent" ? "Chat" : named[party.kind === "person" ? party.person : party.group]!;
			const row = shareRow(party, name, role, null);
			if (thing === undefined) {
				teamPeople = [...teamPeople, row];
				page!.behavior.setPeople(TEAM, teamPeople);
			} else {
				boardPeople = [...boardPeople, row];
				page!.behavior.setPeople(board, boardPeople);
			}
			return null;
		};
		const options = {
			tree: tree(teamPeople, {
				things: [
					{
						thing: board,
						kind: DocumentKind.name,
						name: "Board",
						ticks: ["read"],
						shares: true,
						people: boardPeople,
					},
				],
				children: [{ workspace: chat, kind: SessionWorkspace.name, name: "Chat" }],
			}),
			kinds: [DocumentKind],
			builtIns: ["markdown-documents", "mentions", "transcript", "preferences"],
			workspaceKinds: [SessionWorkspace],
			people: [piPerson(anna, "Anna"), piPerson(kim, "Kim"), piPerson(leo, "Leo")],
			groups: [{ info: { group: crew.group, name: "Crew", managedBy: { kind: "people" } }, members: [] }],
			agents: [{ session: agents.session, name: "Chat", touchedAt: 1 }],
			answers,
		} satisfies Omit<PageStandInsOptions, "address" | "facets" | "viewport">;
		await opened("share", {}, options);
		const add = async (key: string, rung: string) => {
			await press("[data-things-share-actions] [data-things-add-people]");
			if (key === partyKey(crew)) await press('[data-things-recipient-tab="groups"]');
			if (key === partyKey(agents)) {
				await press('[data-things-recipient-tab="agents"]');
				await press(`[data-things-picker-place="${TEAM}"]`);
			}
			const choice = await present(`[data-things-pick="${key}"]`);
			assert.equal(choice.getAttribute("aria-current"), null);
			if (key === partyKey(crew)) assert.ok(choice.textContent?.includes("0 members"));
			if (key === partyKey(kim)) assert.ok(choice.textContent?.endsWith("Kim"));
			await page!.user.click(choice);
			assert.ok((await present("[data-things-add-recipient]")).textContent);
			assert.ok(document.querySelector("[data-things-picker-query]") === null, "selection closes the picker");
			await present("[data-things-add-go]:not([disabled])");
			await pick("[data-things-add-role]", rung);
			await present(`[data-things-add-role="${rung}"]`);
			assert.equal((await present("[data-things-add-go]")).textContent, "Grant access");
			await press("[data-things-add-go]");
			await waitFor(() => assert.ok(document.querySelector("[data-things-add-people-sheet]") === null, "added"));
		};
		const key = (party: Party) => shareRow(party, "", "viewer", null).partyKey;
		await add(key(kim), "viewer");
		await reads(key(kim), "Viewer");
		await add(key(crew), "admin");
		await reads(key(crew), "Admin");
		await add(key(agents), "participant");
		await reads(key(agents), "Participant");
		await page!.close(context);
		page = undefined;
		// One thing: Leo made an Admin of the board alone.
		await opened("share-thing", { t: board }, options);
		await add(key(leo), "admin");
		await reads(key(leo), "Admin");
		assert.deepEqual(
			writes().filter(({ method }) => method !== "search"),
			[
				{
					method: "setRole",
					params: { workspace: TEAM },
					args: { party: leo, role: "admin", thing: board },
				},
			],
			"Leo's row on the board alone",
		);
	});

	it("shows who stops coming in before going Private, then writes it", async () => {
		const leoRow = { ...shareRow(leo, "Leo", "editor", PI), whenPrivate: "none" } as const;
		const people = [ANNAS, leoRow, { ...shareRow(max, "Max", "admin", PI), whenPrivate: "admin" } as const];
		await opened(
			"share",
			{},
			{
				tree: tree(people),
				answers: ({ method }) => {
					if (method !== "setPrivate") return undefined;
					page!.behavior.setPeople(
						TEAM,
						people.filter((row) => row !== leoRow),
					);
					return null;
				},
			},
		);
		await press("[data-things-private]");
		await present("[data-things-private-confirm] [data-things-private-leaving]");
		const leaving = [...document.querySelectorAll<HTMLElement>("[data-things-private-leaving]")].map(
			(row) => row.dataset.thingsPrivateLeaving,
		);
		// Leo's row is from above and not Admin; Max's passes (Admin), Anna's is here.
		assert.deepEqual(leaving, [leoRow.partyKey]);
		await press("[data-things-private-confirm] [data-things-confirm-go]");
		await waitFor(() => assert.ok(document.querySelector("[data-things-private-confirm]") === null, "confirmed"));
		await waitFor(() => assert.ok(document.querySelector(`[data-things-share-row="${leoRow.partyKey}"]`) === null));
		assert.deepEqual(writes(), [{ method: "setPrivate", params: { workspace: TEAM }, args: { private: true } }]);
	});

	it("words a refusal: a party picked while offered, no longer offered when added", async () => {
		await opened(
			"share",
			{},
			{
				tree: tree([ANNAS]),
				people: [piPerson(anna, "Anna"), piPerson(kim, "Kim")],
				answers: ({ method }) =>
					method === "setRole" ? Promise.reject(invalid("args", "test: Kim is gone")) : undefined,
			},
		);
		const kimKey = shareRow(kim, "Kim", "viewer", null).partyKey;
		// Kim picked while offered, then no longer anywhere the picker reads.
		await press("[data-things-share-actions] [data-things-add-people]");
		await press(`[data-things-pick="${kimKey}"]`);
		page!.behavior.setPiPeople([piPerson(anna, "Anna")]);
		await waitFor(() => assert.ok(document.querySelector(`[data-things-pick="${kimKey}"]`) === null, "dropped"));
		await press("[data-things-add-go]");
		await present("[data-things-add-people-sheet] [data-error-line]");
		assert.equal(page!.log.calls.filter(({ method }) => method === "setRole").length, 1, "one add, refused");
	});
});
