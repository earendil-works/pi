// An invite link's row and sheet (`link-rows.tsx`) in a page, over a real link (page audit round 2, things-a P10): the row
// says when the link expires by its date and time, never a count from now that goes stale with no clock to render it
// again; the sheet lists the people the link brought from its own object (`InviteLink`, things-a M1), and Revoke's
// question, asked once they are known, says what the removal does only while Remove is asked for, and only what the
// link added; Share's list asks the same question from a link's row, its Revoke at the row's end, and lists a link used
// up (or expired) that brought people under "Used invite links", its sheet never showing its address again.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LinkRow, PersonId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useInviteLinks } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import { LinkRows, LinkRowView, LinkSheet } from "../link-rows.tsx";
import { type ShareTicks, useShareTicks } from "../share-ticks.ts";

const DAY = 24 * 60 * 60 * 1000;

/** Whether `selector` matches something. */
function shows(selector: string): boolean {
	return document.querySelector(selector) !== null;
}

/**
 * Team, on the page of Anna, an Admin there, with a link she made: Participant in Team, for one use, expiring in six days,
 * that brought Leo in.
 */
async function opened(): Promise<{ readonly page: ComponentPage; readonly invite: string; readonly leo: PersonId }> {
	const page = await componentPage({ as: "admin", builtIns: ["things"] });
	const { things, team, person } = page;
	const by = { kind: "person", person } as const;
	const leo = await things.createPerson({ name: "Leo", madeBy: by });
	const { link, invite } = await things.createInvite({
		workspace: team,
		role: "participant",
		uses: 1,
		expires: 6 * DAY,
		note: "Leo",
		by,
	});
	await things.redeemInvite({ link, person: leo });
	return { page, invite, leo };
}

/** Draws `children` of Team's one link and of Anna's Share there, once both are known. */
function OnLink({
	workspace,
	children,
}: {
	readonly workspace: WorkspaceId;
	readonly children: (link: LinkRow, share: ShareTicks) => ReactNode;
}) {
	const links = useInviteLinks(workspace);
	const share = useShareTicks(workspace, true);
	const link = links.kind === "ready" ? links.rows[0] : undefined;
	return link === undefined || share === undefined ? null : children(link, share);
}

describe("an open invite link", () => {
	it("says when it expires by its date, not a count from now", async () => {
		const { page } = await opened();
		let expiresAt = 0;
		page.render(
			<OnLink workspace={page.team}>
				{(link) => {
					expiresAt = link.expiresAt;
					return <LinkRowView link={link} onOpen={() => {}} />;
				}}
			</OnLink>,
		);
		await waitFor(() => assert.ok(shows("[data-things-link]")));
		const line = document.querySelector("[data-things-link]")?.textContent ?? "";
		assert.ok(!/in \d+ days|tomorrow|hours/.test(line), `no count from now: ${line}`);
		assert.ok(line.includes(String(new Date(expiresAt).getFullYear())), `its date: ${line}`);
		assert.deepEqual(page.errors, []);
	});

	it("says what Revoke's removal does only while it is asked for", async () => {
		const { page } = await opened();
		page.render(
			<OnLink workspace={page.team}>
				{(link, share) => (
					<LinkSheet gone={false} link={link} onClose={() => {}} share={share} workspace={page.team} />
				)}
			</OnLink>,
		);
		await waitFor(() => assert.ok(shows('[data-things-link-people="1"]'), "Leo listed from the link's own object"));
		await waitFor(() => assert.ok(shows("[data-things-link-revoke]")));
		await page.user.click(document.querySelector("[data-things-link-revoke]")!);
		await waitFor(() => assert.ok(shows("[data-things-revoke]")));
		const asked = () => document.querySelector("[data-things-revoke]")?.textContent ?? "";
		await waitFor(() => assert.ok(asked().includes("only what this link added"), asked()));
		await page.user.click(document.querySelector("[data-things-revoke-people]")!);
		await waitFor(() => assert.ok(!asked().includes("Leo lose"), `no consequence once unchecked: ${asked()}`));
		assert.deepEqual(page.errors, []);
	});

	it("lists a used-up link under its own heading, its sheet with its people and Revoke but never its address", async () => {
		const { page, invite } = await opened();
		page.render(
			<OnLink workspace={page.team}>
				{(_link, share) => <LinkRows share={share} thing={undefined} workspace={page.team} />}
			</OnLink>,
		);
		await waitFor(() => assert.ok(shows(`[data-things-used-links] [data-things-link="${invite}"]`)));
		assert.ok(!shows("[data-things-links]"), "no open links: no open heading");
		assert.ok(document.body.textContent?.includes("Used invite links"));
		await page.user.click(document.querySelector(`[data-things-link="${invite}"]`)!);
		await waitFor(() => assert.ok(shows('[data-things-link-people="1"]'), "whom it brought"));
		assert.ok(shows("[data-things-link-revoke]"), "its Revoke");
		assert.ok(!shows("[data-things-link-show]"), "its address never again");
		assert.deepEqual(page.errors, []);
	});

	it("revokes from its row in Share's list, asking first, its people removed too", async () => {
		const { page, invite, leo } = await opened();
		page.render(
			<OnLink workspace={page.team}>
				{(_link, share) => <LinkRows share={share} thing={undefined} workspace={page.team} />}
			</OnLink>,
		);
		await waitFor(() => assert.ok(shows(`[data-things-link-row-revoke="${invite}"]`)));
		const row = document.querySelector(`[data-things-link="${invite}"]`);
		assert.equal(row?.querySelector("[data-things-link-note]")?.textContent, "Leo");
		assert.ok(
			row?.textContent?.includes(String(new Date(Date.now() + 6 * DAY).getFullYear())),
			"Share shows the expiry too",
		);
		await page.user.click(document.querySelector(`[data-things-link-row-revoke="${invite}"]`)!);
		// The question, not the link's sheet: once its people are known it offers their removal, ticked.
		await waitFor(() => assert.ok(shows('[data-things-revoke-people="1"]')));
		assert.equal(
			document.querySelector("[data-things-revoke-people]")?.closest("label")?.textContent,
			"Also revoke access for 1 person",
		);
		assert.ok(!shows("[data-things-link-sheet]"), "the row's Revoke opens no sheet");
		await page.user.click(document.querySelector("[data-things-confirm-go]")!);
		await waitFor(() => assert.ok(!shows("[data-things-revoke]"), "the question closed"));
		assert.deepEqual(
			page.calls.log.filter(({ method }) => method === "revokeInvite").map(({ args }) => args),
			[[{ invite, removePeople: true }]],
		);
		await waitFor(() => assert.ok(!shows(`[data-things-link="${invite}"]`), "the link gone"));
		const roles = await page.things.rolesOf({ kind: "person", person: leo });
		assert.deepEqual(roles, [], "Leo's access with it");
		assert.deepEqual(page.errors, []);
	});
});
