// A party's sheet in Share (`share-rows.tsx`'s `PartySheet`; target §18, §20) on page stand-ins
// (`things-stand-ins.tsx`: the things probe's `share`), at both widths: the owner's row locked (Owner, no Role pick, no
// removal, no owner's act for an Admin who is no owner) and Use inherited offered only with a row here; at the
// desktop's width, the Role's writes, each answered as the things layer lists its rows after it: a rung here, a row
// from above written here, Use inherited, Remove from here; an elevated party's row ("Admin · elevated", by whom and
// until when in its sheet, Take back). In a browser (`share-menu.test.ts`): the phone's run of the writes, stored on
// the real store, and an owner's Make owner (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, NO_TIME } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns, StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { sheetOf } from "./share-page.ts";
import { shareRow } from "./share-stand-ins.ts";
import { ANNA, PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const ozzy = { kind: "person", person: ids.person("ozzy") } as const;
const leo = { kind: "person", person: ids.person("leo") } as const;
const OWNER = shareRow(ozzy, "Ozzy", "admin", PI, { owner: true });
// What `PartyInherited` answers for him too: his rung from Pi (the page holds it only over a row of his own here).
const LEO = { ...shareRow(leo, "Leo", "editor", PI), inherited: { role: "editor", from: PI } } as const;
const kim = { kind: "person", person: ids.person("kim") } as const;

/** Pi > Team, where Anna (an Admin, no owner) holds Share; its people: Anna, the owner and Leo from Pi. */
const TREE: StandInPlace = {
	workspace: PI,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	children: [
		{
			workspace: TEAM,
			kind: PLACE,
			name: "Team",
			ticks: ["move", "rename", "hide", "share"],
			people: [shareRow({ kind: "person", person: ANNA }, "Anna", "admin", null), OWNER, LEO],
		},
	],
};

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

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** The words of party `key`'s row's end (its rung and where it comes from). */
const reads = (key: string) =>
	document.querySelector(`[data-things-share-row="${key}"]`)?.lastElementChild?.textContent;

for (const viewport of [DESKTOP, PHONE])
	describe(`a party's sheet in Share on stand-ins (${viewport.phone ? "phone" : "desktop"})`, () => {
		it("locks the owner's row (Owner, no Role pick or removal) and offers no Use inherited without a row here", async () => {
			page = await thingsProbe("share", {}, { tree: TREE, viewport, answers: () => null });
			const owner = OWNER.partyKey;
			await waitFor(() => assert.equal(reads(owner), "Owner · from Global"));
			await page.user.click(await present(`[data-things-share] [data-things-share-row="${owner}"]`));
			await present(sheetOf(owner));
			for (const absent of [
				`[data-things-party-role="${owner}"]`,
				`[data-things-party-remove="${owner}"]`,
				"[data-things-person-owner]",
			])
				assert.ok(document.querySelector(absent) === null, `no ${absent}`);
			await page.user.keyboard("{Escape}");
			await waitFor(() => assert.ok(document.querySelector(sheetOf(owner)) === null, "closed"));
			// Leo's row comes from Pi: Not here, but no Use inherited.
			const key = LEO.partyKey;
			await page.user.click(await present(`[data-things-share] [data-things-share-row="${key}"]`));
			await present(`[data-things-party-remove="${key}"]`);
			await page.user.click(await present(`[data-things-party-role="${key}"] [role="combobox"]`));
			await present('[data-open] [data-pick-option="current"][aria-selected="true"]');
			assert.ok(document.querySelector("[data-pick-sheet]") === null);
			assert.ok(document.querySelector('[data-pick-option="inherit"]') === null, "Use inherited needs a row here");
			// Explicitly grant the same rung here, independent of the source.
			await page.user.click(await present('[data-open] [data-pick-option="editor"]'));
			await waitFor(() =>
				assert.deepEqual(
					page!.log.calls.map(({ method, args }) => ({ method, args })),
					[{ method: "setRole", args: { party: leo, role: "editor" } }],
				),
			);
		});
	});

/** Picks `option` from party `key`'s Role in its sheet, then closes the sheet. */
async function choose(key: string, option: string): Promise<void> {
	await page!.user.click(await present(`[data-things-share] [data-things-share-row="${key}"]`));
	await page!.user.click(await present(`[data-things-party-role="${key}"] [role="combobox"]`));
	await page!.user.click(await present(`[data-open] [data-pick-option="${option}"]`));
	await waitFor(() => assert.ok(document.querySelector('[role="combobox"][aria-expanded="true"]') === null, "picked"));
	await page!.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(document.querySelector(sheetOf(key)) === null, "closed"));
}

describe("a party's Role in Share on stand-ins (desktop)", () => {
	it("lets a person receive an explicit Admin grant even when a group grants Admin here", async () => {
		const kimRow = {
			...shareRow(kim, "Kim", "admin", null),
			inherited: { role: "admin", from: TEAM },
		} as const;
		const team = TREE.children![0]!;
		page = await thingsProbe(
			"share",
			{},
			{
				tree: { ...TREE, children: [{ ...team, people: [...team.people!, kimRow] }] },
				answers: () => null,
			},
		);
		const key = kimRow.partyKey;
		await page.user.click(await present(`[data-things-share] [data-things-share-row="${key}"]`));
		const trigger = `[data-things-party-role="${key}"] [role="combobox"]`;
		await waitFor(() => assert.equal(document.querySelector(trigger)?.textContent, "Admin in Team"));
		await page.user.click(await present(trigger));
		await present('[data-open] [data-pick-option="current"][aria-selected="true"]');
		await present('[data-open] [data-pick-option="inherit"]');
		await page.user.click(await present('[data-open] [data-pick-option="admin"]'));
		await waitFor(() =>
			assert.deepEqual(
				page!.log.calls.map(({ method, args }) => ({ method, args })),
				[{ method: "setRole", args: { party: kim, role: "admin" } }],
			),
		);
	});

	it("changes a rung here, changes a row from above by writing one here, uses the inherited one again, removes from here", async () => {
		const anna = shareRow({ kind: "person", person: ANNA }, "Anna", "admin", null);
		const kimHere = (role: "editor" | "viewer") => shareRow(kim, "Kim", role, null);
		const leoHere = {
			...shareRow(leo, "Leo", "participant", null),
			inherited: { role: "editor", from: PI },
		} as const;
		/** Team's people as the things layer lists them after each write. */
		let people = [anna, kimHere("editor"), LEO];
		const listed = (next: typeof people) => {
			people = next;
			page!.behavior.setPeople(TEAM, people);
		};
		page = await thingsProbe(
			"share",
			{},
			{
				tree: { ...TREE, children: [{ ...TREE.children![0]!, people }] },
				answers: ({ method, args }) => {
					const { party, role } = args as { readonly party: { readonly person: string }; readonly role?: string };
					const others = people.filter((row) => row.party.kind !== "person" || row.party.person !== party.person);
					if (method === "setRole" && party.person === kim.person)
						listed(role === "none" ? others : [...others, kimHere(role as "viewer")]);
					else if (method === "setRole") listed([...others, leoHere]);
					else if (method === "unsetRole") listed([...others, LEO]);
					else return undefined;
					return null;
				},
			},
		);
		const kimKey = shareRow(kim, "Kim", "editor", null).partyKey;
		await waitFor(() => assert.equal(reads(LEO.partyKey), "Editor · from Global"));
		// A rung here.
		await choose(kimKey, "viewer");
		await waitFor(() => assert.equal(reads(kimKey), "Viewer"));
		// A row from above: Participant written here; the row is Team's own now.
		await choose(LEO.partyKey, "participant");
		await waitFor(() => assert.equal(reads(LEO.partyKey), "Participant"));
		// Use inherited: the row here goes, Editor from Pi again.
		await choose(LEO.partyKey, "inherit");
		await waitFor(() => assert.equal(reads(LEO.partyKey), "Editor · from Global"));
		// Remove from here: a None row; Kim leaves the list.
		await page.user.click(await present(`[data-things-share] [data-things-share-row="${kimKey}"]`));
		await page.user.click(await present(`[data-things-party-remove="${kimKey}"]`));
		await waitFor(() =>
			assert.ok(document.querySelector(`[data-things-share-row="${kimKey}"]`) === null, "Kim gone"),
		);
		assert.deepEqual(
			page.log.calls.map(({ method, params, args }) => ({ method, params, args })),
			[
				{ method: "setRole", params: { workspace: TEAM }, args: { party: kim, role: "viewer" } },
				{ method: "setRole", params: { workspace: TEAM }, args: { party: leo, role: "participant" } },
				{ method: "unsetRole", params: { workspace: TEAM }, args: { party: leo } },
				{ method: "setRole", params: { workspace: TEAM }, args: { party: kim, role: "none" } },
			],
			"each write, at Team",
		);
	});
});

describe("an elevated party's row in Share on stand-ins (desktop)", () => {
	it("reads Admin · elevated, its sheet says by whom and until when, and Take back takes it back", async () => {
		const agents = { kind: "agent", session: ids.session("deploy") } as const;
		const elevated = {
			...shareRow(agents, "Deploy", "admin", null),
			rowHere: false,
			by: { kind: "person", person: ANNA, name: "Anna" },
			elevation: {
				from: null,
				by: { kind: "person", person: ANNA, name: "Anna" },
				until: NO_TIME,
				decides: true,
				under: "none",
			},
		} as const;
		const anna = shareRow({ kind: "person", person: ANNA }, "Anna", "admin", null);
		page = await thingsProbe(
			"share",
			{},
			{
				tree: { ...TREE, children: [{ ...TREE.children![0]!, people: [anna, elevated] }] },
				answers: ({ method }) => {
					if (method !== "takeBack") return undefined;
					page!.behavior.setPeople(TEAM, [anna]);
					return null;
				},
			},
		);
		const key = elevated.partyKey;
		await waitFor(() => assert.equal(reads(key), "Admin · elevated"));
		await page.user.click(await present(`[data-things-share] [data-things-share-row="${key}"]`));
		await present(sheetOf(key));
		assert.equal(
			document.querySelector(`[data-things-why-line="${key}"]`)?.textContent,
			"Admin, elevated here by Anna until taken back",
			"by whom and until when",
		);
		// Astra, ERNDL-1551 step 4: a removal offered under a deciding elevation changed nothing.
		assert.ok(document.querySelector(`[data-things-party-remove="${key}"]`) === null, "no removal while it decides");
		await page.user.click(await present(`[data-things-party-take-back="${key}"]`));
		await waitFor(() =>
			assert.deepEqual(
				page!.log.calls.filter(({ method }) => method === "takeBack").map(({ args }) => args),
				[{ party: agents }],
				"taken back",
			),
		);
	});
});

// Astra, ERNDL-1551 step 4: the elevation's line dropped the cap of a thing from above.
describe("an elevated party's Why where a cap limits it, on stand-ins (desktop)", () => {
	it("says the elevation's Admin, limited to the rung it gives here", async () => {
		const agents = { kind: "agent", session: ids.session("deploy") } as const;
		const anna = { kind: "person", person: ANNA, name: "Anna" } as const;
		const capped = {
			...shareRow(agents, "Deploy", "participant", null),
			set: "admin",
			rowHere: false,
			by: anna,
			elevation: { from: null, by: anna, until: NO_TIME, decides: true, under: "none" },
		} as const;
		const people = [shareRow({ kind: "person", person: ANNA }, "Anna", "admin", null), capped];
		page = await thingsProbe("share", {}, { tree: { ...TREE, children: [{ ...TREE.children![0]!, people }] } });
		const key = capped.partyKey;
		await page.user.click(await present(`[data-things-share] [data-things-share-row="${key}"]`));
		await present(sheetOf(key));
		assert.equal(
			document.querySelector(`[data-things-why-line="${key}"]`)?.textContent,
			"Admin, elevated here by Anna until taken back, limited to Participant here",
			"limited to the cap",
		);
	});
});
