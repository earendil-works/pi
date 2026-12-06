// Who is here (`who-is-here.tsx`) and the invite dialog (`invite-dialog.tsx`) in a browser, on the real store with the
// people list the World serves: a Manage people holder gets the rows' switches (from above), Take out (put in here;
// never a session's own agent there), the default "Show people from above", Make group (made through the real store),
// Add (the picker; a put-in the store refuses at its turn shows its message), Invite (the link answered, labelled with
// the inviter's optional note, made without one too; a note typed at once after it opens kept, at both widths); the
// owner's row marked, from Pi, with no control; a reader without Manage people gets the rows only, an agent they may
// not name as "an agent"; a guest sees only their own row and the owners'; a person's or group's name opens their page
// through the view host (an owner's too), an agent's opens nothing; the workspace's own Guests row is marked and its
// Take out asks first, naming how many members go; a guest link refused while Guests is out turns the dialog's button
// into "Put Guests back and make the link", which does both. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { GroupId, PersonId, WorkspaceId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { partyKey, sessionOf } from "../contract.ts";
import { BY } from "./hooks-world.ts";
import { gatedFrames, gateFrames, onEveryPage, type PageWorld, pageWorld, releaseFrames } from "./page-world.ts";

/**
 * Team's people, put in through the store: Team's own agent and Anna here; from Pi the group Kids, Leo (hidden in
 * Team) and the agent of Elsewhere, a session Anna isn't in (no name for her: "an agent"). Answers their keys.
 */
async function people(w: PageWorld): Promise<{ kids: GroupId; leo: PersonId; elsewhere: WorkspaceId }> {
	const team = { kind: "agent", session: sessionOf(w.team) } as const;
	await w.putIn(team, w.team);
	const kids = await w.group("Kids", w.pi);
	const leo = await w.person("Leo", w.pi);
	await w.hide({ kind: "party", party: { kind: "person", person: ids.person(leo) } });
	const elsewhere = await w.store((store, ctx) =>
		store.makeWorkspace(
			{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: w.pi, name: "Elsewhere", input: {}, by: BY },
			ctx,
		),
	);
	await w.putIn({ kind: "agent", session: sessionOf(elsewhere) }, w.pi);
	return {
		kids: ids.group(`group/${kids}`),
		leo: ids.person(`person/${leo}`),
		elsewhere: ids.workspace(`agent/${elsewhere}`),
	};
}

describe("Who is here", { skip: BROWSER_SKIP }, () => {
	it("a Manage people holder's switches, Take out, default, Make group, Add and Invite", async () => {
		const w = await pageWorld({ ticks: ["managePeople"] });
		try {
			const { kids, leo } = await people(w);
			await w.recordFrames();
			await w.probe("who");
			await w.shows(`[data-things-party="${kids}"] [data-things-hide-party="${kids}"]`);
			await w.shows(`[data-things-party="person/${w.page.as.person}"] [data-things-take-out]`);
			assert.ok(await w.gone(`[data-things-party="agent/${w.team}"] [data-things-take-out]`), "its own agent stays");
			// The owner, from Pi and marked: nothing takes them out or hides them.
			const owner = `person/${(await w.store((store, ctx) => store.machineOwner({}, ctx))).person}`;
			await w.shows(`[data-things-party="${owner}"] [data-things-party-owner="${owner}"]`);
			await w.shows(`[data-things-party="${owner}"] [data-things-from]`);
			for (const control of ["[data-things-take-out]", "[data-things-hide-party]"])
				assert.ok(await w.gone(`[data-things-party="${owner}"] ${control}`), control);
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
				store.makeWorkspace(
					{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: w.team, name: "Sub", input: {}, by: BY },
					ctx,
				),
			);
			const nobody = await w.person("Nobody", sub);
			await w.page.browser.click("[data-things-add-person]");
			await w.shows(`[data-things-pick="person/${nobody}"]`);
			// The put-in call is the first frame naming Nobody (calls name their method by number).
			await gateFrames(w.page, nobody);
			await w.page.browser.click(`[data-things-pick="person/${nobody}"]`);
			await gatedFrames(w.page);
			await w.store((store, ctx) =>
				store.removeParty({ workspace: sub, party: { kind: "person", person: ids.person(nobody) } }, ctx),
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
			// Clicked once the sheet stopped moving in: the driver's click aims at where the field is when it reads it (a
			// focus taken while it opens is kept: the cases below).
			await w.page.browser.settled("[data-sheet-frame]");
			// The invite groups come whole as the sheet opens: typed once they are in (the sheet grows with them).
			await w.shows(`[data-things-picker="inviteGroup"] [data-things-pick]`);
			await w.page.browser.settled("[data-sheet-frame]");
			await w.page.browser.type("[data-things-invite-note]", "for Kim");
			await w.page.browser.click(`[data-things-invite-role="guest"]`);
			await w.page.browser.click("[data-things-invite-go]");
			await w.page.browser.wait(
				`document.querySelector("[data-things-invite-url]")?.value.includes("/_p4/sign-in/invite/#")`,
			);
			assert.equal(
				await w.page.browser.evaluate(`document.querySelector("[data-things-invite-for]").textContent`),
				"The invite link (for Kim)",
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

// A field focused the moment the Invite sheet appears keeps the focus and its keys as the sheet opens (a tap while it
// opens; the driver's click waits for it to stop moving, the case above).
describe("the Invite sheet as it opens", { skip: BROWSER_SKIP }, () => {
	for (const [form, viewport] of [
		["phone", PHONE],
		["desktop", DESKTOP],
	] as const) {
		it(`keeps a note typed at once after it opens (${form})`, async () => {
			const w = await pageWorld({ ticks: ["managePeople"], viewport });
			try {
				await w.probe("who");
				await w.shows("[data-things-invite-open]");
				// The field takes the focus the moment it appears, as a tap while the sheet opens does: before the
				// frame's own focus move, which must leave it there.
				await w.page.browser.evaluate(`void new MutationObserver((_, observer) => {
					const field = document.querySelector("[data-things-invite-note]");
					if (field === null) return;
					field.focus();
					observer.disconnect();
				}).observe(document.body, { childList: true, subtree: true })`);
				await w.page.browser.click("[data-things-invite-open]");
				await w.page.browser.settled("[data-sheet-frame]");
				await w.page.browser.call("Input.insertText", { text: "Kim" });
				await w.page.browser.wait(`document.querySelector("[data-things-invite-note]").value === "Kim"`);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

/** Team's Guests group (made as a first guest makes it), with Kim and Sam in it, put in or taken out of Team. */
async function guestsOfTeam(w: PageWorld, putIn: boolean): Promise<GroupId> {
	const group = await w.store((store, ctx) =>
		store.makeGroup({ name: "Guests", managedBy: { kind: "workspace", workspace: w.team }, outside: true }, ctx),
	);
	for (const name of ["Kim", "Sam"]) {
		const person = await w.person(name);
		await w.store((store, ctx) => store.addToGroup({ group, person, source: BY }, ctx));
	}
	if (putIn) await w.putIn({ kind: "group", group }, w.team);
	return group;
}

describe("the Guests group in Who is here (no Take out trap)", { skip: BROWSER_SKIP }, () => {
	for (const [form, viewport] of [
		["phone", PHONE],
		["desktop", DESKTOP],
	] as const) {
		it(`marks the Guests row and asks before Take out, naming how many members go (${form})`, async () => {
			const w = await pageWorld({ ticks: ["managePeople"], viewport });
			try {
				const group = await guestsOfTeam(w, true);
				// Pi's Guests group put in here too: another workspace's, whose links aren't Team's.
				const piGuests = await w.store((store, ctx) =>
					store.makeGroup(
						{ name: "Guests", managedBy: { kind: "workspace", workspace: w.pi }, outside: true },
						ctx,
					),
				);
				await w.putIn({ kind: "group", group: piGuests }, w.team);
				await w.recordFrames();
				await w.probe("who");
				await w.shows(`[data-things-party="group/${group}"] [data-things-guests-row]`);
				await w.shows(`[data-things-party="group/${piGuests}"]`);
				assert.ok(
					await w.gone(`[data-things-party="group/${piGuests}"] [data-things-guests-row]`),
					"only Team's own",
				);
				// The group's hold held back: the confirm waits for its count before Take out may run.
				await gateFrames(w.page, group);
				await w.page.browser.click(`[data-things-take-out="group/${group}"]`);
				await w.shows("[data-things-take-out-guests-go]");
				assert.equal(
					await w.page.browser.evaluate(`document.querySelector("[data-things-take-out-guests-go]").disabled`),
					true,
					"Take out waits for the count",
				);
				await releaseFrames(w.page);
				await w.page.browser.wait(
					`document.querySelector("[data-things-take-out-guests-count]")` +
						`?.getAttribute("data-things-take-out-guests-count") === "2"`,
				);
				assert.equal(
					await w.page.browser.evaluate(
						`document.querySelector("[data-things-take-out-guests-count]").textContent`,
					),
					"It has 2 members. " +
						"Anyone here only through it loses access, and guest links stop working until Guests is put back.",
					"the confirm names how many members go",
				);
				assert.ok(!(await w.gone(`[data-things-party="group/${group}"]`)), "nothing taken out before the confirm");
				await w.page.browser.click("[data-things-take-out-guests-go]");
				await w.page.browser.wait(
					`document.querySelector('[data-things-party="group/${group}"]') === null && ` +
						`document.querySelector("[data-sheet-frame]") === null`,
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`offers to put Guests back when a guest link can't work, then makes it (${form})`, async () => {
			const w = await pageWorld({ ticks: ["managePeople"], viewport });
			try {
				const group = await guestsOfTeam(w, false);
				await w.probe("who");
				await w.shows("[data-things-invite-open]");
				await w.page.browser.click("[data-things-invite-open]");
				await w.page.browser.settled("[data-sheet-frame]");
				await w.page.browser.click(`[data-things-invite-role="guest"]`);
				await w.page.browser.click("[data-things-invite-go]");
				await w.shows("[data-things-invite-guests-out]");
				assert.equal(
					await w.page.browser.evaluate(`document.querySelector("[data-things-invite-guests-out]").textContent`),
					"Guests were taken out of here, so a guest link can't work. " +
						"Putting Guests back restores access through the group for its current members.",
					"the card promises only the group's current members",
				);
				const button = `document.querySelector("[data-things-invite-go]").textContent`;
				assert.equal(
					await w.page.browser.evaluate(button),
					"Put Guests back and make the link",
					"the button offers to put Guests back",
				);
				// A member link needs no Guests: the offer goes with the guest role.
				await w.page.browser.click(`[data-things-invite-role="member"]`);
				await w.page.browser.wait(`document.querySelector("[data-things-invite-guests-out]") === null`);
				assert.equal(await w.page.browser.evaluate(button), "Make the link");
				await w.page.browser.click(`[data-things-invite-role="guest"]`);
				await w.page.browser.click("[data-things-invite-go]");
				await w.shows("[data-things-invite-guests-out]");
				// Guests put back, then the link refused for another reason (a note over 200): the failure shows, the card
				// goes.
				await w.page.browser.type("[data-things-invite-note]", "x".repeat(201));
				await w.page.browser.click("[data-things-invite-go]");
				await w.shows("[data-things-error]");
				assert.ok(await w.gone("[data-things-invite-guests-out]"), "Guests are back: no card");
				assert.equal(await w.page.browser.evaluate(button), "Make the link");
				await w.page.browser.evaluate(
					`(() => { const input = document.querySelector("[data-things-invite-note]"); input.select(); })()`,
				);
				await w.page.browser.call("Input.insertText", { text: "for Kim" });
				await w.page.browser.click("[data-things-invite-go]");
				await w.page.browser.wait(
					`document.querySelector("[data-things-invite-url]")?.value.includes("/_p4/sign-in/invite/#")`,
				);
				const members = await w.store(async (store, ctx) =>
					(await store.workspaceMembers.here.page({ workspace: w.team }, 100, ctx)).items.map((row) =>
						partyKey(row.party),
					),
				);
				assert.ok(members.includes(partyKey({ kind: "group", group })), "Guests put back");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

describe("Who is here's names", { skip: BROWSER_SKIP }, () => {
	it("open a person's or a group's page through the view host; an agent's name opens nothing", async () => {
		const w = await pageWorld();
		try {
			const { kids } = await people(w);
			await w.probe("who");
			await w.shows(`[data-things-party-open="${kids}"]`);
			assert.ok(await w.gone(`[data-things-party="agent/${w.team}"] [data-things-party-open]`));
			await w.page.browser.click(`[data-things-party-open="${kids}"]`);
			// The full path from Pi (the page's view host resolves it).
			await w.page.browser.wait(`location.pathname === "/w/${w.pi}/${w.team}/g/${kids.slice("group/".length)}"`);
			await w.page.browser.back();
			await w.shows(`[data-things-party-open="person/${w.page.as.person}"]`);
			await w.page.browser.click(`[data-things-party-open="person/${w.page.as.person}"]`);
			await w.page.browser.wait(`location.pathname === "/w/${w.pi}/${w.team}/p/${w.page.as.person}"`);
			// The owner's name opens their page too (what it shows a member: person-view.test.ts).
			await w.page.browser.back();
			const owner = (await w.store((store, ctx) => store.machineOwner({}, ctx))).person;
			await w.shows(`[data-things-party-open="person/${owner}"]`);
			await w.page.browser.click(`[data-things-party-open="person/${owner}"]`);
			await w.page.browser.wait(`location.pathname === "/w/${w.pi}/${w.team}/p/${owner}"`);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("Who is here on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("who-is-here", async (w, role) => {
		const me = `person/${w.page.as.person}`;
		const leo = `person/${await w.person("Leo")}`;
		await w.probe("who");
		// Absence is read only once the workspace's reference is in (the controls come from it); the rows are one list's.
		// The owner isn't put into Team: the member's own row, and a guest's (no other member's: guests see only the
		// owners besides themself).
		await w.shows(`[data-things-who-is-here][data-things-held] [data-things-party="${role === "owner" ? leo : me}"]`);
		assert.equal(await w.gone(`[data-things-party="${leo}"]`), role === "guest");
		// Every role sees the owners, marked, the guest included.
		const owner = `person/${(await w.store((store, ctx) => store.machineOwner({}, ctx))).person}`;
		await w.shows(`[data-things-party="${owner}"] [data-things-party-owner]`);
		if (role !== "owner") {
			assert.ok(await w.gone("[data-things-invite-open]"));
			return;
		}
		await w.shows("[data-things-invite-open]");
		await w.page.browser.click("[data-things-invite-open]");
		// No note: the newcomer names themself.
		await w.page.browser.click("[data-things-invite-go]");
		await w.page.browser.wait(
			`document.querySelector("[data-things-invite-url]")?.value.includes("/_p4/sign-in/invite/#")`,
		);
	});
});
