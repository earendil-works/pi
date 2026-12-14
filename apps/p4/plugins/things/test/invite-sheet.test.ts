// The invite sheet on rows (`invite-dialog.tsx`, target §10, §18) and Share's open links as rows (`link-rows.tsx`) in
// a browser, on the real store, at both widths: the role picked (Admin too, with its warning for a link of more than
// one use), To (this place or one thing here, in its sheet; never a thing whose kind's face shows no Share), uses (one,
// a number, unlimited), how long it is valid, the group (in its sheet), the preview per thing (a thing living here at
// the rung, one from above at most Participant: Pi's Defaults read only for an Editor link; what the group gives), the
// link redeemed as chosen; the open links' rows and their sheets with their facts and the people who came through
// each, Revoke removing them too or leaving them; a note typed at once as the sheet opens is kept. A session's agents'
// machines: `invite-machines.test.ts`; every look and reader: `invite-every-page.test.ts`. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PersonId } from "@earendil-works/p4/v1";
import { partyKey } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { BROWSER_SKIP, DESKTOP, ids, type PageWorld, PHONE, pageWorld } from "@earendil-works/p4/v1/testing";
import { press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { holder, makeLink, openInvite, pick } from "./share-page.ts";

/** The preview's lines, each its text. */
function previewLines(w: PageWorld): Promise<readonly string[]> {
	return w.page.browser.evaluate<string[]>(
		`[...document.querySelectorAll("[data-things-invite-preview-line]")].map((e) => e.textContent)`,
	);
}

/** Chooses `key` (a thing or a group; `""`: this place or none) in the invite sheet's To or group sheet. */
async function choose(w: PageWorld, sheet: "target" | "group", key: string): Promise<void> {
	await press(w, `[data-things-invite-${sheet}]`);
	const choices = `[data-things-pick-sheet="${sheet}"]`;
	await press(w, `${choices} [data-things-pick="${key}"]`);
	await w.page.browser.wait(`document.querySelector(${JSON.stringify(choices)}) === null`);
}

/** Opens open link `invite`'s sheet from its row and answers the sheet's words. */
async function linkSheet(w: PageWorld, invite: string): Promise<string> {
	await press(w, `[data-things-link="${invite}"]`);
	await w.page.browser.settled(`[data-things-link-sheet="${invite}"]`);
	return w.page.browser.text(`[data-things-link-sheet="${invite}"]`);
}

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`the invite sheet (${form})`, { skip: BROWSER_SKIP }, () => {
		it("previews per thing what the rung gives, a thing from above at most Participant's", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				await w.thing("Plan", { kind: NotesKind.name });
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
				await holder(w);
				await openInvite(w);
				await w.shows("[data-things-invite-preview-line]");
				// Participant (the sheet's first rung): notes Read, Write; Defaults Read (Edit is Editor's).
				await w.page.browser.wait(
					`[...document.querySelectorAll("[data-things-invite-preview-line]")].some((e) => e.textContent === "Plan: Read, Write")`,
				);
				assert.ok((await previewLines(w)).includes("Team defaults: Read"));
				await pick(w, "[data-things-invite-role]", "editor");
				await w.page.browser.wait(
					`[...document.querySelectorAll("[data-things-invite-preview-line]")].some((e) => e.textContent === "Team defaults: Read, Edit")`,
				);
				// Pi's Session defaults come from above: an Editor link gives Participant's there, so Read alone.
				assert.ok(
					(await previewLines(w)).includes("Session defaults: Read"),
					JSON.stringify(await previewLines(w)),
				);
				await pick(w, "[data-things-invite-role]", "viewer");
				await w.page.browser.wait(
					`[...document.querySelectorAll("[data-things-invite-preview-line]")].some((e) => e.textContent === "Plan: Read")`,
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("makes the link as chosen: Admin of one thing for three uses, valid an hour, into a group", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const plan = await w.thing("Plan", { kind: NotesKind.name });
				await w.thing("Other", { kind: NotesKind.name });
				const crew = await w.store((store, ctx) =>
					store.makeWorkspaceGroup({ workspace: w.team, name: "Crew" }, ctx),
				);
				await w.probe("share");
				await holder(w);
				await openInvite(w);
				await w.page.browser.type("[data-things-invite-note]", "for Kim");
				await pick(w, "[data-things-invite-role]", "admin");
				await choose(w, "target", plan);
				await w.page.browser.wait(`document.querySelectorAll("[data-things-invite-preview-line]").length === 1`);
				assert.deepEqual(await previewLines(w), ["Plan: Read, Write"]);
				assert.ok(await w.gone("[data-things-invite-admin-many]"), "one use: no warning");
				await pick(w, "[data-things-invite-uses]", "count");
				await w.shows("[data-things-invite-admin-many]");
				// Make waits for a number typed.
				await w.shows("[data-things-invite-go][disabled]");
				await w.page.browser.type("[data-things-invite-count]", "3");
				await pick(w, "[data-things-invite-valid]", "hour");
				await choose(w, "group", crew);
				await w.shows(`[data-things-invite-group="${crew}"]`);
				const secret = await makeLink(w);
				await w.shows("[data-things-invite-for]");
				assert.equal(
					await w.page.browser.evaluate<string>(`document.querySelector("[data-things-invite-for]").textContent`),
					"The invite link (for Kim)",
				);
				// The open links under Share show it as made (the sheet closed first): its row, then its sheet.
				await press(w, "[data-sheet-frame] [data-sheet-close]");
				await w.page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
				await w.shows("[data-things-link]");
				const invite = await w.page.browser.evaluate<string>(
					`document.querySelector("[data-things-link]").getAttribute("data-things-link")`,
				);
				const row = await w.page.browser.text(`[data-things-link="${invite}"]`);
				assert.match(row, /^for Kim/);
				// Its expiry by its date and time, not a count from now that goes stale.
				assert.match(row, /Admin · 0 of 3 · expires /);
				const facts = await linkSheet(w, invite);
				assert.match(facts, /Points to\s*Plan/);
				assert.match(facts, /Their role\s*Admin/);
				assert.match(facts, /Uses\s*0 of 3/);
				assert.match(facts, /Joins group\s*Crew/);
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

		it("lists the open links with the people who came through each; Revoke removing them too, then leaving them", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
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
				const came = (link: string, name: string) =>
					w.store(async (store, ctx) => {
						const redeemed = await store.redeemInvite({ link, name }, ctx);
						if (redeemed.kind !== "made") throw new Error(redeemed.kind);
						return redeemed.person as PersonId;
					});
				const ben = await came(first.link, "Ben");
				const leo = await came(second.link, "Leo");
				await w.probe("share");
				await holder(w);
				const link = (invite: string) => `[data-things-link="${invite}"]`;
				await w.shows(link(second.invite));
				assert.match(await w.page.browser.text(link(first.invite)), /^for the crew/);
				const facts = await linkSheet(w, first.invite);
				assert.match(facts, /Points to\s*this place/);
				assert.match(facts, /Their role\s*Viewer/);
				assert.match(facts, /Uses\s*1 of unlimited/);
				assert.match(facts, /Made by\s*Anna/);
				await w.shows(`[data-things-link-sheet="${first.invite}"] [data-things-link-person="${ben}"]`);
				// Revoke removing its people (ticked to begin with): Ben, whom nothing else names, leaves the Pi too.
				const benRow = `[data-things-share-row="${partyKey({ kind: "person", person: ben })}"]`;
				await w.shows(benRow);
				await press(w, `[data-things-link-revoke="${first.invite}"]`);
				await w.shows(`[data-things-revoke="${first.invite}"] [data-things-revoke-people="1"][data-checked]`);
				await w.shows(`[data-things-revoke="${first.invite}"] [data-things-revoke-goes="1"]`);
				await press(w, `[data-things-revoke="${first.invite}"] [data-things-confirm-go]`);
				await w.page.browser.wait(`document.querySelector(${JSON.stringify(link(first.invite))}) === null`);
				await w.page.browser.wait(`document.querySelector(${JSON.stringify(benRow)}) === null`);
				await w.page.browser.wait(`document.querySelector("[data-things-link-sheet]") === null`);
				// Revoke leaving its people: Leo keeps his row.
				const leoRow = `[data-things-share-row="${partyKey({ kind: "person", person: leo })}"]`;
				await linkSheet(w, second.invite);
				await press(w, `[data-things-link-revoke="${second.invite}"]`);
				await press(w, `[data-things-revoke="${second.invite}"] [data-things-revoke-people="1"]`);
				await w.shows(`[data-things-revoke-people="1"]:not([data-checked])`);
				await press(w, `[data-things-revoke="${second.invite}"] [data-things-confirm-go]`);
				await w.page.browser.wait(`document.querySelector(${JSON.stringify(link(second.invite))}) === null`);
				await w.page.browser.wait(`document.querySelector("[data-things-link-sheet]") === null`);
				await w.shows(leoRow);
				assert.ok(await w.gone("[data-things-links]"), "no open link left");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Astra, step 3 round 1, must 3: the preview left out what the group gives.
		it("previews what the group the link joins gives too", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const plan = await w.thing("Plan", { kind: NotesKind.name });
				const crew = await w.store((s, c) => s.makeWorkspaceGroup({ workspace: w.team, name: "Crew" }, c));
				await w.role({ kind: "group", group: crew }, "admin");
				await w.probe("share");
				await holder(w);
				await openInvite(w);
				await pick(w, "[data-things-invite-role]", "viewer");
				const line = `document.querySelector('[data-things-invite-preview-line="${plan}"]')?.textContent`;
				await w.page.browser.wait(`${line} === "Plan: Read"`);
				await choose(w, "group", crew);
				// Crew's Admin row here comes with the link: Write too.
				await w.page.browser.wait(`${line}?.startsWith("Plan: Read, Write")`);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Astra, step 3 round 1, must 8: a place above held cold left its things out of the targets.
		it("offers a thing from above as a target once the reader's Share there is known", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport });
			try {
				const lab = await w.workspace("Lab", w.team);
				const above = await w.thing("Above", { kind: NotesKind.name });
				await w.probe("share", { w: lab });
				await holder(w);
				await openInvite(w);
				await press(w, "[data-things-invite-target]");
				await w.shows(`[data-things-pick-sheet="target"] [data-things-pick="${above}"]`);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
		// ERNDL-1699: a configuration thing (no view of its own) is shared through its place, never invited to.
		it("offers no thing whose kind's face shows no Share", async () => {
			const w = await pageWorld({
				as: "owner",
				viewport,
				plugins: ["test/plugins/things-probe", "test/plugins/chrome-kinds"],
			});
			try {
				const plan = await w.thing("Plan", { kind: NotesKind.name });
				const tag = await w.thing("Tag", { kind: ids.kind("p4-test-chrome-kinds.tag") });
				await w.probe("share");
				await holder(w);
				await openInvite(w);
				await press(w, "[data-things-invite-target]");
				await w.shows(`[data-things-pick-sheet="target"] [data-things-pick="${plan}"]`);
				assert.ok(
					await w.gone(`[data-things-pick-sheet="target"] [data-things-pick="${tag}"]`),
					"no invite to a configuration thing",
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("keeps a note typed at once after it opens", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				await w.probe("share");
				await holder(w);
				// The field takes the focus the moment it appears, as a tap while the sheet opens does: before the
				// frame's own focus move, which must leave it there.
				await w.page.browser.evaluate(`void new MutationObserver((_, observer) => {
					const field = document.querySelector("[data-things-invite-note]");
					if (field === null) return;
					field.focus();
					observer.disconnect();
				}).observe(document.body, { childList: true, subtree: true })`);
				await openInvite(w);
				await w.page.browser.call("Input.insertText", { text: "Kim" });
				await w.page.browser.wait(`document.querySelector("[data-things-invite-note]").value === "Kim"`);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}
