// The `file` mention type's search on the page (`file-source.ts`, ERNDL-710 path completion review), over a stand-in
// `Files`: items keep the server's scores, so two places' finds order on one scale (page audit M5: an exact match in one
// place hid behind another's loose ones); a folder whose name holds what ends the `@` match (a space) is mentioned, not
// gone into;
// a refusal meaning "nothing there" (not found, not a folder, hidden) is nothing found, any other refusal (the machine
// unreachable) fails the search, so the list says why. In another place than the composer's (a scope a chip adds) a
// search's items are said `~/…` or full, never relative, beside the place's name, a folder mentioned, not gone into;
// a path-shaped query finds nothing there and asks the machine nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, invalid } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { ids } from "@earendil-works/p4/v1/testing";
import { byRank } from "@earendil-works/p4/v1/web/mentions";
import type { FilesCompleted, FilesFound } from "../contract.ts";
import { type FileScope, fileSearch } from "../file-source.ts";
import { messages } from "../messages.ts";

const MACHINE = "machine-1" as MachineId;

/** The composer's own place, working in `/work`. */
const WORK: FileScope = { kind: "base", working: "/work" };

/** The machine's home in every case. */
const HOME = "/Users/anna";

/** A stand-in `Files`: a search answered by `search` (none: finding `src/app.ts`), a step answered by `complete`. */
function files(options: {
	readonly search?: () => Promise<FilesFound>;
	readonly complete?: () => Promise<Omit<FilesCompleted, "folder">>;
}) {
	const asked: string[] = [];
	return {
		asked,
		files: {
			search: async (): Promise<FilesFound> => {
				asked.push("search");
				return (
					(await options.search?.()) ?? {
						files: [{ path: "src/app.ts", kind: "file", score: 80 }],
						partial: false,
					}
				);
			},
			// The stand-in machine spells every folder as asked: its answer's folder is the one asked.
			complete: async ({ folder }: { folder: string }): Promise<FilesCompleted> => {
				asked.push("complete");
				return { folder: ids.folder(folder), ...((await options.complete?.()) ?? { entries: [], partial: false }) };
			},
		} as never,
	};
}

describe("a search's items", () => {
	it("keep the server's scores, so an exact match in one place ranks above another place's loose ones", async () => {
		const exact = files({
			search: async () => ({ files: [{ path: "todo", kind: "file", score: 100 }], partial: false }),
		});
		const loose = files({
			search: async () => ({
				files: [
					{ path: "src/to-do-list.ts", kind: "file", score: 40 },
					{ path: "docs/tools/odd.md", kind: "file", score: 30 },
				],
				partial: false,
			}),
		});
		const elsewhere: FileScope = { kind: "other", folder: "/srv/notes", hint: "notes" };
		const items = [
			...(await fileSearch(loose.files, MACHINE, WORK, HOME, "Mention this folder")("todo", context)),
			...(await fileSearch(exact.files, MACHINE, elsewhere, HOME, "Mention this folder")("todo", context)),
		];
		assert.deepEqual(
			items.map(({ score }) => score),
			[40, 30, 100],
		);
		assert.deepEqual(
			[...items].sort(byRank).map(({ label }) => label),
			["/srv/notes/todo", "src/to-do-list.ts", "docs/tools/odd.md"],
			"one scale across places",
		);
	});
});

describe("a share's root typed without its last separator", () => {
	// Astra B, ERNDL-1769 round 2: its row was typed `\\server\share\`, so the text as typed named no chip at Space.
	it("names the share's folder row by the text as typed", async () => {
		const stand = files({ home: async () => "C:\\Users\\anna" });
		const search = fileSearch(stand.files, MACHINE, WORK, homeLookup(stand.files), "Mention this folder");
		for (const typed of ["\\\\server\\share", "\\\\server/share", "\\\\server\\share\\"]) {
			const row = (await search(typed, context)).find(({ subject }) => subject.path === "\\\\server\\share\\");
			assert.equal(row?.typed ?? row?.label, typed, typed);
		}
	});
});

describe("a folder named with a space", () => {
	// Opus and Astra: going into `My Notes` wrote `@./My Notes/`, which the `@` match ends at, so the list closed.
	it("is mentioned, not gone into; a plain folder is gone into", async () => {
		const stand = files({
			complete: async () => ({
				entries: [
					{ name: "My Notes", kind: "directory" },
					{ name: "src", kind: "directory" },
				],
				partial: false,
			}),
		});
		const search = fileSearch(stand.files, MACHINE, WORK, HOME, "Mention this folder");
		const items = await search("./", context);
		const named = (path: string) => items.find(({ subject }) => subject.path === path);
		assert.equal(named("/work/My Notes")?.continueWith, undefined, "a spaced folder mentioned");
		assert.equal(named("/work/src")?.continueWith, "./src/");
		assert.deepEqual(
			items.map(({ key }) => key),
			["machine-1 /work/My Notes", "machine-1 /work/src", "machine-1 /work"],
			"each keyed by what it names (`fileKey`), so two places' finds show once",
		);
	});
});

describe("a step's refusal", () => {
	// Opus: every refusal read as "Nothing found", the machine unreachable too.
	it("is nothing found for no such folder; any other fails the search, so the list says why", async () => {
		const refusing = (key: "notFound" | "unreachable") =>
			files({
				complete: async () => {
					throw invalid("args", `files: ${key}`, { message: messages.message(key) });
				},
			});
		const gone = refusing("notFound");
		assert.deepEqual(
			await fileSearch(gone.files, MACHINE, WORK, HOME, "Mention this folder")("./x/", context),
			[],
			"no such folder: nothing found",
		);
		const away = refusing("unreachable");
		await assert.rejects(
			fileSearch(away.files, MACHINE, WORK, HOME, "Mention this folder")("./x/", context),
			/unreachable/,
			"an unreachable machine fails the search",
		);
	});
});

describe("another place's items", () => {
	/** A stand-in finding `src/app.ts` and the folder `notes` below the place's folder; home `/Users/anna`. */
	const found = () =>
		files({
			search: async () => ({
				files: [
					{ path: "src/app.ts", kind: "file", score: 80 },
					{ path: "notes", kind: "directory", score: 60 },
				],
				partial: false,
			}),
		});

	it("are said from home or in full, never relative, beside the place's name; a folder is mentioned", async () => {
		const stand = found();
		const inHome: FileScope = { kind: "other", folder: "/Users/anna/shop", hint: "webshop" };
		const items = await fileSearch(stand.files, MACHINE, inHome, HOME, "Mention this folder")("app", context);
		assert.deepEqual(
			items.map(({ label, hint, continueWith, subject }) => ({ label, hint, continueWith, path: subject.path })),
			[
				{
					label: "~/shop/src/app.ts",
					hint: "webshop",
					continueWith: undefined,
					path: "/Users/anna/shop/src/app.ts",
				},
				{ label: "~/shop/notes/", hint: "webshop", continueWith: undefined, path: "/Users/anna/shop/notes" },
			],
			"said from home, never relative",
		);
		const outside: FileScope = { kind: "other", folder: "/srv/data", hint: undefined };
		const full = await fileSearch(stand.files, MACHINE, outside, HOME, "Mention this folder")("app", context);
		assert.deepEqual(
			full.map(({ label, hint }) => ({ label, hint })),
			[
				{ label: "/srv/data/src/app.ts", hint: undefined },
				{ label: "/srv/data/notes/", hint: undefined },
			],
			"outside home: in full, no hint in the composer's own workspace",
		);
	});

	it("are none for a path-shaped query, the machine not asked", async () => {
		const stand = found();
		const elsewhere: FileScope = { kind: "other", folder: "/srv/data", hint: undefined };
		const search = fileSearch(stand.files, MACHINE, elsewhere, HOME, "Mention this folder");
		for (const query of ["../", "~/", "/", "src/a"])
			assert.deepEqual(await search(query, context), [], `${query}: nothing found elsewhere`);
		assert.deepEqual(stand.asked, [], "the machine not asked");
	});
});
