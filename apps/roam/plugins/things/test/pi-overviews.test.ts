// This Pi's All people (`pi-overviews.tsx`, target §10, §20 "This Pi") in a browser for an owner, on the real store and
// the sign-in plugin. At a phone's width: everyone in the Pi with their roles and sign-ins; a person's sheet with their
// roles by place, End sign-ins and Remove from this Pi, each through its question; an owner's sheet without them, their
// roles words that remove nothing; a link's Revoke naming who leaves the Pi with it; a person's page with an owner's
// acts. At both widths: Make owner and Remove as owner, each through its question naming the person, live, none on one's
// own row, the machine's owner's a line saying they stay one, the question gone with the reader's flag; This Pi's group
// coming and going live on the open page of a person made an owner; a person's role rows hold no place, a role's
// question holds its own. in a component test (`pi-overviews.component.test.tsx`): the desktop's runs of the phone's
// cases. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PersonId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SignInFlow, SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	BROWSER_SKIP,
	ids,
	owner as machineOwner,
	type PageWorld,
	pageWorld,
	SHOTS,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";

import { press, THINGS_PROBE } from "../../../test/page-tools.ts";

/** The widths the sheets are checked at: a phone and a desktop. */
const PHONE: Viewport = { width: 400, height: 860, phone: true };
const DESKTOP: Viewport = { width: 1300, height: 900, phone: false };

/** Issues `count` sign-ins for `person` through the sign-in plugin. */
async function signIn(w: PageWorld, person: PersonId, name: string, count: number): Promise<void> {
	await w.page.server.host.root(async (ctx) => {
		const signIns = await ctx.get(SignIns, {});
		for (let i = 0; i < count; i++)
			await signIns.issue(
				{ person, name, provider: "invite", subject: person, label: "Chrome · Android", kind: "browser" },
				ctx,
			);
		return null;
	}, context);
}

/** Opens Pi's Settings face and All people from This Pi. */
async function openAllPeople(w: PageWorld): Promise<void> {
	await w.probe("settings", { w: w.pi });
	await w.shows("[data-things-all-people-open]");
	await press(w, "[data-things-all-people-open]");
	await w.shows("[data-things-all-people] [data-things-all-person]");
}

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`All people (${form})`, { skip: BROWSER_SKIP }, () => {
		it("revokes a synced person's direct grants across Pi and keeps their explicit exclusions", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport });
			try {
				await w.page.server.host.root(async (ctx) => {
					const flow = await ctx.get(SignInFlow, {});
					await flow.syncPeople(
						{
							source: { plugin: ids.plugin("pi.radius"), provider: "radius", scope: "example" },
							members: [{ subject: "sam", name: "Sam" }],
						},
						ctx,
					);
					return null;
				}, context);
				const sam = await w.store(async (store, ctx) =>
					(await store.persons(ctx)).find(({ name }) => name === "Sam"),
				);
				assert.ok(sam);
				const party = { kind: "person", person: sam.person } as const;
				const plan = await w.thing("Plan", { kind: DocumentKind.name, workspace: w.team });
				await w.role(party, "participant", { workspace: w.pi });
				await w.role(party, "editor", { workspace: w.team });
				await w.role(party, "viewer", { workspace: w.team, thing: plan });
				const excluded = await w.workspace("Excluded", w.pi);
				await w.role(party, "none", { workspace: excluded });
				await openAllPeople(w);
				await press(w, `[data-things-all-person="${sam.person}"]`);
				const sheet = `[data-things-person-sheet="${sam.person}"]`;
				const revoke = `[data-things-person-revoke="${sam.person}"]`;
				await w.shows(revoke);
				// Revoke is already there while the sheet still names the plugin by id, before PluginInfo answers.
				await w.page.browser.wait(`document.querySelector('${sheet}')?.textContent.includes("Managed by Radius")`);
				assert.ok(await w.gone("[data-things-person-remove]"));
				await press(w, revoke);
				const confirm = `[data-things-revoke-person-access="${sam.person}"]`;
				await w.shows(confirm);
				assert.match(await w.page.browser.text(confirm), /still have access through groups/);
				await press(w, `${confirm} [data-things-confirm-go]`);
				await w.page.browser.wait(`document.querySelector(${JSON.stringify(confirm)}) === null`);
				await w.page.browser.wait(`document.querySelector(${JSON.stringify(revoke)}) === null`);
				await w.shows(sheet);
				const roles = await w.store((store, ctx) => store.rolesOf(party, ctx));
				assert.deepEqual(
					roles.map(({ at, role }) => ({ at, role })),
					[{ at: excluded, role: "none" }],
				);
				await w.role(party, "viewer", { workspace: w.team });
				await w.shows(revoke);
				assert.ok(await w.gone(confirm), "a new grant does not reopen the confirmation");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// The desktop's run: `pi-overviews.component.test.tsx`.
		if (viewport.phone)
			it("lists everyone; a person's sheet removes them from the Pi", async () => {
				const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport });
				try {
					const family = await w.workspace("Family", w.pi);
					const plan = await w.thing("Holiday plan", { kind: DocumentKind.name, workspace: family });
					const leo = await w.person("Leo");
					await w.role({ kind: "person", person: leo }, "viewer", { workspace: family, thing: plan });
					const kids = await w.group("Kids", family);
					await w.store((s, ctx) => s.addToGroup({ group: kids, person: leo, source: { kind: "manual" } }, ctx));
					const kim = await w.person("Kim", family);
					await signIn(w, kim, "Kim", 2);
					await openAllPeople(w);
					await w.page.browser.wait(
						`document.querySelector('[data-things-all-person="${kim}"]')?.textContent.includes("2 sign-ins")`,
					);
					await w.page.browser.screenshot(`${SHOTS}/all-people-${viewport.width}.png`);
					await press(w, `[data-things-all-person="${kim}"]`);
					await w.shows(`[data-things-person-sheet="${kim}"] [data-things-person-end]`);
					await w.page.browser.screenshot(`${SHOTS}/person-sheet-kim-${viewport.width}.png`);
					await press(w, `[data-things-person-end="${kim}"]`);
					await w.shows(`[data-things-end-sign-ins="${kim}"]`);
					await w.page.browser.screenshot(`${SHOTS}/person-end-${viewport.width}.png`);
					await press(w, "[data-things-confirm-go]");
					await w.page.browser.wait(`document.querySelector("[data-things-end-sign-ins]") === null`);
					await w.page.browser.wait(
						`document.querySelector('[data-things-person-sign-ins]')?.dataset.thingsPersonSignIns === "0"`,
					);
					// Back closes the stack of sheets (one history entry): All people opens again.
					await w.page.browser.back();
					await w.page.browser.wait(`document.querySelector("[data-things-person-sheet]") === null`);
					await press(w, "[data-things-all-people-open]");
					await press(w, `[data-things-all-person="${leo}"]`);
					await w.shows(`[data-things-person-sheet="${leo}"] [data-things-person-remove]`);
					await w.page.browser.screenshot(`${SHOTS}/person-sheet-${viewport.width}.png`);
					await press(w, `[data-things-person-remove="${leo}"]`);
					await w.shows(`[data-things-remove-person="${leo}"]`);
					await w.page.browser.screenshot(`${SHOTS}/person-remove-${viewport.width}.png`);
					await press(w, "[data-things-confirm-go]");
					await w.page.browser.wait(`document.querySelector('[data-things-all-person="${leo}"]') === null`);
					await w.page.browser.wait(`document.querySelector("[data-things-person-sheet]") === null`);
					const owner = w.page.as.person;
					await press(w, `[data-things-all-person="${owner}"]`);
					await w.shows(`[data-things-person-sheet="${owner}"]`);
					assert.ok(await w.gone("[data-things-person-remove]"), "an owner is not removed");
					// Nor any role of theirs: their rows are words, holding no place's Share (an owner reads Pi's).
					const ownerRole = `[data-things-person-sheet="${owner}"] [data-things-person-role="${w.pi}/"]`;
					await w.page.browser.settled(`[data-things-person-sheet="${owner}"]`);
					await w.shows(ownerRole);
					assert.equal(
						await w.page.browser.evaluate(`document.querySelector('${ownerRole}').tagName`),
						"DIV",
						"an owner's roles remove nothing",
					);
					await w.page.browser.screenshot(`${SHOTS}/person-owner-${viewport.width}.png`);
					assert.deepEqual(w.page.browser.errors, []);
				} finally {
					await w.close();
				}
			});

		it("makes a person an owner and removes them as one from their sheet, live; none on one's own row", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport });
			try {
				const kim = await w.person("Kim");
				const sheet = `[data-things-person-sheet="${kim}"]`;
				await openAllPeople(w);
				await press(w, `[data-things-all-person="${kim}"]`);
				await w.shows(`${sheet} [data-things-person-owner="make"]`);
				await w.page.browser.screenshot(`${SHOTS}/person-make-owner-${viewport.width}.png`);
				await press(w, `${sheet} [data-things-person-owner="make"]`);
				await w.shows(`[data-things-set-owner="make"]`);
				const asked = await w.page.browser.evaluate<string>(
					`document.querySelector('[data-things-set-owner="make"]').textContent`,
				);
				assert.ok(asked.includes("Make Kim an owner?"), "the question names the person");
				assert.ok(asked.includes("including its sign-ins and keys"), "and says what it grants");
				await w.page.browser.screenshot(`${SHOTS}/person-make-owner-ask-${viewport.width}.png`);
				await press(w, "[data-things-confirm-go]");
				await w.page.browser.wait(`document.querySelector("[data-things-set-owner]") === null`);
				await w.shows(`${sheet} [data-things-person-owner="remove"]`);
				await w.page.browser.wait(
					`document.querySelector('[data-things-all-person="${kim}"]')?.textContent.includes("Owner")`,
				);
				assert.ok(await w.gone(`${sheet} [data-things-person-remove]`), "an owner is not removed from the Pi");
				await press(w, `${sheet} [data-things-person-owner="remove"]`);
				await w.shows(`[data-things-set-owner="remove"]`);
				await w.page.browser.screenshot(`${SHOTS}/person-remove-owner-ask-${viewport.width}.png`);
				await press(w, "[data-things-confirm-go]");
				await w.shows(`${sheet} [data-things-person-owner="make"]`);
				await w.shows(`${sheet} [data-things-person-remove]`);
				await w.page.browser.escape();
				await w.page.browser.wait(`document.querySelector("[data-things-person-sheet]") === null`);
				const own = `[data-things-person-sheet="${w.page.as.person}"]`;
				await press(w, `[data-things-all-person="${w.page.as.person}"]`);
				await w.page.browser.settled(own);
				assert.ok(await w.gone(`${own} [data-things-person-owner]`), "no act on one's own row");
				assert.ok(await w.gone(`${own} [data-things-machine-owner]`));
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("shows another owner the machine's owner staying one; their question goes with their own flag", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const me = w.page.as.person;
				await w.store((s, ctx) => s.setOwner({ person: me, owner: true }, ctx));
				const machine = (await machineOwner(w.page.server, context)).person;
				const leo = await w.person("Leo");
				await openAllPeople(w);
				await press(w, `[data-things-all-person="${machine}"]`);
				await w.shows(`[data-things-person-sheet="${machine}"] [data-things-machine-owner]`);
				assert.ok(await w.gone("[data-things-person-owner]"), "no act on the machine's owner");
				await w.page.browser.screenshot(`${SHOTS}/person-machine-owner-${viewport.width}.png`);
				await w.page.browser.escape();
				await w.page.browser.wait(`document.querySelector("[data-things-person-sheet]") === null`);
				await press(w, `[data-things-all-person="${leo}"]`);
				await press(w, `[data-things-person-sheet="${leo}"] [data-things-person-owner="make"]`);
				await w.shows(`[data-things-set-owner="make"]`);
				// Taken off as owner while asking: All people denies them, and the question goes with the sheet.
				await w.store((s, ctx) => s.setOwner({ person: me, owner: false }, ctx));
				await w.page.browser.wait(`document.querySelector("[data-things-set-owner]") === null`);
				await w.page.browser.wait(`document.querySelector("[data-things-person-sheet]") === null`);
			} finally {
				await w.close();
			}
		});

		it("draws This Pi for a person made an owner on their open page, and takes it away live", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const me = w.page.as.person;
				// Present at Pi through a group, so the face stays once the flag's own row there goes.
				const crew = await w.group("Crew", w.pi);
				await w.store((s, ctx) => s.addToGroup({ group: crew, person: me, source: { kind: "manual" } }, ctx));
				await w.probe("settings", { w: w.pi });
				await w.shows("[data-things-workspace-settings]");
				assert.ok(await w.gone("[data-things-all-people-open]"));
				await w.store((s, ctx) => s.setOwner({ person: me, owner: true }, ctx));
				await w.shows("[data-things-all-people-open]");
				await w.store((s, ctx) => s.setOwner({ person: me, owner: false }, ctx));
				await w.page.browser.wait(`document.querySelector("[data-things-all-people-open]") === null`);
				await w.shows("[data-things-workspace-settings]");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Page audit (things.md, "unbounded grant probes"): each role row held its place to know whether it removes.
		it("a person's roles hold no place until one is pressed: its question holds that one and removes it", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport });
			try {
				const leo = await w.person("Leo");
				const places: WorkspaceId[] = [];
				for (const name of ["Alpha", "Beta", "Gamma"]) {
					const place = await w.workspace(name, w.pi);
					await w.role({ kind: "person", person: leo }, "viewer", { workspace: place });
					places.push(place);
				}
				const [alpha] = places;
				const heldPlaces = async () =>
					(await w.holds()).filter(
						({ contract, params }) =>
							contract === "pi.things.workspace" && places.some((place) => params.includes(place)),
					);
				await w.recordFrames();
				await openAllPeople(w);
				await press(w, `[data-things-all-person="${leo}"]`);
				const role = `[data-things-person-sheet="${leo}"] [data-things-person-role="${alpha}/"]`;
				await w.shows(role);
				assert.deepEqual(await heldPlaces(), [], "no place held for its role row");
				await press(w, role);
				await w.shows(`[data-things-remove-role="${alpha}/"]`);
				assert.equal((await heldPlaces()).length, 1, "the question holds its place alone");
				await press(w, "[data-things-confirm-go]");
				await w.page.browser.wait(`document.querySelector(${JSON.stringify(role)}) === null`);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// The desktop's run: `pi-overviews.component.test.tsx`.
		if (viewport.phone)
			it("Revoke names who leaves the Pi with the link", async () => {
				const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport });
				try {
					const family = await w.workspace("Family", w.pi);
					const owner = w.page.as.person;
					const by = { kind: "person", person: owner } as const;
					const { link } = await w.store((s, ctx) =>
						s.createInvite(
							{ workspace: family, role: "participant", uses: "unlimited", note: "for the cousins", by },
							ctx,
						),
					);
					await w.store((s, ctx) => s.redeemInvite({ link, name: "Mia" }, ctx));
					const ann = await w.person("Ann");
					await w.store((s, ctx) => s.redeemInvite({ link, person: ann }, ctx));
					await w.probe("settings", { w: w.pi });
					await press(w, "[data-things-all-links-open]");
					await w.shows("[data-things-link]");
					await press(w, "[data-things-link]");
					await w.shows("[data-things-link-revoke]");
					await press(w, "[data-things-link-revoke]");
					await w.shows("[data-things-revoke-goes]");
					await w.page.browser.screenshot(`${SHOTS}/revoke-goes-${viewport.width}.png`);
					assert.deepEqual(w.page.browser.errors, []);
				} finally {
					await w.close();
				}
			});

		// The desktop's run: `pi-overviews.component.test.tsx`.
		if (viewport.phone)
			it("shows an owner the person's roles and acts on their page", async () => {
				const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport });
				try {
					const kim = await w.person("Kim");
					await w.probe("person", { p: kim });
					await w.shows(`[data-things-person-acts="${kim}"] [data-things-person-remove]`);
					await w.page.browser.screenshot(`${SHOTS}/person-page-${viewport.width}.png`);
					assert.deepEqual(w.page.browser.errors, []);
				} finally {
					await w.close();
				}
			});
	});
}
