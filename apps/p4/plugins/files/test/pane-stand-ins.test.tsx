// The Files pane and the File pane on page stand-ins (`files-pane.tsx`, `file-pane.tsx`, `start.tsx`, `files-tree.tsx`,
// `folders.ts`), over a machine's tree (`files-stand-in.ts`) in a session whose agent thing names its location, drawn
// in a frame of the test's own that does what the coding app's does with a side entry's moves (its route's `go`, the
// session side's `open`), recording each. The browser's `pane.test.ts` and `files-tree.test.ts` keep what only a
// browser has (ERNDL-1768). On a desktop: a folder's next page shows at its More row, appended to the rows, the folder
// read once (More widens its list); a tapped file opens as the File pane's pending tab, a double-clicked one kept; a
// spot naming a file shows its folder, the file the tree's current row, no file
// under the tree; the File pane offers a folder's spot in the Files pane, which shows it; a path not there says so.
// Without a location the pane is at This device's home, and says so when the reader sees no This device.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, ordered, sessionOf } from "@earendil-works/p4/v1";
import { type MachineId, MachineV1, ThisDevice } from "@earendil-works/p4/v1/environments";
import { AgentKind, ConversationInfo, ConversationSetting, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInRows } from "@earendil-works/p4/v1/testing/page";
import type { ViewRoute } from "@earendil-works/p4/v1/web";
import { type SessionSide, SessionSideProvider, type SideOpenOptions } from "@earendil-works/p4/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useMemo, useState } from "react";
import { FILES_PAGE, Files } from "../contract.ts";
import { FilePane, FilesPane } from "../contract.web.ts";
import { FilePaneView } from "../file-pane.tsx";
import { FilesPane as FilesPaneView } from "../files-pane.tsx";
import type { FilesSpot } from "../spot.ts";
import { FakeFiles, FILES_WORDS } from "./files-stand-in.ts";

const pi = ids.workspace("pi");
const place = ids.workspace("deploy-fix");
const session = sessionOf(place);
const agent = ids.thing("agent", AgentKind);
const device = ids.thing("m1", ThisDevice);
const machine = device as unknown as MachineId;
const main = ids.conversation("1");

/** The session's folder: `/w` holding `a.txt` and `src/app.ts`; home `/home/anna`. */
const DIR = "/w";

/** The session's one conversation, idle. */
const ROWS: readonly ConversationInfo[] = [
	{
		conversation: main,
		name: "agent-1",
		model: null,
		location: null,
		run: { kind: "idle" },
		lastActivityAt: ids.epochMs(1),
	},
];

/**
 * How the session starts: at `DIR` (`at`), or with no location, read by one who sees This device (`nowhere`) or one
 * without a tick on it (`hidden`: no row of it in their lists).
 */
type Start = "at" | "nowhere" | "hidden";

/** The pane the frame shows and its spot. */
type Shown = { readonly part: "pane" | "file"; readonly spot: FilesSpot | undefined };

describe("the Files pane on stand-ins", () => {
	let page: PageStandIns;
	let files: FakeFiles;
	/** The frame's moves: each spot its route went to, each side entry opened. */
	let went: (FilesSpot | undefined)[];
	let opened: { readonly part: string; readonly spot: unknown; readonly pending: boolean }[];

	afterEach(() => page.close(context));

	/** A page on the session started as `start`, over `files`' tree. */
	const open = async (start: Start = "at") => {
		went = [];
		opened = [];
		files = new FakeFiles("/home/anna", {
			[`${DIR}/a.txt`]: { kind: "file", text: "first line" },
			[`${DIR}/src/app.ts`]: { kind: "file", text: "export const app = 1;" },
		});
		const conversations = standInRows("conversations", ordered(ConversationInfo, { key: ["conversation"] }), ROWS);
		const settings = standInRows("settings", ordered(ConversationSetting, { key: ["conversation"] }), []);
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					things: [
						{
							thing: device,
							kind: ThisDevice.name,
							implements: MachineV1.name,
							name: "This device",
							ticks: start === "hidden" ? [] : ["use"],
						},
					],
					children: [
						{
							workspace: place,
							kind: SessionWorkspace.name,
							name: "Deploy fix",
							things: [{ thing: agent, kind: AgentKind.name, name: "Agents", ticks: ["read"] }],
						},
					],
				},
				// The files plugin's words (a refusal's message among them).
				facets: [FILES_WORDS],
				serve: [
					files,
					conversations,
					settings,
					standIn(AgentKind, ({ self, answer }) => ({
						conversations: conversations.list(self, "conversations").value,
						subagents: constant({ rows: [], moreAfter: false }),
						archivedSubagents: constant({ rows: [], moreAfter: false }),
						settings: settings.list(self, "settings").value,
						model: constant(null),
						location: constant(start === "at" ? ({ machine, folder: DIR } as never) : null),
						main: constant(main),
						setModel: (args, ctx) => answer("setModel", args, ctx),
						moveLocation: (args, ctx) => answer("moveLocation", args, ctx),
						setCompaction: (args, ctx) => answer("setCompaction", args, ctx),
						setMain: (args, ctx) => answer("setMain", args, ctx),
						addAgent: (args, ctx) => answer("addAgent", args, ctx),
						setTools: (args, ctx) => answer("setTools", args, ctx),
						archiveAgent: (args, ctx) => answer("archiveAgent", args, ctx),
					})),
				],
			},
			context,
		);
	};

	/**
	 * The frame: the pane `start` names, moved by its route and the session side as the coding app's frame moves it;
	 * `apart`, a file opened is another pane's and the frame keeps the Files pane.
	 */
	function Frame({ start, apart = false }: { readonly start: Shown; readonly apart?: boolean }) {
		const [shown, setShown] = useState(start);
		const side = useMemo(
			() =>
				({
					open: (entry: unknown, value?: unknown, options?: SideOpenOptions) => {
						const part = entry === FilesPane ? "pane" : entry === FilePane ? "file" : String(entry);
						opened.push({ part, spot: value, pending: options?.pending === true });
						// Apart, a file opens beside the pane (another pane of the area): the frame keeps showing the pane.
						if (part === "pane" || (part === "file" && !apart))
							setShown({ part, spot: value as FilesSpot | undefined });
					},
				}) as SessionSide,
			[apart],
		);
		const route: ViewRoute<FilesSpot | undefined> = {
			value: shown.spot,
			inner: [],
			go: (spot) => {
				went.push(spot);
				setShown({ part: shown.part, spot });
			},
			replace: (spot) => setShown({ part: shown.part, spot }),
		};
		const View = shown.part === "pane" ? FilesPaneView : FilePaneView;
		return (
			<SessionSideProvider value={side}>
				<View conversation={main} key={shown.part} route={route} session={session} />
			</SessionSideProvider>
		);
	}

	/** Waits until the Files pane shows `path` (`message` names the wait). */
	const showing = (path: string, message = `the pane shows ${path}`) =>
		waitFor(() => assert.ok(document.querySelector(`[data-files-path="${path}"]`) !== null, message));

	/** Waits until the tree lists entry `name`. */
	const lists = (name: string, message = `${name} listed`) =>
		waitFor(() => assert.ok(document.querySelector(`[data-files-entry="${name}"]`) !== null, message));

	// The browser's `files-tree.test.ts` read it end to end (ERNDL-1598).
	it("shows a folder's next page at its More row, appended, reading the folder once", async () => {
		await open();
		const names = Array.from({ length: FILES_PAGE + 1 }, (_, at) => `f${String(at).padStart(3, "0")}.txt`);
		for (const name of names) files.set(`${DIR}/many/${name}`, { kind: "file" });
		page.render(<Frame start={{ part: "pane", spot: undefined }} />);
		await showing(DIR);
		await lists("many");
		await page.user.click(document.querySelector<HTMLElement>('[data-files-entry="many"]')!);
		await lists(names[FILES_PAGE - 1]!, "the first page");
		const rows = () => document.querySelectorAll('[data-files-entry^="f"]').length;
		assert.equal(rows(), FILES_PAGE, "one page");
		await page.user.click(document.querySelector<HTMLElement>(`[data-files-more="${DIR}/many"]`)!);
		await lists(names[FILES_PAGE]!, "the next page listed after More");
		assert.equal(rows(), FILES_PAGE + 1, "the next page appended");
		assert.deepEqual(
			files.asked.filter((read) => read === `entries ${DIR}/many`),
			[`entries ${DIR}/many`],
			"one read of the folder: More widened the list",
		);
		assert.deepEqual(page.errors, []);
	});

	it("goes up to the root, with no parent folders there", async () => {
		await open();
		page.render(<Frame start={{ part: "pane", spot: undefined }} />);
		await showing(DIR);
		await page.user.click(document.querySelector<HTMLElement>('[data-files-crumb="/"]')!);
		await showing("/");
		assert.equal(document.querySelector('[aria-current="location"]')?.textContent, "/");
		assert.ok(document.querySelector("[data-files-parents]") === null, "the root has no parent");
		assert.deepEqual(went, [{ machine, path: "/" }]);
		assert.deepEqual(page.errors, []);
	});

	it("shows a spot naming a file as its folder, the file the tree's current row", async () => {
		await open();
		page.render(<Frame start={{ part: "pane", spot: { machine, path: `${DIR}/src/app.ts` } }} />);
		await showing(`${DIR}/src/app.ts`);
		await waitFor(() =>
			assert.equal(
				document.querySelector('[data-files-entry="app.ts"]')?.getAttribute("aria-current"),
				"page",
				"the file the tree's current row",
			),
		);
		assert.ok(document.querySelector("[data-files-file]") === null, "no file under the tree");
		assert.deepEqual(went, []);
		assert.deepEqual(page.errors, []);
	});

	it("opens a tapped file as the pending tab, and a double-clicked one kept", async () => {
		await open();
		page.render(<Frame apart start={{ part: "pane", spot: undefined }} />);
		await showing(DIR);
		await lists("a.txt");
		await page.user.click(document.querySelector<HTMLElement>('[data-files-entry="a.txt"]')!);
		assert.deepEqual(opened, [{ part: "file", spot: { machine, path: `${DIR}/a.txt` }, pending: true }]);
		assert.deepEqual(went, [], "the pane stays where it is");
		await page.user.dblClick(document.querySelector<HTMLElement>('[data-files-entry="a.txt"]')!);
		assert.deepEqual(opened.at(-1), { part: "file", spot: { machine, path: `${DIR}/a.txt` }, pending: false });
		assert.deepEqual(page.errors, []);
	});

	it("opens a folder's spot in the Files pane from the File pane", async () => {
		await open();
		page.render(<Frame start={{ part: "file", spot: { machine, path: `${DIR}/src` } }} />);
		await waitFor(() => assert.ok(document.querySelector("[data-files-show-folder]") !== null, "the folder offered"));
		await page.user.click(document.querySelector<HTMLElement>("[data-files-show-folder]")!);
		assert.deepEqual(
			opened,
			[{ part: "pane", spot: { machine, path: `${DIR}/src` }, pending: false }],
			"the Files pane at the folder",
		);
		await showing(`${DIR}/src`);
		await lists("app.ts");
		assert.deepEqual(page.errors, []);
	});

	it("says why a path is refused", async () => {
		await open();
		page.render(<Frame start={{ part: "pane", spot: { machine, path: `${DIR}/missing` } }} />);
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-files-failed]")?.textContent,
				"This file or folder is not here.",
				"the refusal in words",
			),
		);
		assert.deepEqual(page.errors, []);
	});

	describe("without a location", () => {
		it("is This device's home folder", async () => {
			await open("nowhere");
			page.render(<Frame start={{ part: "pane", spot: undefined }} />);
			await showing("/home/anna", "This device's home");
			assert.equal(document.querySelector('[aria-current="location"]')?.textContent, "~");
			assert.ok(document.querySelector("[data-files-parents]") === null, "the trail starts at home");
			assert.deepEqual(
				page.frames
					.holds()
					.filter((hold) => hold.contract === Files.name)
					.map((hold) => JSON.parse(hold.params)),
				[{ workspace: place, machine }],
				"This device's files held from the session",
			);
			assert.deepEqual(page.errors, []);
		});

		it("says so when the reader sees no This device", async () => {
			await open("hidden");
			page.render(<Frame start={{ part: "pane", spot: undefined }} />);
			await waitFor(() =>
				assert.equal(
					document.querySelector("[data-files-refused]")?.textContent,
					"No machine is available to you here.",
				),
			);
			assert.deepEqual(page.log.calls, [], "no machine asked");
			assert.deepEqual(page.errors, []);
		});
	});
});
