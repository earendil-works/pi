// The owner's restore (`restore-card.tsx`, `RestoreCard`) on page stand-ins: two backups found under one machine's name
// are told apart by when each last backed up and its sessions, in the order `backupsIn` gives (newest first, the newest
// picked; more than five in a dropdown), no device id shown; one of today or yesterday says so with the time of day; a
// backup the target kept no time for says so; the backup thing's hold failing says why instead of drawing nothing; a
// restore under way shows how far it is, that changes made elsewhere are not kept, and Cancel, and a cancelled one says
// so above the steps; a stuck one says the Pi stays held, with no steps; a folder picked while the last look is out
// looks too; the old Pi's recovery key's field is hidden until Show, Restore sends the key when typed (trimmed) and
// none when the field is empty, and choosing where again forgets it. The browser twin (`restore-card.test.ts`) shows it
// in a fresh Pi's Home restore act, at both widths.

import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import {
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type FolderPath,
	formatTime,
	Translations,
	withTicks,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { RadiusAccount } from "@earendil-works/p4/v1/radius";
import { ids } from "@earendil-works/p4/v1/testing";
import { pageStandIns, standIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { componentOf } from "@earendil-works/p4/v1/web";
import { LocationPicker, type LocationPickerProps } from "@earendil-works/p4/v1/web/sessions";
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

/** A restore from Radius is offered only on a Pi signed in to Radius. */
const RADIUS = {
	thing: ids.thing("radius", RadiusAccount),
	kind: RadiusAccount.name,
	name: "Radius",
	ticks: ["manage"],
};
const SIGNED_IN = standIn(RadiusAccount, ({ answer }) => ({
	account: () =>
		constant({
			status: "signedIn",
			user: "anna@example.com",
			organization: "Example",
			gateway: "https://radius.example",
		}),
	sync: () => constant(true),
	listing: () => constant({ kind: "none" }),
	machines: () => constant({ rows: [], moreAfter: false }),
	models: () => constant(true),
	tools: () => constant(false),
	remote: () => constant(false),
	remoteStatus: () => constant({ status: "off" }),
	remoteName: () => constant({ chosen: null, device: "studio" }),
	signIn: (args, ctx) => answer("signIn", args, ctx),
	signOut: (args, ctx) => answer("signOut", args, ctx),
	setSync: (args, ctx) => answer("setSync", args, ctx),
	addMachine: (args, ctx) => answer("addMachine", args, ctx),
	enroll: (args, ctx) => answer("enroll", args, ctx),
	setModels: (args, ctx) => answer("setModels", args, ctx),
	setTools: (args, ctx) => answer("setTools", args, ctx),
	setRemote: (args, ctx) => answer("setRemote", args, ctx),
	setRemoteName: (args, ctx) => answer("setRemoteName", args, ctx),
}));

/** An hour, in milliseconds. */
const HOUR = 3_600_000;

/** The time as the card shows it for a day before yesterday, in the test's language. */
const shown = (at: number) => formatTime(at, { dateStyle: "medium", timeStyle: "short" });

/** A backup's row as it reads: its name, then its line. */
const rowText = (radio: HTMLElement) => radio.closest("label")?.textContent;

/** The backups' radios once the owner chose Radius, with `backups` there. */
async function choices(t: TestContext, backups: readonly PiBackup[]) {
	return (await choicesOn(t, backups, [])).buttons;
}

/** The page once the owner chose Radius, with `backups` there; each restore's arguments in `restores`. */
async function radiusChosen(t: TestContext, backups: readonly PiBackup[], restores: unknown[]) {
	const page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: {
				workspace: ids.workspace("pi"),
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [
					RADIUS,
					{ thing: ids.thing("backup", BackupKind), kind: BackupKind.name, name: "Backup", ticks: ["manage"] },
				],
			},
			components: [componentOf(LocationPicker, () => null)],
			serve: [
				SIGNED_IN,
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
	await page.user.click(await page.screen.findByRole("radio", { name: /Your Radius account/ }));
	return page;
}

/** The page and the backups' radios once the owner chose Radius, with `backups` there; each restore's arguments in `restores`. */
async function choicesOn(t: TestContext, backups: readonly PiBackup[], restores: unknown[]) {
	const page = await radiusChosen(t, backups, restores);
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
	assert.deepEqual(buttons.map(rowText), [
		`laptoplast backed up ${shown(NEWER)} · 23 sessions`,
		`laptoplast backed up ${shown(OLDER)} · 1 session`,
	]);
	assert.equal(buttons[0]?.getAttribute("aria-checked"), "true", "the newest picked");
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
	assert.deepEqual(buttons.map(rowText), [
		`laptoplast backed up today ${clock(today)} · 2 sessions`,
		`laptoplast backed up yesterday ${clock(yesterday)} · 2 sessions`,
	]);
});

it("restores with the old Pi's recovery key when typed, and without one when the field is left empty", async (t) => {
	const restores: unknown[] = [];
	const backups = [{ device: LATER, name: "laptop", backedUpAt: NEWER, sessions: 1 }];
	const { page } = await choicesOn(t, backups, restores);
	const button = document.querySelector<HTMLElement>("[data-backup-restore-go]")!;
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
	await page.user.click(page.screen.getByRole("radio", { name: /A folder/ }));
	await page.user.click(page.screen.getByRole("radio", { name: /Your Radius account/ }));
	const again = await waitFor(() => {
		const found = document.querySelector<HTMLInputElement>("[data-backup-restore-key]");
		assert.ok(found !== null);
		return found;
	});
	assert.equal(again.value, "", "leaving the step forgot the key");
	assert.equal(again.type, "password", "and hides it again");
});

it("offers more than five backups in a dropdown, the newest picked, and restores the one picked there", async (t) => {
	const restores: unknown[] = [];
	const backups = [6, 5, 4, 3, 2, 1].map(
		(n): PiBackup => ({ device: `device-${n}`, name: `pi-${n}`, backedUpAt: null, sessions: n }),
	);
	const page = await radiusChosen(t, backups, restores);
	const trigger = await waitFor(() => {
		const found = document.querySelector<HTMLElement>("[data-backup-restore-whose]");
		assert.ok(found !== null);
		return found;
	});
	assert.equal(document.querySelectorAll("[role=radio][data-backup-restore-device]").length, 0, "no radios");
	assert.match(trigger.textContent ?? "", /^pi-6 · last backup not known · 6 sessions/, "the newest picked");
	await page.user.click(trigger);
	const item = await waitFor(() => {
		const found = document.querySelector<HTMLElement>('[data-backup-restore-device="device-3"]');
		assert.ok(found !== null);
		return found;
	});
	assert.equal(document.querySelectorAll("[data-backup-restore-device]").length, 6, "every backup listed");
	await page.user.click(item);
	await page.user.click(document.querySelector<HTMLElement>("[data-backup-restore-go]")!);
	await waitFor(() => assert.equal(restores.length, 1));
	assert.deepEqual(restores[0], { target: { type: "radius", settings: {} }, device: "device-3" });
});

it("says a backup's last time is not known where the target kept none", async (t) => {
	const buttons = await choices(t, [{ device: EARLIER, name: null, backedUpAt: null, sessions: 2 }]);
	assert.deepEqual(buttons.map(rowText), ["A Pilast backup not known · 2 sessions"]);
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
					RADIUS,
					{ thing: ids.thing("backup", BackupKind), kind: BackupKind.name, name: "Backup", ticks: ["manage"] },
				],
			},
			components: [componentOf(LocationPicker, () => null)],
			serve: [
				SIGNED_IN,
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

/** A folder picker that picks `~/a`, then `~/b`, on its two buttons. */
function TwoFolders(props: LocationPickerProps) {
	// Where backups go is a folder: the picker takes no choice there.
	const onChange = props.takes === "choice" ? undefined : props.onChange;
	const machine = "this-device" as MachineId;
	return (
		<>
			<button type="button" onClick={() => onChange?.({ machine, folder: "~/a" as FolderPath })}>
				a
			</button>
			<button type="button" onClick={() => onChange?.({ machine, folder: "~/b" as FolderPath })}>
				b
			</button>
		</>
	);
}

// ERNDL-1793: a place picked while the last one's look is out looks too (`overlap`), as a pick does.
// Astra and Opus, ERNDL-1793 round 1: the earlier look answering last replaced the later pick's backups.
it("looks in a second folder picked while the first one's look is out, and offers only its backups", async (t) => {
	const looked: string[] = [];
	const answers: ((backups: PiBackup[]) => void)[] = [];
	const page = await pageStandIns(
		{
			// The things plugin draws the folder's settings row (`ValueRow`) the picker stands in.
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
			components: [componentOf(LocationPicker, TwoFolders)],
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
					restoring: () => constant({ kind: "idle" }),
					cancelRestore: async () => null,
					backupsIn: (target) =>
						new Promise<PiBackup[]>((resolve) => {
							looked.push(JSON.stringify(target.settings));
							answers.push(resolve);
						}),
				})),
			],
		},
		context,
	);
	t.after(() => page.close(context));
	page.render(<RestoreCard />);
	await page.user.click(await page.screen.findByRole("button", { name: "a" }));
	await waitFor(() => assert.equal(looked.length, 1));
	await page.user.click(page.screen.getByRole("button", { name: "b" }));
	await waitFor(() => assert.equal(looked.length, 2, "the second look went with the first still out"));
	assert.ok(looked[0]!.includes("~/a") && looked[1]!.includes("~/b"), "in order");
	/**
	 * A round trip on the same link: an answer sent before it, or a call ended by its abort, has reached the page; React
	 * renders what it set on its scheduler's next turn.
	 */
	const roundTrip = async () => {
		const probe = page.host.hold(
			BackupKind.contract,
			{ workspace: ids.workspace("pi"), thing: ids.thing("backup", BackupKind) },
			context,
		);
		await withTicks(probe, "manage")!.isNew({}, context);
		probe.release();
		await new Promise((resolve) => setImmediate(resolve));
	};
	// The earlier look, aborted by the second pick, ended at once: an overtaken look offers nothing, so the card stays
	// on where the backup is until the latest pick answers.
	await roundTrip();
	assert.ok(document.querySelector("[data-backup-restore-device]") === null, "an overtaken look offers nothing");
	// The later pick answers first, the earlier one last.
	const backup = (device: string): PiBackup => ({ device, name: device, backedUpAt: NEWER, sessions: 1 });
	answers[1]!([backup("in-b")]);
	await waitFor(() => assert.ok(document.querySelector('[data-backup-restore-device="in-b"]') !== null));
	answers[0]!([backup("in-a")]);
	await roundTrip();
	const offered = [...document.querySelectorAll("[data-backup-restore-device]")].map((button) =>
		button.getAttribute("data-backup-restore-device"),
	);
	assert.deepEqual(offered, ["in-b"], "the latest pick's backups are offered");
	assert.deepEqual(page.errors, []);
});

// M3 review (Astra must 3): StrictMode's replayed effect asks whether the Pi is new twice, overlapping; the earlier
// read's answer or refusal arriving last was shown over the latest read's.
for (const earlier of ["new", "refused"] as const)
	it(`shows only the latest read of whether the Pi is new, the earlier one's ${earlier === "new" ? "answer" : "refusal"} arriving last dropped`, async (t) => {
		const asks: PromiseWithResolvers<boolean>[] = [];
		const pi = ids.workspace("pi");
		const thing = ids.thing("backup", BackupKind);
		const page = await pageStandIns(
			{
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [{ thing, kind: BackupKind.name, name: "Backup", ticks: ["manage"] }],
				},
				builtIns: ["things"],
				facets: [{ name: "backup-test-texts", facet: TEXTS }],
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
						backupsIn: async () => [],
						restoring: () => constant({ kind: "idle" }),
						cancelRestore: async () => null,
						isNew: () => {
							const ask = Promise.withResolvers<boolean>();
							asks.push(ask);
							return ask.promise;
						},
					})),
				],
			},
			context,
		);
		t.after(() => page.close(context));
		page.render(<RestoreCard />);
		await waitFor(() => assert.equal(asks.length, 2, "StrictMode's two reads, overlapping"));
		// A round trip on the same link: whatever was answered before it reached the page, React's next turn rendered.
		const roundTrip = async () => {
			const probe = page.host.hold(BackupKind.contract, { workspace: pi, thing }, context);
			await withTicks(probe, "manage")!.backupsIn({ type: "radius", settings: {} }, context);
			probe.release();
			await new Promise((resolve) => setImmediate(resolve));
		};
		const card = () => document.querySelector("[data-backup-restore]");
		// The latest read answers first: not new (no card), or new (the card).
		asks[1]!.resolve(earlier === "refused");
		await roundTrip();
		if (earlier === "refused") await waitFor(() => assert.ok(card() !== null, "the latest read: new"));
		else assert.ok(card() === null, "the latest read: not new");
		if (earlier === "new") asks[0]!.resolve(true);
		else asks[0]!.reject(new Error("The earlier read failed."));
		await roundTrip();
		await roundTrip();
		if (earlier === "new") assert.ok(card() === null, "the earlier read's answer, dropped");
		else assert.ok(card()?.querySelector("[data-error-line]") === null, "its refusal, dropped: no failure line");
	});
