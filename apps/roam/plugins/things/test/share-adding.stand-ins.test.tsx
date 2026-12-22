// Adding a session's agents in Share (`add-people.tsx`; ERNDL-1503 step 3, review rounds 1 to 3: roles-1503 S2, Astra
// items 26 and 34) on page stand-ins (`things-stand-ins.tsx`: the things probe's `share` and `share-thing`), the agents
// picker's agents seeded: outside their session the sheet says the session goes Private, nothing for a session Private
// already, and Add waits, warning, while the session's info is on its way (its hold held back: never its final info
// first), at both widths; on a thing from above opened in that session, it goes Private too (the desktop's run). In a
// browser (`share-adding.test.ts`): the phone's run of that, a new search dropping the pick, and a listed party's plugin
// roles kept on the real store (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, partyKey, sessionOf } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns, StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { shareRow } from "./share-stand-ins.ts";
import { ANNA, PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const chat = ids.workspace("chat");
const plan = ids.thing("plan", DocumentKind);
const AGENTS = `[data-things-pick="${partyKey({ kind: "agent", session: sessionOf(chat) })}"]`;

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

/** Pi > Team (Anna an Admin with Share, holding Plan) > Chat, a session, Private when `private`. */
function tree(isPrivate: boolean): StandInPlace {
	return {
		workspace: PI,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		children: [
			{
				workspace: TEAM,
				kind: PLACE,
				name: "Team",
				role: "admin",
				ticks: ["move", "rename", "hide", "share"],
				people: [shareRow({ kind: "person", person: ANNA }, "Anna", "admin", null)],
				things: [{ thing: plan, kind: DocumentKind.name, name: "Plan", ticks: ["read"], shares: true }],
				children: [
					{
						workspace: chat,
						kind: SessionWorkspace.name,
						name: "Chat",
						private: isPrivate,
						ticks: ["move", "rename", "hide", "share"],
					},
				],
			},
		],
	};
}

/** The probe `probe` with `params`, Chat Private when `isPrivate`, its agents the picker's, at `viewport`. */
async function opened(
	probe: string,
	params: Readonly<Record<string, string>>,
	isPrivate: boolean,
	viewport: Viewport,
): Promise<PageStandIns> {
	page = await thingsProbe(probe, params, {
		tree: tree(isPrivate),
		kinds: [DocumentKind],
		workspaceKinds: [SessionWorkspace],
		agents: [{ session: sessionOf(chat), name: "Chat", touchedAt: 1, madeAt: ids.epochMs(1765824120000) }],
		viewport,
	});
	return page;
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Opens Add access and waits for the session's agents to appear in the recipient list. */
async function openAddAccess(): Promise<void> {
	await page!.user.click(await present("[data-things-share-actions] [data-things-add-people]"));
	await page!.user.click(await present('[data-things-recipient-tab="agents"]'));
	await page!.user.click(await present(`[data-things-picker-place="${TEAM}"]`));
	await present(AGENTS);
}

/** What the sheet says and does now: whether it warns of Private, whether Add is offered. */
const sheet = () => ({
	warns: document.querySelector("[data-things-add-agent-private]") !== null,
	adds: document.querySelector<HTMLButtonElement>("[data-things-add-go]")?.disabled === false,
});

for (const viewport of [DESKTOP, PHONE])
	describe(`adding a session's agents to Share on stand-ins (${viewport.phone ? "phone" : "desktop"})`, () => {
		it("says, adding a session's agents outside their session, that the session goes Private (roles-1503 S2)", async () => {
			await opened("share", {}, false, viewport);
			await openAddAccess();
			await page!.user.click(await present(AGENTS));
			const grant = await present("[data-things-add-go]:not([disabled])");
			const note = document.querySelector("[data-things-add-agent-private]");
			assert.ok(note, "shows the session privacy notice");
			assert.equal(
				note.textContent,
				"This session becomes Private, so fewer people can use the agents' new access. Inherited roles stop applying here, except Admin.",
			);
			assert.ok(grant.getAttribute("aria-describedby")?.split(" ").includes(note.id));
		});

		// Opus, step 3 round 3: a session Private already doesn't go Private; nothing to warn of.
		it("says nothing of Private, adding the agents of a session that is Private already", async () => {
			await opened("share", {}, true, viewport);
			await openAddAccess();
			await page!.user.click(await present(AGENTS));
			// Add waits for the session's info; once it is offered, the sheet says nothing of Private.
			await waitFor(() => assert.ok(sheet().adds, "Add offered"));
			assert.equal(sheet().warns, false, "no Private warning for a session Private already");
		});

		// Astra, step 3 round 3: while the session's info is on the wire, Private is unknown: the sheet warns, Add waits.
		it("warns and holds Add while the session's info is on its way", async () => {
			await opened("share", {}, false, viewport);
			await openAddAccess();
			// The session's hold held back: its info can't arrive.
			page!.frames.gate(chat);
			await page!.user.click(await present(AGENTS));
			await waitFor(() => assert.ok(page!.frames.held().length > 0, "the session's hold held back"));
			await present("[data-things-add-go]");
			assert.deepEqual(sheet(), { warns: true, adds: false }, "unknown Private: warned, Add waits");
			page!.frames.release();
			await waitFor(() => assert.ok(sheet().adds, "Add offered"));
			assert.deepEqual(sheet(), { warns: true, adds: true }, "a shared session goes Private: warned");
		});
	});

describe("adding a session's agents to a thing's Share on stand-ins (desktop)", () => {
	// Astra, step 3 round 2 (item 26): the World judges a thing's row where the thing lives.
	it("warns, adding a session's agents to a thing from above opened in that session, that it goes Private", async () => {
		await opened("share-thing", { w: chat, t: plan }, false, DESKTOP);
		await openAddAccess();
		await page!.user.click(await present(AGENTS));
		await waitFor(() => assert.ok(sheet().adds, "Add offered"));
		assert.equal(sheet().warns, true, "shows the session privacy notice");
	});
});

it("opens directly to sessions at the Pi root when there are no named workspaces", async () => {
	page = await thingsProbe(
		"share",
		{ w: PI },
		{
			tree: {
				workspace: PI,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [{ workspace: chat, kind: SessionWorkspace.name, name: "Chat" }],
			},
			workspaceKinds: [SessionWorkspace],
			agents: [{ session: sessionOf(chat), name: "Chat", touchedAt: 1 }],
		},
	);
	await page.user.click(await present("[data-things-add-people]"));
	await page.user.click(await present('[data-things-recipient-tab="agents"]'));
	await present(AGENTS);
	assert.equal(document.querySelector("[data-things-picker-place]") === null, true);
	assert.equal((await present("[data-things-add-back]")).textContent, "Back to Share");
});
