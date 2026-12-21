// The AGENTS.md files' Settings part (`agents-files-form.tsx`) at each place of the place world on page stand-ins
// (`place-stand-ins.tsx`; the browser's `agents-files-session.test.ts`, ERNDL-1768), the holder's own rules running
// (the switches choosing the files, the thing in effect chosen from the place's rows): from a session the files its
// agent gets, a switch turned off taking its files out of the row; with no file at all the part says no AGENTS.md
// files apply; with a nearer AGENTS.md files thing above the session, Pi's says a nearer setting applies; from a
// project the files new sessions there get, where its defaults start them; from Global those of This device's home.
// The browser keeps the row's look under the switches at both widths, as the real server finds the files.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, type StandInThing, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { AgentsFilesSettings, FILE_SWITCHES } from "../agents-files-form.tsx";
import { AgentsFilesList, FileOrder, type FoundFiles } from "../agents-files-list.ts";
import { AgentsFilesKind } from "../contract.ts";
import { HOME_FOLDER } from "../listed-location.ts";
import type { LookStatus } from "../look-status.ts";
import { listsByFolder } from "./list-stand-ins.ts";
import { MACHINE, PI, PROJECT, placeStandIns, readOnlyAt, SESSION, thingAtPi, WORK } from "./place-stand-ins.tsx";

const files = ids.thing("agents-files", AgentsFilesKind);

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The global file on the server's machine, and the working folder's. */
const GLOBAL = "/home/anna/.config/pi/AGENTS.md";
const WORK_FILE = `${WORK}/AGENTS.md`;

/** Pi's AGENTS.md files' part as a place's Settings face draws it at `place` (read only below Pi). */
function PartAt({ place }: { readonly place: WorkspaceId }) {
	const hold = useThing(AgentsFilesKind, place, files, FILE_SWITCHES);
	return hold.kind === "ready" ? (
		<AgentsFilesSettings
			held={hold.held}
			readOnly={readOnlyAt(place)}
			kept={null}
			route={NO_ROUTE}
			thing={files}
			workspace={place}
		/>
	) : null;
}

describe("the AGENTS.md files a place's Settings list, at each place, on stand-ins", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/**
	 * The world with Pi's AGENTS.md files (its switches `switches`, every one on by default), the global file there
	 * unless `global` is false, a nearer thing at the project when `nearer`; the part drawn at `place`.
	 */
	const open = async (
		place: WorkspaceId,
		viewport: Viewport,
		options: {
			readonly workingFolder?: boolean;
			readonly global?: boolean;
			readonly nearer?: boolean;
			readonly status?: ReturnType<typeof standInValue<LookStatus>>;
			readonly beforeGlobal?: () => Promise<void>;
		} = {},
	) => {
		const switches = {
			serverGlobal: standInValue<boolean>(true),
			machineGlobal: standInValue<boolean>(true),
			workingFolder: standInValue<boolean>(options.workingFolder ?? true),
		};
		const global = options.global === false ? [] : [{ path: GLOBAL, source: "serverGlobal" as const, same: 0 }];
		const foundAt = (folder: string): FoundFiles => {
			if (folder === HOME_FOLDER) return { kind: "found", files: global };
			if (folder !== WORK) throw new Error(`agents-files-session: no files asked at "${folder}"`);
			return { kind: "found", files: [...global, { path: WORK_FILE, source: "workingFolder", same: 1 }] };
		};
		const lists = listsByFolder("files", FileOrder, [HOME_FOLDER, WORK], (folder) => foundAt(folder).files);
		const nearer: StandInThing | undefined = options.nearer
			? {
					thing: ids.thing("project-files", AgentsFilesKind),
					kind: AgentsFilesKind.name,
					name: "Project's AGENTS.md files",
					ticks: ["read"],
				}
			: undefined;
		page = await placeStandIns(
			{
				thing: thingAtPi(files, AgentsFilesKind.name, ["read", "edit"]),
				...(nearer === undefined ? {} : { nearer }),
				viewport,
				serve: [
					standIn(AgentsFilesKind, ({ self }) => ({
						serverGlobal: () => switches.serverGlobal.watch(self),
						machineGlobal: () => switches.machineGlobal.watch(self),
						workingFolder: () => switches.workingFolder.watch(self),
						set: async (args) => {
							if (args.serverGlobal !== undefined) await options.beforeGlobal?.();
							for (const name of FILE_SWITCHES) {
								const value = args[name];
								if (value !== undefined) switches[name].set(value);
							}
							return null;
						},
					})),
					...lists.served,
					{
						serve: (host) =>
							host.serve(
								AgentsFilesList,
								({ folder }, _principal, _admitted, self) => ({
									status: options.status?.watch(self) ?? constant("found" as const),
									files: lists.at(folder).list(self, "files").value,
								}),
								{ admit: () => constant(allow({ kind: ThisDevice.name, within: "machine" })) },
							),
					},
				],
			},
			context,
		);
		page.render(<PartAt place={place} />);
		return page;
	};

	/** The paths the files' row lists, once it lists `path`. */
	const listing = async (path: string) => {
		await waitFor(() =>
			assert.ok(
				(document.querySelector("[data-agents-files-files]")?.textContent ?? "").split("\n").includes(path),
				`${path} listed`,
			),
		);
		return (document.querySelector("[data-agents-files-files]")?.textContent ?? "").split("\n");
	};

	/** The one line the part shows instead of the files (`state`), once it shows (`message` names the wait): its text. */
	const line = async (state: string, message: string) => {
		const selector = `[data-agents-files-state="${state}"]`;
		await waitFor(() => assert.ok(document.querySelector(selector) !== null, message));
		return document.querySelector(selector)?.textContent;
	};

	/** The heading over the files' row, once it shows. */
	const heading = async () => {
		await waitFor(() => assert.ok(document.querySelector("[data-agents-files-heading]") !== null, "the heading"));
		return document.querySelector("[data-agents-files-heading]")?.textContent;
	};

	/** The locations the part listed, as its holds of `AgentsFilesList` name them. */
	const listedAt = (p: PageStandIns) =>
		p.frames
			.holds()
			.filter((hold) => hold.contract === AgentsFilesList.name)
			.map((hold) => JSON.parse(hold.params));

	it("shows the session heading only with results and keeps inherited choices visible through a failed read", async () => {
		const status = standInValue<LookStatus>("reading");
		const p = await open(SESSION, PHONE, { status });
		assert.equal(await line("reading", "initial read"), "Reading…");
		assert.equal(p.screen.queryAllByRole("heading").length, 0);
		status.set("found");
		await p.screen.findByRole("heading", { name: "Files for this session" });
		assert.deepEqual(await listing(WORK_FILE), [GLOBAL, WORK_FILE]);
		status.set("failed");
		assert.equal(await line("failed", "machine disconnected"), "The AGENTS.md files couldn't be read.");
		assert.equal(p.screen.queryAllByRole("heading").length, 0);
		assert.ok(!document.querySelector("[data-agents-files-files]"));
		const rows = p.screen.getAllByRole("switch");
		assert.deepEqual(
			rows.map((row) => row.closest("label")?.textContent),
			["Home folder on this Pi's machine", "Home folder on the session's machine", "Working folder and parents"],
		);
		assert.ok(rows.every((row) => row.hasAttribute("data-disabled") && row.hasAttribute("data-checked")));
		assert.deepEqual(p.errors, []);
	});

	it("keeps the saved files during a pending or refused change and retries only that source", async () => {
		const first = Promise.withResolvers<void>();
		let attempts = 0;
		const p = await open(PI, DESKTOP, {
			beforeGlobal: async () => {
				if (++attempts === 1) await first.promise;
			},
		});
		await listing(GLOBAL);
		const [global, machine, folder] = p.screen.getAllByRole("switch");
		await p.user.click(global!);
		await waitFor(() => assert.ok(global!.hasAttribute("data-disabled")));
		assert.equal(machine!.hasAttribute("data-disabled"), false, "another source can still save");
		await p.user.click(machine!);
		await waitFor(() => assert.equal(machine!.getAttribute("aria-checked"), "false"));
		assert.equal(global!.getAttribute("aria-checked"), "true");
		first.reject(new Error("Refused"));
		const refusal = () => global!.closest("li")?.nextElementSibling?.querySelector("[data-error-line]");
		await waitFor(() => assert.ok(refusal(), "refusal by the source that failed"));
		await p.user.click(folder!);
		await waitFor(() => assert.equal(folder!.getAttribute("aria-checked"), "false"));
		assert.ok(refusal(), "saving another source keeps the refusal");
		assert.deepEqual(await listing(GLOBAL), [GLOBAL]);
		await p.user.click(global!);
		await line("none", "the global file leaves on retry");
		assert.ok(!refusal());
		assert.deepEqual(
			p.log.calls.filter((call) => call.method === "set").map((call) => call.args),
			[{ serverGlobal: false }, { machineGlobal: false }, { workingFolder: false }, { serverGlobal: false }],
		);
		assert.deepEqual(p.errors, []);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`lists the session's files, leaving a switch's files out of the row when it is off (${form})`, async () => {
			const p = await open(SESSION, viewport, { workingFolder: false });
			assert.deepEqual(await listing(GLOBAL), [GLOBAL], "the working folder's file gone with its switch");
			assert.equal(await heading(), "Files for this session", "the session's heading");
			assert.deepEqual(
				listedAt(p),
				[{ workspace: SESSION, machine: MACHINE, folder: WORK }],
				"where the session works",
			);
			assert.deepEqual(p.errors, []);
		});

		it(`says no AGENTS.md files apply where none is found (${form})`, async () => {
			const p = await open(SESSION, viewport, { workingFolder: false, global: false });
			const none = await line("none", "the none line");
			assert.equal(none, "No AGENTS.md files apply here.", "the none line's words");
			assert.deepEqual(p.errors, []);
		});

		it(`says a nearer setting applies when one above the session overrides Pi's (${form})`, async () => {
			const p = await open(SESSION, viewport, { nearer: true });
			const nearer = await line("other", "the nearer setting's line");
			assert.equal(nearer, "A nearer AGENTS.md files setting applies here.", "the nearer setting's words");
			assert.deepEqual(listedAt(p), [], "nothing listed for a thing not in effect");
			assert.deepEqual(p.errors, []);
		});

		it(`lists what new sessions get at a project, where its defaults start them (${form})`, async () => {
			const p = await open(PROJECT, viewport);
			assert.deepEqual(await listing(WORK_FILE), [GLOBAL, WORK_FILE], "the files");
			assert.equal(await heading(), "Files for new sessions", "the new sessions' heading");
			assert.deepEqual(
				listedAt(p),
				[{ workspace: PROJECT, machine: MACHINE, folder: WORK }],
				"where its defaults start",
			);
			assert.deepEqual(p.errors, []);
		});

		it(`lists what new sessions get at Global, in This device's home (${form})`, async () => {
			const p = await open(PI, viewport);
			assert.deepEqual(await listing(GLOBAL), [GLOBAL], "the global file only");
			assert.deepEqual(
				listedAt(p),
				[{ workspace: PI, machine: MACHINE, folder: HOME_FOLDER }],
				"This device's home",
			);
			assert.deepEqual(p.errors, []);
		});
	}
});
