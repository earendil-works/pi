// The AGENTS.md files' Settings part (`agents-files-form.tsx`) at each place of the prompt world on the real server
// (`prompt-world.tsx`; the browser's `agents-files-session.test.ts`, ERNDL-1768), the holder's own rules running
// (the switches choosing the files, the thing in effect chosen from the place's rows): from a session the files its
// agent gets, a switch turned off taking its files out of the row; with no file at all the part says no AGENTS.md
// files apply; with a nearer AGENTS.md files thing above the session, Pi's says a nearer setting applies; from a
// project the files new sessions there get, where its defaults start them; from Global those of This device's home.
// The browser keeps the row's look under the switches at both widths, as the real server finds the files.
// roam-test: server plugins/prompt/test/home-service.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { BY, present } from "../../../test/world-page.tsx";
import { AgentsFilesSettings, FILE_SWITCHES } from "../agents-files-form.tsx";
import { AgentsFilesList } from "../agents-files-list.ts";
import { type AgentsFilesId, AgentsFilesKind } from "../contract.ts";
import { HOME_FOLDER } from "../listed-location.ts";
import { writeServersOwn } from "./prompt-case.node.ts";
import { listedAt, NO_ROUTE, promptPage, seeded, setsOf, thisDevice, turned, WORK } from "./prompt-world.tsx";

/** Pi's AGENTS.md files' part as a place's Settings face draws it at `place` (read only below Pi). */
function PartAt({
	place,
	files,
	pi,
}: {
	readonly place: WorkspaceId;
	readonly files: AgentsFilesId;
	readonly pi: WorkspaceId;
}) {
	const hold = useThing(AgentsFilesKind, place, files, FILE_SWITCHES);
	return hold.kind === "ready" ? (
		<AgentsFilesSettings
			held={hold.held}
			readOnly={place !== pi}
			kept={null}
			route={NO_ROUTE}
			thing={files}
			workspace={place}
		/>
	) : null;
}

describe("the AGENTS.md files a place's Settings list, at each place", () => {
	/**
	 * The part drawn at `at` for the Pi's owner: the working folder's file, the global one of the
	 * server's machine unless `global` is false,
	 * the switches in `off` turned off, a nearer thing at the project when `nearer`.
	 */
	const open = async (
		at: "pi" | "project" | "session",
		viewport: Viewport,
		options: {
			readonly off?: "workingFolder";
			readonly global?: boolean;
			readonly nearer?: boolean;
		} = {},
	) => {
		const world = await promptPage(
			{
				files: { [`${WORK}/AGENTS.md`]: "Use npm.\n" },
				viewport,
			},
			async ({ thing, project }) => {
				if (options.nearer) await thing(AgentsFilesKind, "Project's AGENTS.md files", project, ALL_ON);
				return { global: await writeServersOwn(options.global === false ? null : "Answer briefly.\n") };
			},
		);
		const { page, pi, work, global } = world;
		if (options.off !== undefined) await turned(page, AgentsFilesKind, options.off, false);
		// These alone: the folders above the tests' may hold an AGENTS.md of their own.
		const mine = [global, `${work}/AGENTS.md`];
		const files = await seeded(page, AgentsFilesKind);
		page.render(<PartAt files={files} pi={pi} place={world[at]} />);
		/** The case's paths the files' row lists, once it lists `path`. */
		const listing = async (path: string) => {
			const lines = () => (document.querySelector("[data-agents-files-files]")?.textContent ?? "").split("\n");
			await waitFor(() => assert.ok(lines().includes(path), `${path} listed`));
			await page.loaded();
			return lines().filter((line) => mine.includes(line));
		};
		return { ...world, listing, workFile: `${work}/AGENTS.md` };
	};

	/** Every switch on. */
	const ALL_ON = { serverGlobal: true, machineGlobal: true, workingFolder: true };

	/** The one line the part shows instead of the files (`state`), once it shows: its text. */
	const line = async (state: string) => (await present(`[data-agents-files-state="${state}"]`)).textContent;

	/** The heading over the files' row, once it shows. */
	const heading = async () => (await present("[data-agents-files-heading]")).textContent;

	it("shows the session heading only with results and keeps inherited choices visible through a failed read", async () => {
		// An Editor of the Pi, who may use This device.
		const { page, pi, session, work, global } = await promptPage(
			{ as: "outsider", viewport: PHONE, files: { [`${WORK}/AGENTS.md`]: "Use npm.\n" } },
			async () => ({ global: await writeServersOwn("Answer briefly.\n") }),
		);
		const files = await seeded(page, AgentsFilesKind);
		page.frames.gate(AgentsFilesList.name);
		page.render(<PartAt files={files} pi={pi} place={session} />);
		assert.equal(await line("reading"), "Reading…");
		assert.equal(page.screen.queryAllByRole("heading").length, 0);
		page.frames.release();
		await page.screen.findByRole("heading", { name: "Files for this session" });
		const listed = () => (document.querySelector("[data-agents-files-files]")?.textContent ?? "").split("\n");
		await waitFor(() => assert.ok(listed().includes(`${work}/AGENTS.md`) && listed().includes(global)));
		// At Global, This device's home; then she may only read there: a machine's home isn't looked at for her any more.
		page.render(<PartAt files={files} pi={pi} place={pi} />);
		await page.screen.findByRole("heading", { name: "Files for new sessions" });
		const party = { kind: "person", person: page.person } as const;
		await page.things.setRole({ workspace: pi, party, role: "viewer", source: BY, by: BY });
		assert.equal(await line("failed"), "The AGENTS.md files couldn't be read.");
		assert.equal(page.screen.queryAllByRole("heading").length, 0);
		assert.ok(!document.querySelector("[data-agents-files-files]"));
		const all = page.screen.getAllByRole("switch");
		assert.equal(all.at(-1)?.dataset.switch, "manage", "whether agents in here can change it, last");
		assert.ok(all.at(-1)?.hasAttribute("data-disabled"));
		const rows = all.slice(0, -1);
		assert.deepEqual(
			rows.map((row) => row.closest("label")?.textContent),
			["Home folder on this Pi's machine", "Home folder on the session's machine", "Working folder and parents"],
		);
		assert.ok(rows.every((row) => row.hasAttribute("data-disabled") && row.hasAttribute("data-checked")));
	});

	it("keeps the saved files during a pending or refused change and retries only that source", async () => {
		const { page, global: path, listing } = await open("pi", DESKTOP);
		await listing(path);
		const [global, machine, folder] = page.screen.getAllByRole("switch");
		const first = page.calls.hold(AgentsFilesKind.contract, "set");
		await page.user.click(global!);
		await first.made;
		await waitFor(() => assert.ok(global!.hasAttribute("data-disabled")));
		assert.equal(machine!.hasAttribute("data-disabled"), false, "another source can still save");
		await page.user.click(machine!);
		await waitFor(() => assert.equal(machine!.getAttribute("aria-checked"), "false"));
		assert.equal(global!.getAttribute("aria-checked"), "true");
		first.refuse(new Error("Refused"));
		const refusal = () => global!.closest("li")?.nextElementSibling?.querySelector("[data-error-line]");
		await waitFor(() => assert.ok(refusal(), "refusal by the source that failed"));
		await page.user.click(folder!);
		await waitFor(() => assert.equal(folder!.getAttribute("aria-checked"), "false"));
		assert.ok(refusal(), "saving another source keeps the refusal");
		assert.deepEqual(await listing(path), [path]);
		await page.user.click(global!);
		await line("none");
		assert.ok(!refusal());
		assert.deepEqual(setsOf(page), [
			{ serverGlobal: false },
			{ machineGlobal: false },
			{ workingFolder: false },
			{ serverGlobal: false },
		]);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`lists the session's files, leaving a switch's files out of the row when it is off (${form})`, async () => {
			const { page, session, work, global, listing } = await open("session", viewport, { off: "workingFolder" });
			assert.deepEqual(await listing(global), [global], "the working folder's file gone with its switch");
			assert.equal(await heading(), "Files for this session", "the session's heading");
			assert.deepEqual(
				listedAt(page, AgentsFilesList),
				[{ workspace: session, machine: await thisDevice(page), folder: work }],
				"where the session works",
			);
		});

		it(`says no AGENTS.md files apply where none is found (${form})`, async () => {
			await open("session", viewport, { off: "workingFolder", global: false });
			assert.equal(await line("none"), "No AGENTS.md files apply here.", "the none line's words");
		});

		it(`says a nearer setting applies when one above the session overrides Pi's (${form})`, async () => {
			const { page } = await open("session", viewport, { nearer: true });
			assert.equal(
				await line("other"),
				"A nearer AGENTS.md files setting applies here.",
				"the nearer setting's words",
			);
			await page.loaded();
			assert.deepEqual(listedAt(page, AgentsFilesList), [], "nothing listed for a thing not in effect");
		});

		it(`lists what new sessions get at a project, where its defaults start them (${form})`, async () => {
			const { page, project, work, global, workFile, listing } = await open("project", viewport);
			assert.deepEqual(await listing(workFile), [global, workFile], "the files");
			assert.equal(await heading(), "Files for new sessions", "the new sessions' heading");
			assert.deepEqual(
				listedAt(page, AgentsFilesList),
				[{ workspace: project, machine: await thisDevice(page), folder: work }],
				"where its defaults start",
			);
		});

		it(`lists what new sessions get at Global, in This device's home (${form})`, async () => {
			const { page, pi, global, listing } = await open("pi", viewport);
			assert.deepEqual(await listing(global), [global], "the global file only");
			assert.deepEqual(
				listedAt(page, AgentsFilesList),
				[{ workspace: pi, machine: await thisDevice(page), folder: HOME_FOLDER }],
				"This device's home",
			);
		});
	}
});
