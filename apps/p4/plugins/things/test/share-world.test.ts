// Share against the World's answers (ERNDL-1503 step 3, review round 1: Astra's musts 2, 5-7 and shoulds, Opus's S3,
// S4, M2), in a browser on the real store at both widths: a thing from above a reader is Admin on by a row of their own
// shares from here (Invite, Add people, role menus); Why? names the rung a capped row was set to and every kind of
// setter; Private names only those the World says stop coming in; a party no page of here admits is plain text; Use
// inherited only over a row of the party's own; Revoke's question follows the live link; More roles offers an agents'
// role on an agents' row only; rows from above are greyed; a phone's targets are 48 px. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PersonId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { partyKey } from "../contract.ts";
import { type PageWorld, pageWorld } from "./page-world.ts";
import { person, press, rowOf, why } from "./share-page.ts";

/** Waits for Share drawn with a Share holder's controls and its links (each moves the rows as it comes). */
async function holder(w: PageWorld): Promise<void> {
	await w.shows("[data-things-share-ready] [data-things-add-people]");
	await w.shows("[data-things-share-ready] [data-things-links]");
}

/** The smallest width and height among `selector`'s elements, each as `selector WxH`. */
const SIZES = (selector: string) =>
	`[...document.querySelectorAll(${JSON.stringify(selector)})].map((e) => { const r = e.getBoundingClientRect(); return ${JSON.stringify(selector)} + " " + Math.round(r.width) + "x" + Math.round(r.height); })`;

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`Share against the World (${form})`, { skip: BROWSER_SKIP }, () => {
		it("shares a thing from above its reader is Admin on by a row of theirs (Astra 2)", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const remote = await w.thing("Remote", { workspace: w.pi });
				await w.role(w.party, "admin", { workspace: w.pi, thing: remote });
				const kim = await w.person("Kim");
				await w.probe("share-thing", { t: remote });
				await holder(w);
				await w.shows("[data-things-invite-open]");
				await w.shows(`[data-things-role-menu="${partyKey(person(kim))}"]`);
				// The invite's targets offer it too.
				await press(w, "[data-things-invite-open]");
				await press(w, "[data-things-invite-target]");
				await w.shows(`[data-things-invite-target-item="${remote}"]`);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("says why with the rung that was set where a thing from above caps it, and each kind of setter (Astra 6, Opus S3)", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const remote = await w.thing("Remote", { workspace: w.pi });
				const kim = await w.person("Kim");
				const chat = await w.workspace("Chat", w.team, ids.kind("p4.sessions.session"));
				const lab = await w.workspace("Lab", w.pi);
				const [gone, named, unnamed] = await w.store(async (store, ctx) => {
					const made: PersonId[] = [];
					for (const name of ["Gone", "Named", "Unnamed"])
						made.push(
							await store.createPerson(
								{ name, madeBy: { kind: "plugin", plugin: ids.plugin("test.maker") } },
								ctx,
							),
						);
					const set = (who: (typeof made)[number], by: Parameters<typeof store.setRole>[0]["by"]) =>
						store.setRole(
							{ workspace: w.team, party: person(who), role: "viewer", source: { kind: "manual" }, by },
							ctx,
						);
					await set(made[0]!, { kind: "person", person: ids.person("someone-gone") });
					await set(made[1]!, { kind: "agent", session: ids.session(chat) });
					await set(made[2]!, { kind: "agent", session: ids.session(lab) });
					return made;
				});
				// Anna is Admin at Team, not on Pi's thing: its Share is read only here.
				await w.probe("share-thing", { t: remote });
				await w.shows(`[data-things-share-ready] [data-things-why="${partyKey(person(kim))}"]`);
				assert.equal(
					await why(w, partyKey(person(kim))),
					"Editor, set at Team by the plugin test.maker, limited to Participant here",
				);
				await w.probe("share");
				await holder(w);
				assert.equal(await why(w, partyKey(person(gone!))), "Viewer, set here by someone removed");
				assert.equal(await why(w, partyKey(person(named!))), "Viewer, set here by Chat");
				assert.equal(await why(w, partyKey(person(unnamed!))), "Viewer, set here by an agent");
				await w.probe("share", { w: chat });
				await holder(w);
				assert.equal(
					await why(w, partyKey({ kind: "agent", session: ids.session(chat) })),
					"Editor, set here by the system, as this session's own agents",
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("lists before Private only those the World says stop coming in: a group row here keeps a member (Astra 5)", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const kim = await w.person("Kim", w.pi);
				const leo = await w.person("Leo", w.pi);
				const crew = await w.store((s, c) => s.makeWorkspaceGroup({ workspace: w.team, name: "Crew" }, c));
				await w.store((s, c) => s.addToGroup({ group: crew, person: kim, source: { kind: "manual" } }, c));
				await w.role({ kind: "group", group: crew }, "viewer");
				await w.probe("share");
				await holder(w);
				await press(w, "[data-things-private]");
				await w.shows("[data-things-private-confirm] [data-things-private-go]:not([disabled])");
				const leaving = await w.page.browser.evaluate<string[]>(
					`[...document.querySelectorAll("[data-things-private-leaving]")].map((e) => e.getAttribute("data-things-private-leaving"))`,
				);
				assert.deepEqual(leaving, [partyKey(person(leo))], "Kim stays through Crew; Leo stops");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("shows as text a party no page of here admits: a guest of one thing, a link's newcomer to one thing (Astra 7)", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const plan = await w.thing("Plan");
				const guest = await w.store(async (s, c) => {
					const { link } = await s.createInvite(
						{
							workspace: w.team,
							target: plan,
							role: "viewer",
							uses: "unlimited",
							by: person(w.page.as.person),
						},
						c,
					);
					const made = await s.redeemInvite({ link, name: "Guest" }, c);
					if (made.kind !== "made") throw new Error(made.kind);
					return made.person;
				});
				await w.probe("share-thing", { t: plan });
				await holder(w);
				const name = `[data-things-share-name="${partyKey(person(guest))}"]`;
				await w.shows(name);
				assert.equal(
					await w.page.browser.evaluate(`document.querySelector(${JSON.stringify(name)}).tagName`),
					"SPAN",
				);
				await w.shows(`[data-things-link-person="${guest}"]`);
				assert.notEqual(
					await w.page.browser.evaluate(`document.querySelector('[data-things-link-person="${guest}"]').tagName`),
					"BUTTON",
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("offers Use inherited only over a row of the party's own here (Astra should 1)", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const kim = await w.person("Kim", w.pi);
				await w.role(person(kim), "viewer", { workspace: w.pi });
				const crew = await w.store((s, c) => s.makeWorkspaceGroup({ workspace: w.team, name: "Crew" }, c));
				await w.store((s, c) => s.addToGroup({ group: crew, person: kim, source: { kind: "manual" } }, c));
				await w.role({ kind: "group", group: crew }, "editor");
				await w.probe("share");
				await holder(w);
				const key = partyKey(person(kim));
				await press(w, `[data-things-role-menu="${key}"]`);
				await w.shows(`[data-things-role-popup="${key}"] [data-things-role-choice="remove"]`);
				assert.ok(await w.gone(`[data-things-role-popup="${key}"] [data-things-role-choice="inherit"]`));
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("asks Revoke's question of the live link: someone coming through it meanwhile joins it (Astra should 2)", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const { link, invite } = await w.store((s, c) =>
					s.createInvite(
						{
							workspace: w.team,
							role: "viewer",
							uses: "unlimited",
							by: person(w.page.as.person),
						},
						c,
					),
				);
				await w.probe("share");
				await holder(w);
				await press(w, `[data-things-link-revoke="${invite}"]`);
				await w.shows(`[data-things-revoke="${invite}"]`);
				assert.ok(await w.gone("[data-things-revoke-remove]"), "nobody came through it yet");
				await w.store((s, c) => s.redeemInvite({ link, name: "Kim" }, c));
				await w.shows("[data-things-revoke-remove]");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("offers an agents' plugin role on an agents' row only (Astra should 3)", async () => {
			const w = await pageWorld({
				as: "admin",
				viewport,
				plugins: ["test/plugins/things-probe", "test/plugins/agent-kit"],
			});
			try {
				await w.thing("Kit", { kind: ids.kind("p4-test-agent-kit.kit") });
				const chat = await w.workspace("Chat", w.pi, ids.kind("p4.sessions.session"));
				const agents = { kind: "agent", session: ids.session(chat) } as const;
				await w.role(agents, "participant");
				await w.probe("share");
				await holder(w);
				const operator = '[data-things-role-choice="extra:p4-test-agent-kit.operator"]';
				await press(w, `[data-things-role-menu="${partyKey(agents)}"]`);
				await w.shows(`[data-things-role-popup="${partyKey(agents)}"] ${operator}`);
				await w.page.browser.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
				await w.page.browser.wait(`document.querySelector("[data-things-role-popup]") === null`);
				const kim = partyKey(person(await w.person("Kim")));
				await press(w, `[data-things-role-menu="${kim}"]`);
				await w.shows(`[data-things-role-popup="${kim}"] [data-things-role-choice="remove"]`);
				assert.ok(
					await w.gone(`[data-things-role-popup="${kim}"] ${operator}`),
					"no agents' role on a person's row",
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("greys a row from above, its name and controls too (Opus S4)", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const leo = partyKey(person(await w.person("Leo", w.pi)));
				const kim = partyKey(person(await w.person("Kim")));
				await w.probe("share");
				await holder(w);
				const opacity = (key: string) =>
					w.page.browser.evaluate<number>(
						`Number(getComputedStyle(document.querySelector(${JSON.stringify(rowOf(w.team, key))})).opacity)`,
					);
				assert.ok((await opacity(leo)) < 1, "Leo's row from Pi is greyed");
				assert.equal(await opacity(kim), 1, "Kim's row here is not");
			} finally {
				await w.close();
			}
		});
	});
}

describe("Share's phone targets (Opus M2)", { skip: BROWSER_SKIP }, () => {
	it("are 48 px each way: names, Why?, role menus, Add people, links' buttons, the sheets' segments and No group", async () => {
		const w = await pageWorld({ as: "admin", viewport: PHONE });
		try {
			await w.person("Kim");
			const crew = await w.store((s, c) => s.makeWorkspaceGroup({ workspace: w.team, name: "Crew" }, c));
			const { link } = await w.store((s, c) =>
				s.createInvite(
					{
						workspace: w.team,
						role: "viewer",
						uses: "unlimited",
						by: person(w.page.as.person),
					},
					c,
				),
			);
			await w.store((s, c) => s.redeemInvite({ link, name: "Ben" }, c));
			await w.probe("share");
			await holder(w);
			const measured: string[] = [];
			const measure = async (selector: string) =>
				measured.push(...(await w.page.browser.evaluate<string[]>(SIZES(selector))));
			for (const selector of [
				"[data-things-share-name]",
				"[data-things-why]",
				"[data-things-role-menu]",
				"[data-things-add-people]",
				"[data-things-link-person]",
				"[data-things-link-revoke]",
			])
				await measure(selector);
			await press(w, "[data-things-invite-open]");
			await w.page.browser.settled("[data-sheet-frame]");
			await press(w, `[data-things-pick="${partyKey({ kind: "group", group: crew })}"]`);
			await w.shows("[data-things-invite-group-chosen]");
			for (const selector of [
				"[data-things-invite-role]",
				"[data-things-invite-uses]",
				"[data-things-invite-group] button",
			])
				await measure(selector);
			const small = measured.filter((each) => {
				const [w, h] = each
					.slice(each.lastIndexOf(" ") + 1)
					.split("x")
					.map(Number);
				return w! < 48 || h! < 48;
			});
			assert.deepEqual(small, [], "every target 48 px each way");
		} finally {
			await w.close();
		}
	});
});
