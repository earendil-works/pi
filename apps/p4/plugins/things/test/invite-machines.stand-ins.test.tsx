// The invite sheet of a session (`invite-dialog.tsx`, target §10, §18; roles brief §7) on page stand-ins
// (`things-stand-ins.tsx`: the things probe's `share`) at the desktop's width: it names the machines the session's own
// agents work on (`InviteAgents`, the case's answer), by name, apart from what the newcomer may use, those the place's
// things list shows alone; held once whatever the link, so they stay as it changes. In a browser
// (`invite-machines.test.ts`): the phone's run, the World answering which machines the agent has a tick on
// (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DocumentKind } from "@earendil-works/p4/v1/markdown-documents";
import { DESKTOP, ids } from "@earendil-works/p4/v1/testing";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { EditBox } from "../../../test/plugins/box-machine/contract.ts";
import { invitePreviews, previewKey, shareRow } from "./share-stand-ins.ts";
import { ANNA, PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

// Its id after This device's, so the list's order (by id) is not the line's (by name).
const box = ids.thing("rig", EditBox);
const device = ids.thing("device", EditBox);
const idle = ids.thing("idle", EditBox);
const unlisted = ids.thing("unlisted", EditBox);
const plan = ids.thing("plan", DocumentKind);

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

/** The machines line's words, if drawn. */
const machines = () => document.querySelector("[data-things-invite-agent-machines]")?.textContent;

/** A machine in the session the reader may read and share. */
const machine = (thing: typeof box, name: string) => ({
	thing,
	kind: EditBox.name,
	name,
	ticks: ["edit"],
	shares: true,
});

describe("a session's invite sheet on stand-ins (desktop)", () => {
	// Astra, step 3 round 1, must 4 (roles brief §7): a session's invite says where its agent works.
	it("says the machines its agent works on, apart from the newcomer's own, held once whatever the link", async () => {
		page = await thingsProbe(
			"share",
			{},
			{
				tree: {
					workspace: PI,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [
						{
							workspace: TEAM,
							kind: PLACE,
							name: "Chat",
							ticks: ["share"],
							people: [shareRow({ kind: "person", person: ANNA }, "Anna", "admin", null)],
							things: [
								machine(box, "Box"),
								machine(device, "This device"),
								machine(idle, "No work"),
								{ thing: plan, kind: DocumentKind.name, name: "Plan", ticks: ["read"], shares: true },
							],
						},
					],
				},
				kinds: [DocumentKind, EditBox],
				builtIns: ["markdown-documents", "mentions", "transcript", "preferences"],
				// The agents work on Box, This device and one the reader's list doesn't show; not on No work.
				serve: [
					invitePreviews({ [previewKey("viewer")]: [{ thing: plan, ticks: ["read"] }] }, [device, box, unlisted]),
				],
				viewport: DESKTOP,
			},
		);
		await page.user.click(await present("[data-things-share-actions] [data-things-invite-open]"));
		await page.user.click(await present('[data-things-invite-preview-fold="folded"]'));
		await waitFor(() => assert.equal(machines(), "This session's agent works on: Box, This device"));
		// The machines don't depend on the link: asked once, still shown once a Viewer link's answer is in.
		await page.user.click(await present("[data-things-invite-role]"));
		await page.user.click(await present('[data-pick-option="viewer"]'));
		await present(`[data-things-invite-preview-line="${plan}"]`);
		assert.equal(
			machines(),
			"This session's agent works on: Box, This device",
			"the agents' machines stay as the link changes",
		);
		assert.equal(
			page.frames.holds().filter(({ contract }) => contract === "pi.things.invite-agents").length,
			1,
			"the agents' machines held once",
		);
	});
});
