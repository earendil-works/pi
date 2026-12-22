// An invite link's row and sheet (`link-rows.tsx`) on page stand-ins (page audit round 2, things-a P10): the row
// says when the link expires by its date and time, never a count from now that goes stale with no clock to render it
// again; the sheet lists the people the link brought from its own object (`InviteLink`, things-a M1), and Revoke's
// question, asked once they are known, says what the removal does only while Remove is asked for, and only what the
// link added; Share's list asks the same question from a link's row, its Revoke at the row's end, and lists a link used
// up (or expired) that brought people under "Used invite links", its sheet never showing its address again.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs, type LinkPerson, type LinkRow } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { LinkRows, LinkRowView, LinkSheet } from "../link-rows.tsx";
import type { ShareTicks } from "../share-ticks.ts";

const pi = ids.workspace("pi");
const DAY = 24 * 60 * 60 * 1000;

/** A link to this place giving Participant, used once, expiring in six days, that brought Leo in. */
const LINK: LinkRow = {
	invite: "invite-1" as LinkRow["invite"],
	note: "Leo",
	role: "participant",
	target: null,
	uses: 1,
	used: 1,
	group: null,
	expiresAt: (Date.now() + 6 * DAY) as EpochMs,
	by: { kind: "person", person: ids.person("anna"), name: "Anna" },
};

/** The people the link brought: Leo. */
const PEOPLE: readonly LinkPerson[] = [{ person: ids.person("leo"), name: "Leo", opens: false, goes: false }];

/** Share at Pi as the sheet calls it: a Revoke answered at once. */
const SHARE = { revokeInvite: async () => null } as unknown as ShareTicks;

/** Whether `selector` matches something. */
function shows(selector: string): boolean {
	return document.querySelector(selector) !== null;
}

describe("an open invite link", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		page = await pageStandIns(
			{
				builtIns: ["things"],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					invites: [{ ...LINK, people: PEOPLE }],
				},
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	it("says when it expires by its date, not a count from now", async () => {
		page.render(<LinkRowView link={LINK} onOpen={() => {}} />);
		await waitFor(() => assert.ok(shows("[data-things-link]")));
		const line = document.querySelector("[data-things-link]")?.textContent ?? "";
		assert.ok(!/in \d+ days|tomorrow|hours/.test(line), `no count from now: ${line}`);
		assert.ok(line.includes(String(new Date(LINK.expiresAt).getFullYear())), `its date: ${line}`);
		assert.deepEqual(page.errors, []);
	});

	it("says what Revoke's removal does only while it is asked for", async () => {
		page.render(<LinkSheet gone={false} link={LINK} onClose={() => {}} share={SHARE} workspace={pi} />);
		await waitFor(() => assert.ok(shows('[data-things-link-people="1"]'), "Leo listed from the link's own object"));
		await waitFor(() => assert.ok(shows("[data-things-link-revoke]")));
		await page.user.click(document.querySelector("[data-things-link-revoke]")!);
		await waitFor(() => assert.ok(shows("[data-things-revoke]")));
		const asked = () => document.querySelector("[data-things-revoke]")?.textContent ?? "";
		await waitFor(() => assert.ok(asked().includes("will lose only the role this link gave"), asked()));
		await page.user.click(document.querySelector("[data-things-revoke-people]")!);
		await waitFor(() => assert.ok(!asked().includes("Leo lose"), `no consequence once unchecked: ${asked()}`));
		assert.deepEqual(page.errors, []);
	});

	it("lists a used-up link under its own heading, its sheet with its people and Revoke but never its address", async () => {
		page.render(<LinkRows share={SHARE} thing={undefined} workspace={pi} />);
		await waitFor(() => assert.ok(shows(`[data-things-used-links] [data-things-link="${LINK.invite}"]`)));
		assert.ok(!shows("[data-things-links]"), "no open links: no open heading");
		assert.ok(document.body.textContent?.includes("Used invite links"));
		await page.user.click(document.querySelector(`[data-things-link="${LINK.invite}"]`)!);
		await waitFor(() => assert.ok(shows('[data-things-link-people="1"]'), "whom it brought"));
		assert.ok(shows("[data-things-link-revoke]"), "its Revoke");
		assert.ok(!shows("[data-things-link-show]"), "its address never again");
		assert.deepEqual(page.errors, []);
	});

	it("revokes from its row in Share's list, asking first, its people removed too", async () => {
		const calls: unknown[] = [];
		const share = {
			revokeInvite: async (args: unknown) => {
				calls.push(args);
				return null;
			},
		} as unknown as ShareTicks;
		page.render(<LinkRows share={share} thing={undefined} workspace={pi} />);
		await waitFor(() => assert.ok(shows(`[data-things-link-row-revoke="${LINK.invite}"]`)));
		const row = document.querySelector(`[data-things-link="${LINK.invite}"]`);
		assert.equal(row?.querySelector("[data-things-link-note]")?.textContent, LINK.note);
		assert.ok(
			row?.textContent?.includes(String(new Date(LINK.expiresAt).getFullYear())),
			"Share shows the expiry too",
		);
		await page.user.click(document.querySelector(`[data-things-link-row-revoke="${LINK.invite}"]`)!);
		// The question, not the link's sheet: once its people are known it offers their removal, ticked.
		await waitFor(() => assert.ok(shows('[data-things-revoke-people="1"]')));
		assert.equal(
			document.querySelector("[data-things-revoke-people]")?.closest("label")?.textContent,
			"Also revoke access for 1 person",
		);
		assert.ok(!shows("[data-things-link-sheet]"), "the row's Revoke opens no sheet");
		await page.user.click(document.querySelector("[data-things-confirm-go]")!);
		await waitFor(() => assert.ok(!shows("[data-things-revoke]"), "the question closed"));
		assert.deepEqual(calls, [{ invite: LINK.invite, removePeople: true }]);
		assert.deepEqual(page.errors, []);
	});
});
