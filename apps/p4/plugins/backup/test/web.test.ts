// The backup plugin's page side (`web.tsx`, `backup-settings.tsx`) in a browser on the real store, at the phone's and
// the desktop's widths, light and dark: the owner opens the backup thing's Settings (its Settings part in the generic
// Settings view, as any app's settings screen embeds it; a fixed thing of Pi, so no Remove or Delete), turns the Pi's
// backup on, picks This device and a folder and saves it; a folder that does not open is refused with why, the choice
// kept; the counts by state show, and a state folds open its sessions, each by its name. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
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

/**
 * A script setting input `selector`'s value to `value` as typing would: through the element's own value setter, then
 * an input event (what React hears).
 */
function setValue(selector: string, value: string): string {
	return `(() => {
		const input = document.querySelector(${JSON.stringify(selector)});
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(value)});
		input.dispatchEvent(new Event("input", { bubbles: true }));
	})()`;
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
			const w = await pageWorld({ role: "owner", viewport, colorScheme });
			const folder = await mkdtemp(join(tmpdir(), "p4-backup-web-"));
			try {
				const [backup, device] = [await one(w, BackupKind.name), await one(w, ThisDevice.name)];
				const store = await w.page.server.host.get(BackupStore, {}, context);
				await w.probe("settings-thing", { w: w.pi, t: backup });
				await w.shows("[data-backup-settings]");
				// A fixed thing of Pi: no Remove or Delete in its Settings, the things layer's line saying why.
				await w.shows("[data-things-fixed-line]");
				assert.equal(await w.gone("[data-things-unlink]"), true);
				await w.page.browser.click("[data-backup-enabled]");
				await until(store.enabled, (on) => on, within("backup on", context));
				await w.page.browser.click("[data-backup-machine]");
				await w.shows(`[data-backup-machine-item="${device}"]`);
				await w.page.browser.click(`[data-backup-machine-item="${device}"]`);
				// A folder that is not there (the test's folder without its last character): refused with why, nothing
				// chosen.
				await w.page.browser.type("[data-backup-path]", folder.slice(0, -1));
				await w.page.browser.click("[data-backup-save]");
				await w.shows("[data-backup-settings] [role=alert]");
				assert.equal(store.target.value, null);
				// The field set to the test's folder as typing would (React hears the input event), saved.
				await w.page.browser.evaluate(setValue("[data-backup-path]", folder));
				await w.page.browser.click("[data-backup-save]");
				const chosen = await until(store.target, (target) => target !== null, within("the target", context));
				assert.deepEqual(chosen?.settings, { machine: device, path: folder });
				// A session backed up: its fold opens on its name, read through the session's own hold.
				const session = await w.page.server.host.root(async (ctx) => {
					const things = await ctx.get(ThingsStore, {});
					const input = { model: null, location: null };
					return sessionOf(
						await things.makeWorkspace(
							{
								kind: ids.kind("@earendil-works/p4-sessions.session"),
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
				await w.page.browser.click('[data-backup-state="synced"] button');
				const row = `document.querySelector('[data-backup-session="${session}"]')`;
				await w.page.browser.wait(`${row}?.textContent?.includes("Tax notes") === true`);
				// The server store's own backup synced (its first flush after the place was saved): the shot shows it.
				await w.page.browser.wait(
					`document.querySelector("[data-backup-server]")?.textContent === ${JSON.stringify("Backed up")}`,
				);
				await w.page.browser.screenshot(join(SHOTS, `backup-settings-${look.replace(", ", "-")}.png`));
				// The refusal goes with the next good save.
				await eventually(
					() => w.gone("[data-backup-settings] [role=alert]"),
					(gone) => gone,
				);
			} finally {
				await w.close();
				await rm(folder, { recursive: true, force: true });
			}
		});
	}
});
