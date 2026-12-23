// The invite sheet of a session (`invite-dialog.tsx`, target §10, §18; roles brief §7) in a page
// (`things-page.tsx`: the things probe's `share`) at the desktop's width: it names the machines the session's own
// agents work on (`InviteAgents`), by name, apart from what the newcomer may use, held once whatever the link, so they
// stay as it changes. The whole app's page (`invite-machines.test.ts`): the phone's run (ERNDL-1768).
// roam-test: plugins test/plugins/box-machine

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sessionOf } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { waitFor } from "@testing-library/dom";
import { EditBox } from "../../../test/plugins/box-machine/contract.ts";
import { pick, press } from "./share-steps.tsx";
import { BY, present, thingsPage } from "./things-page.tsx";

/** The machines line's words, if drawn. */
const machines = () => document.querySelector("[data-things-invite-agent-machines]")?.textContent;

describe("a session's invite sheet (desktop)", () => {
	// Astra, step 3 round 1, must 4 (roles brief §7): a session's invite says where its agent works.
	it("says the machines its agent works on, apart from the newcomer's own, held once whatever the link", async () => {
		const { page } = await thingsPage(
			{ as: "admin", builtIns: ["markdown-documents", "mentions", "transcript", "preferences"] },
			async ({ team, things, thing, place }) => {
				const chat = await place("Chat", team, SessionWorkspace);
				// Made after This device, before it by name: the list's order (by id) is not the line's.
				await thing(EditBox, "Box", chat);
				// Its agents don't work on this one.
				const idle = await thing(EditBox, "No work", chat);
				const party = { kind: "agent", session: sessionOf(chat) } as const;
				await things.setRole({ workspace: chat, thing: idle, party, role: "none", source: BY, by: BY });
				await thing(DocumentKind, "Plan", chat);
				return { probe: "share", w: chat };
			},
		);
		await press(page, "[data-things-share-links] [data-things-invite-open]");
		await waitFor(() => assert.equal(machines(), "This session's agent works on: Box and This device"));
		// The machines don't depend on the link: asked once, still shown once the link is a Viewer's.
		await pick(page, "[data-things-invite-role]", "viewer");
		await present('[data-things-invite-role="viewer"]');
		await page.loaded();
		assert.equal(
			machines(),
			"This session's agent works on: Box and This device",
			"the agents' machines stay as the link changes",
		);
		assert.equal(
			page.frames.holds().filter(({ contract }) => contract === "pi.things.invite-agents").length,
			1,
			"the agents' machines held once",
		);
	});
});
