// The backup thing's Settings part (`backup-settings.tsx`) on page stand-ins, its sessions' sheet open over 20
// sessions synced: the counts changing draws neither the sheet's list nor its lines again, and one session's row
// changing draws that session's line alone (the list keeps an unchanged row's object), its problem in the reader's
// words with its details apart. Each loaded session named by one
// names hold per page (`useTargetNames`), none holding a `Workspace`: one the reader may not hold keeps the generic
// label, a rename draws its line alone, More to 100 and 150 names every row in the list's order. A folder picked while
// the last pick's call is out goes too. Read only (seen from a place below Pi), the owner sees the rows with nothing to
// change, and no sessions' states while no place is chosen (`web.test.ts` moved it, ERNDL-1768). While backups are on,
// the note to keep the recovery key and the secrets plugin's row show for Pi's owner only, not while off or read only.
// A field a lock from the config files fixes is read only with the lock's words (the switch, or the target's changes);
// the other stays the owner's.
// The part in a browser on the real server: `web.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type EpochMs,
	type FolderPath,
	ordered,
	TargetNames,
	Translations,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type AccountState, RadiusAccount } from "@earendil-works/pi-roam/v1/radius";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { componentOf, useThing } from "@earendil-works/pi-roam/v1/web";
import { RecoveryKeyRow } from "@earendil-works/pi-roam/v1/web/secrets";
import { LocationPicker, type LocationPickerProps } from "@earendil-works/pi-roam/v1/web/sessions";
import { waitFor } from "@testing-library/dom";
import { BackupSettings, SETTINGS_READ } from "../backup-settings.tsx";
import { BackupKind, type BackupTargetId, type Counts } from "../contract.ts";
import { messages } from "../messages.ts";
import { BackupsList, SessionBackupRow } from "../own.ts";

const pi = ids.workspace("pi");
const backup = ids.thing("backup", BackupKind);

/** The backup plugin's texts, as its web facet contributes them. */
const TEXTS = defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
});

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The part, held as its host holds it (read-only unless `editing`). */
function Part({ editing = false }: { readonly editing?: boolean }) {
	const hold = useThing(BackupKind, pi, backup, SETTINGS_READ);
	return hold.kind === "ready" ? (
		<BackupSettings held={hold.held} readOnly={!editing} kept={null} route={NO_ROUTE} thing={backup} workspace={pi} />
	) : null;
}

/** The sessions in a state, the longest in it first. */
const RowOrder = ordered(SessionBackupRow, { key: ["session"], order: ["changedAt", "session"] });

/** Session `n`'s row, synced since `at`. */
const row = (n: number, at = n): SessionBackupRow => ({
	session: ids.session(`s${n}`),
	state: { kind: "synced" },
	changedAt: at as EpochMs,
});

/** Sessions `s0` to `s<n-1>` right below Pi, named `Session <n>`; the reader stands in none of `hidden`. */
const sessionPlaces = (n: number, hidden: readonly number[] = []) =>
	Array.from({ length: n }, (_, at) => ({
		workspace: ids.workspace(`s${at}`),
		kind: ids.kind("pi.sessions.session"),
		name: `Session ${at}`,
		...(hidden.includes(at) ? { ticks: "none" as const } : {}),
	}));

/**
 * The part on page stand-ins over `n` synced sessions (`hidden`: those the reader may not hold), its synced sheet open
 * once its count is in; `rows` the list's source.
 */
async function sheetOver(n: number, hidden: readonly number[] = [], onRead?: (request: "first" | "more") => void) {
	const counts = standInValue<Counts>({ synced: n, retrying: 0, paused: 0, stopped: 0 });
	const rows = standInRows(
		"backups",
		RowOrder,
		Array.from({ length: n }, (_, at) => row(at)),
	);
	const page = await pageStandIns(
		{
			builtIns: ["things"],
			// The plugin's texts: a state's problem is shown in the reader's words.
			facets: [{ name: "backup-test-texts", facet: TEXTS }],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing: backup, kind: BackupKind.name, name: "Backup", ticks: ["manage"] }],
				children: sessionPlaces(n, hidden),
			},
			serve: [
				rows,
				standIn(BackupKind, ({ self, answer }) => ({
					enabled: () => constant(true),
					target: () => constant({ target: "target-1" as BackupTargetId, type: "radius", settings: {} }),
					server: () => constant(null),
					counts: () => counts.watch(self),
					setEnabled: (args, ctx) => answer("setEnabled", args, ctx),
					setTarget: (args, ctx) => answer("setTarget", args, ctx),
					isNew: (args, ctx) => answer("isNew", args, ctx),
					backupsIn: (args, ctx) => answer("backupsIn", args, ctx),
					restore: (args, ctx) => answer("restore", args, ctx),
					restoring: () => constant({ kind: "idle" }),
					cancelRestore: (args, ctx) => answer("cancelRestore", args, ctx),
				})),
				{
					serve: (host) =>
						host.serve(
							BackupsList,
							(_params, _principal, _admitted, self) => {
								onRead?.("first");
								const list = rows.list(self, "list", { first: 50 });
								return {
									list: list.value,
									more: (ctx) => {
										onRead?.("more");
										return list.more(ctx);
									},
								};
							},
							{ admit: () => constant(allow({})) },
						),
				},
			],
		},
		context,
	);
	// Every hold the page takes, by contract name: the held store takes each through its host's `hold`, so this counts
	// the page's real takes (page stand-ins have no frame counter to count them by).
	const held: string[] = [];
	const hold = page.host.hold.bind(page.host);
	Object.assign(page.host, {
		hold: (...args: Parameters<typeof hold>) => {
			held.push(args[0].name);
			return hold(...args);
		},
	});
	page.render(<Part />);
	await waitFor(() => assert.equal(document.querySelector('[data-backup-count="synced"]')?.textContent, `${n}`));
	await page.user.click(document.querySelector('[data-backup-state="synced"]')!);
	return { page, counts, rows, held };
}

/** The lines drawn, in order: each session's id and the name it shows. */
const lines = () =>
	[...document.querySelectorAll("[data-backup-session]")].map(
		(line) => `${line.getAttribute("data-backup-session")}=${line.querySelector("span, p, div")?.textContent}`,
	);

/** Session `s<at>`'s line's name, as drawn. */
const nameOf = (at: number) =>
	lines()
		.find((line) => line.startsWith(`s${at}=`))
		?.split("=")[1];

describe("the backup's sessions sheet on the page", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("draws no line again for the counts, and only the line of the session that changed", async () => {
		const opened = await sheetOver(20);
		page = opened.page;
		const { counts, rows } = opened;
		await waitFor(() => assert.equal(document.querySelectorAll("[data-backup-session]").length, 20));
		await waitFor(() => assert.equal(nameOf(19), "Session 19"));
		page.rendered("SessionLine");
		page.rendered("SessionsIn");
		page.rendered("BackupSettings");
		counts.set({ synced: 20, retrying: 1, paused: 0, stopped: 0 });
		await waitFor(() => assert.notEqual(page!.rendered("BackupSettings").length, 0));
		assert.deepEqual(page.rendered("SessionsIn"), [], "the open sheet not drawn again for the counts");
		assert.deepEqual(page.rendered("SessionLine"), []);
		// The target's own reason, in the reader's words, its details apart.
		const problem = { message: messages.message("folderMissing", "/Volumes/Backup"), details: "ENOENT" };
		rows.set(
			Array.from({ length: 20 }, (_, n) => (n === 3 ? { ...row(n), state: { kind: "retrying", problem } } : row(n))),
		);
		await waitFor(() =>
			assert.match(
				document.querySelector('[data-backup-session="s3"]')?.textContent ?? "",
				/Retrying: The folder \/Volumes\/Backup isn't there now/,
			),
		);
		assert.equal(document.querySelector('[data-backup-session="s3"] [data-backup-details]')?.textContent, "ENOENT");
		assert.deepEqual(page.rendered("SessionLine"), [ids.session("s3")], "only the changed session's line");
		assert.deepEqual(page.errors, []);
	});

	it("shows a failed sessions read instead of an empty sheet", async () => {
		page = (
			await sheetOver(1, [], () => {
				throw new Error("List unavailable");
			})
		).page;
		await page.screen.findByRole("alert");
		assert.equal(lines().length, 0);
	});

	it("shows a paging failure in the sessions sheet and keeps the loaded rows for a retry", async () => {
		let attempts = 0;
		page = (
			await sheetOver(51, [], (request) => {
				if (request === "more" && ++attempts === 1) throw new Error("Page unavailable");
			})
		).page;
		await page.user.click(await page.screen.findByRole("button", { name: "More sessions" }));
		await page.screen.findByRole("alert");
		assert.equal(lines().length, 50);
		await page.user.click(page.screen.getByRole("button", { name: "More sessions" }));
		await waitFor(() => assert.equal(lines().length, 51));
		assert.ok(page.screen.queryByRole("alert") === null);
	});

	it("names every loaded session through one names hold per page: hidden ones keep the label, a rename one line", async () => {
		const opened = await sheetOver(150, [5]);
		page = opened.page;
		await waitFor(() => assert.equal(nameOf(49), "Session 49"));
		assert.equal(nameOf(5), "A session", "a session the reader may not hold keeps the generic label");
		// More to 100 and 150: every row named, in the list's order.
		for (const shown of [100, 150]) {
			await page.user.click(document.querySelector("[data-backup-more]")!);
			await waitFor(() => assert.equal(nameOf(shown - 1), `Session ${shown - 1}`));
		}
		assert.deepEqual(
			lines(),
			Array.from({ length: 150 }, (_, at) => `s${at}=${at === 5 ? "A session" : `Session ${at}`}`),
		);
		// No `Workspace` held for a line; one names hold per page of 50.
		assert.equal(opened.held.filter((name) => name === Workspace.name).length, 0);
		assert.equal(opened.held.filter((name) => name === TargetNames.name).length, 3);
		page.rendered("SessionLine");
		page.behavior.rename(ids.workspace("s120"), "Renamed");
		await waitFor(() => assert.equal(nameOf(120), "Renamed"));
		assert.deepEqual(page.rendered("SessionLine"), [ids.session("s120")], "only the renamed session's line");
		assert.deepEqual(page.errors, []);
	});
});

/** The secrets plugin's recovery key row, stood in for: its own test is the secrets plugin's. */
function FakeRecoveryKeyRow() {
	return <span data-test-recovery-key-row="" />;
}

/** The part on page stand-ins for Anna, Pi's owner or not, backups on as `enabled` says, read only as `readOnly` says. */
async function settingsFor(
	owner: boolean,
	enabled: boolean,
	readOnly: boolean,
	locked?: readonly string[],
	radius?: AccountState | "failed",
): Promise<PageStandIns> {
	const page = await pageStandIns(
		{
			builtIns: ["things"],
			...(locked === undefined
				? {}
				: {
						filePolicy: [
							{
								kind: BackupKind.name,
								seed: backup,
								lock: { by: "admin" as const, fields: [...locked], state: "inForce" as const },
								defaults: [],
							},
						],
					}),
			facets: [{ name: "backup-test-texts", facet: TEXTS }],
			components: [componentOf(RecoveryKeyRow, FakeRecoveryKeyRow), componentOf(LocationPicker, Picker)],
			as: { person: ids.person("anna"), name: "Anna", owner },
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [
					{ thing: backup, kind: BackupKind.name, name: "Backup", ticks: ["manage"] },
					{
						thing: ids.thing("radius", RadiusAccount),
						kind: RadiusAccount.name,
						name: "Radius",
						ticks: radius ? ["manage"] : [],
					},
				],
			},
			answers: ({ method }) => {
				if (method === "setTarget") throw new Error("Backup target refused");
				return null;
			},
			serve: [
				standIn(RadiusAccount, ({ answer }) => ({
					account: () => {
						if (radius === "failed") throw new Error("Radius account unavailable");
						return constant(radius ?? { status: "signedOut" });
					},
					sync: () => constant(true),
					listing: () => constant({ kind: "none" }),
					machines: () => constant({ rows: [], moreAfter: false }),
					models: () => constant(true),
					tools: () => constant(false),
					remote: () => constant(false),
					remoteStatus: () => constant({ status: "off" }),
					remoteName: () => constant({ chosen: null, device: "studio" }),
					device: () => constant({ kind: "off" }),
					signIn: (args, ctx) => answer("signIn", args, ctx),
					signOut: (args, ctx) => answer("signOut", args, ctx),
					setSync: (args, ctx) => answer("setSync", args, ctx),
					addMachine: (args, ctx) => answer("addMachine", args, ctx),
					enroll: (args, ctx) => answer("enroll", args, ctx),
					setModels: (args, ctx) => answer("setModels", args, ctx),
					setTools: (args, ctx) => answer("setTools", args, ctx),
					setRemote: (args, ctx) => answer("setRemote", args, ctx),
					setRemoteName: (args, ctx) => answer("setRemoteName", args, ctx),
					setDevice: (args, ctx) => answer("setDevice", args, ctx),
					replaceDevice: (args, ctx) => answer("replaceDevice", args, ctx),
					manageDevice: (args, ctx) => answer("manageDevice", args, ctx),
				})),
				standIn(BackupKind, ({ answer }) => ({
					enabled: () => constant(enabled),
					target: () =>
						constant({
							target: "target-1" as BackupTargetId,
							type: "folder",
							settings: { machine: "device", path: "~/backups" },
						}),
					server: () => constant(null),
					counts: () => constant({ synced: 0, retrying: 0, paused: 0, stopped: 0 }),
					setEnabled: (args, ctx) => answer("setEnabled", args, ctx),
					setTarget: (args, ctx) => answer("setTarget", args, ctx),
					isNew: (args, ctx) => answer("isNew", args, ctx),
					backupsIn: (args, ctx) => answer("backupsIn", args, ctx),
					restore: (args, ctx) => answer("restore", args, ctx),
					restoring: () => constant({ kind: "idle" }),
					cancelRestore: (args, ctx) => answer("cancelRestore", args, ctx),
				})),
			],
		},
		context,
	);
	page.render(<Part editing={!readOnly} />);
	// Drawn once its counts are in, Me read by then (the things list that drew the part reads it first).
	await waitFor(() => assert.equal(document.querySelector('[data-backup-count="synced"]')?.textContent, "0"));
	return page;
}

describe("the Radius target", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("keeps a delegated manager's target choice without linking to a hidden account", async () => {
		page = await settingsFor(false, true, false, []);
		await page.screen.findByRole("button", { name: "Back up to your Radius account" });
		assert.ok(document.querySelector("[data-backup-radius-setup]") === null);
	});

	it("keeps the target choice beside an account read failure without offering setup", async () => {
		page = await settingsFor(true, true, false, [], "failed");
		await page.screen.findByRole("alert");
		const pick = page.screen.getByRole("button", { name: "Back up to your Radius account" });
		assert.ok(document.querySelector("[data-backup-radius-setup]") === null);
		await page.user.click(pick);
		await waitFor(() => assert.equal(page!.screen.getAllByRole("alert").length, 2));
		assert.deepEqual(
			page.log.calls.map(({ method }) => method),
			["setTarget"],
		);
	});

	it("explains who can sign in without offering a non-owner a setup link or a failing write", async () => {
		page = await settingsFor(false, true, false, [], { status: "signedOut" });
		await page.screen.findByText(/An owner must sign in/);
		assert.ok(document.querySelector("a[data-backup-radius-setup], [data-backup-radius]") === null);
		assert.ok(document.querySelector("[data-sessions-location]") !== null);
		assert.deepEqual(page.log.calls, []);
	});

	it("sends one target choice when signed in and keeps the saved folder and error on refusal", async () => {
		page = await settingsFor(true, true, false, [], {
			status: "signedIn",
			organization: "Example",
			user: null,
			gateway: "https://radius.example",
		});
		await page.user.click(await page.screen.findByRole("button", { name: "Back up to your Radius account" }));
		await page.screen.findByRole("alert");
		assert.deepEqual(
			page.log.calls.map(({ method, args }) => ({ method, args })),
			[{ method: "setTarget", args: { type: "radius", settings: {} } }],
		);
		assert.equal(document.querySelector("[data-sessions-location]")?.textContent, "~/backups");
		assert.ok(document.querySelector("[data-backup-radius]") !== null);
	});
});

/** Whether the note to keep the recovery key and the secrets plugin's row show. */
const noteShown = () => ({
	note: document.querySelector("[data-backup-save-recovery-key]") !== null,
	row: document.querySelector("[data-test-recovery-key-row]") !== null,
});

describe("the backup thing's Settings part under a lock from the config files", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("draws the switch a lock fixes read only with the lock's words; the target stays the owner's to change", async () => {
		page = await settingsFor(true, true, false, ["enabled"]);
		await waitFor(() => assert.ok(document.querySelector("[data-backup-locked]") !== null, "the lock's words"));
		assert.equal(document.querySelector("[data-backup-locked]")?.textContent, "Set by device policy");
		assert.equal(document.querySelector("[data-backup-enabled]")?.hasAttribute("data-disabled"), true);
		assert.ok(document.querySelector("[data-backup-clear]") !== null, "the target's Clear still offered");
		assert.deepEqual(page.errors, []);
	});

	it("offers no change of a target a lock fixes", async () => {
		page = await settingsFor(true, true, false, ["target"]);
		await waitFor(() => assert.ok(document.querySelector("[data-backup-locked]") !== null, "the lock's words"));
		assert.ok(document.querySelector("[data-backup-clear]") === null, "no Clear");
		assert.equal(document.querySelector("[data-backup-enabled]")?.hasAttribute("data-disabled"), false);
		assert.deepEqual(page.errors, []);
	});
});

describe("the switch while backups are coming soon", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("draws the switch read only while backups are off, saying they are coming soon", async () => {
		page = await settingsFor(true, false, false, []);
		const toggle = document.querySelector("[data-backup-enabled]");
		assert.equal(toggle?.hasAttribute("data-disabled"), true);
		assert.match(toggle?.closest("label")?.textContent ?? "", /Coming soon: backups can't be turned on yet\./);
		assert.deepEqual(page.errors, []);
	});

	it("keeps the switch of backups already on, to turn them off", async () => {
		page = await settingsFor(true, true, false, []);
		const toggle = document.querySelector("[data-backup-enabled]");
		await waitFor(() => assert.equal(toggle?.hasAttribute("data-disabled"), false));
		assert.doesNotMatch(toggle?.closest("label")?.textContent ?? "", /Coming soon/);
		assert.deepEqual(page.errors, []);
	});
});

describe("the note to keep the recovery key", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("shows the owner the note and the recovery key's row while backups are on", async () => {
		page = await settingsFor(true, true, false);
		await waitFor(() => assert.deepEqual(noteShown(), { note: true, row: true }));
		assert.deepEqual(page.errors, []);
	});

	it("shows no note to anyone but the owner, nor while backups are off or the part is read only", async () => {
		for (const [owner, enabled, readOnly] of [
			[false, true, false],
			[true, false, false],
			[true, true, true],
		] as const) {
			page = await settingsFor(owner, enabled, readOnly);
			assert.deepEqual(
				noteShown(),
				{ note: false, row: false },
				`owner ${owner}, on ${enabled}, read only ${readOnly}`,
			);
			assert.deepEqual(page.errors, []);
			await page.close(context);
			page = undefined;
		}
	});
});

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

describe("the backup thing's Settings part read only", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("shows the owner its rows with nothing to change", async () => {
		page = await pageStandIns(
			{
				builtIns: ["things"],
				facets: [{ name: "backup-test-texts", facet: TEXTS }],
				components: [componentOf(LocationPicker, Picker)],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [{ thing: backup, kind: BackupKind.name, name: "Backup", ticks: ["manage"] }],
				},
				serve: [
					standIn(BackupKind, ({ answer }) => ({
						enabled: () => constant(false),
						target: () => constant(null),
						server: () => constant(null),
						counts: () => constant({ synced: 0, retrying: 0, paused: 0, stopped: 0 }),
						setEnabled: (args, ctx) => answer("setEnabled", args, ctx),
						setTarget: (args, ctx) => answer("setTarget", args, ctx),
						isNew: (args, ctx) => answer("isNew", args, ctx),
						backupsIn: (args, ctx) => answer("backupsIn", args, ctx),
						restore: (args, ctx) => answer("restore", args, ctx),
						restoring: () => constant({ kind: "idle" }),
						cancelRestore: (args, ctx) => answer("cancelRestore", args, ctx),
					})),
				],
			},
			context,
		);
		page.render(<Part />);
		await waitFor(() =>
			assert.ok(
				document.querySelector("[data-backup-settings] [data-sessions-location-words]") !== null,
				"the rows",
			),
		);
		assert.ok(document.querySelector("[data-backup-enabled]")?.hasAttribute("data-disabled"), "the switch read only");
		// No place chosen: no sessions' states to show (a state is a place's).
		for (const absent of [
			"[data-backup-target] [data-sessions-location]",
			"[data-backup-radius]",
			"[data-backup-clear]",
			"[data-backup-state]",
		])
			assert.ok(document.querySelector(absent) === null, `no ${absent}`);
		assert.deepEqual(page.errors, []);
	});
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

// ERNDL-1793: a pick while the one before is out goes too (`overlap`): the latest wins, as before.
describe("where backups go", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("takes a second folder picked while the first one's call is out: both go, the latest last", async () => {
		const picked: string[] = [];
		const answers: (() => void)[] = [];
		page = await pageStandIns(
			{
				builtIns: ["things"],
				components: [componentOf(LocationPicker, TwoFolders)],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [{ thing: backup, kind: BackupKind.name, name: "Backup", ticks: ["manage"] }],
				},
				serve: [
					standIn(BackupKind, ({ answer }) => ({
						enabled: () => constant(true),
						target: () => constant(null),
						server: () => constant(null),
						counts: () => constant({ synced: 0, retrying: 0, paused: 0, stopped: 0 }),
						setEnabled: (args, ctx) => answer("setEnabled", args, ctx),
						setTarget: (args) =>
							new Promise<null>((resolve) => {
								picked.push(JSON.stringify(args?.settings));
								answers.push(() => resolve(null));
							}),
						isNew: (args, ctx) => answer("isNew", args, ctx),
						backupsIn: (args, ctx) => answer("backupsIn", args, ctx),
						restore: (args, ctx) => answer("restore", args, ctx),
						restoring: () => constant({ kind: "idle" }),
						cancelRestore: (args, ctx) => answer("cancelRestore", args, ctx),
					})),
				],
			},
			context,
		);
		page.render(<Part editing />);
		await page.user.click(await page.screen.findByRole("button", { name: "a" }));
		await waitFor(() => assert.equal(picked.length, 1));
		await page.user.click(page.screen.getByRole("button", { name: "b" }));
		await waitFor(() => assert.equal(picked.length, 2, "the second pick went with the first still out"));
		assert.ok(picked[0]!.includes("~/a") && picked[1]!.includes("~/b"), "in order");
		for (const answer of answers) answer();
		assert.deepEqual(page.errors, []);
	});
});
