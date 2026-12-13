// The Radius plugin's page side (`web.tsx`, `account-settings.tsx`, `account-machines.tsx`, `enrollment-sheet.tsx`) in
// a browser on the real server, against a stand-in Radius, at the phone's and the desktop's widths, light and dark: the
// owner opens Settings → Radius (a fixed thing of Pi), signs the Pi in with Sign in to Radius (the shared sign-in form
// of a Radius account, by device code: the code, then who and which organization once approved), and signs out after
// confirming in the one confirm; signed out, "Use the Radius account “Radius”" signs in with the account it was last
// signed in with, as whoever signed it in since (Settings shows who); an Admin who is no owner is told only the owner
// signs in. Signed in, the owner sees their machines at Radius with their state and where each is in Pi, adds back one
// deleted in Pi, turns the sync off, and opens "Add a machine" (the install commands), which Back closes; an Admin who
// is no owner reads the machines and the switches, and is offered none of it. Seen from a place below Pi (read only
// from above), the owner reads the same state, the sign-in, the gateway, the switches and the machines, with nothing to
// press, and "Edit where it lives ›" pushes its arrival address in Pi (the probe world resolves none), Back returning.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId, until, Workspace, withTicks } from "@earendil-works/p4/v1";
import { OneThing, ServerCommands } from "@earendil-works/p4/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	owner as machineOwner,
	type PageWorld,
	PHONE,
	pageWorld,
	person,
	SHOTS,
	within,
} from "@earendil-works/p4/v1/testing";
import { at, LOOKS, THINGS_PROBE } from "../../../test/page-tools.ts";
import {
	ORGANIZATION_NAME,
	PRINCIPAL,
	signInRadius,
	USER,
	USER_CODE,
	vaultSeeded,
} from "../../../test/radius-stand-in.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { RadiusAccount } from "../contract.ts";
import { type StandInRadius, startRadius } from "./radius.ts";
import { machinesIn, signInAgainAs, syncNow } from "./radius-world.ts";

let radius: StandInRadius;

before(async () => {
	if (BROWSER_SKIP !== false) return;
	radius = await startRadius();
	process.env.P4_RADIUS_GATEWAY = radius.gateway;
});

after(async () => {
	await radius?.close();
	delete process.env.P4_RADIUS_GATEWAY;
});

/** The Radius thing in `w`'s Pi, once made. */
async function account(w: PageWorld): Promise<ThingId> {
	const ref = await w.page.server.host.get(OneThing, { kind: RadiusAccount.name }, context);
	return until(ref.thing, (id) => id !== "", within("the Radius thing", context));
}

describe("Settings → Radius", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}-${colorScheme}`;
		it(`the owner signs the Pi in to Radius by device code and signs it out (${look})`, async () => {
			radius.oauth.approveAtOnce = false;
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport, colorScheme });
			try {
				await vaultSeeded(w.page.server.host, context);
				await w.probe("settings-thing", { w: w.pi, t: await account(w) });
				await w.shows('[data-radius-account="signedOut"]');
				await w.shows("[data-things-fixed-line]");
				await w.page.browser.screenshot(join(SHOTS, `radius-signed-out-${look}.png`));
				// The press opens Radius's page in a tab of its own: refused here, the way on is a device code.
				await w.page.browser.evaluate("window.open = () => null");
				await w.page.browser.click("[data-providers-start]");
				await w.shows("[data-providers-doesnt-work]");
				await w.page.browser.settled("[data-providers-doesnt-work]");
				await w.page.browser.click("[data-providers-doesnt-work]");
				await w.shows('[data-providers-other="device-code"]');
				await w.page.browser.settled('[data-providers-other="device-code"]');
				await w.page.browser.click('[data-providers-other="device-code"]');
				await w.page.browser.wait(
					`document.querySelector("[data-providers-device-code]")?.textContent === ${JSON.stringify(USER_CODE)}`,
				);
				await w.page.browser.screenshot(join(SHOTS, `radius-code-${look}.png`));
				radius.oauth.approve();
				await w.shows('[data-radius-account="signedIn"]');
				const line = await w.page.browser.evaluate(
					`document.querySelector("[data-radius-signed-in]")?.textContent`,
				);
				assert.equal(line, `${USER} (${ORGANIZATION_NAME})`);
				await w.page.browser.screenshot(join(SHOTS, `radius-signed-in-${look}.png`));
				await w.page.browser.click("[data-radius-sign-out]");
				await w.shows("[data-radius-sign-out-confirm] [data-things-confirm-go]");
				await w.page.browser.screenshot(join(SHOTS, `radius-sign-out-confirm-${look}.png`));
				await w.page.browser.click("[data-radius-sign-out-confirm] [data-things-confirm-go]");
				await w.shows('[data-radius-account="signedOut"]');
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("names a remembered account by its name only: someone who signed it in again since is who Settings shows", async () => {
		radius.oauth.approveAtOnce = true;
		const w = await pageWorld({
			plugins: [THINGS_PROBE],
			as: "owner",
			viewport: LOOKS[0]!.viewport,
			colorScheme: "light",
		});
		try {
			// The commands' sign-in makes an account, "Radius", as Ann; signing out leaves it.
			const server = w.page.server;
			await signInRadius(server.host, context);
			const commands = (await server.host.registry(ServerCommands, context)).value;
			await commands.get("radius-logout")?.run(context);
			// An Admin of Pi, who manages the account too, signs it in again as Bob.
			radius.oauth.principal = "principal-2";
			radius.oauth.user = "bob@example.com";
			try {
				const ada = await person(server, { name: "Ada", in: [w.pi], role: "admin" }, context);
				await signInAgainAs(server.host, w.pi, ada, radius.oauth.credential());
			} finally {
				radius.oauth.principal = PRINCIPAL;
				radius.oauth.user = USER;
			}
			await w.probe("settings-thing", { w: w.pi, t: await account(w) });
			await w.shows('[data-radius-account="signedOut"] [data-radius-use-account]');
			assert.equal(await w.page.browser.text("[data-radius-use-account]"), "Use the Radius account “Radius”");
			await w.page.browser.screenshot(join(SHOTS, "radius-use-account.png"));
			await w.page.browser.click("[data-radius-use-account]");
			await w.shows('[data-radius-account="signedIn"]');
			assert.equal(await w.page.browser.text("[data-radius-signed-in]"), `bob@example.com (${ORGANIZATION_NAME})`);
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("tells an Admin who is no owner that only the owner signs in", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], viewport: LOOKS[0]!.viewport, colorScheme: "light" });
		try {
			// An Admin of Pi, who has Manage on the Radius thing there.
			await w.store((store, ctx) =>
				store.setRole({ workspace: w.pi, party: w.party, role: "admin", source: BY, by: BY }, ctx),
			);
			await w.probe("settings-thing", { w: w.pi, t: await account(w) });
			await w.shows("[data-radius-owner-only]");
			assert.equal(await w.gone("[data-providers-start]"), true);
		} finally {
			await w.close();
		}
	});
});

/** Signs `w`'s Pi in, syncs, and deletes the machine of Radius server `gone` in Pi by hand, as the owner. */
async function signedInWithOneDeleted(w: PageWorld, gone: string): Promise<void> {
	const host = w.page.server.host;
	radius.oauth.approveAtOnce = true;
	await signInRadius(host, context);
	await syncNow(host);
	const thing = (await machinesIn(host, w.pi)).find((one) => one.server === gone)!.thing;
	const owner = await machineOwner(w.page.server, context);
	await host.root(
		async (ctx) => withTicks(await ctx.get(Workspace, { workspace: w.pi }), "move")!.removeThing({ thing }, ctx),
		context,
		{ principal: { kind: "person", person: owner.person, name: owner.name } },
	);
	await eventually(
		async () => (await machinesIn(host, w.pi)).map((one) => one.server),
		(servers) => !servers.includes(gone),
	);
}

describe("the Radius thing's machines", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}-${colorScheme}`;
		it(`the owner sees the machines, adds one back, turns the sync off and adds a machine (${look})`, async () => {
			radius.machines.splice(0);
			const kept = radius.add("Build box");
			const deleted = radius.add("Old laptop", "offline");
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport, colorScheme });
			try {
				await signedInWithOneDeleted(w, deleted);
				const path = `/w/${w.pi}?probe=settings-thing&w=${w.pi}&t=${await account(w)}`;
				await w.probe("settings-thing", { w: w.pi, t: await account(w) });
				await w.shows(`[data-radius-machine="${kept}"] [data-radius-in-pi="made"]`);
				await w.shows(`[data-radius-machine="${deleted}"] [data-radius-in-pi="deleted"]`);
				assert.equal(
					await w.page.browser.evaluate(
						`document.querySelector('[data-radius-machine="${deleted}"] [data-radius-status]')?.dataset.radiusStatus`,
					),
					"offline",
				);
				await w.page.browser.screenshot(join(SHOTS, `radius-machines-${look}.png`));
				await w.page.browser.click(`[data-radius-machine="${deleted}"] [data-radius-add]`);
				await w.shows(`[data-radius-machine="${deleted}"] [data-radius-in-pi="made"]`);
				assert.deepEqual(
					(await machinesIn(w.page.server.host, w.pi)).map((one) => one.server).sort(),
					[kept, deleted].sort(),
					"added back",
				);
				await w.page.browser.click("[data-radius-sync]");
				await w.page.browser.wait(
					`document.querySelector("[data-radius-sync]")?.getAttribute("aria-checked") === "false"`,
				);
				await w.page.browser.click("[data-radius-enroll]");
				await w.shows('[data-radius-enrollment="shown"] [data-radius-install="sh"]');
				assert.ok(
					await w.page.browser.evaluate(
						`document.querySelector('[data-radius-install="ps1"]')?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
					),
					"the PowerShell command too",
				);
				await w.page.browser.screenshot(join(SHOTS, `radius-add-machine-${look}.png`));
				await w.page.browser.back();
				await at(w.page, path);
				assert.equal(await w.gone("[data-radius-enrollment]"), true, "Back closes the sheet");
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("shows an Admin who is no owner the machines and the switches, offering none of them", async () => {
		radius.machines.splice(0);
		const kept = radius.add("Build box");
		const deleted = radius.add("Old laptop");
		const w = await pageWorld({ plugins: [THINGS_PROBE], viewport: LOOKS[0]!.viewport, colorScheme: "light" });
		try {
			await w.store((store, ctx) =>
				store.setRole({ workspace: w.pi, party: w.party, role: "admin", source: BY, by: BY }, ctx),
			);
			await signedInWithOneDeleted(w, deleted);
			await w.probe("settings-thing", { w: w.pi, t: await account(w) });
			await w.shows(`[data-radius-machine="${kept}"] [data-radius-in-pi="made"]`);
			await w.shows(`[data-radius-machine="${deleted}"] [data-radius-in-pi="deleted"]`);
			assert.equal(await w.gone("[data-radius-add]"), true, "no Add it back");
			assert.equal(await w.gone("[data-radius-enroll]"), true, "no Add a machine");
			assert.equal(
				await w.page.browser.evaluate(
					`document.querySelector("[data-radius-sync]")?.hasAttribute("data-disabled")`,
				),
				true,
				"the switch read only",
			);
			assert.equal(
				await w.page.browser.evaluate(
					`document.querySelector("[data-radius-tools]")?.hasAttribute("data-disabled")`,
				),
				true,
				"the tools' switch read only",
			);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

/** Whether `selector`'s switch is drawn disabled on `w`'s page. */
function disabled(w: PageWorld, selector: string): Promise<boolean> {
	return w.page.browser.evaluate(
		`document.querySelector(${JSON.stringify(selector)})?.hasAttribute("data-disabled") === true`,
	);
}

describe("the Radius thing from above", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";
		it(`shows the owner its state read only, and opens it where it lives (${look})`, async () => {
			radius.machines.splice(0);
			const kept = radius.add("Build box");
			const deleted = radius.add("Old laptop", "offline");
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport });
			try {
				await signedInWithOneDeleted(w, deleted);
				const thing = await account(w);
				// Team, a place below Pi: the Radius thing comes down from Pi, read only here.
				await w.probe("settings-thing", { t: thing });
				await w.shows("[data-things-thing-settings='above']:not([data-drawing])");
				await w.shows('[data-radius-account="signedIn"]');
				assert.equal(await w.page.browser.text("[data-radius-signed-in]"), `${USER} (${ORGANIZATION_NAME})`);
				assert.match(await w.page.browser.text("[data-radius-account]"), new RegExp(radius.gateway));
				await w.shows(`[data-radius-machine="${kept}"] [data-radius-in-pi="made"]`);
				await w.shows(`[data-radius-machine="${deleted}"] [data-radius-in-pi="deleted"]`);
				for (const each of ["[data-radius-tools]", "[data-radius-sync]"])
					assert.equal(await disabled(w, each), true, `${each} read only`);
				for (const absent of [
					"[data-radius-sign-out]",
					"[data-providers-start]",
					"[data-radius-owner-only]",
					"[data-radius-enroll]",
					"[data-radius-add]",
				])
					assert.equal(await w.gone(absent), true, absent);
				await w.page.browser.screenshot(join(SHOTS, `radius-from-above-${look}.png`));
				// "Edit where it lives ›" opens it in Pi, one step; Back returns. The probe world has no page decision, so
				// the move stays at the arrival address it pushes (a page with the chrome goes on to the full address).
				const face = `/w/${w.team}?probe=settings-thing&w=${w.team}&t=${thing}`;
				const index = (await w.page.browser.history()).index;
				await w.page.browser.settled("[data-things-where-it-lives]");
				await w.page.browser.click("[data-things-where-it-lives]");
				await at(w.page, `/at/w/${w.pi}/t/${thing}/settings`);
				assert.equal((await w.page.browser.history()).index, index + 1, "one step");
				await w.page.browser.back();
				await at(w.page, face);
				await w.shows('[data-radius-account="signedIn"]');
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
