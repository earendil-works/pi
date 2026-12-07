// Adding to Share (ERNDL-1503 step 3, review rounds 1 to 3: roles-1503 S2, Astra items 26, 29 and 34), in a browser at
// both widths: adding a session's agents outside their session (a thing's row: outside the thing's home, where the
// World judges it) says the session goes Private; a thing shared without being let in on is its own Invite's target,
// by name; a chosen target that leaves the list is never the whole place in its stead. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { partyKey } from "../contract.ts";
import { gatedFrames, gateFrames, pageWorld, releaseFrames } from "./page-world.ts";
import { holder, press } from "./share-page.ts";

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`adding to Share (${form})`, { skip: BROWSER_SKIP }, () => {
		it("says, adding a session's agents outside their session, that the session goes Private (roles-1503 S2)", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const chat = await w.workspace("Chat", w.team, ids.kind("p4.sessions.session"));
				await w.probe("share");
				await holder(w);
				await press(w, "[data-things-add-people]");
				await w.page.browser.settled("[data-sheet-frame]");
				await press(w, `[data-things-add-among="agents"]`);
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
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const chat = await w.workspace("Chat", w.team, ids.kind("p4.sessions.session"));
				await w.store((s, ctx) => s.setPrivate({ workspace: chat, private: true }, ctx));
				await w.probe("share");
				await holder(w);
				await press(w, "[data-things-add-people]");
				await w.page.browser.settled("[data-sheet-frame]");
				await press(w, `[data-things-add-among="agents"]`);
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
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const chat = await w.workspace("Chat", w.team, ids.kind("p4.sessions.session"));
				await w.recordFrames();
				await w.probe("share");
				await holder(w);
				await press(w, "[data-things-add-people]");
				await w.page.browser.settled("[data-sheet-frame]");
				await press(w, `[data-things-add-among="agents"]`);
				const pick = `[data-things-pick="${partyKey({ kind: "agent", session: ids.session(chat) })}"]`;
				await w.shows(pick);
				// The session's hold held back: its info can't arrive.
				await gateFrames(w.page, chat);
				await press(w, pick);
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
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const plan = await w.thing("Plan");
				const chat = await w.workspace("Chat", w.team, ids.kind("p4.sessions.session"));
				await w.probe("share-thing", { w: chat, t: plan });
				await holder(w);
				await press(w, "[data-things-add-people]");
				await w.page.browser.settled("[data-sheet-frame]");
				await press(w, `[data-things-add-among="agents"]`);
				await press(w, `[data-things-pick="${partyKey({ kind: "agent", session: ids.session(chat) })}"]`);
				await w.shows("[data-things-add-agent-private]");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Astra, step 3 round 2 (item 29): a thing shared without being let in on is its own Invite's target, named.
		it("offers a Share-only thing as the target of its own Invite, by name", async () => {
			const w = await pageWorld({
				as: "owner",
				viewport,
				plugins: ["test/plugins/things-probe", "test/plugins/agent-kit"],
			});
			try {
				const kit = await w.thing("Kit", { workspace: w.pi, kind: ids.kind("p4-test-agent-kit.kit") });
				await w.probe("share-thing", { t: kit });
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await w.shows("[data-things-share-ready] [data-things-links]");
				await press(w, "[data-things-invite-open]");
				await w.page.browser.settled("[data-sheet-frame]");
				await w.page.browser.wait(
					`document.querySelector("[data-things-invite-target]")?.textContent.includes("Kit") === true`,
				);
				await press(w, "[data-things-invite-target]");
				await w.shows(`[data-things-invite-target-item="${kit}"]`);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Astra, step 3 round 3: a thing's Invite asks no preview while its target is loading (it would be this place's).
		it("asks a thing's Invite preview for that thing alone, none while the targets load", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const one = await w.thing("One");
				await w.thing("Other");
				await w.recordFrames();
				await w.probe("share-thing", { t: one });
				await holder(w);
				await press(w, "[data-things-invite-open]");
				await w.page.browser.wait(
					`document.querySelector("[data-things-invite-target]")?.textContent.includes("One") && document.querySelectorAll("[data-things-invite-preview-line]").length === 1`,
				);
				// The calls the page sent naming the sheet's first rung: the previews (frame type 3, a call).
				const previews = await w.page.browser.evaluate<string[]>(
					`window.sentFrames.filter((b) => (b[0] & 31) === 3).map((b) => new TextDecoder().decode(new Uint8Array(b))).filter((s) => s.includes("participant"))`,
				);
				assert.deepEqual(
					previews.map((call) => (call.includes(one) ? "One" : "this place")),
					["One"],
					"previews asked: One's alone",
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Astra, step 3 round 3 (item 34): a link without a target goes to the whole place, so a target that leaves the
		// list (here removed) holds the link until the person chooses again.
		it("holds the invite when its chosen thing leaves the list, until the person chooses again", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const one = await w.thing("One");
				const other = await w.thing("Other");
				await w.probe("share");
				await holder(w);
				await press(w, "[data-things-invite-open]");
				await w.shows("[data-things-invite-preview-ready]");
				await press(w, "[data-things-invite-target]");
				await press(w, `[data-things-invite-target-item="${one}"]`);
				await w.page.browser.wait(
					`document.querySelector("[data-things-invite-target]").textContent.includes("One") && document.querySelectorAll("[data-things-invite-preview-line]").length === 1`,
				);
				await w.store((s, ctx) => s.remove({ workspace: w.team, thing: one }, ctx));
				await w.shows(`[data-things-invite-target-gone="${one}"]`);
				const sheet = () =>
					w.page.browser.evaluate<{ to: string; canMake: boolean; lines: number }>(
						`({ to: document.querySelector("[data-things-invite-target]").textContent, canMake: !document.querySelector("[data-things-invite-go]").disabled, lines: document.querySelectorAll("[data-things-invite-preview-line]").length })`,
					);
				const held = await sheet();
				assert.deepEqual(
					held,
					{ to: "Not available any more", canMake: false, lines: 0 },
					"the gone target holds the link and its preview",
				);
				await press(w, "[data-things-invite-target]");
				await press(w, `[data-things-invite-target-item=""]`);
				await w.shows(`[data-things-invite-preview-line="${other}"]`);
				await w.page.browser.wait(`!document.querySelector("[data-things-invite-go]").disabled`);
				assert.equal((await sheet()).to, "This place", "chosen again: this place, by the person");
				assert.equal(
					await w.page.browser.evaluate<boolean>(
						`document.querySelector("[data-things-invite-target-gone]") === null`,
					),
					true,
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}
