// The `file` mention type's search on the page (`file-source.ts`, ERNDL-710 path completion review), over a stand-in
// `Files`: a plain query in a known working folder never asks for the home folder; a failed home lookup isn't kept,
// the next search asks again; a folder whose name holds what ends the `@` match (a space) is mentioned, not gone into;
// a refusal meaning "nothing there" (not found, not a folder, hidden) is nothing found, any other refusal (the machine
// unreachable) fails the search, so the list says why. In another place than the composer's (a scope a chip adds) a
// search's items are said `~/…` or full, never relative, beside the place's name, a folder mentioned, not gone into;
// a path-shaped query finds nothing there and asks the machine nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type FolderPath, invalid } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { byRank } from "@earendil-works/p4/v1/web/mentions";
import type { FilesCompleted, FilesFound } from "../contract.ts";
import { type FileScope, fileSearch, homeLookup } from "../file-source.ts";
import { messages } from "../messages.ts";

const MACHINE = "machine-1" as MachineId;

/** The composer's own place, working in `/work`. */
const WORK: FileScope = { kind: "base", working: "/work" };

/**
 * A stand-in `Files`: home answered by `home`, a search answered by `search` (none: finding `src/app.ts`), a step
 * answered by `complete`.
 */
function files(options: {
	readonly home: () => Promise<string>;
	readonly search?: () => Promise<FilesFound>;
	readonly complete?: () => Promise<FilesCompleted>;
}) {
	const asked: string[] = [];
	return {
		asked,
		files: {
			home: async () => {
				asked.push("home");
				return (await options.home()) as FolderPath;
			},
			search: async (): Promise<FilesFound> => {
				asked.push("search");
				return (
					(await options.search?.()) ?? {
						files: [{ path: "src/app.ts", kind: "file", score: 80 }],
						partial: false,
					}
				);
			},
			complete: async (): Promise<FilesCompleted> => {
				asked.push("complete");
				return (await options.complete?.()) ?? { entries: [], partial: false };
			},
		} as never,
	};
}

describe("the home folder", () => {
	// Opus and Astra: a failed home lookup stuck, and a plain search waited on it.
	it("is not asked for by a plain search in a known working folder, and a failed lookup is asked again", async () => {
		let fails = true;
		const stand = files({
			home: async () => {
				if (fails) throw new Error("the machine is away");
				return "/Users/anna";
			},
		});
		const home = homeLookup(stand.files);
		const search = fileSearch(stand.files, MACHINE, WORK, home, "Mention this folder");
		assert.deepEqual(
			(await search("app", context)).map(({ label }) => label),
			["src/app.ts"],
		);
		assert.deepEqual(stand.asked, ["search"], "no home asked for a plain search");
		await assert.rejects(search("~/", context), /the machine is away/);
		fails = false;
		assert.equal((await search("~/", context)).at(-1)?.label, "~/", "asked again, found");
		assert.deepEqual(
			stand.asked.filter((each) => each === "home"),
			["home", "home"],
		);
	});
});

describe("a search's items", () => {
	it("keep the server's order, a dotted path after a better ranked one too", async () => {
		const stand = files({
			home: async () => "/Users/anna",
			search: async () => ({
				files: [
					{ path: "src/environment.ts", kind: "file", score: 50 },
					{ path: ".env", kind: "file", score: 100 },
				],
				partial: false,
			}),
		});
		const items = await fileSearch(
			stand.files,
			MACHINE,
			WORK,
			homeLookup(stand.files),
			"Mention this folder",
		)("env", context);
		assert.deepEqual(
			[...items].sort(byRank).map(({ label }) => label),
			["src/environment.ts", ".env"],
			"a group's order by score is the server's",
		);
	});
});

describe("a folder named with a space", () => {
	// Opus and Astra: going into `My Notes` wrote `@./My Notes/`, which the `@` match ends at, so the list closed.
	it("is mentioned, not gone into; a plain folder is gone into", async () => {
		const stand = files({
			home: async () => "/Users/anna",
			complete: async () => ({
				entries: [
					{ name: "My Notes", kind: "directory" },
					{ name: "src", kind: "directory" },
				],
				partial: false,
			}),
		});
		const search = fileSearch(stand.files, MACHINE, WORK, homeLookup(stand.files), "Mention this folder");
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
				home: async () => "/Users/anna",
				complete: async () => {
					throw invalid("args", `files: ${key}`, { message: messages.message(key) });
				},
			});
		const gone = refusing("notFound");
		assert.deepEqual(
			await fileSearch(gone.files, MACHINE, WORK, homeLookup(gone.files), "Mention this folder")("./x/", context),
			[],
			"no such folder: nothing found",
		);
		const away = refusing("unreachable");
		await assert.rejects(
			fileSearch(away.files, MACHINE, WORK, homeLookup(away.files), "Mention this folder")("./x/", context),
			/unreachable/,
			"an unreachable machine fails the search",
		);
	});
});

describe("another place's items", () => {
	/** A stand-in finding `src/app.ts` and the folder `notes` below the place's folder; home `/Users/anna`. */
	const found = () =>
		files({
			home: async () => "/Users/anna",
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
		const items = await fileSearch(
			stand.files,
			MACHINE,
			inHome,
			homeLookup(stand.files),
			"Mention this folder",
		)("app", context);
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
		const full = await fileSearch(
			stand.files,
			MACHINE,
			outside,
			homeLookup(stand.files),
			"Mention this folder",
		)("app", context);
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
		const search = fileSearch(stand.files, MACHINE, elsewhere, homeLookup(stand.files), "Mention this folder");
		for (const query of ["../", "~/", "/", "src/a"])
			assert.deepEqual(await search(query, context), [], `${query}: nothing found elsewhere`);
		assert.deepEqual(stand.asked, [], "the machine not asked");
	});
});
