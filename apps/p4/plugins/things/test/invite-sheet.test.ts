// The invite sheet (`invite-dialog.tsx`, target §10, §18) and Share's links list (`links-list.tsx`) in a browser, on
// the real store, at both widths: the rung (Admin too, with its warning for a link of more than one use), the target
// (this place or one thing here), uses (one, a number, unlimited), how long it is valid, the preview per thing (a thing
// living here at the rung, one from above at most Participant: Pi's Defaults read only for an Editor link), the link
// redeemed as chosen; the open links with their facts and the people who came through each, Revoke with and without
// them; a note typed at once as the sheet opens is kept. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PersonId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { partyKey } from "../contract.ts";
import { onEveryPage, type PageWorld, pageWorld } from "./page-world.ts";
import { press } from "./share-page.ts";

/** The preview's lines, each its text. */
function previewLines(w: PageWorld): Promise<readonly string[]> {
	return w.page.browser.evaluate<string[]>(
		`[...document.querySelectorAll("[data-things-invite-preview-line]")].map((e) => e.textContent)`,
	);
}

/** Opens the invite sheet from Share (its Invite link button). */
async function openInvite(w: PageWorld): Promise<void> {
	await press(w, "[data-things-invite-open]");
	await w.page.browser.settled("[data-sheet-frame]");
}

/** Makes the link as the sheet stands and answers its secret (the URL's fragment). */
async function makeLink(w: PageWorld): Promise<string> {
	await press(w, "[data-things-invite-go]");
	await w.page.browser.wait(
		`document.querySelector("[data-things-invite-url]")?.value.includes("/_p4/sign-in/invite/#")`,
	);
	const url = await w.page.browser.evaluate<string>(`document.querySelector("[data-things-invite-url]").value`);
	return url.slice(url.indexOf("#") + 1);
}

/** Picks `item` from the dropdown whose trigger is `trigger`. */
async function pick(w: PageWorld, trigger: string, item: string): Promise<void> {
	await press(w, trigger);
	await press(w, item);
	// The list closes (it may stay in the page, hidden).
	await w.page.browser.wait(`document.querySelector(${JSON.stringify(item)})?.checkVisibility() !== true`);
}

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`the invite sheet (${form})`, { skip: BROWSER_SKIP }, () => {
		it("previews per thing what the rung gives, a thing from above at most Participant's", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				await w.thing("Plan");
				await w.store((store, ctx) =>
					store.make(
						{
							kind: ids.kind("pi.sessions.defaults"),
							name: "Team defaults",
							workspace: w.team,
							input: { defaults: { model: null, location: null, shared: true, opensWith: null } },
							by: { kind: "plugin", plugin: ids.plugin("test.maker") },
						},
						ctx,
					),
				);
				await w.probe("share");
				// The list, the Share holder's controls and the links drawn (each moves the rows as it comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await w.shows("[data-things-share-ready] [data-things-links]");
				await openInvite(w);
				await w.shows("[data-things-invite-preview-line]");
				// Participant (the sheet's first rung): notes Read, Write; Defaults Read (Edit is Editor's).
				await w.page.browser.wait(
					`[...document.querySelectorAll("[data-things-invite-preview-line]")].some((e) => e.textContent === "Plan: Read, Write")`,
				);
				assert.ok((await previewLines(w)).includes("Team defaults: Read"));
				await press(w, `[data-things-invite-role="editor"]`);
				await w.page.browser.wait(
					`[...document.querySelectorAll("[data-things-invite-preview-line]")].some((e) => e.textContent === "Team defaults: Read, Edit")`,
				);
				// Pi's Defaults come from above: an Editor link gives Participant's there, so Read alone.
				assert.ok((await previewLines(w)).includes("Defaults: Read"), JSON.stringify(await previewLines(w)));
				await press(w, `[data-things-invite-role="viewer"]`);
				await w.page.browser.wait(
					`[...document.querySelectorAll("[data-things-invite-preview-line]")].some((e) => e.textContent === "Plan: Read")`,
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("makes the link as chosen: Admin of one thing for three uses, valid an hour, into a group", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const plan = await w.thing("Plan");
				await w.thing("Other");
				const crew = await w.store((store, ctx) =>
					store.makeWorkspaceGroup({ workspace: w.team, name: "Crew" }, ctx),
				);
				await w.probe("share");
				// The list, the Share holder's controls and the links drawn (each moves the rows as it comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await w.shows("[data-things-share-ready] [data-things-links]");
				await openInvite(w);
				await w.page.browser.type("[data-things-invite-note]", "for Kim");
				await press(w, `[data-things-invite-role="admin"]`);
				await pick(w, "[data-things-invite-target]", `[data-things-invite-target-item="${plan}"]`);
				await w.page.browser.wait(`document.querySelectorAll("[data-things-invite-preview-line]").length === 1`);
				assert.deepEqual(await previewLines(w), ["Plan: Read, Write"]);
				assert.ok(await w.gone("[data-things-invite-admin-many]"), "one use: no warning");
				await press(w, `[data-things-invite-uses="count"]`);
				await w.shows("[data-things-invite-admin-many]");
				// Make waits for a number typed.
				await w.shows("[data-things-invite-go][disabled]");
				await w.page.browser.type("[data-things-invite-count]", "3");
				await pick(w, "[data-things-invite-valid]", `[data-things-invite-valid-item="hour"]`);
				await press(w, `[data-things-pick="${partyKey({ kind: "group", group: crew })}"]`);
				await w.shows(`[data-things-invite-group-chosen="${crew}"]`);
				const secret = await makeLink(w);
				await w.shows("[data-things-invite-for]");
				assert.equal(
					await w.page.browser.evaluate<string>(`document.querySelector("[data-things-invite-for]").textContent`),
					"The invite link (for Kim)",
				);
				// The links list under Share shows it as made (the sheet closed first).
				await press(w, "[data-sheet-close]");
				await w.page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
				const facts = await w.page.browser.evaluate<string>(
					`document.querySelector("[data-things-link]")?.textContent ?? ""`,
				);
				assert.match(facts, /for Kim/);
				assert.match(facts, /Admin on Plan/);
				assert.match(facts, /0 of 3 used/);
				assert.match(facts, /into Crew/);
				const kim = await w.store(async (store, ctx) => {
					const redeemed = await store.redeemInvite({ link: secret, name: "Kim" }, ctx);
					return redeemed.kind === "made" ? redeemed.person : undefined;
				});
				assert.ok(kim !== undefined);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("lists the open links with the people who came through each; Revoke with them, then without", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const anna = w.page.as.person;
				const made = (note: string) =>
					w.store(async (store, ctx) =>
						store.createInvite(
							{
								workspace: w.team,
								role: "viewer",
								uses: "unlimited",
								note,
								by: { kind: "person", person: anna },
							},
							ctx,
						),
					);
				const first = await made("for the crew");
				const second = await made("for Leo");
				const ben = await w.store(async (store, ctx) => {
					const redeemed = await store.redeemInvite({ link: first.link, name: "Ben" }, ctx);
					if (redeemed.kind !== "made") throw new Error(redeemed.kind);
					return redeemed.person;
				});
				await w.probe("share");
				// The list, the Share holder's controls and the links drawn (each moves the rows as it comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await w.shows("[data-things-share-ready] [data-things-links]");
				const link = (invite: string) => `[data-things-link="${invite}"]`;
				await w.shows(`${link(first.invite)} [data-things-link-person="${ben}"]`);
				await w.shows(link(second.invite));
				const facts = await w.page.browser.evaluate<string>(
					`document.querySelector(${JSON.stringify(link(first.invite))}).textContent`,
				);
				assert.match(facts, /for the crew/);
				assert.match(facts, /Viewer on this place/);
				assert.match(facts, /1 used, no limit/);
				assert.match(facts, /made by Anna/);
				// Revoke with its people: Ben's row the link wrote goes.
				const benKey = `[data-things-share-row="${partyKey({ kind: "person", person: ben as PersonId })}"]`;
				await w.shows(benKey);
				await press(w, `[data-things-link-revoke="${first.invite}"]`);
				await w.shows("[data-things-revoke-people]");
				await press(w, "[data-things-revoke-remove]");
				await w.page.browser.wait(`document.querySelector(${JSON.stringify(link(first.invite))}) === null`);
				await w.page.browser.wait(`document.querySelector(${JSON.stringify(benKey)}) === null`);
				// Without people: one button, the link alone.
				await press(w, `[data-things-link-revoke="${second.invite}"]`);
				await w.shows("[data-things-revoke-only]");
				assert.ok(await w.gone("[data-things-revoke-remove]"));
				await press(w, "[data-things-revoke-only]");
				await w.page.browser.wait(`document.querySelector(${JSON.stringify(link(second.invite))}) === null`);
				await w.shows("[data-things-links]");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Astra, step 3 round 1, must 3: the preview left out what the group gives.
		it("previews what the group the link joins gives too", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const plan = await w.thing("Plan");
				const crew = await w.store((s, c) => s.makeWorkspaceGroup({ workspace: w.team, name: "Crew" }, c));
				await w.role({ kind: "group", group: crew }, "admin");
				await w.probe("share");
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await w.shows("[data-things-share-ready] [data-things-links]");
				await openInvite(w);
				await press(w, `[data-things-invite-role="viewer"]`);
				const line = `document.querySelector('[data-things-invite-preview-line="${plan}"]')?.textContent`;
				await w.page.browser.wait(`${line} === "Plan: Read"`);
				await press(w, `[data-things-pick="${partyKey({ kind: "group", group: crew })}"]`);
				await w.shows("[data-things-invite-group-chosen]");
				// Crew's Admin row here comes with the link: Write too.
				await w.page.browser.wait(`${line}?.startsWith("Plan: Read, Write")`);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Astra, step 3 round 1, must 8: a place above held cold left its things out of the targets.
		it("offers a thing from above as a target once the reader's Share there is known", async () => {
			const w = await pageWorld({ as: "owner", viewport });
			try {
				const lab = await w.workspace("Lab", w.team);
				const above = await w.thing("Above");
				await w.probe("share", { w: lab });
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await w.shows("[data-things-share-ready] [data-things-links]");
				await openInvite(w);
				await press(w, "[data-things-invite-target]");
				await w.shows(`[data-things-invite-target-item="${above}"]`);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Astra, step 3 round 1, must 4 (roles brief §7): a session's invite says where its agent works.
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
				await w.thing("Plan", { workspace: chat });
				await w.probe("share", { w: chat });
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await w.shows("[data-things-share-ready] [data-things-links]");
				await openInvite(w);
				await w.shows("[data-things-invite-preview-ready]");
				await w.page.browser.wait(
					`document.querySelector("[data-things-invite-agent-machines]")?.textContent === "This session's agent works on: Box, This device"`,
				);
				// The machines don't depend on the link: asked once, still shown once a Viewer link's answer is in.
				await press(w, `[data-things-invite-role="viewer"]`);
				await w.page.browser.wait(
					`[...document.querySelectorAll("[data-things-invite-preview-line]")].some((e) => e.textContent === "Plan: Read")`,
				);
				assert.equal(
					await w.page.browser.evaluate<string | undefined>(
						`document.querySelector("[data-things-invite-agent-machines]")?.textContent`,
					),
					"This session's agent works on: Box, This device",
					"the agents' machines are kept from the first answer",
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("keeps a note typed at once after it opens", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				await w.probe("share");
				// The list, the Share holder's controls and the links drawn (each moves the rows as it comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await w.shows("[data-things-share-ready] [data-things-links]");
				await w.shows("[data-things-invite-open]");
				// The field takes the focus the moment it appears, as a tap while the sheet opens does: before the
				// frame's own focus move, which must leave it there.
				await w.page.browser.evaluate(`void new MutationObserver((_, observer) => {
					const field = document.querySelector("[data-things-invite-note]");
					if (field === null) return;
					field.focus();
					observer.disconnect();
				}).observe(document.body, { childList: true, subtree: true })`);
				await press(w, "[data-things-invite-open]");
				await w.page.browser.settled("[data-sheet-frame]");
				await w.page.browser.call("Input.insertText", { text: "Kim" });
				await w.page.browser.wait(`document.querySelector("[data-things-invite-note]").value === "Kim"`);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}

describe("Share on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("share", async (w, role) => {
		const leo = `person/${await w.person("Leo")}`;
		await w.probe("share");
		// Every reader present sees every row (anyone with a role sees the people list), the owners' marked.
		await w.shows(`[data-things-share-ready] [data-things-share-row="${leo}"]`);
		const owner = `person/${(await w.store((store, ctx) => store.machineOwner({}, ctx))).person}`;
		await w.shows(`[data-things-share-row="${owner}"] [data-things-share-owner]`);
		if (role !== "owner" && role !== "admin") {
			assert.ok(await w.gone("[data-things-invite-open]"));
			return;
		}
		await openInvite(w);
		// No note: the newcomer names themself.
		await makeLink(w);
	});
});
