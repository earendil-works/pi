// The owner's restore card (`restore-card.tsx`, `RestoreCard`) on page stand-ins: two backups found under one machine's
// name are told apart by when each last backed up and its sessions, in the order `backupsIn` gives (newest first), no
// device id shown; one of today or yesterday says so with the time of day; a backup the target kept no time for says
// so; the backup thing's hold failing says why on the card instead of drawing nothing; a restore under way shows how far
// it is, that changes made elsewhere are not kept, and Cancel, and a cancelled one says so above the steps; a stuck one
// says the Pi stays held, with no steps; the old Pi's recovery key's field is hidden until Show, Restore sends the key
// when typed (trimmed) and none when the field is empty, and leaving the step forgets it. The browser twin
// (`restore-card.test.ts`) shows the card on a fresh Pi's home, at both widths.

import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, defineFacet, formatTime, Translations } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { pageStandIns, standIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { componentOf } from "@earendil-works/p4/v1/web";
import { LocationPicker } from "@earendil-works/p4/v1/web/sessions";
import { waitFor } from "@testing-library/dom";
import { BackupKind, type PiBackup, type RestoreProgress } from "../contract.ts";
import { messages } from "../messages.ts";
import { RestoreCard } from "../restore-card.tsx";

/** Two devices made in the same millisecond: UUIDv7s of one time, so the same first digits. */
const [EARLIER, LATER] = ["019b1c2d-3e4f-7a01-8b2c-3d4e5f601234", "019b1c2d-3e4f-7a02-9c3d-4e5f6a71abcd"];

/** When the newer of the two last backed up, and the older, a day before. */
const NEWER = ids.epochMs(1_796_000_000_000);
const OLDER = ids.epochMs(1_796_000_000_000 - 86_400_000);

/** The backup plugin's texts, as its web facet contributes them. */
const TEXTS = defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
});

/** An hour, in milliseconds. */
const HOUR = 3_600_000;

/** The time as the card shows it for a day before yesterday, in the test's language. */
const shown = (at: number) => formatTime(at, { dateStyle: "medium", timeStyle: "short" });

/** The card's backup buttons once the owner chose Radius, with `backups` there. */
async function choices(t: TestContext, backups: readonly PiBackup[]) {
	return (await choicesOn(t, backups, [])).buttons;
}

/** The card's page and its backup buttons once the owner chose Radius, with `backups` there; each restore's arguments in `restores`. */
async function choicesOn(t: TestContext, backups: readonly PiBackup[], restores: unknown[]) {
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
					restore: async (args) => {
						restores.push(args);
						return null;
					},
					isNew: async () => true,
					backupsIn: async () => [...backups],
					restoring: () => constant({ kind: "idle" }),
					cancelRestore: async () => null,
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
	const buttons = await waitFor(() => {
		const found = [...document.querySelectorAll<HTMLElement>("[data-backup-restore-device]")];
		assert.equal(found.length, backups.length);
		return found;
	});
	return { page, buttons };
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

it("restores with the old Pi's recovery key when typed, and without one when the field is left empty", async (t) => {
	const restores: unknown[] = [];
	const backups = [{ device: LATER, name: "laptop", backedUpAt: NEWER, sessions: 1 }];
	const { page, buttons } = await choicesOn(t, backups, restores);
	const button = buttons[0]!;
	const field = document.querySelector<HTMLInputElement>("[data-backup-restore-key]");
	assert.ok(field !== null, "the recovery key's field shows before Restore");
	assert.equal(field.type, "password", "hidden as a credential's field is");
	await page.user.click(document.querySelector<HTMLElement>("[data-backup-restore-key-show]")!);
	assert.equal(field.type, "text", "shown on Show");
	await page.user.type(field, " 7K2M-Q9XD ");
	await page.user.click(button);
	await waitFor(() => assert.equal(restores.length, 1));
	assert.deepEqual(restores[0], { target: { type: "radius", settings: {} }, device: LATER, key: "7K2M-Q9XD" });
	await page.user.clear(field);
	await page.user.click(button);
	await waitFor(() => assert.equal(restores.length, 2));
	assert.deepEqual(restores[1], { target: { type: "radius", settings: {} }, device: LATER }, "no key: none sent");
	await page.user.type(field, "7K2M");
	await page.user.click(page.screen.getByRole("button", { name: "Back" }));
	await page.user.click(document.querySelector<HTMLElement>("[data-backup-restore-radius]")!);
	const again = await waitFor(() => {
		const found = document.querySelector<HTMLInputElement>("[data-backup-restore-key]");
		assert.ok(found !== null);
		return found;
	});
	assert.equal(again.value, "", "leaving the step forgot the key");
	assert.equal(again.type, "password", "and hides it again");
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

it("shows how far a restore is with Cancel, and a cancelled one says so above the steps", async (t) => {
	// Q6: nothing runs during a restore; the page shows its progress, and the owner can cancel it.
	const progress = standInValue<RestoreProgress>({ kind: "pulling", done: 3, total: 7 });
	let cancels = 0;
	const page = await pageStandIns(
		{
			builtIns: ["things"],
			// The plugin's texts: a problem is shown in the reader's words.
			facets: [{ name: "backup-test-texts", facet: TEXTS }],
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
				standIn(BackupKind, ({ self }) => ({
					enabled: () => constant(false),
					target: () => constant(null),
					server: () => constant(null),
					counts: () => constant({ synced: 0, retrying: 0, paused: 0, stopped: 0 }),
					setEnabled: async () => null,
					setTarget: async () => null,
					restore: async () => null,
					isNew: async () => true,
					backupsIn: async () => [],
					restoring: () => progress.watch(self),
					cancelRestore: async () => {
						cancels++;
						progress.set({
							kind: "failed",
							problem: { message: messages.message("restoreCancelled"), details: "" },
						});
						return null;
					},
				})),
			],
		},
		context,
	);
	t.after(() => page.close(context));
	page.render(<RestoreCard />);
	const shownProgress = await waitFor(() => {
		const found = document.querySelector("[data-backup-restore-progress]");
		assert.ok(found !== null);
		return found.textContent;
	});
	assert.equal(shownProgress, "Restoring your Pi… 3 of 7 sessions");
	assert.match(document.querySelector('[data-backup-restore="pulling"]')?.textContent ?? "", /Changes made elsewhere/);
	await page.user.click(document.querySelector<HTMLElement>("[data-backup-restore-cancel]")!);
	await waitFor(() => assert.ok(document.querySelector("[data-backup-restore-radius]") !== null, "the steps again"));
	assert.equal(cancels, 1);
	await waitFor(() =>
		assert.match(document.querySelector("[data-backup-restore]")?.textContent ?? "", /The restore was cancelled/),
	);
});

it("says a stuck restore holds the Pi, with no steps to try again", async (t) => {
	// Astra's probe (Q6 r2): a mark that couldn't be removed said "Nothing changed" and offered a retry.
	const problem = { message: messages.message("restoreStuck"), details: "mark sync failed" };
	const page = await pageStandIns(
		{
			builtIns: ["things"],
			facets: [{ name: "backup-test-texts", facet: TEXTS }],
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
					backupsIn: async () => [],
					restoring: () => constant({ kind: "stuck", problem }),
					cancelRestore: async () => null,
				})),
			],
		},
		context,
	);
	t.after(() => page.close(context));
	page.render(<RestoreCard />);
	const said = await waitFor(() => {
		const card = document.querySelector('[data-backup-restore="stuck"]');
		assert.ok(card !== null);
		return card.textContent ?? "";
	});
	assert.match(said, /the mark couldn't be removed/);
	assert.match(said, /mark sync failed/);
	assert.ok(document.querySelector("[data-backup-restore-radius]") === null, "no steps to try again");
});
