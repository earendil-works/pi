// This Pi's All people, All groups and All invite links (`pi-overviews.tsx`, `person-manage.tsx`, target §10, §20 "This Pi") in
// a page (`things-page.tsx`: the things probe's `settings` at Pi and `person`) at the desktop's width, for
// an owner: everyone with their roles and sign-ins; a person's sheet ending their sign-ins and removing them from the
// Pi, each through its question and its call, Back closing the stack of sheets; another owner's sheet without either, their
// roles words that remove nothing; a link's Revoke naming who leaves the Pi with it; a person's page with an owner's
// acts. The whole app's page (`pi-overviews.test.ts`): the phone's runs of these (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type InviteId,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { signedIn } from "../../../test/things/people.node.ts";
import type { Tree } from "../../../test/world-page.tsx";
import { absent, BY, gone, present, type Shown, thingsPage } from "./things-page.tsx";

const DAY = 24 * 60 * 60 * 1000;

/** Pi's Settings for its owner, over what `made` makes. */
const settings = <T extends object>(made: (at: Tree) => Promise<T>) =>
	thingsPage(
		{ as: "owner" },
		async (at): Promise<Shown & T> => ({ ...(await made(at)), probe: "settings", w: at.pi }),
	);

/** Workspace `workspace` as the page's owner has it, who holds Share there. */
async function shareOf(page: ComponentPage, workspace: WorkspaceId) {
	const held = withTicks(await page.host.get(Workspace, { workspace }, context), "share");
	assert.ok(held !== undefined, "Share there");
	return held;
}

/** The page's calls of `methods`, each its method and arguments. */
const called = (page: ComponentPage, ...methods: readonly string[]) =>
	page.calls.log.filter(({ method }) => methods.includes(method)).map(({ method, args }) => ({ method, args }));

describe("This Pi's people, groups and links (desktop)", () => {
	it("shows each group's manager and member count and links to its home", async () => {
		const { page, family, kids, crew } = await settings(async ({ pi, things, place, someone }) => {
			const family = await place("Family", pi);
			const kids = await things.makeWorkspaceGroup({ workspace: family, name: "Kids" });
			await things.addToGroup({ group: kids, person: await someone("Kim"), source: { kind: "manual" } });
			const crew = await things.makeGroup({ name: "Crew", managedBy: { kind: "people" } });
			return { family, kids, crew };
		});
		await page.user.click(await present("[data-things-all-groups-open]"));
		const local = await present(`[data-things-all-group="${kids}"]`);
		assert.match(local.textContent ?? "", /Managed by Family.*1 member/);
		assert.ok(local.getAttribute("href")?.includes(`/w/${family}/g/${kids}`));
		const global = await present(`[data-things-all-group="${crew}"]`);
		assert.match(global.textContent ?? "", /Managed by the owners.*0 members/);
		assert.ok(global.getAttribute("href")?.includes(`/w/${page.pi}/g/${crew}`));
		await (await shareOf(page, family)).removeGroup({ group: kids }, context);
		await (await shareOf(page, page.pi)).removeGroup({ group: crew }, context);
		await gone("[data-things-all-group]");
		assert.match(document.body.textContent ?? "", /No groups yet\. Create a group in Share\./);
		history.back();
		await gone("[data-things-all-groups]");
	});

	it("lists everyone; a person's sheet ends their sign-ins and removes them from the Pi", async () => {
		const { page, family, kim, leo, ozzy } = await settings(async ({ pi, things, place, someone, role }) => {
			const family = await place("Family", pi);
			const [kim, leo, ozzy] = [await someone("Kim"), await someone("Leo"), await someone("Ozzy")];
			for (const person of [kim, leo, ozzy]) await role(family, "viewer", { person });
			await things.setOwner({ person: ozzy, owner: true });
			for (const label of ["Phone", "Laptop"]) await signedIn(kim, "Kim", label);
			await signedIn(ozzy, "Ozzy", "Phone");
			return { family, kim, leo, ozzy };
		});
		await page.user.click(await present("[data-things-all-people-open]"));
		await waitFor(() =>
			assert.match(
				document.querySelector(`[data-things-all-person="${kim}"]`)?.textContent ?? "",
				/2 sign-ins/,
				"Kim's sign-ins counted",
			),
		);
		await page.user.click(await present(`[data-things-all-person="${kim}"]`));
		const activity = await present('[data-things-person-sign-ins="2"]');
		assert.match(activity.textContent ?? "", /Last used/);
		assert.equal(document.body.textContent?.match(/Last used/g)?.length, 1, "activity appears once");
		const end = await present(`[data-things-person-sheet="${kim}"] [data-things-person-end="${kim}"]`);
		assert.equal(end.dataset.tone, "danger");
		await page.user.click(end);
		await page.user.click(await present(`[data-things-end-sign-ins="${kim}"] [data-things-confirm-go]`));
		await gone("[data-things-end-sign-ins]");
		const acts = () => called(page, "endSignIns", "removePerson");
		assert.deepEqual(acts(), [{ method: "endSignIns", args: [{ person: kim }] }], "Kim's sign-ins ended");
		await present('[data-things-person-sign-ins="0"]');
		// Back closes the stack of sheets (one history entry): All people opens again.
		history.back();
		await gone("[data-things-person-sheet]");
		await page.user.click(await present("[data-things-all-people-open]"));
		await page.user.click(await present(`[data-things-all-person="${leo}"]`));
		await page.user.click(await present(`[data-things-person-sheet="${leo}"] [data-things-person-remove="${leo}"]`));
		await page.user.click(await present(`[data-things-remove-person="${leo}"] [data-things-confirm-go]`));
		await gone("[data-things-remove-person]");
		assert.deepEqual(acts().at(-1), { method: "removePerson", args: [{ person: leo }] }, "Leo removed from the Pi");
		await gone(`[data-things-all-person="${leo}"]`);
		await gone("[data-things-person-sheet]");
		assert.equal(await page.things.person(leo), undefined, "Leo gone");
		// Another owner: no removal from the Pi (Remove as owner first), no end of their sign-ins, nor of any role of theirs: their rows are words,
		// holding no place's Share.
		await page.user.click(await present(`[data-things-all-person="${ozzy}"]`));
		const ownerRole = await present(`[data-things-person-sheet="${ozzy}"] [data-things-person-role="${family}/"]`);
		await present(`[data-things-person-sheet="${ozzy}"] [data-things-person-owner="remove"]`);
		await present(`[data-things-person-sheet="${ozzy}"] [data-things-person-sign-ins="1"]`);
		await page.loaded();
		assert.ok(absent("[data-things-person-remove]"), "an owner is not removed");
		assert.ok(absent("[data-things-person-end]"), "an owner's sign-ins are not ended");
		assert.equal(ownerRole.tagName, "DIV", "an owner's roles remove nothing");
	});

	it("puts Global first, then each place's links in expiry order, and keeps the empty state live", async () => {
		const { page, family, links } = await settings(async ({ pi, things, place }) => {
			const family = await place("Family", pi);
			const links: { readonly workspace: WorkspaceId; readonly invite: InviteId }[] = [];
			for (const [note, workspace, expires] of [
				["A", family, 2 * DAY],
				["B", family, DAY],
				["C", pi, 2 * DAY],
			] as const) {
				const { invite } = await things.createInvite({ workspace, role: "participant", expires, note, by: BY });
				// The store answers the link's id as text.
				links.push({ workspace, invite: invite as InviteId });
			}
			return { family, links };
		});
		await page.user.click(await present("[data-things-all-links-open]"));
		await present(`[data-things-all-links-place="${page.pi}"]`);
		await present(`[data-things-all-links-place="${family}"]`);
		assert.deepEqual(
			Array.from(
				document.querySelectorAll("[data-things-all-links-place] [data-things-link-note]"),
				(row) => row.textContent,
			),
			["C", "B", "A"],
		);
		for (const { workspace, invite } of links)
			await (await shareOf(page, workspace)).revokeInvite({ invite, removePeople: false }, context);
		await gone("[data-things-all-links-place]");
		assert.match(document.body.textContent ?? "", /No open invite links\. Create one in Share\./);
	});

	it("Revoke names who leaves the Pi with the link", async () => {
		const { page, family, invite } = await settings(async ({ pi, things, place, someone }) => {
			const family = await place("Family", pi);
			const { link, invite } = await things.createInvite({
				workspace: family,
				role: "participant",
				uses: "unlimited",
				note: "for the cousins",
				by: BY,
			});
			// Mia came with the link alone; Ann is in Team too.
			await things.redeemInvite({ link, name: "Mia" });
			await things.redeemInvite({ link, person: await someone("Ann", "viewer") });
			return { family, invite };
		});
		await page.user.click(await present("[data-things-all-links-open]"));
		await page.user.click(await present(`[data-things-all-links-place="${family}"] [data-things-link="${invite}"]`));
		await page.user.click(await present(`[data-things-link-revoke="${invite}"]`));
		const goes = await present("[data-things-revoke-goes]");
		assert.equal(goes.dataset.thingsRevokeGoes, "1", "Mia alone leaves the Pi");
		assert.match(goes.textContent ?? "", /Mia/);
	});

	it("shows an owner the person's roles and acts on their page", async () => {
		const { family, kim } = await thingsPage({ as: "owner" }, async ({ pi, place, someone, role }) => {
			const family = await place("Family", pi);
			const kim = await someone("Kim");
			await role(family, "viewer", { person: kim });
			return { probe: "person", w: family, params: { p: kim }, family, kim };
		});
		await present(`[data-things-person-acts="${kim}"] [data-things-person-remove]`);
		await present(`[data-things-person-role="${family}/"]`);
	});
});
