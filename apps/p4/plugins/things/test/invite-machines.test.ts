// The invite sheet of a session (`invite-dialog.tsx`, target §10, §18; roles brief §7) in a browser, on the real store,
// at a phone's width: it says the machines the session's own agents work on, apart from what the newcomer may use, those
// they have a tick on only (the World's answer, `InviteAgents`), held once whatever the link. On page stand-ins
// (`invite-machines.stand-ins.test.tsx`): the desktop's run, the agents' machines the case's. A file of its own beside
// `invite-sheet.test.ts`. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DocumentKind } from "@earendil-works/p4/v1/markdown-documents";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, pageWorld } from "@earendil-works/p4/v1/testing";
import { holder, openInvite, pick, unfoldPreview } from "./share-page.ts";

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`a session's invite sheet (${form})`, { skip: BROWSER_SKIP }, () => {
		// Astra, step 3 round 1, must 4 (roles brief §7): a session's invite says where its agent works.
		// The desktop's run: `invite-machines.stand-ins.test.tsx`.
		if (viewport.phone)
			it("says, for a session, the machines its agent works on, apart from the newcomer's own", async () => {
				const w = await pageWorld({
					as: "admin",
					viewport,
					plugins: ["test/plugins/things-probe", "test/plugins/box-machine"],
				});
				try {
					const chat = await w.workspace("Chat", w.team, ids.kind("pi.sessions.session"));
					const kind = ids.kind("p4-test-box-machine.box");
					await w.thing("Box", { workspace: chat, kind });
					const idle = await w.thing("No work", { workspace: chat, kind });
					await w.role({ kind: "agent", session: ids.session(chat) }, "none", { workspace: chat, thing: idle });
					await w.thing("Plan", { kind: DocumentKind.name, workspace: chat });
					await w.probe("share", { w: chat });
					await holder(w);
					await openInvite(w);
					await unfoldPreview(w);
					await w.page.browser.wait(
						`document.querySelector("[data-things-invite-agent-machines]")?.textContent === "This session's agent works on: Box, This device"`,
					);
					// The machines don't depend on the link: asked once, still shown once a Viewer link's answer is in.
					await pick(w, "[data-things-invite-role]", "viewer");
					await w.page.browser.wait(
						`[...document.querySelectorAll("[data-things-invite-preview-line]")].some((e) => e.textContent === "Plan: Read")`,
					);
					assert.equal(
						await w.page.browser.evaluate<string | undefined>(
							`document.querySelector("[data-things-invite-agent-machines]")?.textContent`,
						),
						"This session's agent works on: Box, This device",
						"the agents' machines stay as the link changes",
					);
					assert.deepEqual(w.page.browser.errors, []);
				} finally {
					await w.close();
				}
			});
	});
}
