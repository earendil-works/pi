// The folder and file pickers on page stand-ins (`picker.tsx`), inline, over a `Files` the test serves (its answers
// held back where a case needs an order; its folders through `folder-stand-in.ts`): a new place never shows under its
// crumbs the rows of the place before; only the latest pick of a link acts; home is read once on a home open; a change
// of language keeps the rows More added, and More reads the folder no more (page audit round 2, M1). Over
// a machine's tree (`files-stand-in.ts`; the browser's `picker.test.ts`, ERNDL-1768): the folder picker lists only
// folders and picks the folder shown; a folder that can't be listed says why, and Retry lists it once it can be; a
// filter narrows the folders loaded; entries the machine can't read counted, never "No folders here."; hidden folders
// shown only by the menu at the crumbs; folders a page at
// a time (More), and no More past the folders; the file
// picker lists folders, then files and links, and picks a file by a tap; a start is resolved first (a link, a trailing
// `/`), so the folder picked is; a link's answer that comes after the picker closed picks nothing, and one that comes
// after it left the link's place goes nowhere; the path line goes to the folders above; without a start the picker
// opens at the machine's home.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, memberNames } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { Files } from "@earendil-works/p4/v1/files";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { entry, servedFolders } from "../../../test/folder-stand-in.ts";
import { type FileEntry, FILES_PAGE as PAGE } from "../contract.ts";
import { FilePickerSheet, FolderPickerSheet } from "../picker.tsx";
import { FakeFiles, FILES_WORDS } from "./files-stand-in.ts";

const pi = ids.workspace("pi");
const machine = "m1" as MachineId;

/** An answer the test gives when it chooses. */
type Held<T> = { readonly promise: Promise<T>; answer(value: T): void };

function held<T>(): Held<T> {
	let answer: (value: T) => void = () => {};
	const promise = new Promise<T>((resolve) => {
		answer = resolve;
	});
	return { promise, answer };
}

/**
 * What the machine answers: home `/h`; each `info` and folder's entries by its path (`held` makes one wait), and how
 * many entries of a folder it can't read (`unreadable`, none where left out).
 */
type Machine = {
	readonly info: Record<string, FileEntry | Held<FileEntry>>;
	readonly entries: Record<string, readonly FileEntry[] | Held<readonly FileEntry[]>>;
	readonly unreadable?: Record<string, number>;
};

/** The calls the machine was asked, `method path` (home: `home`). */
let asked: string[] = [];

/** `Files` on `machine` and its folders, answering as `m` says. */
function served(m: Machine): readonly StandIn[] {
	const refused = async () => {
		throw new Error("not asked here");
	};
	const answer = <T,>(found: T | Held<T> | undefined): Promise<T> => {
		if (found === undefined) return Promise.reject(new Error("no such path"));
		return typeof found === "object" && found !== null && "promise" in found
			? (found as Held<T>).promise
			: Promise.resolve(found as T);
	};
	const files: StandIn = {
		serve: (host) =>
			host.serve(
				Files,
				(_params, _principal, _admitted, self) =>
					({
						...Object.fromEntries(memberNames(Files).methods.map((name) => [name, refused])),
						home: self.follow(async () => {
							asked.push("home");
							return { value: { kind: "found", home: "/h", scratch: "/h/.scratch" }, detach: () => {} };
						}),
						info: ({ path }: { readonly path: string }) => {
							asked.push(`info ${path}`);
							return answer(m.info[path]);
						},
					}) as never,
				{ admit: () => constant(allow({})) },
			),
	};
	return [
		files,
		servedFolders(
			(path) => answer(m.entries[path]),
			asked,
			undefined,
			(path) => m.unreadable?.[path] ?? 0,
		),
	];
}

/** The crumbs' folder, and the folder picker's Use row's words (none: no Use row). */
const crumbs = () => document.querySelector("[data-files-crumbs]")?.getAttribute("aria-label");
const use = () => document.querySelector("[data-files-use]")?.textContent ?? undefined;

describe("the pickers on stand-ins", () => {
	let page: PageStandIns;
	afterEach(async () => {
		await page.close(context);
	});

	/** A page over `m`, the things plugin's rows and `builtIns` beside it. */
	const open = async (m: Machine, more: readonly string[] = []) => {
		asked = [];
		page = await pageStandIns(
			{
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				serve: served(m),
				builtIns: ["things", ...more],
			},
			context,
		);
	};

	/** Each path a picker picked. */
	let picked: string[] = [];
	const pick = (path: string) => {
		picked.push(path);
	};
	const NO_CLOSE = () => {};

	// Page audit: a move committed the new place's crumbs over the place before's rows until an effect cleared them; a
	// link answered late (no input's own render) shows it for a frame.
	it("never shows the place before's rows under a new place's crumbs", { timeout: 15_000 }, async () => {
		const later = held<readonly FileEntry[]>();
		await open({
			info: { "/h/link": entry("/h", "b", "directory") },
			entries: { "/h": [entry("/h", "link", "symlink")], "/h/b": later },
		});
		const stale: string[] = [];
		const observer = new MutationObserver(() => {
			if (crumbs() === "/h/b" && document.querySelector('[data-files-entry="link"]') !== null) stale.push("link");
		});
		observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
		try {
			page.render(
				<FilePickerSheet frame="inline" machine={machine} onClose={NO_CLOSE} onPick={pick} workspace={pi} />,
			);
			await page.user.click(await page.screen.findByText("link"));
			await waitFor(() => assert.equal(crumbs(), "/h/b"));
			later.answer([entry("/h/b", "inside.txt", "file")]);
			await page.screen.findByText("inside.txt");
		} finally {
			observer.disconnect();
		}
		assert.deepEqual(stale, []);
		assert.deepEqual(page.errors, []);
	});

	// Page audit: each link's lookup acted when it answered, so the earlier pick could land after the later one.
	it("acts on the latest pick of a link only", { timeout: 15_000 }, async () => {
		picked = [];
		const first = held<FileEntry>();
		await open({
			info: { "/h/one": first, "/h/two": entry("/h", "two.txt", "file") },
			entries: { "/h": [entry("/h", "one", "symlink"), entry("/h", "two", "symlink")] },
		});
		page.render(<FilePickerSheet frame="inline" machine={machine} onClose={NO_CLOSE} onPick={pick} workspace={pi} />);
		await page.user.click(await page.screen.findByText("one"));
		await waitFor(() => assert.ok(asked.includes("info /h/one")));
		await page.user.click(page.screen.getByText("two"));
		await waitFor(() => assert.deepEqual(picked, ["/h/two.txt"]));
		first.answer(entry("/h", "one.txt", "file"));
		await new Promise((turn) => setTimeout(turn, 50));
		assert.deepEqual(picked, ["/h/two.txt"]);
		assert.deepEqual(page.errors, []);
	});

	// Page audit: a home open asked home twice at once, for the crumbs and to resolve the place.
	it("reads home once on a home open", { timeout: 15_000 }, async () => {
		await open({ info: {}, entries: { "/h": [entry("/h", "code", "directory")] } });
		page.render(
			<FolderPickerSheet frame="inline" machine={machine} onClose={NO_CLOSE} onPick={pick} workspace={pi} />,
		);
		await waitFor(() => assert.equal(use(), "Use ~"));
		await page.screen.findByText("code");
		assert.deepEqual(asked, ["home", "entries /h"]);
		assert.deepEqual(page.errors, []);
	});

	it(
		"says how many entries a folder names but can't read, never that it has no folders",
		{ timeout: 15_000 },
		async () => {
			await open({ info: {}, entries: { "/h": [] }, unreadable: { "/h": 3 } });
			page.render(
				<FolderPickerSheet frame="inline" machine={machine} onClose={NO_CLOSE} onPick={pick} workspace={pi} />,
			);
			await page.screen.findByText("3 entries here can't be read.");
			assert.ok(page.screen.queryByText("No folders here.") === null, "never said empty");
			assert.deepEqual(page.errors, []);
		},
	);

	// Page audit: the listing's effect depended on the texts, so a change of language listed the place again from its
	// first page, dropping the pages More had added; round 2 (M1): each More read and sorted the whole folder again.
	it("keeps the rows More added across a change of language, More reading nothing", { timeout: 15_000 }, async () => {
		const names = Array.from({ length: PAGE + 1 }, (_, at) => `d${String(at).padStart(3, "0")}`);
		await open({ info: {}, entries: { "/h": names.map((name) => entry("/h", name, "directory")) } }, [
			"translations-de",
		]);
		page.render(
			<FolderPickerSheet frame="inline" machine={machine} onClose={NO_CLOSE} onPick={pick} workspace={pi} />,
		);
		await page.user.click(await page.screen.findByText("More"));
		const last = names.at(-1)!;
		await page.screen.findByText(last);
		page.behavior.setLanguage("de");
		await waitFor(() => assert.notEqual(use(), "Use ~"));
		await new Promise((turn) => setTimeout(turn, 50));
		assert.ok(page.screen.queryByText("d000") !== null && page.screen.queryByText(last) !== null);
		assert.deepEqual(asked, ["home", "entries /h"], "one read of the folder: More widened the list");
		assert.deepEqual(page.errors, []);
	});
});

/** The tree every case starts from: `/r` with a project, a file and links to both; home `/home/anna`. */
function tree(): FakeFiles {
	return new FakeFiles("/home/anna", {
		"/r/webshop/src": { kind: "directory" },
		"/r/webshop/package.json": { kind: "file", text: "{}" },
		"/r/notes.txt": { kind: "file", text: "notes" },
		"/r/link-to-notes": { kind: "symlink", target: "/r/notes.txt" },
		"/r/link-to-webshop": { kind: "symlink", target: "/r/webshop" },
	});
}

describe("the pickers over a machine's tree", () => {
	let page: PageStandIns;
	afterEach(() => page.close(context));

	/** What was picked, in order. */
	let picked: string[] = [];

	/** A page at `viewport` over `files`, the things plugin beside it. */
	const open = async (files: FakeFiles, viewport: Viewport = DESKTOP) => {
		picked = [];
		page = await pageStandIns(
			{
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				serve: [files],
				builtIns: ["things"],
				facets: [FILES_WORDS],
				viewport,
			},
			context,
		);
	};

	/** The `pick` picker, inline, at `start` when given. */
	const picker = (pick: "folder" | "file", start?: string) => {
		const Sheet = pick === "folder" ? FolderPickerSheet : FilePickerSheet;
		return (
			<Sheet
				frame="inline"
				machine={machine}
				onClose={() => {}}
				onPick={(path) => void picked.push(path)}
				workspace={pi}
				{...(start === undefined ? {} : { start })}
			/>
		);
	};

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
		await open(tree());
		page.render(picker("folder", "/r"));
		await at("/r");
		await lists(["webshop"], "no file in the folder picker");
		await enter("webshop");
		await at("/r/webshop");
		await lists(["src"]);
		await page.user.click(document.querySelector<HTMLElement>("[data-files-use]")!);
		assert.deepEqual(picked, ["/r/webshop"], "the folder shown is picked");
		assert.deepEqual(page.errors, []);
	});

	/** Turns hidden entries on through the "…" menu at the crumbs (once: jsdom never ends the menu's closing). */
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
		const files = tree();
		files.set("/r/.cache", { kind: "directory" });
		await open(files);
		page.render(picker("folder", "/r"));
		await at("/r");
		await lists(["webshop"], "the dot folder left out");
		const reads = files.asked.length;
		await showHidden();
		await lists([".cache", "webshop"], "every folder once shown");
		assert.ok(files.asked.length > reads, "the folder read again for its hidden entries");
		await page.user.click(document.querySelector<HTMLElement>("[data-files-listing-menu]")!);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-files-show-hidden]")?.textContent, "Hide hidden files"),
		);
		assert.deepEqual(page.errors, []);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		it(`a folder that can't be listed says why, and Retry lists it once it can be (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const files = tree();
			files.lock("/r/locked", true);
			await open(files, viewport);
			page.render(picker("folder", "/r"));
			await at("/r");
			await enter("locked");
			await waitFor(() => assert.ok(document.querySelector("[data-files-failed] [role=alert]") !== null));
			assert.match(
				document.querySelector("[data-files-failed] [role=alert]")?.textContent ?? "",
				/permission denied/,
			);
			files.lock("/r/locked", false);
			await page.user.click(document.querySelector<HTMLElement>("[data-files-retry]")!);
			await at("/r/locked", "the folder listed after Retry");
			await lists([]);
			assert.deepEqual(page.errors, []);
		});
	}

	it("the folder picker filters the folders loaded by words", async () => {
		const files = tree();
		files.set("/r/website", { kind: "directory" });
		await open(files);
		page.render(picker("folder", "/r"));
		await at("/r");
		await lists(["webshop", "website"]);
		await page.user.type(document.querySelector<HTMLElement>("[data-files-filter]")!, "websi");
		await lists(["website"], "the filter narrows the folders loaded");
		assert.deepEqual(page.errors, []);
	});

	it("the folder picker reads the folders a page at a time", async () => {
		const files = tree();
		const names = Array.from({ length: PAGE + 1 }, (_, n) => `d${String(n).padStart(3, "0")}`);
		for (const name of names) files.set(`/r/many/${name}`, { kind: "directory" });
		await open(files);
		page.render(picker("folder", "/r/many"));
		await at("/r/many");
		await lists(names.slice(0, PAGE));
		await page.user.click(document.querySelector<HTMLElement>("[data-files-more]")!);
		await lists(names);
		assert.deepEqual(page.errors, []);
	});

	it("the folder picker shows no More past the folders", async () => {
		const files = tree();
		const folders = Array.from({ length: PAGE / 2 }, (_, n) => `d${String(n).padStart(3, "0")}`);
		for (const name of folders) files.set(`/r/mixed/${name}`, { kind: "directory" });
		for (let n = 0; n < PAGE; n++) files.set(`/r/mixed/f${String(n).padStart(3, "0")}.txt`, { kind: "file" });
		await open(files);
		page.render(picker("folder", "/r/mixed"));
		await at("/r/mixed");
		await lists(folders);
		assert.ok(document.querySelector("[data-files-more]") === null, "no More once the folders ended");
		assert.deepEqual(page.errors, []);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		it(`the file picker lists folders and files and picks a file by a tap (${viewport.phone ? "phone" : "desktop"})`, async () => {
			await open(tree(), viewport);
			page.render(picker("file", "/r"));
			await at("/r");
			await lists(["webshop", "link-to-notes", "link-to-webshop", "notes.txt"]);
			await enter("webshop");
			await at("/r/webshop");
			await enter("package.json");
			assert.deepEqual(picked, ["/r/webshop/package.json"], "the file picker picks a file by a tap");
			assert.deepEqual(page.errors, []);
		});
	}

	it("a start is resolved first, so the folder picked is", async () => {
		await open(tree());
		page.render(picker("folder", "/r/link-to-webshop/"));
		await at("/r/webshop", "the folder shown is resolved");
		await page.user.click(document.querySelector<HTMLElement>("[data-files-use]")!);
		assert.deepEqual(picked, ["/r/webshop"], "the folder picked is resolved");
		assert.deepEqual(page.errors, []);
	});

	it("a link's answer that comes after the picker closed picks nothing", async () => {
		await open(tree());
		page.render(picker("file", "/r"));
		await at("/r");
		// The link's `info` held back until the picker is gone.
		page.frames.gate("link-to-notes");
		await enter("link-to-notes");
		await waitFor(() => assert.ok(page.frames.held().length > 0, "the link's info held back"));
		page.render(null);
		page.frames.release();
		// A listing asked after it is answered after it: once it shows, the late answer has come.
		page.render(picker("file", "/r"));
		await at("/r");
		assert.deepEqual(picked, [], "a late answer picks nothing");
		assert.deepEqual(page.errors, []);
	});

	it("a link's answer that comes after the picker left its place goes nowhere", async () => {
		await open(tree());
		page.render(picker("file", "/r"));
		await at("/r");
		// The link's `info` held back while the path line goes up to `/`; the picker keeps the machine's `Files`.
		page.frames.gate("link-to-webshop");
		await enter("link-to-webshop");
		await waitFor(() => assert.ok(page.frames.held().length > 0, "the link's info held back"));
		await page.user.click(document.querySelector<HTMLElement>('[data-files-crumb="/"]')!);
		page.frames.release();
		// `/`'s listing, asked after the link's info, is answered after it: once a place shows, the late answer has come.
		await waitFor(() => assert.ok(document.querySelector("[data-files-picker-at] [data-files-rows]") !== null));
		assert.equal(
			document.querySelector<HTMLElement>("[data-files-picker-at]")?.dataset.filesPickerAt,
			"/",
			"a late link answer goes nowhere",
		);
		assert.deepEqual(page.errors, []);
	});

	it("the path line goes to the folders above", async () => {
		await open(tree());
		page.render(picker("folder", "/r/webshop/src"));
		await at("/r/webshop/src");
		await page.user.click(document.querySelector<HTMLElement>('[data-files-crumb="/r/webshop"]')!);
		await at("/r/webshop");
		await page.user.click(document.querySelector<HTMLElement>('[data-files-crumb="/r"]')!);
		await at("/r");
		await lists(["webshop"]);
		assert.deepEqual(page.errors, []);
	});

	it("without a start the picker opens at the machine's home", async () => {
		await open(tree());
		page.render(picker("folder"));
		await at("/home/anna");
		assert.deepEqual(page.errors, []);
	});
});
