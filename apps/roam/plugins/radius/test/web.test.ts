// Global → Radius and Radius's models in Pi on the real server, against a stand-in Radius. Sign-in by device code and
// sign-out (on a desktop), the two independent switches, the machines (added back, the focus moving on from Add,
// the sync turned off and a machine added, on both widths: its install sheet and Back or Escape). In a session's
// area, the sign-in's "Doesn't work?" unfolds in place, no history step and no pane focused, also with another pane
// focused. The read-only settings for non-owners and from a place below are page stand-ins' (`account-settings.test.tsx`,
// ERNDL-1768).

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
} from "@earendil-works/pi-roam/v1";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	owner as machineOwner,
	type PageWorld,
	pageWorld,
	SHOTS,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { address, areaWorld, settledArea } from "../../../test/coding-area.ts";
import { at, historyMoves, LOOKS, THINGS_PROBE } from "../../../test/page-tools.ts";
import { ORGANIZATION_NAME, signInRadius, USER, USER_CODE, vaultSeeded } from "../../../test/radius-stand-in.ts";
import { eventually } from "../../../test/until.ts";
import { RadiusAccount, RadiusModels } from "../contract.ts";
import { type StandInRadius, startRadius } from "./radius.ts";
import { machinesIn, syncNow } from "./radius-world.ts";

let radius: StandInRadius;

before(async () => {
	if (BROWSER_SKIP !== false) return;
	radius = await startRadius();
	process.env.PI_ROAM_RADIUS_GATEWAY = radius.gateway;
});

after(async () => {
	await radius?.close();
	delete process.env.PI_ROAM_RADIUS_GATEWAY;
});

/** The Radius thing in `w`'s Pi, once made. */
async function account(w: PageWorld): Promise<ThingId> {
	const ref = await w.page.server.host.get(OneThing, { kind: RadiusAccount.name }, context);
	return until(ref.thing, (id) => id !== "", within("the Radius thing", context));
}

describe("Global → Radius", { skip: BROWSER_SKIP }, () => {
	it("the owner signs the Pi in to Radius by device code and signs it out (desktop)", async () => {
		radius.oauth.approveAtOnce = false;
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", ...LOOKS[0]! });
		try {
			await vaultSeeded(w.page.server.host, context);
			await w.recordFrames();
			await w.probe("settings-thing", { w: w.pi, t: await account(w) });
			await w.shows('[data-radius-account="signedOut"]');
			await w.shows("[data-things-fixed-line]");
			await w.shows("a[data-radius-open-ports]");
			await w.shows("[data-providers-start]");
			assert.equal(await w.gone("[data-providers-method-item]"), true, "OAuth only");
			assert.ok(
				!(await w.holds()).some(
					({ contract, params }) => contract === ThingsList.name && params.includes(builtInKindOf("radius")!.name),
				),
				"no model provider list for sign-in",
			);
			await w.page.browser.screenshot(join(SHOTS, "radius-signed-out-desktop-light.png"));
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
			await w.page.browser.screenshot(join(SHOTS, "radius-code-desktop-light.png"));
			radius.oauth.approve();
			await w.shows('[data-radius-account="signedIn"]');
			const line = await w.page.browser.evaluate(`document.querySelector("[data-radius-signed-in]")?.textContent`);
			assert.equal(line, `${USER} (${ORGANIZATION_NAME})`);
			await w.page.browser.settled("[data-radius-tools]");
			await w.page.browser.screenshot(join(SHOTS, "radius-signed-in-desktop-light.png"));
			await w.page.browser.click("[data-radius-sign-out]");
			await w.shows("[data-radius-sign-out-confirm] [data-things-confirm-go]");
			await w.page.browser.screenshot(join(SHOTS, "radius-sign-out-confirm-desktop-light.png"));
			await w.page.browser.click("[data-radius-sign-out-confirm] [data-things-confirm-go]");
			await w.shows('[data-radius-account="signedOut"] [data-providers-start]');
			assert.equal(await w.gone("[data-radius-models]"), true);
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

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
			assert.equal(
				await browser.text("[data-radius-models-status]"),
				"Signed in through Global → Radius connection",
			);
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
	for (const look of [LOOKS[0]!, LOOKS[2]!]) {
		const form = look.viewport.phone ? "phone" : "desktop";
		it(`the owner sees the machines, adds one back, turns the sync off and adds a machine (${form})`, async () => {
			radius.machines.splice(0);
			const kept = radius.add("Build box");
			const deleted = radius.add("Old laptop", "offline");
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", ...look });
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
				await w.page.browser.evaluate(
					'document.querySelector("[data-radius-enroll]").scrollIntoView({ block: "end" })',
				);
				await w.page.browser.settled("[data-radius-enroll]");
				assert.ok(
					(await w.page.browser.box("[data-radius-enroll]")).y >
						(await w.page.browser.box(`[data-radius-machine="${deleted}"]`)).y,
				);
				await w.page.browser.screenshot(join(SHOTS, `radius-machines-${form}-light.png`));
				const add = `[data-radius-machine="${deleted}"] [data-radius-add]`;
				if (look.viewport.phone) await w.page.browser.click(add);
				else {
					await w.page.browser.evaluate(`document.querySelector('${add}').focus()`);
					await w.page.browser.enter();
				}
				await w.shows(`[data-radius-machine="${deleted}"] [data-radius-in-pi="made"]`);
				if (!look.viewport.phone) {
					assert.ok(await w.page.browser.evaluate('document.activeElement?.matches("[data-radius-enroll]")'));
					await w.page.browser.screenshot(join(SHOTS, "radius-added-desktop-light.png"));
				}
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
				await w.page.browser.settled("[data-radius-new-code]");
				if (look.viewport.phone) {
					await w.shows("[data-sheet-frame=drawer] [data-things-drawer-handle]");
					assert.ok((await w.page.browser.box("[data-sheet-frame=drawer]")).y > 0, "short drawer");
				} else {
					await w.shows("[data-sheet-frame=modal] [data-sheet-close]");
				}
				await w.page.browser.screenshot(join(SHOTS, `radius-add-machine-${form}-light.png`));
				if (look.viewport.phone) await w.page.browser.back();
				else await w.page.browser.escape();
				await at(w.page, path);
				await w.page.browser.wait('document.querySelector("[data-radius-enrollment]") === null');
				if (look.viewport.phone) {
					await w.page.browser.click("[data-radius-enroll]");
					await w.page.browser.settled("[data-radius-new-code]");
					const handle = await w.page.browser.box("[data-things-drawer-handle]");
					const x = handle.x + handle.width / 2;
					const y = handle.y + handle.height / 2;
					await w.page.browser.swipe(x, y, x, Math.min(look.viewport.height - 1, y + 280));
					await w.page.browser.wait('document.querySelector("[data-radius-enrollment]") === null');
					await at(w.page, path);
				} else {
					await w.page.browser.wait('document.activeElement?.matches("[data-radius-enroll]")');
				}
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

describe("the Radius thing in a session's area", { skip: BROWSER_SKIP }, () => {
	// Astra, ERNDL-1770 review round 3: "Doesn't work?", unmarked, focused the Radius thing's pane in place, so Back
	// landed on the thing instead of the transcript. Unfolded in place, it is a control's act alone.
	it("unfolds the sign-in's \"Doesn't work?\" in place, no history step, also with the transcript focused", async () => {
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
			await browser.settled("[data-providers-doesnt-work-ways]");
			assert.deepEqual((await historyMoves(page)).slice(seen), [], "no history step");
			await at(page, address(deployFix));
		} finally {
			await w.close();
			radius.oauth.approveAtOnce = true;
		}
	});
});
