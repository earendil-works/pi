// The owner's restore card (`restore-card.tsx`, `RestoreCard`) on page stand-ins: two backups found under one machine's
// name are told apart by when each last backed up and its sessions, in the order `backupsIn` gives (newest first), no
// device id shown; one of today or yesterday says so with the time of day; a backup the target kept no time for says
// so; the backup thing's hold failing says why on the card instead of drawing nothing. The browser twin
// (`restore-card.test.ts`) shows the card on a fresh Pi's home, at both widths.

import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, formatTime } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { pageStandIns, standIn } from "@earendil-works/p4/v1/testing/page";
import { componentOf } from "@earendil-works/p4/v1/web";
import { LocationPicker } from "@earendil-works/p4/v1/web/sessions";
import { waitFor } from "@testing-library/dom";
import { BackupKind, type PiBackup } from "../contract.ts";
import { RestoreCard } from "../restore-card.tsx";

/** Two devices made in the same millisecond: UUIDv7s of one time, so the same first digits. */
const [EARLIER, LATER] = ["019b1c2d-3e4f-7a01-8b2c-3d4e5f601234", "019b1c2d-3e4f-7a02-9c3d-4e5f6a71abcd"];

/** When the newer of the two last backed up, and the older, a day before. */
const NEWER = ids.epochMs(1_796_000_000_000);
const OLDER = ids.epochMs(1_796_000_000_000 - 86_400_000);

/** An hour, in milliseconds. */
const HOUR = 3_600_000;

/** The time as the card shows it for a day before yesterday, in the test's language. */
const shown = (at: number) => formatTime(at, { dateStyle: "medium", timeStyle: "short" });

/** The card's backup buttons once the owner chose Radius, with `backups` there. */
async function choices(t: TestContext, backups: readonly PiBackup[]) {
	const page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: {
				workspace: ids.workspace("pi"),
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [
					{ thing: ids.thing("backup", BackupKind), kind: BackupKind.name, name: "Backup", ticks: ["manage"] },
				],
			},
			components: [componentOf(LocationPicker, () => null)],
			serve: [
				standIn(BackupKind, () => ({
					enabled: () => constant(false),
					target: () => constant(null),
					server: () => constant(null),
					counts: () => constant({ synced: 0, retrying: 0, paused: 0, stopped: 0 }),
					setEnabled: async () => null,
					setTarget: async () => null,
					restore: async () => null,
					isNew: async () => true,
					backupsIn: async () => [...backups],
				})),
			],
		},
		context,
	);
	t.after(() => page.close(context));
	page.render(<RestoreCard />);
	await page.user.click(
		await waitFor(() => {
			const radius = document.querySelector<HTMLElement>("[data-backup-restore-radius]");
			assert.ok(radius);
			return radius;
		}),
	);
	return waitFor(() => {
		const buttons = [...document.querySelectorAll("[data-backup-restore-device]")];
		assert.equal(buttons.length, backups.length);
		return buttons;
	});
}

it("tells two backups under one machine's name apart by when each last backed up, in the order listed", async (t) => {
	const buttons = await choices(t, [
		{ device: LATER, name: "laptop", backedUpAt: NEWER, sessions: 23 },
		{ device: EARLIER, name: "laptop", backedUpAt: OLDER, sessions: 1 },
	]);
	assert.deepEqual(
		buttons.map((button) => button.getAttribute("data-backup-restore-device")),
		[LATER, EARLIER],
	);
	assert.deepEqual(
		buttons.map((button) => button.textContent),
		[`laptop · last backed up ${shown(NEWER)} · 23 sessions`, `laptop · last backed up ${shown(OLDER)} · 1 session`],
	);
});

it("says today or yesterday with the time of day for a backup of those days", async (t) => {
	const midnight = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()).getTime();
	// Noon of today and of yesterday, by the reader's calendar.
	const [today, yesterday] = [midnight + 12 * HOUR, midnight - 12 * HOUR].map((at) => ids.epochMs(at));
	const buttons = await choices(t, [
		{ device: LATER, name: "laptop", backedUpAt: today, sessions: 2 },
		{ device: EARLIER, name: "laptop", backedUpAt: yesterday, sessions: 2 },
	]);
	const clock = (at: number) => formatTime(at, { timeStyle: "short" });
	assert.deepEqual(
		buttons.map((button) => button.textContent),
		[
			`laptop · last backed up today ${clock(today)} · 2 sessions`,
			`laptop · last backed up yesterday ${clock(yesterday)} · 2 sessions`,
		],
	);
});

it("says a backup's last time is not known where the target kept none", async (t) => {
	const buttons = await choices(t, [{ device: EARLIER, name: null, backedUpAt: null, sessions: 2 }]);
	assert.deepEqual(
		buttons.map((button) => button.textContent),
		["A Pi · last backup not known · 2 sessions"],
	);
});

it("says why when the backup thing's hold fails, instead of drawing no card", async (t) => {
	// Page audit round 2: a failed hold was drawn as no card, so the owner never learned a restore was offered.
	const page = await pageStandIns(
		{
			// `ErrorLine`, the things plugin's.
			builtIns: ["things"],
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: {
				workspace: ids.workspace("pi"),
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [
					{ thing: ids.thing("backup", BackupKind), kind: BackupKind.name, name: "Backup", ticks: ["manage"] },
				],
			},
			serve: [
				standIn(BackupKind, () => {
					throw new Error("test: the backup is broken");
				}),
			],
		},
		context,
	);
	t.after(() => page.close(context));
	page.render(<RestoreCard />);
	await waitFor(() => assert.ok(document.querySelector("[data-backup-restore] [data-error-line]") !== null));
});
