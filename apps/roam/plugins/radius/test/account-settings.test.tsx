// Global → Radius (`account-settings.tsx`) in a page of its own on the real server, signed in to a stand-in
// Radius, for whom it is read only: an Admin who is no owner is
// told that only the owner signs in, and sees the machines (one in Pi, one deleted there) and the switches, offering
// none of them; seen from Team, a place below Pi, the things plugin's Settings face draws it read only for the owner
// too (the sign-in, the machines, the switches; no sign-out, sign-in, owner's note, Add a machine or Add to Pi), and
// "Edit where it lives" links to it in Pi. A switch a lock from the config files fixes is read only for the owner too,
// with the lock's words; the others stay offered. The owner's sign-in and sign-out, the switches, the machines and
// the linked provider on the real server: `web.test.ts` (ERNDL-1768).
// roam-test: server plugins/radius/test/radius-fixture.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { PortsKind } from "@earendil-works/pi-roam/v1/ports";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { Settings } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { ORGANIZATION_NAME, USER } from "../../../test/radius-names.ts";
import { BY, gone, present } from "../../../test/world-page.tsx";
import { RadiusAccount } from "../contract.ts";
import { type AccountOptions, AccountPart, accountPage, callsOf, ownerElsewhere, readOnly } from "./account-world.tsx";
import { type AtRadius, deletedByHand, radiusLists, signedIn } from "./radius-case.node.ts";

/** Two machines Radius lists: one in Pi, one deleted there by hand. */
const KEPT: AtRadius = { serverId: "00000000-0000-0000-0000-000000000001", name: "Build box", status: "online" };
const DELETED: AtRadius = { serverId: "00000000-0000-0000-0000-000000000002", name: "Old laptop", status: "online" };

/** The page, signed in, with both machines. */
const withMachines = (options: Pick<AccountOptions, "owner" | "viewport">) =>
	accountPage({
		...options,
		signIn: signedIn,
		before: async () => {
			await radiusLists([KEPT, DELETED]);
			await deletedByHand(DELETED.serverId);
		},
	});

/** The switches the owner alone turns. */
const SWITCHES = ["[data-radius-models]", "[data-radius-tools]", "[data-radius-sync]"];

/** Waits until both machines show as the sync left them in Pi. */
async function bothMachines(): Promise<void> {
	for (const [row, inPi] of [
		[KEPT, "made"],
		[DELETED, "deleted"],
	] as const)
		await present(`[data-radius-machine="${row.serverId}"] [data-radius-in-pi="${inPi}"]`);
}

describe("Global → Radius under a lock from the config files", () => {
	it("draws the switch a lock fixes read only for the owner, with the lock's words; the others stay offered", async () => {
		const { page, at } = await accountPage({ owner: true, signIn: signedIn, locked: { models: true } });
		page.render(<AccountPart {...at} />);
		assert.equal((await present("[data-radius-locked]")).textContent, "Set by device policy");
		await page.loaded();
		await waitFor(() =>
			assert.deepEqual(
				["[data-radius-models]", "[data-radius-tools]", "[data-radius-sync]", "[data-radius-remote]"].map(readOnly),
				[true, false, false, false],
			),
		);
	});
});

describe("Global → Radius, models and tools", () => {
	it("keeps the saved switches and puts each failure by the switch that tried to save", async () => {
		const { page, at } = await accountPage({
			owner: true,
			signIn: signedIn,
			before: async (at) => void (await ownerElsewhere(at, "setTools", { on: false })),
		});
		page.render(<AccountPart {...at} />);
		await page.screen.findByText("Add Radius models to Pi");
		await page.loaded();
		const models = page.calls.hold(RadiusAccount.contract, "setModels");
		page.calls.refuse(RadiusAccount.contract, "setTools", new Error("Tools failed."));
		await page.user.click(await page.screen.findByText("Add Radius models to Pi"));
		await models.made;
		await waitFor(() => assert.ok(readOnly("[data-radius-models]")));
		assert.ok(!readOnly("[data-radius-tools]"));
		await page.user.click(page.screen.getByText("Add Radius tools to Pi"));
		await page.screen.findByText("Tools failed.");
		models.refuse(new Error("Models failed."));
		await page.screen.findByText("Models failed.");
		for (const [key, checked, error] of [
			["models", "true", "Models failed."],
			["tools", "false", "Tools failed."],
		] as const) {
			const control = document.querySelector(`[data-radius-${key}]`)!;
			assert.equal(control.getAttribute("aria-checked"), checked);
			assert.equal(control.closest("ul")?.nextElementSibling?.textContent, error);
		}
		assert.deepEqual(callsOf(page), [
			{ method: "setModels", args: { on: false } },
			{ method: "setTools", args: { on: true } },
		]);
	});
});

describe("Global → Radius, read only", () => {
	it("links to This device's port forwards only while they are readable, even signed out", async () => {
		// A Participant of Pi, who reads its things, with Manage on the Radius thing.
		let ports: ThingId | undefined;
		let device: ThingId | undefined;
		const { page, at } = await accountPage({
			owner: false,
			before: async (at, { pi, role, things }) => {
				const seeded = await things.placesIn(pi);
				ports = seeded.find(({ kind }) => kind === PortsKind.name)!.thing;
				device = seeded.find(({ kind }) => kind === ThisDevice.name)!.thing;
				await role(pi, "participant");
				await role(pi, "admin", { thing: at.thing });
			},
			reader: "none",
		});
		page.render(<AccountPart {...at} />);
		const link = await page.screen.findByRole("link", { name: "Port forwards" });
		assert.equal(link.getAttribute("href"), `/at/w/${page.pi}/t/${device}/settings`);
		assert.ok(page.screen.queryByText("Remote access") === null, "no heading for the link alone");
		const reader = { workspace: page.pi, thing: ports!, party: { kind: "person", person: page.person } } as const;
		const shutOut = () => page.things.setRole({ ...reader, role: "none", source: BY, by: BY });
		await shutOut();
		await waitFor(() => assert.ok(page.screen.queryByRole("link", { name: "Port forwards" }) === null));
		await page.things.unsetRole(reader);
		await page.screen.findByRole("link", { name: "Port forwards" });
		await shutOut();
		await waitFor(() => assert.ok(page.screen.queryByRole("link", { name: "Port forwards" }) === null));
		await present("[data-radius-owner-only]");
	});

	it("tells an Admin who is no owner that only the owner signs in", async () => {
		const { page, at } = await accountPage({ owner: false });
		page.render(<AccountPart {...at} />);
		await present("[data-radius-owner-only]");
		await page.loaded();
		assert.ok(document.querySelector("[data-providers-start]") === null, "no sign-in");
	});

	it("shows an Admin who is no owner the machines and the switches, offering none of them", async () => {
		const { page, at } = await withMachines({ owner: false });
		page.render(<AccountPart {...at} />);
		await bothMachines();
		await page.loaded();
		assert.ok(document.querySelector("[data-radius-add]") === null, "no Add it back");
		assert.ok(document.querySelector("[data-radius-enroll]") === null, "no Add a machine");
		for (const each of SWITCHES) assert.ok(readOnly(each), `${each} read only`);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";
		it(`shows the owner its state read only from a place below Pi, and opens it where it lives (${look})`, async () => {
			const { page, at } = await withMachines({ owner: true, viewport });
			page.render(<Settings target={{ kind: "thing", workspace: page.team, thing: at.thing }} />);
			await present("[data-things-thing-settings='above']:not([data-drawing])");
			const account = await present('[data-radius-account="signedIn"]');
			assert.equal((await present("[data-radius-signed-in]")).textContent, `${USER} (${ORGANIZATION_NAME})`);
			assert.doesNotMatch(account.textContent ?? "", /http/, "no gateway URL");
			await bothMachines();
			await page.loaded();
			for (const each of SWITCHES) assert.ok(readOnly(each), `${each} read only`);
			for (const absent of [
				"[data-radius-sign-out]",
				"[data-providers-start]",
				"[data-radius-owner-only]",
				"[data-radius-enroll]",
				"[data-radius-add]",
			])
				await gone(absent);
			// A link: the base's one listener takes its click as one history step (`test/follow-links.test.ts`).
			assert.equal(
				(await present("[data-things-where-it-lives]")).getAttribute("href"),
				`/at/w/${page.pi}/t/${at.thing}/settings`,
				"Edit where it lives opens it in Pi",
			);
		});
	}
});
