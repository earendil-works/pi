// The folder and file pickers on page stand-ins (`picker.tsx`), inline, over a `Files` the test serves (its answers
// held back where a case needs an order): a new place never shows under its crumbs the rows of the place before; only
// the latest pick of a link acts; home is asked once on a home open; a change of language keeps the pages loaded.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, type EpochMs, memberNames } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { Files } from "@earendil-works/p4/v1/files";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import type { FileEntry, FilesPage } from "../contract.ts";
import { FilePickerSheet, FolderPickerSheet } from "../picker.tsx";

const pi = ids.workspace("pi");
const machine = "m1" as MachineId;

/** Entry `name` of folder `folder`. */
const entry = (folder: string, name: string, kind: FileEntry["kind"]): FileEntry => ({
	name,
	path: `${folder}/${name}`,
	kind,
	size: 1,
	modified: 1 as EpochMs,
});

/** An answer the test gives when it chooses. */
type Held<T> = { readonly promise: Promise<T>; answer(value: T): void };

function held<T>(): Held<T> {
	let answer: (value: T) => void = () => {};
	const promise = new Promise<T>((resolve) => {
		answer = resolve;
	});
	return { promise, answer };
}

/** What the machine answers: home `/h`; each `info` and `entries` by its path (`hold` makes one wait for the test). */
type Machine = {
	readonly info: Record<string, FileEntry | Held<FileEntry>>;
	readonly entries: Record<string, FilesPage | Held<FilesPage> | ((after: unknown) => FilesPage)>;
};

/** The calls the machine was asked, `method path` (home: `home`). */
let asked: string[] = [];

/** `Files` on `machine`, answering as `m` says. */
function served(m: Machine): StandIn {
	const refused = async () => {
		throw new Error("not asked here");
	};
	const answer = <T,>(found: T | Held<T> | undefined): Promise<T> => {
		if (found === undefined) return Promise.reject(new Error("no such path"));
		return typeof found === "object" && found !== null && "promise" in found
			? (found as Held<T>).promise
			: Promise.resolve(found as T);
	};
	return {
		serve: (host) =>
			host.serve(
				Files,
				() =>
					({
						...Object.fromEntries(memberNames(Files).methods.map((name) => [name, refused])),
						home: async () => {
							asked.push("home");
							return "/h";
						},
						info: ({ path }: { readonly path: string }) => {
							asked.push(`info ${path}`);
							return answer(m.info[path]);
						},
						entries: ({ path, after }: { readonly path: string; readonly after?: unknown }) => {
							asked.push(`entries ${path}${after === undefined ? "" : " more"}`);
							const found = m.entries[path];
							return answer(typeof found === "function" ? found(after) : found);
						},
					}) as never,
				{ admit: () => constant(allow({})) },
			),
	};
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
				serve: [served(m)],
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
		const later = held<FilesPage>();
		await open({
			info: { "/h/link": entry("/h", "b", "directory") },
			entries: { "/h": { entries: [entry("/h", "link", "symlink")] }, "/h/b": later },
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
			later.answer({ entries: [entry("/h/b", "inside.txt", "file")] });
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
			entries: { "/h": { entries: [entry("/h", "one", "symlink"), entry("/h", "two", "symlink")] } },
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
	it("asks home once on a home open", { timeout: 15_000 }, async () => {
		await open({ info: {}, entries: { "/h": { entries: [entry("/h", "code", "directory")] } } });
		page.render(
			<FolderPickerSheet frame="inline" machine={machine} onClose={NO_CLOSE} onPick={pick} workspace={pi} />,
		);
		await waitFor(() => assert.equal(use(), "Use ~"));
		await page.screen.findByText("code");
		assert.deepEqual(asked, ["home", "entries /h"]);
		assert.deepEqual(page.errors, []);
	});

	// Page audit: the listing's effect depended on the texts, so a change of language listed the place again from its
	// first page, dropping the pages More had added.
	it("keeps the pages loaded across a change of language", { timeout: 15_000 }, async () => {
		await open(
			{
				info: {},
				entries: {
					"/h": (after) =>
						after === undefined
							? { entries: [entry("/h", "a", "directory")], next: { folder: true, name: "a" } }
							: { entries: [entry("/h", "b", "directory")] },
				},
			},
			["translations-de"],
		);
		page.render(
			<FolderPickerSheet frame="inline" machine={machine} onClose={NO_CLOSE} onPick={pick} workspace={pi} />,
		);
		await page.user.click(await page.screen.findByText("More"));
		await page.screen.findByText("b");
		page.behavior.setLanguage("de");
		await waitFor(() => assert.notEqual(use(), "Use ~"));
		await new Promise((turn) => setTimeout(turn, 50));
		assert.ok(page.screen.queryByText("a") !== null && page.screen.queryByText("b") !== null);
		assert.deepEqual(asked, ["home", "entries /h", "entries /h more"]);
		assert.deepEqual(page.errors, []);
	});
});
