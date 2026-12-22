// A group's home in a browser, on the test app (`test-app-page.ts`): a group with no role anywhere opens at its home
// by its address (`/w/<pi>/<A>/g/<group>`, A managing it) for its manager, at a phone's width and a desktop's: Used in
// reads "No role" (a normal state), a role picked there turns it into A's people row and taken away leaves the page
// as it was; a member's Open their page shows only while `Locate` places them from A; a member present nowhere opens it
// too, A an inert crumb, with no Used in, a co-member's sheet saying where their page opens, the manager named from
// the home's path; a member's own Groups row opens it at its home (Pi for a group no workspace manages); anyone else
// reads "Not available". Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { GroupId, PersonId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, pageWorld, type StoreWrites } from "@earendil-works/pi-roam/v1/testing";
import { at, pathTo, press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { paging, personOf } from "../../../test/test-app-page.ts";

/** Kids, managed by `workspace` with no role anywhere, Leo in it by hand and put in nowhere himself. */
async function roleless(
	writes: StoreWrites,
	workspace: WorkspaceId,
): Promise<{ readonly kids: GroupId; readonly leo: PersonId }> {
	return writes.store(async (store, ctx) => {
		const kids = await store.makeWorkspaceGroup({ workspace, name: "Kids" }, ctx);
		const leo = await store.createPerson({ name: "Leo", madeBy: { kind: "manual" } }, ctx);
		await store.addToGroup({ group: kids, person: leo, source: { kind: "manual" } }, ctx);
		return { kids, leo };
	});
}

const ROLE = "[data-things-group-role]";

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";
	describe(`a group with no role, ${form}`, { skip: BROWSER_SKIP }, () => {
		it("opens at its home for its manager: No role there, a role picked and taken away in place", async () => {
			await paging(
				"anna",
				async (page, tree, writes) => {
					const { pi, A } = tree;
					await writes.role(personOf(tree, "anna"), "admin");
					const { kids, leo } = await roleless(writes, A);
					const address = pathTo([pi, A], `/g/${kids}?view=pi.things.group`);
					await page.open(address);
					await page.browser.wait(
						`document.querySelector("[data-things-group] [data-things-name]")?.textContent === "Kids"`,
					);
					await page.browser.wait(
						`document.querySelector(${JSON.stringify(ROLE)})?.dataset.thingsGroupRole === "none"`,
					);
					assert.equal(await page.browser.evaluate(`document.querySelector("[data-things-not-available]")`), null);
					// A role there: it reads as A's people row; taken away, "No role" again, the page staying.
					await press({ page }, ROLE);
					await press({ page }, `[data-pick-option="participant"]`);
					await page.browser.wait(
						`document.querySelector(${JSON.stringify(ROLE)})?.dataset.thingsGroupRole === "participant"`,
					);
					await press({ page }, ROLE);
					await press({ page }, `[data-pick-option="none"]`);
					await page.browser.wait(
						`document.querySelector(${JSON.stringify(ROLE)})?.dataset.thingsGroupRole === "none"`,
					);
					await at(page, address);
					// Leo's page opens from A only while he is placed there: a role of his own there, then none.
					await writes.role({ kind: "person", person: leo }, "viewer");
					await press({ page }, `[data-things-member="${leo}"]`);
					await page.browser.wait(`document.querySelector('[data-things-member-open="${leo}"]') !== null`);
					await writes.role({ kind: "person", person: leo }, undefined);
					await page.browser.wait(`document.querySelector('[data-things-member-open="${leo}"]') === null`);
					await page.browser.wait(`document.querySelector('[data-things-member-sheet="${leo}"]') !== null`);
				},
				{ viewport },
			);
		});
	});
}

describe("a group with no role, for others", { skip: BROWSER_SKIP }, () => {
	// Astra, ERNDL-1723 round 1 (must 3): a member's own Groups list is often the only one showing their group.
	it("opens from its member's own Groups row, at its home: the managing workspace, else Pi", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			const me = w.party.person;
			const [crew, club] = await w.store(async (store, ctx) => {
				const crew = await store.makeWorkspaceGroup({ workspace: w.team, name: "Crew" }, ctx);
				const club = await store.makeGroup({ name: "Club", managedBy: { kind: "people" } }, ctx);
				for (const group of [crew, club])
					await store.addToGroup({ group, person: me, source: { kind: "manual" } }, ctx);
				return [crew, club];
			});
			for (const group of [crew, club]) {
				await w.probe("person", { p: me });
				await press(w, `[data-things-person-group="${group}"]`);
				// The probe's tab takes the group in the person's stead: its page, there.
				await w.shows(`[data-tab="group"] [data-things-group="${group}"] [data-things-members]`);
			}
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("opens at its home for a member present nowhere there, A an inert crumb, with no Used in", async () => {
		await paging("kim", async (page, tree, writes) => {
			const { pi, A } = tree;
			const { kids, leo } = await roleless(writes, A);
			await writes.store((store, ctx) =>
				store.addToGroup({ group: kids, person: tree.person.kim, source: { kind: "manual" } }, ctx),
			);
			await page.open(pathTo([pi, A], `/g/${kids}?view=pi.things.group`));
			await page.browser.wait(`document.querySelector("[data-things-members] [data-things-member]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-things-group-used-in]")`), null);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-things-not-available]")`), null);
			// Leo, placed nowhere from A, and Kim no manager: his sheet offers nothing and says where his page opens.
			await press({ page }, `[data-things-member="${leo}"]`);
			const sheet = `document.querySelector('[data-things-member-sheet="${leo}"]')`;
			await page.browser.wait(
				`${sheet}?.textContent.includes("You can open their page from a place you both have access to.")`,
			);
			assert.equal(
				await page.browser.evaluate(
					`${sheet}.querySelector("[data-things-member-open], [data-things-member-remove]")`,
				),
				null,
				"a co-member's sheet at a roleless home offers nothing",
			);
		});
	});

	// Astra, ERNDL-1723 round 1 (should 4): its home's path names the managing workspace, held or not.
	it("names its managing workspace from its home's path for a member who can't hold that workspace", async () => {
		await paging("kim", async (page, { pi, secret, person }, writes) => {
			const group = await writes.store(async (store, ctx) => {
				const made = await store.makeWorkspaceGroup({ workspace: secret, name: "Crew" }, ctx);
				await store.addToGroup({ group: made, person: person.kim, source: { kind: "manual" } }, ctx);
				return made;
			});
			await page.open(pathTo([pi, secret], `/g/${group}?view=pi.things.group`));
			await page.browser.wait(
				`document.querySelector("[data-things-group-manager]")?.textContent === "Group · managed by Secret"`,
			);
		});
	});

	it("is Not available to a reader who is neither its manager, a member nor an owner, and away from its home", async () => {
		await paging("anna", async (page, tree, writes) => {
			const { pi, A, C } = tree;
			const { kids } = await roleless(writes, A);
			// Anna, present in A but not its Admin: not its manager.
			await page.open(pathTo([pi, A], `/g/${kids}?view=pi.things.group`));
			await page.browser.wait(`document.querySelector("[data-things-not-available]") !== null`);
			await writes.role(personOf(tree, "anna"), "admin");
			await page.open(pathTo([pi, A, C], `/g/${ids.group(kids)}?view=pi.things.group`));
			await page.browser.wait(`document.querySelector("[data-things-not-available]") !== null`);
		});
	});
});
