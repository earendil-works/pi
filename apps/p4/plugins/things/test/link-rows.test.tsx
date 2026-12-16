// An open invite link's row and sheet (`link-rows.tsx`) on page stand-ins (page audit round 2, things-a P10): the row
// says when the link expires by its date and time, never a count from now that goes stale with no clock to render it
// again; the sheet lists the people the link brought from its own object (`InviteLink`, things-a M1), and Revoke's
// question, asked once they are known, says what the removal does only while Remove is asked for, and only what the
// link added.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs, type LinkPerson, type LinkRow } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { LinkRowView, LinkSheet } from "../link-rows.tsx";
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
		await waitFor(() => assert.ok(asked().includes("only what this link added"), asked()));
		await page.user.click(document.querySelector("[data-things-revoke-people]")!);
		await waitFor(() => assert.ok(!asked().includes("Leo lose"), `no consequence once unchecked: ${asked()}`));
		assert.deepEqual(page.errors, []);
	});
});
