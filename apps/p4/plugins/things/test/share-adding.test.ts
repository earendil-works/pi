// Adding people in Share (`add-people.tsx`; ERNDL-1503 step 3, review rounds 1 to 3: roles-1503 S2, Astra items 26
// and 34), in a browser at both widths: adding a session's agents outside their session (a thing's row: outside the
// thing's home, where the World judges it) says the session goes Private, nothing for a session Private already, and
// Add waits, warning, while the session's Private is unknown. A thing's Invite: `share-invite-target.test.ts`. Skipped
// without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { partyKey } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, pageWorld } from "@earendil-works/p4/v1/testing";
import { gatedFrames, gateFrames, press, releaseFrames, THINGS_PROBE } from "../../../test/page-tools.ts";
import { holder, pick } from "./share-page.ts";

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`adding to Share (${form})`, { skip: BROWSER_SKIP }, () => {
		it("says, adding a session's agents outside their session, that the session goes Private (roles-1503 S2)", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const chat = await w.workspace("Chat", w.team, ids.kind("pi.sessions.session"));
				await w.probe("share");
				await holder(w);
				await press(w, "[data-things-add-people]");
				await w.page.browser.settled("[data-sheet-frame]");
				await pick(w, "[data-things-add-among]", "agents");
				await press(w, `[data-things-pick="${partyKey({ kind: "agent", session: ids.session(chat) })}"]`);
				await w.page.browser.wait(
					`document.querySelector("[data-things-add-agent-private]")?.textContent.startsWith("Chat becomes Private")`,
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Opus, step 3 round 3: a session Private already doesn't go Private; nothing to warn of.
		it("says nothing of Private, adding the agents of a session that is Private already", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const chat = await w.workspace("Chat", w.team, ids.kind("pi.sessions.session"));
				await w.store((s, ctx) => s.setPrivate({ workspace: chat, private: true }, ctx));
				await w.probe("share");
				await holder(w);
				await press(w, "[data-things-add-people]");
				await w.page.browser.settled("[data-sheet-frame]");
				await pick(w, "[data-things-add-among]", "agents");
				await press(w, `[data-things-pick="${partyKey({ kind: "agent", session: ids.session(chat) })}"]`);
				// Add waits for the session's info; once it is offered, the sheet says nothing of Private.
				await w.page.browser.wait(`!document.querySelector("[data-things-add-go]").disabled`);
				assert.equal(
					await w.page.browser.evaluate<boolean>(
						`document.querySelector("[data-things-add-agent-private]") === null`,
					),
					true,
					"no Private warning for a session Private already",
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Astra, step 3 round 3: while the session's info is on the wire, Private is unknown: the sheet warns, Add waits.
		it("warns and holds Add while the session's info is on its way", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const chat = await w.workspace("Chat", w.team, ids.kind("pi.sessions.session"));
				await w.recordFrames();
				await w.probe("share");
				await holder(w);
				await press(w, "[data-things-add-people]");
				await w.page.browser.settled("[data-sheet-frame]");
				await pick(w, "[data-things-add-among]", "agents");
				const agents = `[data-things-pick="${partyKey({ kind: "agent", session: ids.session(chat) })}"]`;
				await w.shows(agents);
				// The session's hold held back: its info can't arrive.
				await gateFrames(w.page, chat);
				await press(w, agents);
				await gatedFrames(w.page);
				await w.shows("[data-things-add-go]");
				const sheet = () =>
					w.page.browser.evaluate<{ warns: boolean; adds: boolean }>(
						`({ warns: document.querySelector("[data-things-add-agent-private]") !== null, adds: !document.querySelector("[data-things-add-go]").disabled })`,
					);
				assert.deepEqual(await sheet(), { warns: true, adds: false }, "unknown Private: warned, Add waits");
				await releaseFrames(w.page);
				await w.page.browser.wait(`!document.querySelector("[data-things-add-go]").disabled`);
				assert.deepEqual(await sheet(), { warns: true, adds: true }, "a shared session goes Private: warned");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Astra, step 3 round 2 (item 26): the World judges a thing's row where the thing lives.
		it("warns, adding a session's agents to a thing from above opened in that session, that it goes Private", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const plan = await w.thing("Plan", { kind: NotesKind.name });
				const chat = await w.workspace("Chat", w.team, ids.kind("pi.sessions.session"));
				await w.probe("share-thing", { w: chat, t: plan });
				await holder(w);
				await press(w, "[data-things-add-people]");
				await w.page.browser.settled("[data-sheet-frame]");
				await pick(w, "[data-things-add-among]", "agents");
				await press(w, `[data-things-pick="${partyKey({ kind: "agent", session: ids.session(chat) })}"]`);
				await w.shows("[data-things-add-agent-private]");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}
