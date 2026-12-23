// The owner's restore card (`restore-card.tsx`, `RestoreCard`) in a page, on a new Pi signed in to a Radius whose account
// holds the case's backups (`radius-backups.ts`): two backups found under one machine's name are told apart by when each
// last backed up and its sessions, in the order `backupsIn` gives (newest first), no device id shown; one of today or
// yesterday says so with the time of day; a backup the target kept no time for says so; the backup thing's hold failing
// says why on the card instead of drawing nothing; a restore under way shows how far it is, that changes made elsewhere are
// not kept, and Cancel, and a cancelled one says so above the steps; a stuck one says the Pi stays held, with no steps; a
// folder picked while the last look is out looks too; the old Pi's recovery key's field is hidden until Show, Restore sends
// the key when typed (trimmed) and none when the field is empty, and leaving the step forgets it.
// roam-test: server plugins/backup/test/radius-backups.ts

import assert from "node:assert/strict";
import { it } from "node:test";
import { type FolderPath, formatTime, idOf } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import { LocationPicker, type LocationPickerProps } from "@earendil-works/pi-roam/v1/web/sessions";
import { waitFor } from "@testing-library/dom";
import { radiusSignedIn } from "../../../test/radius-case.node.ts";
import { present, type Tree, worldPage } from "../../../test/world-page.tsx";
import { BackupKind, type PiBackup } from "../contract.ts";
import { RestoreCard } from "../restore-card.tsx";
import { folderHolds, radiusHolds, radiusHoldsBack, restoreStuck } from "./restore-case.node.ts";

/** Two devices made in the same millisecond: UUIDv7s of one time, so the same first digits. */
const [EARLIER, LATER] = ["019b1c2d-3e4f-7a01-8b2c-3d4e5f601234", "019b1c2d-3e4f-7a02-9c3d-4e5f6a71abcd"];

/** When the newer of the two last backed up, and the older, a day before. */
const NEWER = ids.epochMs(1_796_000_000_000);
const OLDER = ids.epochMs(1_796_000_000_000 - 86_400_000);

/** An hour, in milliseconds. */
const HOUR = 3_600_000;

/** The time as the card shows it for a day before yesterday, in the test's language. */
const shown = (at: number) => formatTime(at, { dateStyle: "medium", timeStyle: "short" });

/** The owner's page on a new Pi, once `make` made what the case needs; the folder picker `picker` in the sessions' place. */
function opened<T extends object>(
	make: (at: Tree) => Promise<T>,
	picker: Parameters<typeof componentOf<LocationPickerProps>>[1] = () => null,
): Promise<T & { readonly page: ComponentPage }> {
	return worldPage(
		{
			as: "owner",
			builtIns: ["things", "environments", "backup"],
			components: [componentOf(LocationPicker, picker)],
		},
		make,
	);
}

/** The page and its backup buttons once the owner chose Radius, whose account holds `backups`. */
async function choices(backups: readonly PiBackup[]) {
	const { page } = await opened(async () => {
		await radiusHolds(backups);
		await radiusSignedIn();
		return {};
	});
	page.render(<RestoreCard />);
	await page.loaded();
	await page.user.click(await page.screen.findByRole("button", { name: "Your Radius account" }));
	const buttons = await waitFor(() => {
		const found = [...document.querySelectorAll<HTMLElement>("[data-backup-restore-device]")];
		assert.equal(found.length, backups.length);
		return found;
	});
	return { page, buttons };
}

it("tells two backups under one machine's name apart by when each last backed up, in the order listed", async () => {
	const { page, buttons } = await choices([
		{ device: LATER, name: "laptop", backedUpAt: NEWER, sessions: 23 },
		{ device: EARLIER, name: "laptop", backedUpAt: OLDER, sessions: 1 },
	]);
	assert.deepEqual(
		buttons.map((button) => button.getAttribute("data-backup-restore-device")),
		[LATER, EARLIER],
	);
	assert.ok(
		page.screen.getByRole("button", { name: `laptop Last backed up ${shown(NEWER)} · 23 sessions` }) === buttons[0],
	);
	assert.ok(
		page.screen.getByRole("button", { name: `laptop Last backed up ${shown(OLDER)} · 1 session` }) === buttons[1],
	);
});

it("says today or yesterday with the time of day for a backup of those days", async () => {
	const midnight = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()).getTime();
	// Noon of today and of yesterday, by the reader's calendar.
	const [today, yesterday] = [midnight + 12 * HOUR, midnight - 12 * HOUR].map((at) => ids.epochMs(at));
	const { page } = await choices([
		{ device: LATER, name: "laptop", backedUpAt: today, sessions: 2 },
		{ device: EARLIER, name: "laptop", backedUpAt: yesterday, sessions: 2 },
	]);
	const clock = (at: number) => formatTime(at, { timeStyle: "short" });
	assert.ok(page.screen.getByRole("button", { name: `laptop Last backed up today ${clock(today)} · 2 sessions` }));
	assert.ok(
		page.screen.getByRole("button", { name: `laptop Last backed up yesterday ${clock(yesterday)} · 2 sessions` }),
	);
});

it("restores with the old Pi's recovery key when typed, and without one when the field is left empty", async () => {
	const { page, buttons } = await choices([{ device: LATER, name: "laptop", backedUpAt: NEWER, sessions: 1 }]);
	const button = buttons[0]!;
	const restores = () => page.calls.log.filter(({ method }) => method === "restore").map(({ args }) => args[0]);
	const field = document.querySelector<HTMLInputElement>("[data-backup-restore-key]");
	assert.ok(field !== null, "the recovery key's field shows before Restore");
	assert.equal(field.type, "password", "hidden as a credential's field is");
	await page.user.click(document.querySelector<HTMLElement>("[data-backup-restore-key-show]")!);
	assert.equal(field.type, "text", "shown on Show");
	await page.user.type(field, " 7K2M-Q9XD ");
	// Neither restore runs: each is refused before it reaches the server.
	page.calls.refuse(BackupKind, "restore", new Error("not now"));
	await page.user.click(button);
	await waitFor(() => assert.equal(restores().length, 1));
	const target = { type: "radius", settings: {} };
	assert.deepEqual(restores()[0], { target, device: LATER, key: "7K2M-Q9XD" });
	await page.screen.findByText("not now");
	await page.loaded();
	await page.user.clear(field);
	page.calls.refuse(BackupKind, "restore", new Error("not now"));
	await page.user.click(button);
	await waitFor(() => assert.equal(restores().length, 2));
	assert.deepEqual(restores()[1], { target, device: LATER }, "no key: none sent");
	await page.screen.findByText("not now");
	await page.loaded();
	await page.user.type(field, "7K2M");
	await page.user.click(page.screen.getByRole("button", { name: "Back" }));
	await page.user.click(await page.screen.findByRole("button", { name: "Your Radius account" }));
	const again = (await present("[data-backup-restore-key]")) as HTMLInputElement;
	assert.equal(again.value, "", "leaving the step forgot the key");
	assert.equal(again.type, "password", "and hides it again");
});

it("says a backup's last time is not known where the target kept none", async () => {
	const { page } = await choices([{ device: EARLIER, name: null, backedUpAt: null, sessions: 2 }]);
	assert.ok(page.screen.getByRole("button", { name: "A Pi Last backup not known · 2 sessions" }));
});

it("offers the same way back to the source picker when there are no backups", async () => {
	const { page } = await choices([]);
	await page.user.click(await page.screen.findByRole("button", { name: "Back" }));
	await page.screen.findByRole("button", { name: "Your Radius account" });
});

it("says why when the backup thing's hold fails, instead of drawing no card", async () => {
	// Page audit round 2: a failed hold was drawn as no card, so the owner never learned a restore was offered.
	const { page } = await opened(async () => ({}));
	page.calls.refuseHolds(BackupKind, "test: the backup is broken");
	page.render(<RestoreCard />);
	assert.match((await present("[data-backup-restore] [data-error-line]")).textContent ?? "", /the backup is broken/);
});

it("shows how far a restore is with Cancel, and a cancelled one says so above the steps", async () => {
	// Q6: nothing runs during a restore; the page shows its progress, and the owner can cancel it.
	const { page } = await opened(async () => {
		await radiusHoldsBack(LATER, 3, 7);
		await radiusSignedIn();
		return {};
	});
	page.render(<RestoreCard />);
	await page.loaded();
	await page.user.click(await page.screen.findByRole("button", { name: "Your Radius account" }));
	await page.user.click(await present(`[data-backup-restore-device="${LATER}"]`));
	await waitFor(() =>
		assert.equal(
			document.querySelector("[data-backup-restore-progress]")?.textContent,
			"Restoring your Pi… 3 of 7 sessions",
		),
	);
	assert.match(document.querySelector('[data-backup-restore="pulling"]')?.textContent ?? "", /Changes made elsewhere/);
	await page.user.click(document.querySelector<HTMLElement>("[data-backup-restore-cancel]")!);
	await waitFor(() =>
		assert.match(document.querySelector("[data-backup-restore]")?.textContent ?? "", /The restore was canceled/),
	);
	assert.ok(document.querySelector("[data-backup-restore-progress]") === null, "the steps again");
	assert.equal(page.calls.log.filter(({ method }) => method === "cancelRestore").length, 1);
});

it("says a stuck restore holds the Pi, with no steps to try again", async () => {
	// Astra's probe (Q6 r2): a mark that couldn't be removed said "Nothing changed" and offered a retry.
	const { page } = await opened(async () => {
		await radiusSignedIn();
		await restoreStuck("mark sync failed");
		return {};
	});
	page.render(<RestoreCard />);
	const said = (await present('[data-backup-restore="stuck"]')).textContent ?? "";
	assert.match(said, /the mark couldn't be removed/);
	assert.match(said, /mark sync failed/);
	await page.loaded();
	assert.ok(document.querySelector("[data-backup-restore-radius]") === null, "no steps to try again");
});

// ERNDL-1793: a place picked while the last one's look is out looks too (`overlap`), as a pick does.
// Astra and Opus, ERNDL-1793 round 1: the earlier look answering last replaced the later pick's backups.
it("looks in a second folder picked while the first one's look is out, and offers only its backups", async () => {
	/** A folder picker that picks `folders`' two, on a button each. */
	let folders: readonly { readonly machine: MachineId; readonly folder: FolderPath }[] = [];
	function TwoFolders(props: LocationPickerProps) {
		// Where a backup is is a folder: the picker takes no choice there.
		const onChange = props.takes === "choice" ? undefined : props.onChange;
		return ["a", "b"].map((name, at) => (
			<button key={name} onClick={() => onChange?.(folders[at]!)} type="button">
				{name}
			</button>
		));
	}
	const { page } = await opened(async ({ pi, things }) => {
		const machine = (await things.placesIn(pi))
			.map((place) => idOf(ThisDevice, place))
			.find((id) => id !== undefined)! as MachineId;
		folders = [
			{ machine, folder: (await folderHolds("a", "in-a")) as FolderPath },
			{ machine, folder: (await folderHolds("b", "in-b")) as FolderPath },
		];
		return {};
	}, TwoFolders);
	const looked = () => page.calls.log.filter(({ method }) => method === "backupsIn").map(({ args }) => args[0]);
	page.render(<RestoreCard />);
	const a = await page.screen.findByRole("button", { name: "a" });
	await page.loaded();
	// The first look is answered, its answer still on its way to the page as the second folder is picked.
	const first = page.calls.holdAnswer(BackupKind, "backupsIn");
	await page.user.click(a);
	await first.answered;
	const latest = page.calls.hold(BackupKind, "backupsIn");
	await page.user.click(page.screen.getByRole("button", { name: "b" }));
	await waitFor(() => assert.equal(looked().length, 2, "the second look went with the first still out"));
	const settings = ({ machine, folder }: (typeof folders)[number]) => ({
		type: "folder",
		settings: { machine, path: folder },
	});
	assert.deepEqual(looked(), folders.map(settings), "in order");
	assert.ok(
		page.screen.queryByRole("button", { name: "b" }) !== null,
		"still where the backup is: no look answered yet",
	);
	latest.release();
	await present('[data-backup-restore-device="in-b"]');
	// The earlier look's answer comes last.
	first.release();
	await page.loaded();
	const offered = [...document.querySelectorAll("[data-backup-restore-device]")].map((button) =>
		button.getAttribute("data-backup-restore-device"),
	);
	assert.deepEqual(offered, ["in-b"], "the latest pick's backups stay: an overtaken look offers nothing");
});

// M3 review (Astra must 3): StrictMode's replayed effect asks whether the Pi is new twice, overlapping; the earlier
// read's answer or refusal arriving last was shown over the latest read's.
for (const earlier of ["new", "refused"] as const)
	it(`shows only the latest read of whether the Pi is new, the earlier one's ${earlier === "new" ? "answer" : "refusal"} arriving last dropped`, async () => {
		// The Pi is in use while the latest read is answered, and new again before the earlier one is.
		const { page, session } = await opened(async ({ place, team }) => ({
			session: earlier === "new" ? await place("Deploy fix", team, SessionWorkspace, NOWHERE) : undefined,
		}));
		const [first, latest] = [page.calls.hold(BackupKind, "isNew"), page.calls.hold(BackupKind, "isNew")];
		page.render(<RestoreCard />);
		await latest.made;
		const asks = () => page.calls.log.filter(({ method }) => method === "isNew").length;
		assert.equal(asks(), 2, "StrictMode's two reads, overlapping");
		const card = () => document.querySelector("[data-backup-restore]");
		page.rendered("Steps");
		latest.release();
		if (session === undefined) await waitFor(() => assert.ok(card() !== null, "the latest read: new"));
		else {
			// Not new draws nothing: the steps render again once the answer is in.
			await waitFor(() => assert.notEqual(page.rendered("Steps").length, 0));
			assert.ok(card() === null, "the latest read: not new");
			await page.things.removeWorkspace({ workspace: session });
		}
		if (earlier === "new") first.release();
		else first.refuse(new Error("The earlier read failed."));
		await page.loaded();
		assert.equal(asks(), 2, "asked no more");
		if (earlier === "new") assert.ok(card() === null, "the earlier read's answer, dropped");
		else assert.ok(card()?.querySelector("[data-error-line]") === null, "its refusal, dropped: no failure line");
	});

/** A session working nowhere. */
const NOWHERE = { model: null, location: null };
