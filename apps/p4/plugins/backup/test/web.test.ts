// The backup plugin's page side (`web.tsx`, `backup-settings.tsx`) in a browser on the real store, at the phone's and
// the desktop's widths, light and dark: the owner opens the backup thing's Settings (its Settings part in the generic
// Settings view, as any app's settings screen embeds it; a fixed thing of Pi, so no Remove or Delete), turns the Pi's
// backup on, picks a folder of This device in the folder picker (Browse… and Use), the pick saved at once; a folder
// that does not open (gone between the listing and the pick) is refused with why, nothing chosen; the counts by state
// show, a state folds open its sessions, each by its name; Clear chooses nowhere. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BackupKind,
	BACKGROUND_CONTEXT as context,
	epochNow,
	type KindName,
	sessionOf,
	type ThingId,
	ThisDevice,
	until,
} from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, ids, SHOTS } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { BY } from "../../things/test/kind-server.ts";
import { LOOKS, type PageWorld, pageWorld } from "../../things/test/page-world.ts";
import { SessionBackup } from "../contract.ts";
import { BackupStore } from "../store.ts";

/** The where-backups-go row's picker. */
const PICKER = "[data-backup-target] [data-sessions-location]";

/** An expression for `Browser.wait`: the picker shows the listing of `path`, drawn. */
function listed(path: string): string {
	const at = `document.querySelector("[data-sessions-location-listed]")?.getAttribute("data-sessions-location-browse-at")`;
	return `${at} === ${JSON.stringify(path)}`;
}

/** The one thing of `kind` in `w`'s Pi, once made. */
async function one(w: PageWorld, kind: KindName): Promise<ThingId> {
	const ref = await w.page.server.host.get(OneThing, { kind }, context);
	return until(ref.thing, (id) => id !== "", within(`the one ${kind}`, context));
}

describe("the backup plugin's page side", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}, ${colorScheme}`;
		it(`the owner turns backup on and chooses a folder in its Settings (${look})`, async () => {
			const w = await pageWorld({ as: "owner", viewport, colorScheme });
			const { browser } = w.page;
			const folder = join(w.page.server.home, "backups");
			try {
				const [backup, device] = [await one(w, BackupKind.name), await one(w, ThisDevice.name)];
				const store = await w.page.server.host.get(BackupStore, {}, context);
				await w.probe("settings-thing", { w: w.pi, t: backup });
				await w.shows("[data-backup-settings]");
				// A fixed thing of Pi: no Remove or Delete in its Settings, the things layer's line saying why.
				await w.shows("[data-things-fixed-line]");
				assert.equal(await w.gone("[data-things-delete]"), true);
				await w.page.browser.click("[data-backup-enabled]");
				await until(store.enabled, (on) => on, within("backup on", context));
				assert.equal(
					await browser.evaluate(`document.querySelector(${JSON.stringify(PICKER)}).textContent`),
					"Choose",
				);
				// A folder gone between its listing and the pick: refused with why, nothing chosen.
				await mkdir(folder);
				await browser.click(PICKER);
				await browser.click("[data-sessions-location-browse]");
				await browser.wait(listed(w.page.server.home));
				await browser.click('[data-sessions-location-folder="backups"]');
				await browser.wait(listed(folder));
				await rm(folder, { recursive: true });
				await browser.click("[data-sessions-location-use]");
				await w.shows("[data-backup-settings] [role=alert]");
				assert.equal(store.target.value, null);
				// The folder there again, picked the same way: saved at once.
				await mkdir(folder);
				await browser.click(PICKER);
				await browser.click("[data-sessions-location-browse]");
				await browser.wait(listed(w.page.server.home));
				await browser.click('[data-sessions-location-folder="backups"]');
				await browser.wait(listed(folder));
				await browser.click("[data-sessions-location-use]");
				const chosen = await until(store.target, (target) => target !== null, within("the target", context));
				assert.deepEqual(chosen?.settings, { machine: device, path: folder });
				// A session backed up: its fold opens on its name, read through the session's own hold.
				const session = await w.page.server.host.root(async (ctx) => {
					const things = await ctx.get(ThingsStore, {});
					const input = { model: null, location: null };
					return sessionOf(
						await things.makeWorkspace(
							{
								kind: ids.kind("p4.sessions.session"),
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
				await w.page.browser.screenshot(join(SHOTS, `backup-settings-${look.replace(", ", "-")}.png`));
				assert.equal(
					await browser.evaluate(`document.querySelector(${JSON.stringify(PICKER)}).textContent`),
					"~/backups · This device",
				);
				// The refusal goes with the next good pick.
				await eventually(
					() => w.gone("[data-backup-settings] [role=alert]"),
					(gone) => gone,
				);
				// Back closes the sessions' sheet; Clear chooses nowhere.
				await browser.back();
				await browser.wait(`document.querySelector('[data-backup-session="${session}"]') === null`);
				await browser.click("[data-backup-clear]");
				await until(store.target, (target) => target === null, within("no target", context));
				await browser.wait(`document.querySelector(${JSON.stringify(PICKER)})?.textContent === "Choose"`);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
