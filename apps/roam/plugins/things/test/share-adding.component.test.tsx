// Adding a session's agents in Share (`add-people.tsx`; ERNDL-1503 step 3, review rounds 1 to 3: roles-1503 S2, Astra
// items 26 and 34) in a page (`things-page.tsx`: the things probe's `share` and `share-thing`): outside their session
// the sheet says the session goes Private, nothing for a session Private
// already, and Add waits, warning, while the session's info is on its way (its hold held back: never its final info
// first), at both widths; on a thing from above opened in that session, it goes Private too (the desktop's run). The
// whole app's page (`share-adding.test.ts`): the phone's run of that, a new search dropping the pick, and a listed
// party's plugin roles kept (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { partyKey, sessionOf } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { press } from "./share-steps.tsx";
import { absent, present, thingsPage } from "./things-page.tsx";

/** Share for Team's Admin: of Team, or of its Plan opened in Chat, a session in Team, Private when `isPrivate`. */
async function opened(of: "team" | "plan in chat", isPrivate: boolean, viewport: Viewport) {
	const made = await thingsPage({ as: "admin", viewport }, async ({ team, things, thing, place }) => {
		const chat = await place("Chat", team, SessionWorkspace);
		if (isPrivate) await things.setPrivate({ workspace: chat, private: true });
		const plan = await thing(DocumentKind, "Plan");
		const agents = `[data-things-pick="${partyKey({ kind: "agent", session: sessionOf(chat) })}"]`;
		return of === "team"
			? { probe: "share", chat, agents }
			: { probe: "share-thing", w: chat, params: { t: plan }, chat, agents };
	});
	await openAddAccess(made.page);
	await present(made.agents);
	return made;
}

/** Opens Add access at Team's sessions. */
async function openAddAccess(page: ComponentPage): Promise<void> {
	await press(page, "[data-things-share-actions] [data-things-add-people]");
	await press(page, '[data-things-recipient-tab="agents"]');
	await press(page, `[data-things-picker-place="${page.team}"]`);
}

/** What the sheet says and does now: whether it warns of Private, whether Add is offered. */
const sheet = () => ({
	warns: document.querySelector("[data-things-add-agent-private]") !== null,
	adds: document.querySelector<HTMLButtonElement>("[data-things-add-go]")?.disabled === false,
});

for (const viewport of [DESKTOP, PHONE])
	describe(`adding a session's agents to Share (${viewport.phone ? "phone" : "desktop"})`, () => {
		it("says, adding a session's agents outside their session, that the session goes Private (roles-1503 S2)", async () => {
			const { page, agents } = await opened("team", false, viewport);
			await press(page, agents);
			const grant = await present("[data-things-add-go]:not([disabled])");
			const note = document.querySelector("[data-things-add-agent-private]");
			assert.ok(note, "shows the session privacy notice");
			assert.equal(
				note.textContent,
				"Pi makes this session Private to limit who can use the agents' new access. Only Admins keep inherited access.",
			);
			assert.ok(grant.getAttribute("aria-describedby")?.split(" ").includes(note.id));
		});

		// Opus, step 3 round 3: a session Private already doesn't go Private; nothing to warn of.
		it("says nothing of Private, adding the agents of a session that is Private already", async () => {
			const { page, agents } = await opened("team", true, viewport);
			await press(page, agents);
			// Add waits for the session's info; once it is offered, the sheet says nothing of Private.
			await waitFor(() => assert.ok(sheet().adds, "Add offered"));
			assert.equal(sheet().warns, false, "no Private warning for a session Private already");
		});

		// Astra, step 3 round 3: while the session's info is on the wire, Private is unknown: the sheet warns, Add waits.
		it("warns and holds Add while the session's info is on its way", async () => {
			const { page, chat, agents } = await opened("team", false, viewport);
			await page.loaded();
			// The session's hold held back: its info can't arrive.
			page.frames.gate(chat);
			await press(page, agents);
			await waitFor(() => assert.ok(page.frames.held().length > 0, "the session's hold held back"));
			await present("[data-things-add-go]");
			assert.deepEqual(sheet(), { warns: true, adds: false }, "unknown Private: warned, Add waits");
			page.frames.release();
			await waitFor(() => assert.ok(sheet().adds, "Add offered"));
			assert.deepEqual(sheet(), { warns: true, adds: true }, "a shared session goes Private: warned");
		});
	});

describe("adding a session's agents to a thing's Share (desktop)", () => {
	// Astra, step 3 round 2 (item 26): the World judges a thing's row where the thing lives.
	it("warns, adding a session's agents to a thing from above opened in that session, that it goes Private", async () => {
		const { page, agents } = await opened("plan in chat", false, DESKTOP);
		await press(page, agents);
		await waitFor(() => assert.ok(sheet().adds, "Add offered"));
		assert.equal(sheet().warns, true, "shows the session privacy notice");
	});
});

it("opens directly to sessions at the Pi root when there are no named workspaces", async () => {
	const { page, agents } = await thingsPage({ as: "owner" }, async ({ pi, team, things, place }) => {
		await things.removeWorkspace({ workspace: team });
		const chat = await place("Chat", pi, SessionWorkspace);
		return {
			probe: "share",
			w: pi,
			agents: `[data-things-pick="${partyKey({ kind: "agent", session: sessionOf(chat) })}"]`,
		};
	});
	await press(page, "[data-things-add-people]");
	await press(page, '[data-things-recipient-tab="agents"]');
	await present(agents);
	assert.ok(absent("[data-things-picker-place]"));
	assert.equal((await present("[data-things-add-back]")).textContent, "Back to Share");
});
