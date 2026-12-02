// Who is here (`who-is-here.tsx`) and the invite dialog (`invite-dialog.tsx`) in a browser, on the real store with the
// people list from the things fixtures: a Manage people holder gets the rows' switches (from above), Take out (put in
// here; never a session's own agent there), the default "Show people from above", Make group (made through the real
// store), Add (the picker; a put-in the store refuses shows its message), Invite (the link answered); a reader without
// Manage people gets the rows only, an agent they may not name as "an agent". Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE } from "@earendil-works/p4/v1/testing";
import { onEveryPage, type PageWorld, pageWorld } from "./page-world.ts";

/** Team's people: Anna put in here, Leo from above (hidden), Kids a group from above, an agent not named. */
const people = (w: PageWorld) =>
	w.list("things.people-list", { workspace: w.team }, [
		{
			party: { kind: "agent", session: w.team },
			key: `agent/${w.team}`,
			label: "Team's agent",
			sort: "team's agent",
			from: { kind: "here" },
			hidden: false,
		},
		{
			party: w.party,
			key: `person/${w.page.as.id}`,
			label: "Anna",
			sort: "anna",
			from: { kind: "here" },
			hidden: false,
		},
		{
			party: { kind: "group", group: "kids" },
			key: "group/kids",
			label: "Kids",
			sort: "kids",
			from: { kind: "aboveUnnamed" },
			hidden: false,
		},
		{
			party: { kind: "person", person: "leo" },
			key: "person/leo",
			label: "Leo",
			sort: "leo",
			from: { kind: "aboveUnnamed" },
			hidden: true,
		},
		// An agent the reader may not name: the server sends no label (the hidden-names rule).
		{
			party: { kind: "agent", session: "elsewhere" },
			key: "agent/elsewhere",
			label: "",
			sort: "",
			from: { kind: "aboveUnnamed" },
			hidden: false,
		},
	]);

describe("Who is here", { skip: BROWSER_SKIP }, () => {
	it("a Manage people holder's switches, Take out, default, Make group, Add and Invite", async () => {
		const w = await pageWorld({ ticks: ["managePeople"] });
		try {
			await people(w);
			await w.probe("who");
			await w.shows(`[data-things-party="group/kids"] [data-things-hide-party="group/kids"]`);
			await w.shows(`[data-things-party="person/${w.page.as.id}"] [data-things-take-out]`);
			assert.ok(await w.gone(`[data-things-party="agent/${w.team}"] [data-things-take-out]`), "its own agent stays");
			assert.ok(await w.gone(`[data-things-party="person/leo"]`), "hidden: folded");
			await w.page.browser.click(`[data-things-hidden-fold="people"]`);
			await w.shows(`[data-things-party="person/leo"]`);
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
			// Add: the picker's party; the store refuses one it doesn't offer, and the sheet says why.
			await w.list("things.picker-list", { workspace: w.team, query: "", purpose: "party" }, [
				{ party: { kind: "person", person: "nobody" }, key: "person/nobody", label: "Nobody", sort: "nobody" },
			]);
			await w.page.browser.click("[data-things-add-person]");
			await w.page.browser.click(`[data-things-pick="person/nobody"]`);
			await w.shows("[data-things-add-person-sheet] [data-things-error]");
			await w.page.browser.back();
			// Invite: the link answered.
			await w.list("things.picker-list", { workspace: w.team, query: "", purpose: "inviteGroup" }, []);
			await w.page.browser.click("[data-things-invite-open]");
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
			await people(w);
			await w.probe("who");
			await w.shows(`[data-things-who-is-here][data-things-held] [data-things-party="group/kids"][data-narrow]`);
			await w.page.browser.wait(
				`document.querySelector('[data-things-party="agent/elsewhere"]')?.textContent.includes("an agent")`,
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
		const me = {
			party: w.party,
			key: `person/${w.page.as.id}`,
			label: "Me",
			sort: "me",
			from: { kind: "here" },
			hidden: false,
		} as const;
		const leo = {
			party: { kind: "person", person: "leo" },
			key: "person/leo",
			label: "Leo",
			sort: "leo",
			from: { kind: "here" },
			hidden: false,
		} as const;
		// As the World answers: a guest sees no other members, only their own row.
		await w.list("things.people-list", { workspace: w.team }, role === "guest" ? [me] : [me, leo]);
		await w.probe("who");
		// Absence is read only once the workspace's reference is in (the controls come from it); the rows are one list's.
		await w.shows(`[data-things-who-is-here][data-things-held] [data-things-party="${me.key}"]`);
		assert.equal(await w.gone(`[data-things-party="person/leo"]`), role === "guest");
		if (role !== "owner") {
			assert.ok(await w.gone("[data-things-invite-open]"));
			return;
		}
		await w.shows("[data-things-invite-open]");
		await w.list("things.picker-list", { workspace: w.team, query: "", purpose: "inviteGroup" }, []);
		await w.page.browser.click("[data-things-invite-open]");
		await w.page.browser.type("[data-things-invite-name]", "Kim");
		await w.page.browser.click("[data-things-invite-go]");
		await w.page.browser.wait(
			`document.querySelector("[data-things-invite-url]")?.value.includes("/_p4/sign-in/invite/#")`,
		);
	});
});
