// The backup plugin's page side (`web.tsx`, `backup-settings.tsx`) in a browser on the real store, on a phone: the
// owner opens the backup thing's Settings (its Settings part in the generic Settings view, as any app's settings screen
// embeds it; a fixed thing of Pi, so no Remove or Delete), finds its switch read only while off (backups are coming
// soon), and with the Pi's backup on (as a config file or an earlier version turned it on) picks a folder of This
// device in the folder picker (Browse… and a subfolder), the pick saved at once; a folder that does not open (gone between the
// listing and the pick) is refused with why (a notice), nothing chosen; the counts by state show, a state folds open its
// sessions, each by its name, Back closing them; Clear chooses nowhere. Read only (seen from a place below Pi) is a
// component test's (`backup-settings.test.tsx`, ERNDL-1768). Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	epochNow,
	type KindName,
	sessionOf,
	type ThingId,
	until,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	pageWorld,
	SHOTS,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { browseTo, LOOKS, piSettings, press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { BackupKind } from "../contract.ts";
import { SessionBackup } from "../own.ts";
import { BackupStore } from "../store.ts";

/** The where-backups-go row's picker. */
const PICKER = "[data-backup-target] [data-sessions-location]";

/** The one thing of `kind` in the page's Pi, once made. */
async function one(page: OpenedPage, kind: KindName): Promise<ThingId> {
	const ref = await page.server.host.get(OneThing, { kind }, context);
	return until(ref.thing, (id) => id !== "", within(`the one ${kind}`, context));
}

describe("the backup plugin's page side", { skip: BROWSER_SKIP }, () => {
	for (const look of [LOOKS[0]!, LOOKS[2]!]) {
		const width = look.viewport.phone ? "phone" : "desktop";
		it(`opens Radius setup from Backup and returns to the folder choice (${width})`, async () => {
			const page = await openPage({ plugins: [], as: owner, ...look }, context);
			const { browser } = page;
			try {
				const backup = await one(page, BackupKind.name);
				await page.open(await piSettings(page));
				await press({ page }, `[data-things-list] [data-things-row="${backup}"]`);
				await browser.settled(PICKER);
				const setup = "a[data-backup-radius-setup]";
				await browser.settled(setup);
				assert.match(await browser.text(setup), /Sign in under Global/);
				assert.equal(await browser.evaluate("document.querySelector('[data-backup-radius]') === null"), true);
				await browser.screenshot(join(SHOTS, `backup-${width}.png`));
				await press({ page }, setup);
				await browser.wait(`document.querySelector('[data-radius-account="signedOut"]') !== null`);
				await browser.back();
				await browser.settled(PICKER);
				assert.equal(await browser.text(PICKER), "Choose");
				assert.deepEqual(browser.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}

	it("the owner can't turn backup on yet, and chooses a folder in its Settings while it is on (phone)", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", ...LOOKS[2]! });
		const { browser } = w.page;
		const folder = join(w.page.server.home, "backups");
		try {
			const [backup, device] = [await one(w.page, BackupKind.name), await one(w.page, ThisDevice.name)];
			const store = await w.page.server.host.get(BackupStore, {}, context);
			await w.probe("settings-thing", { w: w.pi, t: backup });
			await w.shows("[data-backup-settings]");
			// A fixed thing of Pi: no Remove or Delete in its Settings, the things layer's line saying why.
			await w.shows("[data-things-fixed-line]");
			assert.equal(await w.gone("[data-things-delete]"), true);
			// Coming soon: the switch read only while off, saying why.
			await browser.wait(`document.querySelector("[data-backup-enabled]")?.hasAttribute("data-disabled") === true`);
			await browser.wait(
				`document.querySelector("[data-backup-enabled]")?.closest("label")?.textContent?.includes("Coming soon") === true`,
			);
			await browser.screenshot(join(SHOTS, "backup-settings-soon-phone-light.png"));
			await store.setEnabled(true, context);
			await browser.wait(`document.querySelector("[data-backup-enabled]")?.hasAttribute("data-disabled") === false`);
			assert.equal(
				await browser.evaluate(`document.querySelector(${JSON.stringify(PICKER)}).textContent`),
				"Choose",
			);
			// A folder gone between its listing and the pick: its machine refuses to place it, the menu closed with the
			// pick says why in a notice, nothing chosen.
			await mkdir(folder);
			await browseTo(browser, PICKER, "~/backups", () => rm(folder, { recursive: true }));
			await w.shows("[data-command-failures] [data-command-failure]");
			assert.equal(store.target.value, null);
			// The folder there again, picked anew: saved at once.
			await mkdir(folder);
			await browseTo(browser, PICKER, "~/backups");
			const chosen = await until(store.target, (target) => target !== null, within("the target", context));
			assert.deepEqual(chosen?.settings, { machine: device, path: folder });
			// A session backed up: its fold opens on its name, read through the session's own hold.
			const session = await w.page.server.host.root(async (ctx) => {
				const things = await thingsStore(w.page.server.host, ctx);
				const input = { model: null, location: null };
				return sessionOf(
					await things.makeWorkspace(
						{
							kind: ids.kind("pi.sessions.session"),
							workspace: w.pi,
							name: "Tax notes",
							input,
							by: BY,
						},
						ctx,
					),
				);
			}, context);
			await w.page.server.host.root(
				async (ctx) =>
					(await ctx.get(SessionBackup, {})).report(
						{ status: { state: { kind: "synced" }, reportedAt: epochNow() }, target: chosen!.target },
						ctx,
					),
				context,
				{ principal: { kind: "worker", session } },
			);
			await w.page.browser.wait(`document.querySelector('[data-backup-count="synced"]')?.textContent === "1"`);
			await w.page.browser.click('[data-backup-state="synced"]');
			const row = `document.querySelector('[data-backup-session="${session}"]')`;
			await w.page.browser.wait(`${row}?.textContent?.includes("Tax notes") === true`);
			// The server store's own backup synced (its first flush after the place was saved): the shot shows it.
			await w.page.browser.wait(
				`document.querySelector("[data-backup-server]")?.textContent === ${JSON.stringify("Backed up")}`,
			);
			await w.page.browser.screenshot(join(SHOTS, "backup-settings-phone-light.png"));
			assert.equal(
				await browser.evaluate(`document.querySelector(${JSON.stringify(PICKER)}).textContent`),
				"~/backups · This device",
			);
			// Back closes the sessions' sheet; Clear chooses nowhere.
			await browser.back();
			await browser.wait(`document.querySelector('[data-backup-session="${session}"]') === null`);
			await browser.click("[data-backup-clear]");
			await until(store.target, (target) => target === null, within("no target", context));
			await browser.wait(`document.querySelector(${JSON.stringify(PICKER)})?.textContent === "Choose"`);
			await browser.click("[data-backup-enabled]");
			await until(store.enabled, (enabled) => !enabled, within("backups turned off", context));
			await browser.wait(`document.querySelector('[data-secrets-recovery-key-row]') === null`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
