// Global → Radius and Radius's models in Pi on the real server, against a stand-in Radius. Sign-in, sign-out,
// the two independent switches, machines, and the read-only settings for non-owners and inherited accounts. In a
// session's area, the sign-in's "Doesn't work?" sheet is that open alone, also with another pane focused.

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type ThingId,
	ThingsList,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/p4/v1";
import { builtInKindOf } from "@earendil-works/p4/v1/providers";
import { OneThing } from "@earendil-works/p4/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	owner as machineOwner,
	type PageWorld,
	PHONE,
	pageWorld,
	SHOTS,
	thingsStore,
	within,
} from "@earendil-works/p4/v1/testing";
import { address, areaWorld, settledArea } from "../../../test/coding-area.ts";
import { at, historyMoves, LOOKS, THINGS_PROBE } from "../../../test/page-tools.ts";
import { ORGANIZATION_NAME, signInRadius, USER, USER_CODE, vaultSeeded } from "../../../test/radius-stand-in.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { RadiusAccount, RadiusModels } from "../contract.ts";
import { type StandInRadius, startRadius } from "./radius.ts";
import { machinesIn, syncNow } from "./radius-world.ts";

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

describe("Global → Radius", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}-${colorScheme}`;
		it(`the owner signs the Pi in to Radius by device code and signs it out (${look})`, async () => {
			radius.oauth.approveAtOnce = false;
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport, colorScheme });
			try {
				await vaultSeeded(w.page.server.host, context);
				await w.recordFrames();
				await w.probe("settings-thing", { w: w.pi, t: await account(w) });
				await w.shows('[data-radius-account="signedOut"]');
				await w.shows("[data-things-fixed-line]");
				await w.shows("[data-providers-start]");
				assert.equal(await w.gone("[data-providers-method-item]"), true, "OAuth only");
				assert.ok(
					!(await w.holds()).some(
						({ contract, params }) =>
							contract === ThingsList.name && params.includes(builtInKindOf("radius")!.name),
					),
					"no model provider list for sign-in",
				);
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
				await w.shows('[data-radius-account="signedOut"] [data-providers-start]');
				assert.equal(await w.gone("[data-radius-models]"), true);
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("switches Radius's models off and on without affecting tools or signing out", async () => {
		radius.oauth.approveAtOnce = true;
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", ...LOOKS[0]! });
		try {
			const { server, browser } = w.page;
			await signInRadius(server.host, context);
			await w.probe("settings-thing", { w: w.pi, t: await account(w) });
			const store = await thingsStore(server.host, context);
			const models = async () =>
				(await store.placesIn(w.pi, context)).find((place) => place.kind === RadiusModels.name);
			await eventually(models, (provider) => provider !== undefined);
			await w.shows('[data-radius-models][aria-checked="true"]');
			await browser.click("[data-radius-models]");
			await w.shows('[data-radius-models][aria-checked="false"]');
			await eventually(models, (provider) => provider === undefined);
			await w.shows('[data-radius-account="signedIn"] [data-radius-tools][aria-checked="true"]');
			await browser.click("[data-radius-models]");
			await w.shows('[data-radius-models][aria-checked="true"]');
			const provider = await eventually(models, (provider) => provider !== undefined);
			await w.probe("settings-thing", { w: w.pi, t: provider!.thing });
			await w.shows('[data-radius-models-status="signedIn"]');
			assert.equal(await browser.text("[data-radius-models-status]"), "Signed in through Global → Radius");
			await w.shows("[data-providers-models-open]");
			await browser.settled("[data-radius-open-account]");
			assert.equal(await w.gone("[data-providers-sign-in-again]"), true);
			await browser.click("[data-radius-open-account]");
			await at(w.page, `/at/w/${w.pi}/t/${await account(w)}/settings`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(server.errors, []);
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
			for (const each of ["[data-radius-models]", "[data-radius-tools]", "[data-radius-sync]"])
				assert.equal(await disabled(w, each), true, `${each} read only`);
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
				for (const each of ["[data-radius-models]", "[data-radius-tools]", "[data-radius-sync]"])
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

describe("the Radius thing in a session's area", { skip: BROWSER_SKIP }, () => {
	// Astra, ERNDL-1770 review round 3: "Doesn't work?" (the sign-in form's sheet), unmarked, focused the Radius thing's
	// pane in place before its sheet, so Back closing the sheet landed on the thing instead of the transcript.
	it("opens the sign-in's \"Doesn't work?\" sheet as that open alone, also with the transcript focused", async () => {
		radius.oauth.approveAtOnce = false;
		const { w, deployFix } = await areaWorld(DESKTOP);
		try {
			const { page } = w;
			const { browser } = page;
			await vaultSeeded(page.server.host, context);
			const ref = await page.server.host.get(OneThing, { kind: RadiusAccount.name }, context);
			const id = await until(ref.thing, (thing) => thing !== "", within("the Radius thing", context));
			await page.open(address(deployFix, ["~thing", id]));
			await settledArea(page);
			await browser.settled("[data-providers-start]");
			// The sign-in's tab is the provider's; this page opens none.
			await browser.evaluate("window.open = () => null");
			await browser.click("[data-providers-start]");
			await browser.settled("[data-providers-doesnt-work]");
			await browser.click(`[data-pane-tab="transcript"] [role="tab"]`);
			await at(page, address(deployFix));
			await settledArea(page);
			const seen = (await historyMoves(page)).length;
			await browser.click("[data-providers-doesnt-work]");
			await browser.settled("[data-providers-doesnt-work-sheet]");
			assert.deepEqual((await historyMoves(page)).slice(seen), ["pushState"], "the sheet's step alone");
			await browser.back();
			await browser.wait(`document.querySelector("[data-providers-doesnt-work-sheet]") === null`);
			await at(page, address(deployFix));
		} finally {
			await w.close();
			radius.oauth.approveAtOnce = true;
		}
	});
});
