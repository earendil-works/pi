// Global → Radius (`account-settings.tsx`) on page stand-ins, for whom it is read only: an Admin who is no owner is
// told that only the owner signs in, and sees the machines (one in Pi, one deleted there) and the switches, offering
// none of them; seen from Team, a place below Pi, the things plugin's Settings face draws it read only for the owner
// too (the sign-in, the machines, the switches; no sign-out, sign-in, owner's note, Add a machine or Add to Pi), and
// "Edit where it lives" links to it in Pi. A switch a lock from the config files fixes is read only for the owner too,
// with the lock's words; the others stay offered. The owner's sign-in and sign-out, the switches, the machines and
// the linked provider on the real server: `web.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { PortsKind } from "@earendil-works/pi-roam/v1/ports";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import { Settings } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { RadiusAccount, type RadiusMachineRow } from "../contract.ts";
import { AccountPart, account, accountPage, pi, Rows, readOnly, team } from "./account-stand-ins.tsx";

/** Machine `name` of the listing at Radius, `inPi` as the sync left it. */
const machine = (n: number, name: string, inPi: RadiusMachineRow["inPi"]): RadiusMachineRow => ({
	server: `00000000-0000-0000-0000-00000000000${n}`,
	name,
	status: "online",
	lastSeenAt: "2026-12-13T10:00:00Z",
	inPi,
});
const KEPT = machine(1, "Build box", "made");
const DELETED = machine(2, "Old laptop", "deleted");

/** The switches the owner alone turns. */
const SWITCHES = ["[data-radius-models]", "[data-radius-tools]", "[data-radius-sync]"];

/** Waits until both machines show as the sync left them in Pi. */
function bothMachines(): Promise<void> {
	return waitFor(() => {
		for (const [row, inPi] of [
			[KEPT, "made"],
			[DELETED, "deleted"],
		] as const)
			assert.ok(
				document.querySelector(`[data-radius-machine="${row.server}"] [data-radius-in-pi="${inPi}"]`) !== null,
				`${row.name} ${inPi}`,
			);
	});
}

describe("Global → Radius under a lock from the config files", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("draws the switch a lock fixes read only for the owner, with the lock's words; the others stay offered", async () => {
		page = await accountPage({ owner: true, locked: ["models"] });
		page.render(<AccountPart />);
		await waitFor(() => assert.ok(document.querySelector("[data-radius-locked]") !== null, "the lock's words"));
		assert.equal(document.querySelector("[data-radius-locked]")?.textContent, "Set by device policy");
		assert.deepEqual(
			["[data-radius-models]", "[data-radius-tools]", "[data-radius-sync]", "[data-radius-remote]"].map(readOnly),
			[true, false, false, false],
		);
		assert.deepEqual(page.errors, []);
	});
});

describe("Global → Radius, models and tools", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("keeps the saved switches and puts each failure by the switch that tried to save", async () => {
		const pending = Promise.withResolvers<null>();
		page = await accountPage({
			owner: true,
			answers: ({ method }) => {
				if (method === "setModels") return pending.promise;
				if (method === "setTools") throw new Error("Tools failed.");
				return undefined;
			},
		});
		page.render(<AccountPart />);
		await page.user.click(await page.screen.findByText("Add Radius models to Pi"));
		await waitFor(() => assert.ok(readOnly("[data-radius-models]")));
		assert.ok(!readOnly("[data-radius-tools]"));
		await page.user.click(page.screen.getByText("Add Radius tools to Pi"));
		await page.screen.findByText("Tools failed.");
		pending.reject(new Error("Models failed."));
		await page.screen.findByText("Models failed.");
		for (const [key, checked, error] of [
			["models", "true", "Models failed."],
			["tools", "false", "Tools failed."],
		] as const) {
			const control = document.querySelector(`[data-radius-${key}]`)!;
			assert.equal(control.getAttribute("aria-checked"), checked);
			assert.equal(control.closest("ul")?.nextElementSibling?.textContent, error);
		}
		assert.deepEqual(
			page.log.calls.map(({ method, args }) => ({ method, args })),
			[
				{ method: "setModels", args: { on: false } },
				{ method: "setTools", args: { on: true } },
			],
		);
		assert.deepEqual(page.errors, []);
	});
});

describe("Global → Radius, read only", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("links to Global Port forwards only while readable, even signed out", async () => {
		page = await accountPage({ owner: false, account: { status: "signedOut" } });
		const ports = ids.thing("ports", PortsKind);
		page.behavior.setThings(pi, [
			{ thing: account, kind: RadiusAccount.name, name: "Radius", ticks: ["manage"] },
			{ thing: ports, kind: PortsKind.name, name: "Port forwards", ticks: ["read"] },
		]);
		page.render(<AccountPart />);
		const link = await page.screen.findByRole("link", { name: "Port forwards" });
		assert.equal(link.getAttribute("href"), `/at/w/${pi}/t/${ports}/settings`);
		assert.ok(page.screen.queryByText("Remote access") === null, "no heading for the link alone");
		page.behavior.setTicks(ports, ["edit"]);
		await waitFor(() => assert.ok(page!.screen.queryByRole("link", { name: "Port forwards" }) === null));
		page.behavior.setTicks(ports, ["read"]);
		await page.screen.findByRole("link", { name: "Port forwards" });
		page.behavior.setTicks(ports, []);
		await waitFor(() => assert.ok(page!.screen.queryByRole("link", { name: "Port forwards" }) === null));
		assert.ok(document.querySelector("[data-radius-owner-only]") !== null);
		assert.deepEqual(page.errors, []);
	});

	it("tells an Admin who is no owner that only the owner signs in", async () => {
		page = await accountPage({ owner: false, account: { status: "signedOut" } });
		page.render(<AccountPart />);
		await waitFor(() => assert.ok(document.querySelector("[data-radius-owner-only]") !== null, "only the owner"));
		assert.ok(document.querySelector("[data-providers-start]") === null, "no sign-in");
		assert.deepEqual(page.errors, []);
	});

	it("shows an Admin who is no owner the machines and the switches, offering none of them", async () => {
		page = await accountPage({ owner: false, machines: standInRows("machines", Rows, [KEPT, DELETED]) });
		page.render(<AccountPart />);
		await bothMachines();
		assert.ok(document.querySelector("[data-radius-add]") === null, "no Add it back");
		assert.ok(document.querySelector("[data-radius-enroll]") === null, "no Add a machine");
		for (const each of SWITCHES) assert.ok(readOnly(each), `${each} read only`);
		assert.deepEqual(page.errors, []);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";
		it(`shows the owner its state read only from a place below Pi, and opens it where it lives (${look})`, async () => {
			page = await accountPage({ owner: true, machines: standInRows("machines", Rows, [KEPT, DELETED]) });
			page.behavior.setViewport(viewport);
			page.render(<Settings target={{ kind: "thing", workspace: team, thing: account }} />);
			await waitFor(() =>
				assert.ok(
					document.querySelector("[data-things-thing-settings='above']:not([data-drawing])") !== null,
					"the face from above, drawn",
				),
			);
			await waitFor(() => assert.ok(document.querySelector('[data-radius-account="signedIn"]') !== null));
			assert.equal(document.querySelector("[data-radius-signed-in]")?.textContent, "owner@example.com (Example)");
			assert.doesNotMatch(
				document.querySelector("[data-radius-account]")?.textContent ?? "",
				/https:\/\/radius\.example/,
				"no gateway URL",
			);
			await bothMachines();
			for (const each of SWITCHES) assert.ok(readOnly(each), `${each} read only`);
			for (const absent of [
				"[data-radius-sign-out]",
				"[data-providers-start]",
				"[data-radius-owner-only]",
				"[data-radius-enroll]",
				"[data-radius-add]",
			])
				assert.ok(document.querySelector(absent) === null, `no ${absent}`);
			// A link: the base's one listener takes its click as one history step (`test/follow-links.test.ts`).
			await waitFor(() =>
				assert.equal(
					document.querySelector("[data-things-where-it-lives]")?.getAttribute("href"),
					`/at/w/${pi}/t/${account}/settings`,
					"Edit where it lives opens it in Pi",
				),
			);
			assert.deepEqual(page.errors, []);
		});
	}
});
