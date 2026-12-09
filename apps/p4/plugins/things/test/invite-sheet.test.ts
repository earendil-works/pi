// The invite sheet on rows (`invite-dialog.tsx`, target §10, §18) and Share's open links as rows (`link-rows.tsx`) in
// a browser, on the real store, at both widths: the role picked (Admin too, with its warning for a link of more than
// one use), To (this place or one thing here, in its sheet), uses (one, a number, unlimited), how long it is valid, the
// group (in its sheet), the preview per thing (a thing living here at the rung, one from above at most Participant:
// Pi's Defaults read only for an Editor link; what the group gives), the link redeemed as chosen; the open links' rows
// and their sheets with their facts and the people who came through each, Revoke removing them too or leaving them; a
// note typed at once as the sheet opens is kept. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PersonId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { partyKey } from "../contract.ts";
import { onEveryPage, type PageWorld, pageWorld } from "./page-world.ts";
import { holder, pick, press, reads } from "./share-page.ts";

/** The preview's lines, each its text. */
function previewLines(w: PageWorld): Promise<readonly string[]> {
	return w.page.browser.evaluate<string[]>(
		`[...document.querySelectorAll("[data-things-invite-preview-line]")].map((e) => e.textContent)`,
	);
}

/** Opens the invite sheet from Share (its Invite link row). */
async function openInvite(w: PageWorld): Promise<void> {
	await press(w, "[data-things-invite-open]");
	await w.page.browser.settled("[data-things-invite]");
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

/** Makes the link as the sheet stands and answers its secret (the URL's fragment). */
async function makeLink(w: PageWorld): Promise<string> {
	await press(w, "[data-things-invite-go]");
	await w.page.browser.wait(
		`document.querySelector("[data-things-invite-url]")?.value.includes("/_p4/sign-in/invite/#")`,
	);
	const url = await w.page.browser.evaluate<string>(`document.querySelector("[data-things-invite-url]").value`);
	return url.slice(url.indexOf("#") + 1);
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
							kind: ids.kind("p4.sessions.defaults"),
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
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const plan = await w.thing("Plan");
				await w.thing("Other");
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
				assert.match(row, /Admin · 0 of 3 · expires within the hour/);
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
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const plan = await w.thing("Plan");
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
			const w = await pageWorld({ as: "owner", viewport });
			try {
				const lab = await w.workspace("Lab", w.team);
				const above = await w.thing("Above");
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

		// Astra, step 3 round 1, must 4 (roles brief §7): a session's invite says where its agent works.
		it("says, for a session, the machines its agent works on, apart from the newcomer's own", async () => {
			const w = await pageWorld({
				as: "admin",
				viewport,
				plugins: ["test/plugins/things-probe", "test/plugins/box-machine"],
			});
			try {
				const chat = await w.workspace("Chat", w.team, ids.kind("p4.sessions.session"));
				const kind = ids.kind("p4-test-box-machine.box");
				await w.thing("Box", { workspace: chat, kind });
				const idle = await w.thing("No work", { workspace: chat, kind });
				await w.role({ kind: "agent", session: ids.session(chat) }, "none", { workspace: chat, thing: idle });
				await w.thing("Plan", { workspace: chat });
				await w.probe("share", { w: chat });
				await holder(w);
				await openInvite(w);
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

describe("Share on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("share", async (w, role) => {
		const leo = `person/${await w.person("Leo")}`;
		await w.probe("share");
		// Every reader present sees every row (anyone with a role sees the people list), the owners' marked.
		await w.shows(`[data-things-share] [data-things-share-row="${leo}"]`);
		const owner = `person/${(await w.store((store, ctx) => store.machineOwner({}, ctx))).person}`;
		await reads(w, owner, "Owner · from Pi");
		if (role !== "owner" && role !== "admin") {
			assert.ok(await w.gone("[data-things-invite-open]"));
			return;
		}
		await openInvite(w);
		// No note: the newcomer names themself.
		await makeLink(w);
	});
});
