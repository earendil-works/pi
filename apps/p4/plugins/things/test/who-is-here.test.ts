// Who is here (`who-is-here.tsx`) and the invite dialog (`invite-dialog.tsx`) in a browser, on the real store with the
// people list the World serves: a Manage people holder gets the rows' switches (from above), Take out (put in here;
// never a session's own agent there), the default "Show people from above", Make group (made through the real store),
// Add (the picker; a put-in the store refuses at its turn shows its message), Invite (the link answered); a reader
// without Manage people gets the rows only, an agent they may not name as "an agent"; a guest sees only their own row.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE } from "@earendil-works/p4/v1/testing";
import { BY } from "./hooks-world.ts";
import { gatedFrames, gateFrames, onEveryPage, type PageWorld, pageWorld, releaseFrames } from "./page-world.ts";

/**
 * Team's people, put in through the store: Team's own agent and Anna here; from Pi the group Kids, Leo (hidden in
 * Team) and the agent of Elsewhere, a session Anna isn't in (no name for her: "an agent"). Answers their keys.
 */
async function people(w: PageWorld): Promise<{ kids: string; leo: string; elsewhere: string }> {
	const team = { kind: "agent", session: w.team } as const;
	await w.putIn(team, w.team);
	const kids = await w.group("Kids", w.pi);
	const leo = await w.person("Leo", w.pi);
	await w.hide({ kind: "party", party: { kind: "person", person: leo } });
	const elsewhere = await w.store((store, ctx) =>
		store.makeWorkspace({ kind: "things.plain", workspace: w.pi, name: "Elsewhere", input: {}, by: BY }, ctx),
	);
	await w.putIn({ kind: "agent", session: elsewhere }, w.pi);
	return { kids: `group/${kids}`, leo: `person/${leo}`, elsewhere: `agent/${elsewhere}` };
}

describe("Who is here", { skip: BROWSER_SKIP }, () => {
	it("a Manage people holder's switches, Take out, default, Make group, Add and Invite", async () => {
		const w = await pageWorld({ ticks: ["managePeople"] });
		try {
			const { kids, leo } = await people(w);
			await w.recordFrames();
			await w.probe("who");
			await w.shows(`[data-things-party="${kids}"] [data-things-hide-party="${kids}"]`);
			await w.shows(`[data-things-party="person/${w.page.as.id}"] [data-things-take-out]`);
			assert.ok(await w.gone(`[data-things-party="agent/${w.team}"] [data-things-take-out]`), "its own agent stays");
			assert.ok(await w.gone(`[data-things-party="${leo}"]`), "hidden: folded");
			await w.page.browser.click(`[data-things-hidden-fold="people"]`);
			await w.shows(`[data-things-party="${leo}"]`);
			await w.shows("[data-things-shows-people]");
			// Make group: through the real store, then the sheet closes.
			await w.page.browser.click("[data-things-make-group]");
			await w.page.browser.type("[data-things-group-name]", "Kids club");
			await w.page.browser.click("[data-things-make-group-save]");
			await w.page.browser.wait(`document.querySelector("[data-things-make-group-sheet]") === null`);
			const groups = await w.store(async (store, ctx) =>
				(await store.groups.all.page({}, 100, ctx)).items.map((row) => row.name),
			);
			assert.ok(groups.includes("Kids club"));
			// Add: the picker's party (Nobody, in Team's child Sub); taken out of Sub while the put-in is on its way, it
			// is no longer offered: the store refuses the put-in at its turn, and the sheet says why.
			const sub = await w.store((store, ctx) =>
				store.makeWorkspace({ kind: "things.plain", workspace: w.team, name: "Sub", input: {}, by: BY }, ctx),
			);
			const nobody = await w.person("Nobody", sub);
			await w.page.browser.click("[data-things-add-person]");
			await w.shows(`[data-things-pick="person/${nobody}"]`);
			// The put-in call is the first frame naming Nobody (calls name their method by number).
			await gateFrames(w.page, nobody);
			await w.page.browser.click(`[data-things-pick="person/${nobody}"]`);
			await gatedFrames(w.page);
			await w.store((store, ctx) =>
				store.removeParty({ workspace: sub, party: { kind: "person", person: nobody } }, ctx),
			);
			await releaseFrames(w.page);
			await w.shows("[data-things-add-person-sheet] [data-things-error]");
			await w.page.browser.back();
			// The sheet's entry gone before the next opens (an open asked during the traversal back is made after it).
			await w.page.browser.wait(
				`document.querySelector("[data-sheet-frame]") === null && history.state?.p4sheet === undefined`,
			);
			// Invite: the link answered.
			await w.page.browser.click("[data-things-invite-open]");
			// Typed into once its sheet is settled (a field typed into while the sheet mounts loses its text).
			await w.page.browser.settled("[data-sheet-frame]");
			await w.page.browser.type("[data-things-invite-name]", "Kim");
			await w.page.browser.click(`[data-things-invite-role="guest"]`);
			await w.page.browser.click("[data-things-invite-go]");
			await w.page.browser.wait(
				`document.querySelector("[data-things-invite-url]")?.value.includes("/_p4/sign-in/invite/#")`,
			);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a reader without Manage people: the rows only (on a phone)", async () => {
		const w = await pageWorld({ viewport: PHONE });
		try {
			const { kids, elsewhere } = await people(w);
			await w.probe("who");
			await w.shows(`[data-things-who-is-here][data-things-held] [data-things-party="${kids}"][data-narrow]`);
			await w.page.browser.wait(
				`document.querySelector('[data-things-party="${elsewhere}"]')?.textContent.includes("an agent")`,
			);
			for (const control of [
				"[data-things-hide-party]",
				"[data-things-take-out]",
				"[data-things-shows-people]",
				"[data-things-invite-open]",
				"[data-things-make-group]",
				"[data-things-add-person]",
			])
				assert.ok(await w.gone(control), control);
		} finally {
			await w.close();
		}
	});
});

describe("Who is here on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("who-is-here", async (w, role) => {
		const me = `person/${w.page.as.id}`;
		const leo = `person/${await w.person("Leo")}`;
		await w.probe("who");
		// Absence is read only once the workspace's reference is in (the controls come from it); the rows are one list's.
		// The owner isn't put into Team: the member's own row, and a guest's (no one else's: they see no other members).
		await w.shows(`[data-things-who-is-here][data-things-held] [data-things-party="${role === "owner" ? leo : me}"]`);
		assert.equal(await w.gone(`[data-things-party="${leo}"]`), role === "guest");
		if (role !== "owner") {
			assert.ok(await w.gone("[data-things-invite-open]"));
			return;
		}
		await w.shows("[data-things-invite-open]");
		await w.page.browser.click("[data-things-invite-open]");
		await w.page.browser.type("[data-things-invite-name]", "Kim");
		await w.page.browser.click("[data-things-invite-go]");
		await w.page.browser.wait(
			`document.querySelector("[data-things-invite-url]")?.value.includes("/_p4/sign-in/invite/#")`,
		);
	});
});
