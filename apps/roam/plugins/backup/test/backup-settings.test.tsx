// The backup thing's Settings part (`backup-settings.tsx`) in a page, over the Pi's own backup, going to a folder of This
// device: its sessions' sheet open over 20 sessions retrying, the counts changing draws neither the sheet's list nor its
// lines again, and one session's reason changing draws that session's line alone (the list keeps an unchanged row's
// object), its problem in the reader's words with its details apart. Each loaded session named by one names hold per page
// (`useTargetNames`), none holding a `Workspace`: one the reader may not hold keeps the generic label, a rename draws its
// line alone, More to 100 and 150 names every row in the list's order. A folder picked while the last pick's call is out
// goes too. Read only (seen from a place below Pi), the owner sees the rows with nothing to change, and no sessions'
// states while no place is chosen (`web.test.ts` moved it, ERNDL-1768). While backups are on, the note to keep the
// recovery key and the secrets plugin's row show for Pi's owner only, not while off or read only. A field a lock from the
// config files fixes is read only with the lock's words (the switch, or the target's changes); the other stays the
// owner's. The sessions' states are the case's, reported as their workers do, the backup off meanwhile.
// The part in a browser on the real server: `web.test.ts`.
// roam-test: server test/radius-service.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type FolderPath, idOf, type SessionId, TargetNames, Workspace } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { RadiusAccount } from "@earendil-works/pi-roam/v1/radius";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf, useThing } from "@earendil-works/pi-roam/v1/web";
import { LocationPicker, type LocationPickerProps } from "@earendil-works/pi-roam/v1/web/sessions";
import { waitFor } from "@testing-library/dom";
import { devicePolicy, homeFolder } from "../../../test/component-world.node.ts";
import { radiusSignedIn } from "../../../test/radius-case.node.ts";
import { type Tree, worldPage } from "../../../test/world-page.tsx";
import { BackupSettings, SETTINGS_READ } from "../backup-settings.tsx";
import { type BackupId, BackupKind, type BackupState } from "../contract.ts";
import { messages } from "../messages.ts";
import { BackupsList } from "../own.ts";
import { backsUpTo, lockInForce, report, sessionsIn, turnedOn } from "./backup-case.node.ts";

/** A page and the Pi's backup thing on it, with This device beside it. */
type Opened = {
	readonly page: ComponentPage;
	readonly backup: BackupId;
	readonly machine: MachineId;
};

/**
 * Who reads the part: the Pi's owner; an Admin of Pi who is no owner; or a manager, a Viewer the owner gave Admin on the
 * backup alone, who sees nothing else of an Admin's.
 */
type Reader = "owner" | "admin" | "manager";

/** The page of `reader`, once `make` set the backup up. */
async function opened<T extends object>(
	{
		reader = "owner",
		picker = Picker,
	}: { readonly reader?: Reader; readonly picker?: Parameters<typeof componentOf<LocationPickerProps>>[1] },
	make: (at: Tree & Omit<Opened, "page">) => Promise<T>,
): Promise<Opened & T> {
	return worldPage(
		{
			as: reader === "owner" ? "owner" : "outsider",
			builtIns: ["things", "environments", "backup", "secrets"],
			components: [componentOf(LocationPicker, picker)],
		},
		async (tree) => {
			const { pi, things, role } = tree;
			if (reader !== "owner") await role(pi, reader === "admin" ? "admin" : "viewer");
			const places = await things.placesIn(pi);
			const idIn = <I,>(of: (place: (typeof places)[number]) => I | undefined) =>
				places.map(of).find((id) => id !== undefined)!;
			const seeded = {
				backup: idIn((place) => idOf(BackupKind, place)),
				machine: idIn((place) => idOf(ThisDevice, place)) as MachineId,
			};
			if (reader === "manager") await role(pi, "admin", { thing: seeded.backup });
			return { ...seeded, ...(await make({ ...tree, ...seeded })) };
		},
	);
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The part, held as its host holds it (read-only unless `editing`). */
function Part({ of: { page, backup }, editing = false }: { readonly of: Opened; readonly editing?: boolean }) {
	const hold = useThing(BackupKind, page.pi, backup, SETTINGS_READ);
	return hold.kind === "ready" ? (
		<BackupSettings
			held={hold.held}
			readOnly={!editing}
			kept={null}
			route={NO_ROUTE}
			thing={backup}
			workspace={page.pi}
		/>
	) : null;
}

/** The folder picker's stand-in (the sessions plugin's): its words alone without `onChange`, else its button. */
function Picker(props: LocationPickerProps) {
	const { onChange } = props;
	return onChange === undefined ? (
		<span data-sessions-location-words="">Choose</span>
	) : (
		<button data-sessions-location="" type="button">
			{props.takes === "choice" ? "Choose" : (props.value?.folder ?? "Choose")}
		</button>
	);
}

/**
 * The part over `count` sessions in Team in `state` (`hidden`: those the reader may not see), the sheet of that state
 * opened once its count is in. The backup is off, so the states stay what the case reports.
 */
async function sheetOver(
	count: number,
	{
		hidden = [],
		refused,
		state = { kind: "synced" },
	}: { readonly hidden?: readonly number[]; readonly refused?: string; readonly state?: BackupState } = {},
): Promise<Opened & { readonly sessions: readonly SessionId[] }> {
	const of = await opened({ reader: hidden.length === 0 ? "owner" : "manager" }, async ({ team, role, machine }) => {
		await backsUpTo(machine);
		const sessions = await sessionsIn(team, count);
		await report(sessions, state);
		for (const at of hidden) await role(sessions[at]!, "none");
		return { sessions };
	});
	const { page } = of;
	if (refused !== undefined) page.calls.refuseHolds(BackupsList, refused);
	page.render(<Part of={of} />);
	await waitFor(() =>
		assert.equal(document.querySelector(`[data-backup-count="${state.kind}"]`)?.textContent, `${count}`),
	);
	await page.user.click(document.querySelector<HTMLElement>(`[data-backup-state="${state.kind}"]`)!);
	return of;
}

/** `session`'s line, and the name it shows. */
const lineOf = (session: SessionId) => document.querySelector(`[data-backup-session="${session}"]`);
const nameOf = (session: SessionId) => lineOf(session)?.querySelector("span, p, div")?.textContent;

/** The lines drawn, in order: each session's id and the name it shows. */
const lines = () =>
	[...document.querySelectorAll("[data-backup-session]")].map(
		(line) => `${line.getAttribute("data-backup-session")}=${line.querySelector("span, p, div")?.textContent}`,
	);

/** Presses the sheet's More. */
const more = async (page: ComponentPage) => {
	await page.loaded();
	await page.user.click(await page.screen.findByRole("button", { name: "More sessions" }));
};

describe("the backup's sessions sheet on the page", () => {
	it("draws no line again for the counts, and only the line of the session that changed", async () => {
		const retrying = (key: "machineUnavailable" | "folderMissing", details: string): BackupState => ({
			kind: "retrying",
			problem: {
				message: key === "folderMissing" ? messages.message(key, "/Volumes/Backup") : messages.message(key),
				details,
			},
		});
		const { page, sessions } = await sheetOver(20, { state: retrying("machineUnavailable", "") });
		await waitFor(() => assert.equal(document.querySelectorAll("[data-backup-session]").length, 20));
		await waitFor(() => assert.equal(nameOf(sessions[19]!), "Session 19"));
		const others = await sessionsIn(page.team, 1);
		await page.loaded();
		for (const part of ["SessionLine", "SessionsIn", "BackupSettings"]) page.rendered(part);
		await report(others, { kind: "paused", reason: "off" });
		await waitFor(() => assert.notEqual(page.rendered("BackupSettings").length, 0));
		assert.equal(document.querySelector('[data-backup-count="paused"]')?.textContent, "1");
		assert.deepEqual(page.rendered("SessionsIn"), [], "the open sheet not drawn again for the counts");
		assert.deepEqual(page.rendered("SessionLine"), []);
		// The target's own reason, in the reader's words, its details apart.
		await report([sessions[3]!], retrying("folderMissing", "ENOENT"));
		await waitFor(() =>
			assert.match(
				lineOf(sessions[3]!)?.textContent ?? "",
				/Retrying: The folder \/Volumes\/Backup isn't there now/,
			),
		);
		assert.equal(lineOf(sessions[3]!)?.querySelector("[data-backup-details]")?.textContent, "ENOENT");
		assert.deepEqual(page.rendered("SessionLine"), [sessions[3]], "only the changed session's line");
	});

	it("shows a failed sessions read instead of an empty sheet", async () => {
		const { page } = await sheetOver(1, { refused: "List unavailable" });
		assert.match((await page.screen.findByRole("alert")).textContent ?? "", /List unavailable/);
		assert.equal(lines().length, 0);
	});

	it("shows a paging failure in the sessions sheet and keeps the loaded rows for a retry", async () => {
		const { page } = await sheetOver(51);
		page.calls.refuse(BackupsList, "more", new Error("Page unavailable"));
		await more(page);
		assert.match((await page.screen.findByRole("alert")).textContent ?? "", /Page unavailable/);
		assert.equal(lines().length, 50);
		await more(page);
		await waitFor(() => assert.equal(lines().length, 51));
		assert.ok(page.screen.queryByRole("alert") === null);
	});

	it("names every loaded session through one names hold per page: hidden ones keep the label, a rename one line", async () => {
		const { page, sessions } = await sheetOver(150, { hidden: [5] });
		await waitFor(() => assert.equal(nameOf(sessions[49]!), "Session 49"));
		assert.equal(nameOf(sessions[5]!), "A session", "a session the reader may not hold keeps the generic label");
		// More to 100 and 150: every row named, in the list's order.
		for (const shown of [100, 150]) {
			await more(page);
			await waitFor(() => assert.equal(nameOf(sessions[shown - 1]!), `Session ${shown - 1}`));
		}
		assert.deepEqual(
			lines(),
			sessions.map((session, at) => `${session}=${at === 5 ? "A session" : `Session ${at}`}`),
		);
		// No `Workspace` of a session held for a line; one names hold per page of 50.
		const holds = page.frames.holds();
		const places = holds.filter(({ contract }) => contract === Workspace.name);
		assert.deepEqual(
			places.filter(({ params }) => sessions.some((session) => params.includes(session))),
			[],
		);
		assert.equal(holds.filter(({ contract }) => contract === TargetNames.name).length, 3);
		await page.loaded();
		page.rendered("SessionLine");
		await page.things.renameWorkspace({ workspace: sessions[120]!, name: "Renamed" });
		await waitFor(() => assert.equal(nameOf(sessions[120]!), "Renamed"));
		assert.deepEqual(page.rendered("SessionLine"), [sessions[120]], "only the renamed session's line");
	});
});

/**
 * The part for `reader`, the backup going to the folder `backups`, on as `enabled` says, read
 * only as `readOnly` says; `lock`: the field the device policy fixes at the value it has; `account`: whether the Pi is
 * signed in to Radius, or the account's read fails.
 */
async function settingsFor({
	reader = "owner",
	enabled = true,
	readOnly = false,
	lock,
	account = "signedOut",
}: {
	readonly reader?: Reader;
	readonly enabled?: boolean;
	readonly readOnly?: boolean;
	readonly lock?: "enabled" | "target";
	readonly account?: "signedOut" | "signedIn" | "failed";
} = {}): Promise<Opened & { readonly folder: string }> {
	const of = await opened({ reader }, async ({ machine }) => {
		const folder = await backsUpTo(machine);
		if (enabled) await turnedOn();
		if (account === "signedIn") await radiusSignedIn();
		return { folder };
	});
	const { page, folder } = of;
	if (account === "failed") page.calls.refuseHolds(RadiusAccount, "Radius account unavailable");
	if (lock !== undefined) {
		const target = {
			type: "folder",
			settings: { machine: { thing: ThisDevice.name }, path: folder },
		};
		const value = lock === "enabled" ? { enabled } : { target };
		await devicePolicy("pi.json", { kinds: { [BackupKind.name]: { value, lock: true } } });
		await lockInForce();
	}
	page.render(<Part editing={!readOnly} of={of} />);
	await waitFor(() => assert.equal(document.querySelector('[data-backup-count="synced"]')?.textContent, "0"));
	if (lock !== undefined)
		await waitFor(() => assert.ok(document.querySelector("[data-backup-locked]") !== null, "the lock's words"));
	await page.loaded();
	return of;
}

/** The page's calls on the backup, each its method and argument. */
const asked = (page: ComponentPage) =>
	page.calls.log
		.filter(({ contract }) => contract === BackupKind.name)
		.map(({ method, args }) => ({ method, args: args[0] }));

describe("the Radius target", () => {
	it("keeps a delegated manager's target choice without linking to a hidden account", async () => {
		const { page } = await settingsFor({ reader: "manager" });
		await page.screen.findByRole("button", { name: "Back up to your Radius account" });
		assert.ok(document.querySelector("[data-backup-radius-setup]") === null);
	});

	it("keeps the target choice beside an account read failure without offering setup", async () => {
		const { page } = await settingsFor({ account: "failed" });
		await page.screen.findByRole("alert");
		const pick = page.screen.getByRole("button", { name: "Back up to your Radius account" });
		assert.ok(document.querySelector("[data-backup-radius-setup]") === null);
		// Nobody is signed in to Radius: the server refuses it as where backups go.
		await page.user.click(pick);
		await waitFor(() => assert.equal(page.screen.getAllByRole("alert").length, 2));
		assert.deepEqual(
			asked(page).map(({ method }) => method),
			["setTarget"],
		);
	});

	it("explains who can sign in without offering a non-owner a setup link or a failing write", async () => {
		const { page } = await settingsFor({ reader: "admin" });
		await page.screen.findByText(/An owner must sign in/);
		assert.ok(document.querySelector("a[data-backup-radius-setup], [data-backup-radius]") === null);
		assert.ok(document.querySelector("[data-sessions-location]") !== null);
		assert.deepEqual(asked(page), []);
	});

	it("sends one target choice when signed in and keeps the saved folder and error on refusal", async () => {
		const { page, folder } = await settingsFor({ account: "signedIn" });
		page.calls.refuse(BackupKind, "setTarget", new Error("Backup target refused"));
		await page.user.click(await page.screen.findByRole("button", { name: "Back up to your Radius account" }));
		assert.match((await page.screen.findByRole("alert")).textContent ?? "", /Backup target refused/);
		assert.deepEqual(asked(page), [{ method: "setTarget", args: { type: "radius", settings: {} } }]);
		assert.equal(document.querySelector("[data-sessions-location]")?.textContent, folder);
		assert.ok(document.querySelector("[data-backup-radius]") !== null);
	});
});

/** Whether the note to keep the recovery key and the secrets plugin's row show. */
const noteShown = () => ({
	note: document.querySelector("[data-backup-save-recovery-key]") !== null,
	row: document.querySelector("[data-secrets-recovery-key-row]") !== null,
});

describe("the backup thing's Settings part under a lock from the config files", () => {
	it("draws the switch a lock fixes read only with the lock's words; the target stays the owner's to change", async () => {
		await settingsFor({ lock: "enabled" });
		assert.equal(document.querySelector("[data-backup-locked]")?.textContent, "Set by device policy");
		assert.equal(document.querySelector("[data-backup-enabled]")?.hasAttribute("data-disabled"), true);
		assert.ok(document.querySelector("[data-backup-clear]") !== null, "the target's Clear still offered");
	});

	it("offers no change of a target a lock fixes", async () => {
		await settingsFor({ lock: "target" });
		assert.ok(document.querySelector("[data-backup-clear]") === null, "no Clear");
		assert.equal(document.querySelector("[data-backup-enabled]")?.hasAttribute("data-disabled"), false);
	});
});

describe("the switch while backups are coming soon", () => {
	it("draws the switch read only while backups are off, saying they are coming soon", async () => {
		await settingsFor({ enabled: false });
		const toggle = document.querySelector("[data-backup-enabled]");
		assert.equal(toggle?.hasAttribute("data-disabled"), true);
		assert.match(toggle?.closest("label")?.textContent ?? "", /Coming soon: backups can't be turned on yet\./);
	});

	it("keeps the switch of backups already on, to turn them off", async () => {
		await settingsFor();
		const toggle = document.querySelector("[data-backup-enabled]");
		await waitFor(() => assert.equal(toggle?.hasAttribute("data-disabled"), false));
		assert.doesNotMatch(toggle?.closest("label")?.textContent ?? "", /Coming soon/);
	});
});

describe("the note to keep the recovery key", () => {
	it("shows the owner the note and the recovery key's row while backups are on", async () => {
		await settingsFor();
		await waitFor(() => assert.deepEqual(noteShown(), { note: true, row: true }));
	});

	for (const [who, options] of [
		["to anyone but the owner", { reader: "admin" }],
		["while backups are off", { enabled: false }],
		["while the part is read only", { readOnly: true }],
	] as const)
		it(`shows no note ${who}`, async () => {
			await settingsFor(options);
			assert.deepEqual(noteShown(), { note: false, row: false });
		});
});

describe("the backup thing's Settings part read only", () => {
	it("shows the owner its rows with nothing to change", async () => {
		const of = await opened({}, async () => ({}));
		of.page.render(<Part of={of} />);
		await waitFor(() =>
			assert.ok(
				document.querySelector("[data-backup-settings] [data-sessions-location-words]") !== null,
				"the rows",
			),
		);
		await of.page.loaded();
		assert.ok(document.querySelector("[data-backup-enabled]")?.hasAttribute("data-disabled"), "the switch read only");
		// No place chosen: no sessions' states to show (a state is a place's).
		for (const absent of [
			"[data-backup-target] [data-sessions-location]",
			"[data-backup-radius]",
			"[data-backup-clear]",
			"[data-backup-state]",
		])
			assert.ok(document.querySelector(absent) === null, `no ${absent}`);
	});
});

// ERNDL-1793: a pick while the one before is out goes too (`overlap`): the latest wins, as before.
describe("where backups go", () => {
	it("takes a second folder picked while the first one's call is out: both go, the latest last", async () => {
		/** A folder picker that picks `folders`' two, on a button each, and says where backups go now. */
		let folders: readonly { readonly machine: MachineId; readonly folder: FolderPath }[] = [];
		function TwoFolders(props: LocationPickerProps) {
			// Where backups go is a folder: the picker takes no choice there.
			if (props.takes === "choice") return null;
			return (
				<>
					<span data-goes-to="">{props.value?.folder}</span>
					{["a", "b"].map((name, at) => (
						<button key={name} onClick={() => props.onChange?.(folders[at]!)} type="button">
							{name}
						</button>
					))}
				</>
			);
		}
		const of = await opened({ picker: TwoFolders }, async ({ machine }) => {
			folders = [
				{ machine, folder: (await homeFolder("a")) as FolderPath },
				{ machine, folder: (await homeFolder("b")) as FolderPath },
			];
			return {};
		});
		const { page } = of;
		page.render(<Part editing of={of} />);
		const first = page.calls.hold(BackupKind, "setTarget");
		const second = page.calls.hold(BackupKind, "setTarget");
		await page.user.click(await page.screen.findByRole("button", { name: "a" }));
		await first.made;
		await page.user.click(page.screen.getByRole("button", { name: "b" }));
		await waitFor(() => assert.equal(asked(page).length, 2, "the second pick went with the first still out"));
		assert.deepEqual(
			asked(page).map(({ args }) => args),
			folders.map(({ machine, folder }) => ({ type: "folder", settings: { machine, path: folder } })),
			"in order",
		);
		first.release();
		second.release();
		await page.loaded();
		await waitFor(() =>
			assert.equal(document.querySelector("[data-goes-to]")?.textContent, folders[1]!.folder, "the latest wins"),
		);
		assert.ok(page.screen.queryByRole("alert") === null, "an overtaken pick's refusal is no one's to read");
	});
});
