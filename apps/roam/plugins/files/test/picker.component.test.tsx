// The folder and file pickers in a page (`picker.tsx`), inline, over This device's files (`files-page.tsx`; a call or a
// listing held back where a case needs an order): a new place never shows under its
// crumbs the rows of the place before; only the latest pick of a link acts; home is read once on a home open; a change
// of language keeps the rows More added, and More reads the folder no more (page audit round 2, M1). Over
// a folder `r` there (the browser's `picker.test.ts`, ERNDL-1768): the folder picker lists only
// folders and picks the folder shown; a folder that can't be listed says why, and Retry lists it once it can be; a
// filter narrows the folders loaded; hidden folders shown only by the menu at the crumbs; folders a page at
// a time (More), and no More past the folders; the file
// picker lists folders, then files and links, and picks a file by a tap; a start is resolved first (a link, a trailing
// `/`), so the folder picked is; a link's answer that comes after the picker closed picks nothing, and one that comes
// after it left the link's place goes nowhere; the path line goes to the folders above; without a start the picker
// opens at the machine's home.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { Files, FolderListing, FILES_PAGE as PAGE } from "../contract.ts";
import { FilePickerSheet, FolderPickerSheet } from "../picker.tsx";
import { lock, machineTree, type Node } from "./files-case.node.ts";
import { file, filesPage, folder, link } from "./files-page.tsx";

/** The crumbs' folder, and the folder picker's Use row's words (none: no Use row). */
const crumbs = () => document.querySelector("[data-files-crumbs]")?.getAttribute("aria-label");
const use = () => document.querySelector("[data-files-use]")?.textContent ?? undefined;

let page: ComponentPage;
let machine: MachineId;
/** This device's home folder. */
let home: string;
/** What was picked, in order. */
let picked: string[];

/** A page over `files` of the home folder, the plugins `builtIns` beside the things plugin. */
async function open(
	files: Readonly<Record<string, Node>>,
	{ viewport = DESKTOP, builtIns = [] }: { readonly viewport?: Viewport; readonly builtIns?: readonly string[] } = {},
): Promise<void> {
	picked = [];
	({ page, machine, home } = await filesPage({ files, viewport, builtIns: ["things", ...builtIns] }));
}

/** The `pick` picker, inline, at `start` when given. */
function picker(pick: "folder" | "file", start?: string) {
	const Sheet = pick === "folder" ? FolderPickerSheet : FilePickerSheet;
	return (
		<Sheet
			frame="inline"
			machine={machine}
			onClose={() => {}}
			onPick={(path) => void picked.push(path)}
			workspace={page.team}
			{...(start === undefined ? {} : { start })}
		/>
	);
}

/** What the page held of This device's files, `Files` once and each listing by its folder, in order; reads again beside. */
const held = () =>
	page.frames.holds().flatMap(({ contract, params }) => {
		if (contract === Files.name) return ["files"];
		return contract === FolderListing.name ? [`entries ${JSON.parse(params).path}`] : [];
	});
const readAgain = () =>
	page.calls.log.filter(({ contract, method }) => contract === FolderListing.name && method === "refresh");

describe("the pickers", () => {
	// Page audit: a move committed the new place's crumbs over the place before's rows until an effect cleared them; a
	// link answered late (no input's own render) shows it for a frame.
	it("never shows the place before's rows under a new place's crumbs", async () => {
		await open({ link: link("b"), "b/inside.txt": file() });
		const stale: string[] = [];
		const observer = new MutationObserver(() => {
			if (crumbs() === `${home}/b` && document.querySelector('[data-files-entry="link"]') !== null)
				stale.push("link");
		});
		observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
		page.render(picker("file"));
		const row = await page.screen.findByText("link");
		// The new place's listing waits, so its crumbs stand alone for as long as they are looked at.
		page.frames.gate(FolderListing.name);
		await page.user.click(row);
		await waitFor(() => assert.equal(crumbs(), `${home}/b`));
		page.frames.release();
		await page.screen.findByText("inside.txt");
		observer.disconnect();
		assert.deepEqual(stale, []);
	});

	// Page audit: each link's lookup acted when it answered, so the earlier pick could land after the later one.
	it("acts on the latest pick of a link only", async () => {
		await open({ one: link("one.txt"), two: link("two.txt"), "one.txt": file(), "two.txt": file() });
		page.render(picker("file"));
		const first = page.calls.hold(Files, "info");
		await page.user.click(await page.screen.findByText("one"));
		assert.deepEqual((await first.made).args, [{ path: `${home}/one` }]);
		await page.user.click(page.screen.getByText("two"));
		await waitFor(() => assert.deepEqual(picked, [`${home}/two.txt`]));
		first.release();
		await page.loaded();
		assert.deepEqual(picked, [`${home}/two.txt`]);
	});

	// Page audit: a home open asked home twice at once, for the crumbs and to resolve the place.
	it("reads home once on a home open", async () => {
		await open({ code: folder });
		page.render(picker("folder"));
		await waitFor(() => assert.equal(use(), "Use ~"));
		await page.screen.findByText("code");
		await page.loaded();
		assert.deepEqual(held(), ["files", `entries ${home}`]);
		assert.deepEqual(readAgain(), []);
		assert.deepEqual(
			page.calls.log.filter(({ contract }) => contract === Files.name),
			[],
			"nothing asked beside",
		);
	});

	// Page audit: the listing's effect depended on the texts, so a change of language listed the place again from its
	// first page, dropping the pages More had added; round 2 (M1): each More read and sorted the whole folder again.
	it("keeps the rows More added across a change of language, More reading nothing", async () => {
		const names = Array.from({ length: PAGE + 1 }, (_, at) => `d${String(at).padStart(3, "0")}`);
		await open(Object.fromEntries(names.map((name) => [name, folder])), { builtIns: ["translations"] });
		page.render(picker("folder"));
		await page.user.click(await page.screen.findByText("Load more"));
		const last = names.at(-1)!;
		await page.screen.findByText(last);
		page.setLanguage("de");
		await waitFor(() => assert.notEqual(use(), "Use ~"));
		await page.loaded();
		assert.ok(page.screen.queryByText("d000") !== null && page.screen.queryByText(last) !== null);
		assert.deepEqual(held(), ["files", `entries ${home}`], "one listing of the folder: More widened it");
		assert.deepEqual(readAgain(), []);
	});
});

/** The files every case starts from: `r` with a project, a file and links to both. */
const TREE = {
	"r/webshop/src": folder,
	"r/webshop/package.json": file("{}"),
	"r/notes.txt": file("notes"),
	"r/link-to-notes": link("r/notes.txt"),
	"r/link-to-webshop": link("r/webshop"),
};

describe("the pickers over a machine's tree", () => {
	/** Whether a case locked a folder: unlocked after it, or nothing could empty the home. */
	let locked = false;
	afterEach(async () => {
		if (locked) await lock("r/locked", false);
		locked = false;
	});

	/** Path `path` of the home folder. */
	const R = (path = "") => `${home}/r${path}`;

	/** Waits until the picker shows `folder` listed (`message` names the wait). */
	const at = (folder: string, message = folder) =>
		waitFor(() =>
			assert.ok(document.querySelector(`[data-files-picker-at="${folder}"] [data-files-rows]`) !== null, message),
		);

	/** The names the picker lists now, in order. */
	const listed = () =>
		[...document.querySelectorAll<HTMLElement>("[data-files-entry]")].map((row) => row.dataset.filesEntry);

	/** Waits until the picker lists `names`, in order (`message` names the wait). */
	const lists = (names: readonly string[], message?: string) =>
		waitFor(() => assert.deepEqual(listed(), names, message));

	/** Clicks the entry named `name` once it is drawn. */
	const enter = async (name: string) => {
		await waitFor(() => assert.ok(document.querySelector(`[data-files-entry="${name}"]`) !== null, name));
		await page.user.click(document.querySelector<HTMLElement>(`[data-files-entry="${name}"]`)!);
	};

	// The phone's run stays in the browser (`picker.test.ts`): the sheet's Use visible on a phone.
	it("the folder picker lists only folders and picks the folder shown (desktop)", async () => {
		await open(TREE);
		page.render(picker("folder", R()));
		await at(R());
		await lists(["webshop"], "no file in the folder picker");
		await enter("webshop");
		await at(R("/webshop"));
		await lists(["src"]);
		await page.user.click(document.querySelector<HTMLElement>("[data-files-use]")!);
		assert.deepEqual(picked, [R("/webshop")], "the folder shown is picked");
	});

	/** Turns hidden entries on through the "…" menu at the crumbs. */
	const showHidden = async () => {
		await page.user.click(document.querySelector<HTMLElement>("[data-files-listing-menu]")!);
		const item = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-files-show-hidden]");
			assert.ok(found !== null, "the menu's item");
			return found;
		});
		await page.user.click(item);
	};

	it("hidden folders show only once the menu at the crumbs shows them, read again then", async () => {
		await open({ ...TREE, "r/.cache": folder });
		page.render(picker("folder", R()));
		await at(R());
		await lists(["webshop"], "the dot folder left out");
		await showHidden();
		await lists([".cache", "webshop"], "every folder once shown");
		assert.deepEqual(
			page.frames
				.holds()
				.filter(({ contract }) => contract === FolderListing.name)
				.map(({ params }) => JSON.parse(params).hidden),
			[false, true],
			"the folder listed again for its hidden entries",
		);
		await page.user.click(document.querySelector<HTMLElement>("[data-files-listing-menu]")!);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-files-show-hidden]")?.textContent, "Hide hidden files"),
		);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		it(`a folder that can't be listed says why, and Retry lists it once it can be (${viewport.phone ? "phone" : "desktop"})`, async () => {
			await open({ ...TREE, "r/locked": folder }, { viewport });
			locked = true;
			await lock("r/locked", true);
			page.render(picker("folder", R()));
			await at(R());
			await enter("locked");
			await waitFor(() => assert.ok(document.querySelector("[data-files-failed] [role=alert]") !== null));
			assert.match(
				document.querySelector("[data-files-failed] [role=alert]")?.textContent ?? "",
				/permission denied/,
			);
			await lock("r/locked", false);
			await page.user.click(document.querySelector<HTMLElement>("[data-files-retry]")!);
			await at(R("/locked"), "the folder listed after Retry");
			await lists([]);
		});
	}

	it("the folder picker filters the folders loaded by words", async () => {
		await open({ ...TREE, "r/website": folder });
		page.render(picker("folder", R()));
		await at(R());
		await lists(["webshop", "website"]);
		await page.user.type(document.querySelector<HTMLElement>("[data-files-filter]")!, "websi");
		await lists(["website"], "the filter narrows the folders loaded");
	});

	it("the folder picker reads the folders a page at a time", async () => {
		const names = Array.from({ length: PAGE + 1 }, (_, n) => `d${String(n).padStart(3, "0")}`);
		await open({ ...TREE, ...Object.fromEntries(names.map((name) => [`r/many/${name}`, folder])) });
		page.render(picker("folder", R("/many")));
		await at(R("/many"));
		await lists(names.slice(0, PAGE));
		await page.user.click(document.querySelector<HTMLElement>("[data-files-more]")!);
		await lists(names);
	});

	it("the folder picker shows no More past the folders", async () => {
		const folders = Array.from({ length: PAGE / 2 }, (_, n) => `d${String(n).padStart(3, "0")}`);
		const files = Array.from({ length: PAGE }, (_, n) => `f${String(n).padStart(3, "0")}.txt`);
		await open({
			...TREE,
			...Object.fromEntries(folders.map((name) => [`r/mixed/${name}`, folder])),
			...Object.fromEntries(files.map((name) => [`r/mixed/${name}`, file()])),
		});
		page.render(picker("folder", R("/mixed")));
		await at(R("/mixed"));
		await lists(folders);
		assert.ok(document.querySelector("[data-files-more]") === null, "no More once the folders ended");
	});

	for (const viewport of [DESKTOP, PHONE]) {
		it(`the file picker lists folders and files and picks a file by a tap (${viewport.phone ? "phone" : "desktop"})`, async () => {
			await open(TREE, { viewport });
			page.render(picker("file", R()));
			await at(R());
			await lists(["webshop", "link-to-notes", "link-to-webshop", "notes.txt"]);
			await enter("webshop");
			await at(R("/webshop"));
			await enter("package.json");
			assert.deepEqual(picked, [R("/webshop/package.json")], "the file picker picks a file by a tap");
		});
	}

	it("a start is resolved first, so the folder picked is", async () => {
		await open(TREE);
		page.render(picker("folder", R("/link-to-webshop/")));
		await at(R("/webshop"), "the folder shown is resolved");
		await page.user.click(document.querySelector<HTMLElement>("[data-files-use]")!);
		assert.deepEqual(picked, [R("/webshop")], "the folder picked is resolved");
	});

	it("a link's answer that comes after the picker closed picks nothing", async () => {
		await open(TREE);
		page.render(picker("file", R()));
		await at(R());
		// The link's `info` held back until the picker is gone.
		page.frames.gate("link-to-notes");
		await enter("link-to-notes");
		await waitFor(() => assert.ok(page.frames.held().length > 0, "the link's info held back"));
		page.render(null);
		page.frames.release();
		// A listing asked after it is answered after it: once it shows, the late answer has come.
		page.render(picker("file", R()));
		await at(R());
		assert.deepEqual(picked, [], "a late answer picks nothing");
	});

	it("a link's answer that comes after the picker left its place goes nowhere", async () => {
		await open(TREE);
		page.render(picker("file", R()));
		await at(R());
		// The link's `info` held back while the path line goes up to the home folder; the picker keeps the machine's `Files`.
		page.frames.gate("link-to-webshop");
		await enter("link-to-webshop");
		await waitFor(() => assert.ok(page.frames.held().length > 0, "the link's info held back"));
		await page.user.click(document.querySelector<HTMLElement>(`[data-files-crumb="${home}"]`)!);
		page.frames.release();
		// The home's listing, asked after the link's info, is answered after it: once a place shows, the late answer has come.
		await waitFor(() => assert.ok(document.querySelector("[data-files-picker-at] [data-files-rows]") !== null));
		assert.equal(
			document.querySelector<HTMLElement>("[data-files-picker-at]")?.dataset.filesPickerAt,
			home,
			"a late link answer goes nowhere",
		);
	});

	it("the path line goes to the folders above", async () => {
		await open(TREE);
		page.render(picker("folder", R("/webshop/src")));
		await at(R("/webshop/src"));
		await page.user.click(document.querySelector<HTMLElement>(`[data-files-crumb="${R("/webshop")}"]`)!);
		await at(R("/webshop"));
		await page.user.click(document.querySelector<HTMLElement>(`[data-files-crumb="${R()}"]`)!);
		await at(R());
		await lists(["webshop"]);
	});

	it("a start that isn't there says so, and its Retry resolves it once it is", async () => {
		await open(TREE);
		page.render(picker("folder", R("/later")));
		await waitFor(() => assert.ok(document.querySelector("[data-files-failed] [role=alert]") !== null));
		await machineTree({ "r/later": folder });
		await page.user.click(document.querySelector<HTMLElement>("[data-files-retry]")!);
		await at(R("/later"), "the start resolved after Retry");
	});

	it("without a start the picker opens at the machine's home", async () => {
		await open(TREE);
		page.render(picker("folder"));
		await at(home);
	});
});
