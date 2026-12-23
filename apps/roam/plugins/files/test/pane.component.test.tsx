// The Files pane and the File pane in a page (`files-pane.tsx`, `file-pane.tsx`, `start.tsx`, `files-tree.tsx`,
// `folders.ts`), over This device's files (`files-page.tsx`) in a session working in a folder there, drawn
// in a frame of the test's own that does what the coding app's does with a side entry's moves (its route's `go`, the
// session side's `open`), recording each. The browser's `pane.test.ts` and `files-tree.test.ts` keep what only a
// browser has (ERNDL-1768). On a desktop: a folder's next page shows at its More row, appended to the rows, the folder
// read once (More widens its list); a tapped file opens as the File pane's pending tab, a double-clicked one kept; a
// spot naming a file shows its folder, the file the tree's current row, no file
// under the tree; the File pane offers a folder's spot in the Files pane, which shows it; a path not there says so.
// Without a location the pane is at This device's home, and says so when the reader sees no This device.

// roam-test: plugins test/plugins/transcript-answer

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Me, type SessionId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { ViewRoute } from "@earendil-works/pi-roam/v1/web";
import { usePaneConversations } from "@earendil-works/pi-roam/v1/web/sessions";
import { type SessionSide, SessionSideProvider, type SideOpenOptions } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useEffect, useMemo, useState } from "react";
import { written } from "../../../test/coding-page.tsx";
import { asAgent } from "../../../test/component-world.node.ts";
import { FILES_PAGE, Files, FolderListing } from "../contract.ts";
import { FilePane, FilesPane } from "../contract.web.ts";
import { FilePaneView } from "../file-pane.tsx";
import { FilesPane as FilesPaneView } from "../files-pane.tsx";
import type { FilesSpot, FilesView } from "../spot.ts";
import type { Node } from "./files-case.node.ts";
import { file, filesPage, link, MAIN as main, TREE } from "./files-page.tsx";

/** What a page has beside the world's: other files, the reader's access to the machine, a session working nowhere. */
type Options = {
	readonly files?: Readonly<Record<string, Node>>;
	readonly access?: "use" | "read" | "none";
	readonly nowhere?: boolean;
	/** The subagent `fix-login` (`sub`), working in `DIR/src`, and the sessions plugin's page facet, which draws its picker. */
	readonly subagent?: boolean;
};

/** The pane the frame shows: the Files pane at its view, or the File pane at its spot. */
type Shown =
	| { readonly part: "pane"; readonly view: FilesView | undefined }
	| { readonly part: "file"; readonly spot: FilesSpot | undefined };

describe("the Files pane", () => {
	let page: ComponentPage;
	let session: SessionId;
	let machine: MachineId;
	let sub: ConversationKey;
	/** The session's folder, holding `a.txt` and `src/app.ts`, in This device's home. */
	let DIR: string;
	let home: string;
	/** The frame's moves: each view the Files pane's route went to, each side entry opened. */
	let went: (FilesView | undefined)[];
	/** Each view the Files pane's route replaced its own with. */
	let replaced: (FilesView | undefined)[];
	let opened: { readonly part: string; readonly spot: unknown; readonly pending: boolean }[];

	/** A page on the session, with `options`. */
	const open = async ({ subagent = false, files = {}, ...options }: Options = {}) => {
		went = [];
		replaced = [];
		opened = [];
		({
			page,
			session,
			machine,
			home,
			dir: DIR,
		} = await filesPage({
			...options,
			files: { ...TREE, ...files },
			...(subagent ? { builtIns: ["things", "mentions", "preferences", "transcript", "sessions", "commands"] } : {}),
		}));
		if (!subagent) return;
		sub = await (await written(page, session)).branch({}, context);
		await asAgent(session, "addAgent", {
			conversation: sub,
			name: "fix-login",
			location: { machine, folder: `${DIR}/src` },
		});
	};

	/** Archives the subagent, or brings it back. */
	const archive = (archived: boolean) => asAgent(session, "archiveAgent", { conversation: sub, archived });

	/** The folders the page listed, each its path, in order, and how many it asked to read again. */
	const listings = () => page.frames.holds().filter(({ contract }) => contract === FolderListing.name);
	const refreshes = () =>
		page.calls.log.filter(({ contract, method }) => contract === FolderListing.name && method === "refresh");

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
						if (part === "pane") setShown({ part, view: value as FilesView | undefined });
						if (part === "file" && !apart) setShown({ part, spot: value as FilesSpot | undefined });
					},
				}) as SessionSide,
			[apart],
		);
		if (shown.part === "file") {
			const route: ViewRoute<FilesSpot | undefined> = {
				value: shown.spot,
				inner: [],
				go: (spot) => setShown({ part: "file", spot }),
				replace: (spot) => setShown({ part: "file", spot }),
			};
			return (
				<SessionSideProvider value={side}>
					<FilePaneView conversation={main} key="file" route={route} session={session} />
				</SessionSideProvider>
			);
		}
		const route: ViewRoute<FilesView | undefined> = {
			value: shown.view,
			inner: [],
			go: (view) => {
				went.push(view);
				setShown({ part: "pane", view });
			},
			replace: (view) => {
				replaced.push(view);
				setShown({ part: "pane", view });
			},
		};
		return (
			<SessionSideProvider value={side}>
				<FilesPaneView conversation={main} key="pane" route={route} session={session} />
			</SessionSideProvider>
		);
	}

	/** Waits until the Files pane shows `path` (`message` names the wait). */
	const showing = (path: string, message = `the pane shows ${path}`) =>
		waitFor(() => assert.ok(document.querySelector(`[data-files-path="${path}"]`) !== null, message));

	/** Waits until the tree lists entry `name`. */
	const lists = (name: string, message = `${name} listed`) =>
		waitFor(() => assert.ok(document.querySelector(`[data-files-entry="${name}"]`) !== null, message));

	/** Goes up to the root by the full path's menu. */
	const upToRoot = async () => {
		await page.user.click(document.querySelector<HTMLElement>("[data-files-parents]")!);
		await page.user.click(await menuItem('[data-files-ancestor="/"]'));
		await showing("/");
	};

	/** The open menu's item `selector`, once it shows. */
	const menuItem = (selector: string) =>
		waitFor(() => {
			const item = document.querySelector<HTMLElement>(selector);
			assert.ok(item !== null, `${selector} shown`);
			return item;
		});

	/**
	 * Picks conversation `conversation` in the pane's picker. Base UI's select keeps its popup in the document while
	 * closed, taking no pointer: an item is picked once the popup is open (`data-open`).
	 */
	const pick = async (conversation: string) => {
		await page.user.click(document.querySelector<HTMLElement>("[data-pane-conversation]")!);
		await page.user.click(await menuItem(`[data-open] [data-pane-conversation-item="${conversation}"]`));
	};

	// The browser's `files-tree.test.ts` read it end to end (ERNDL-1598).
	it("shows a folder's next page at its More row, appended, reading the folder once", async () => {
		const names = Array.from({ length: FILES_PAGE + 1 }, (_, at) => `f${String(at).padStart(3, "0")}.txt`);
		await open({ files: Object.fromEntries(names.map((name) => [`w/many/${name}`, file()])) });
		page.render(<Frame start={{ part: "pane", view: undefined }} />);
		await showing(DIR);
		await lists("many");
		await page.user.click(document.querySelector<HTMLElement>('[data-files-entry="many"]')!);
		await lists(names[FILES_PAGE - 1]!, "the first page");
		const rows = () => document.querySelectorAll('[data-files-entry^="f"]').length;
		assert.equal(rows(), FILES_PAGE, "one page");
		await page.user.click(document.querySelector<HTMLElement>(`[data-files-more="${DIR}/many"]`)!);
		await lists(names[FILES_PAGE]!, "the next page listed after More");
		assert.equal(rows(), FILES_PAGE + 1, "the next page appended");
		const many = listings().filter(({ params }) => JSON.parse(params).path === `${DIR}/many`);
		assert.equal(many.length, 1, "one listing of the folder: More widened it");
		assert.deepEqual(refreshes(), [], "read once");
	});

	it("goes up to the root, its line led by the full path's menu as in every folder", async () => {
		await open();
		page.render(<Frame start={{ part: "pane", view: undefined }} />);
		await showing(DIR);
		await upToRoot();
		assert.equal(document.querySelector('[aria-current="location"]')?.textContent, "/");
		assert.ok(document.querySelector("[data-files-parents]") !== null, "the full path's menu leads");
		assert.ok(document.querySelector("[data-files-crumb]") === null, "no parent shortcut at the root");
		assert.deepEqual(went, [{ conversation: main, spot: { machine, path: "/" } }]);
	});

	it("shows a spot naming a file as its folder, the file the tree's current row", async () => {
		await open();
		page.render(<Frame start={{ part: "pane", view: { spot: { machine, path: `${DIR}/src/app.ts` } } }} />);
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
	});

	it("opens a tapped file as the pending tab, and a double-clicked one kept", async () => {
		await open();
		page.render(<Frame apart start={{ part: "pane", view: undefined }} />);
		await showing(DIR);
		await lists("a.txt");
		await page.user.click(document.querySelector<HTMLElement>('[data-files-entry="a.txt"]')!);
		assert.deepEqual(opened, [{ part: "file", spot: { machine, path: `${DIR}/a.txt` }, pending: true }]);
		assert.deepEqual(went, [], "the pane stays where it is");
		const row = document.querySelector<HTMLElement>('[data-files-entry="a.txt"]')!;
		row.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
		assert.deepEqual(opened.at(-1), { part: "file", spot: { machine, path: `${DIR}/a.txt` }, pending: false });
	});

	it("opens a folder's spot in the Files pane from the File pane", async () => {
		await open();
		page.render(<Frame start={{ part: "file", spot: { machine, path: `${DIR}/src` } }} />);
		await waitFor(() => assert.ok(document.querySelector("[data-files-show-folder]") !== null, "the folder offered"));
		await page.user.click(document.querySelector<HTMLElement>("[data-files-show-folder]")!);
		assert.deepEqual(
			opened,
			[{ part: "pane", spot: { spot: { machine, path: `${DIR}/src` } }, pending: false }],
			"the Files pane at the folder",
		);
		await showing(`${DIR}/src`);
		await lists("app.ts");
	});

	it("says why a path is refused", async () => {
		await open();
		page.render(<Frame start={{ part: "pane", view: { spot: { machine, path: `${DIR}/missing` } } }} />);
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-files-failed]")?.textContent,
				"This file or folder isn't here.",
				"the refusal in words",
			),
		);
	});

	it("keeps the other conversations' folders when the list and the address precede Me", async () => {
		await open({ subagent: true });
		const key = `pi.page-slot:${page.person}:pi.files.conversation-spots:${session}`;
		const spot = { machine, path: "/" };
		window.localStorage.setItem(key, JSON.stringify({ version: 1, lastUse: 1, value: { [sub]: spot } }));
		function List() {
			const list = usePaneConversations(session);
			return list.kind === "ready" ? <p>{list.conversations.length} conversations</p> : null;
		}
		page.render(<List />);
		await page.screen.findByText("2 conversations");
		page.frames.gate(Me.name);
		// The parent's effect runs after the Files pane's effects have followed its address and list.
		let mounted = false;
		function Mounted() {
			useEffect(() => {
				mounted = true;
			}, []);
			return <Frame start={{ part: "pane", view: { spot: { machine, path: DIR } } }} />;
		}
		page.render(<Mounted />);
		await waitFor(() =>
			assert.ok(mounted && page.frames.held().some((f) => f.kind === "hold" && f.contract === Me.name)),
		);
		page.frames.release();
		await showing(DIR);
		const spots = () => JSON.parse(window.localStorage.getItem(key)!).value;
		await waitFor(() => assert.deepEqual(spots()[main], { machine, path: DIR }));
		assert.deepEqual(spots()[sub], spot);
		await pick(sub);
		await showing("/", "the folder kept for the subagent");
	});

	it("keeps each conversation's last folder, and goes back to the working folder", async () => {
		await open({ subagent: true });
		page.render(<Frame start={{ part: "pane", view: undefined }} />);
		await showing(DIR);
		await upToRoot();
		await pick(sub);
		await showing(`${DIR}/src`, "the subagent's folder");
		assert.deepEqual(went.at(-1), { conversation: sub });
		await pick(main);
		await showing("/", "main's last folder");
		assert.deepEqual(went.at(-1), { conversation: main, spot: { machine, path: "/" } });
		await page.user.click(document.querySelector<HTMLElement>('[data-files-folder-menu="/"]')!);
		await page.user.click(await menuItem("[data-files-working-folder]"));
		await showing(DIR, "where main works");
		assert.deepEqual(went.at(-1), { conversation: main });
	});

	// Review: the session's slot kept a spot for every conversation ever picked, an archived subagent's for good.
	it("forgets an archived subagent's last folder", async () => {
		await open({ subagent: true });
		page.render(<Frame start={{ part: "pane", view: undefined }} />);
		await showing(DIR);
		await pick(sub);
		await showing(`${DIR}/src`, "the subagent's folder");
		await page.user.click(document.querySelector<HTMLElement>(`[data-files-crumb="${DIR}"]`)!);
		await showing(DIR, "the subagent's pane gone up");
		await pick(main);
		await showing(DIR, "main's folder");
		await archive(true);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-pane-conversation]") === null, "no subagent to pick"),
		);
		await archive(false);
		await waitFor(() => assert.ok(document.querySelector("[data-pane-conversation]") !== null, "restored"));
		await pick(sub);
		await showing(`${DIR}/src`, "the restored subagent at its start");
		assert.deepEqual(went.at(-1), { conversation: sub }, "no folder kept from before its archive");
	});

	describe("without Use on the machine", () => {
		it("stops the crumbs at the session's folder and offers no upload", async () => {
			await open({ access: "read" });
			page.render(<Frame start={{ part: "pane", view: undefined }} />);
			await showing(DIR);
			await lists("src");
			assert.ok(document.querySelector('[data-files-crumb="/"]') === null, "no step above the folder");
			assert.ok(document.querySelector("[data-files-crumb]") === null, "no parent folder's shortcut");
			assert.ok(document.querySelector("[data-files-upload-input]") === null, "no file picker");
			assert.ok(document.querySelector(`[data-files-folder-menu="${DIR}/src"]`) === null, "no row's menu");
			await page.user.click(document.querySelector<HTMLElement>(`[data-files-folder-menu="${DIR}"]`)!);
			await menuItem("[data-files-working-folder]");
			assert.ok(document.querySelector("[data-files-upload-here]") === null, "no Upload here…");
		});

		// Review: a link into the folder was judged by its spelling and left for the working folder.
		it("shows a spot linking into the folder at its target", async () => {
			await open({ access: "read", files: { link: link("w/src") } });
			page.render(<Frame start={{ part: "pane", view: { spot: { machine, path: `${home}/link` } } }} />);
			await showing(`${DIR}/src`, "the link's target");
			await lists("app.ts");
			assert.deepEqual(replaced, [], "not left");
			assert.ok(document.querySelector("[data-files-outside]") === null, "no outside line");
			assert.ok(document.querySelector(`[data-files-crumb="${DIR}"]`) !== null, "up to the session's folder");
		});

		it("leaves a spot outside the folder for the working folder, saying why", async () => {
			await open({ access: "read" });
			page.render(<Frame start={{ part: "pane", view: { spot: { machine, path: home } } }} />);
			await showing(DIR, "back where the session works");
			// In place (StrictMode runs the effect twice: the host writes nothing for an address it is at).
			assert.ok(replaced.length > 0, "replaced");
			for (const view of replaced) assert.deepEqual(view, { conversation: main }, "in place");
			assert.deepEqual(went, []);
			assert.equal(
				document.querySelector("[data-files-outside]")?.textContent,
				"Only people who may use this machine can open files outside this place's folders.",
			);
		});
	});

	describe("without a location", () => {
		it("is This device's home folder", async () => {
			await open({ nowhere: true });
			page.render(<Frame start={{ part: "pane", view: undefined }} />);
			await showing(home, "This device's home");
			assert.equal(document.querySelector('[aria-current="location"]')?.textContent, "~");
			// The home has a way up: its parents up to the root.
			assert.ok(document.querySelector("[data-files-parents]") !== null, "the full path's menu");
			assert.equal(
				document.querySelector("[data-files-crumb]")?.getAttribute("data-files-crumb"),
				home.slice(0, home.lastIndexOf("/")),
			);
			assert.deepEqual(
				page.frames
					.holds()
					.filter((hold) => hold.contract === Files.name)
					.map((hold) => JSON.parse(hold.params)),
				[{ workspace: session, machine }],
				"This device's files held from the session",
			);
		});

		it("says so when the reader sees no This device", async () => {
			await open({ nowhere: true, access: "none" });
			page.render(<Frame start={{ part: "pane", view: undefined }} />);
			await waitFor(() =>
				assert.equal(
					document.querySelector("[data-files-refused]")?.textContent,
					"No machine is available to you here.",
				),
			);
			await page.loaded();
			assert.deepEqual(
				page.frames.holds().filter(({ contract }) => contract === Files.name || contract === FolderListing.name),
				[],
				"no machine asked",
			);
		});
	});
});
