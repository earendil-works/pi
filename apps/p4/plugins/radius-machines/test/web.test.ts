// The radius-machines plugin's page side (`web.tsx`, `machine-make.tsx`, `machine-settings.tsx`) in a browser on the
// real store, against a stand-in Radius, at the phone's and the desktop's widths. Making one as the owner: their
// machines at Radius listed with their state, one picked (the name follows the machine's), "Add a machine" shows the
// code and both install commands, and Make makes it; Anna, an Editor who is no owner, is told only an owner may.
// Settings, light and dark: the owner sees the status line, the machine (name, Radius id, its state at Radius) and
// removes it from Radius after confirming; Anna as a Participant (Use only) sees nothing of it. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sourceKey } from "@earendil-works/p4/v1";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { LOOKS, type PageWorld, pageWorld } from "../../things/test/page-world.ts";
import { RadiusMachine } from "../contract.ts";
import { BEARER, ORGANIZATION, type StandInRadius, startRadius } from "./radius.ts";

/** The page's plugins: the components probe, and the stand-in for the Radius plugin's access. */
const PLUGINS = ["test/plugins/things-probe", "test/plugins/radius-access"];

let radius: StandInRadius;

before(async () => {
	if (BROWSER_SKIP !== false) return;
	radius = await startRadius();
	process.env.P4_TEST_RADIUS_ACCESS = JSON.stringify({
		gateway: radius.gateway,
		organization: ORGANIZATION,
		token: BEARER,
	});
});

after(async () => {
	await radius?.close();
	delete process.env.P4_TEST_RADIUS_ACCESS;
});

/** Whether `selector`'s element is drawn and visible on `w`'s page. */
function visible(w: PageWorld, selector: string): Promise<boolean> {
	return w.page.browser.evaluate(
		`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
	);
}

/** Makes a Radius machine of `server` named "Laptop" in `w`'s team, by the machine's owner. */
function laptop(w: PageWorld, server: string) {
	return w.page.server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const owner = (await w.store((store, sctx) => store.machineOwner({}, sctx))).person;
		const by = { kind: "person", person: owner } as const;
		return (await makeThing(things, RadiusMachine, { workspace: w.team, name: "Laptop", input: { server }, by }, ctx))
			.thing;
	}, context);
}

describe("making a Radius machine", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";
		it(`lists the owner's machines, shows the install commands, and makes the one picked (${look})`, async () => {
			const server = radius.add(`Build box ${look}`);
			radius.add(`Asleep ${look}`, "offline");
			const w = await pageWorld({ viewport, as: "owner", plugins: PLUGINS });
			try {
				await w.probe("add");
				// Under Machines with the other machine kinds: found by its name, once the sheet is still.
				await w.page.browser.settled("[data-things-add-query]");
				await w.page.browser.type("[data-things-add-query]", "Radius");
				await w.page.browser.click(`[data-things-make="${RadiusMachine.name}"]`);
				await w.shows(`[data-radius-machine="${server}"]`);
				assert.ok(await visible(w, `[data-radius-status="offline"]`), "an offline machine shows as offline");
				await w.page.browser.click(`[data-radius-machine="${server}"] [data-radius-pick]`);
				await w.page.browser.wait(
					`document.querySelector("[data-things-make-name-open]")?.textContent === ${JSON.stringify(`Build box ${look}`)}`,
				);
				await w.page.browser.click("[data-radius-enroll]");
				await w.shows(`[data-radius-install="sh"]`);
				assert.ok(await visible(w, `[data-radius-install="ps1"]`), "the PowerShell command too");
				await w.page.browser.screenshot(join(SHOTS, `radius-machine-make-${look}.png`));
				await w.page.browser.click("[data-things-make-go]");
				const owner = (await w.store((store, ctx) => store.machineOwner({}, ctx))).person;
				const made = await eventually(
					() =>
						w.store(
							async (store, ctx) =>
								(
									await store.things.ofMaker.page(
										{ sourceKey: sourceKey({ kind: "person", person: owner }), kind: RadiusMachine.name },
										1,
										ctx,
									)
								).items[0],
						),
					(row) => row !== undefined,
				);
				assert.equal(made?.name, `Build box ${look}`, "named after the machine");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("tells Anna, an Editor who is no owner, that only an owner may", async () => {
		const w = await pageWorld({ ...LOOKS[0]!, plugins: PLUGINS });
		try {
			await w.probe("add");
			// Under Machines with the other machine kinds: found by its name, once the sheet is still.
			await w.page.browser.settled("[data-things-add-query]");
			await w.page.browser.type("[data-things-add-query]", "Radius");
			await w.page.browser.click(`[data-things-make="${RadiusMachine.name}"]`);
			await w.shows("[data-radius-owner-only]");
			// Make held, saying why.
			await w.shows("[data-things-make-go][disabled]");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("a Radius machine's Settings", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}-${colorScheme}`;
		it(`shows the owner the machine and removes it from Radius once confirmed (${look})`, async () => {
			const server = radius.add(`Laptop ${look}`);
			const w = await pageWorld({ viewport, colorScheme, as: "owner", plugins: PLUGINS });
			try {
				const box = await laptop(w, server);
				await w.probe("settings-thing", { t: box });
				await w.shows(`[data-radius-settings] [data-radius-at="online"]`);
				assert.ok(await visible(w, "[data-radius-machine-status]"), "the status line");
				assert.equal(
					await w.page.browser.evaluate(`document.querySelector("[data-radius-server]").textContent`),
					server,
				);
				await w.page.browser.screenshot(join(SHOTS, `radius-machine-settings-${look}.png`));
				await w.page.browser.click("[data-radius-remove]");
				await w.shows("[data-radius-remove-confirm]");
				await w.page.browser.click("[data-radius-remove-confirm]");
				await w.shows("[data-radius-removed]");
				assert.equal(
					radius.machines.some((machine) => machine.serverId === server),
					false,
					"Radius forgot it",
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("shows Anna as a Participant, with Use only, nothing of it", async () => {
		const w = await pageWorld({ ...LOOKS[0]!, as: "participant", plugins: PLUGINS });
		try {
			const box = await w.page.server.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				const by = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
				const input = { server: radius.add("Shared") };
				return (await makeThing(things, RadiusMachine, { workspace: w.team, name: "Shared", input, by }, ctx))
					.thing;
			}, context);
			await w.probe("settings-thing", { t: box });
			await w.shows("[data-things-settings]");
			assert.ok(await w.gone("[data-radius-settings]"));
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
