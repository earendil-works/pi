// The `file` mention type's search on the page (`file-source.ts`, ERNDL-710 path completion review), over a stand-in
// `Files`: a plain query in a known working folder never asks for the home folder; a failed home lookup isn't kept,
// the next search asks again; a folder whose name holds what ends the `@` match (a space) is mentioned, not gone into;
// a refusal meaning "nothing there" (not found, not a folder, hidden) is nothing found, any other refusal (the machine
// unreachable) fails the search, so the list says why.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type FolderPath, invalid, type MachineId } from "@earendil-works/p4/v1";
import { byRank } from "@earendil-works/p4/v1/web";
import type { FilesCompleted, FilesFound } from "../contract.ts";
import { fileSearch, homeLookup } from "../file-source.ts";
import { messages } from "../messages.ts";

const MACHINE = "machine-1" as MachineId;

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
		const search = fileSearch(stand.files, MACHINE, "/work", home, "Mention this folder");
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
			"/work",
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
		const search = fileSearch(stand.files, MACHINE, "/work", homeLookup(stand.files), "Mention this folder");
		const items = await search("./", context);
		assert.equal(items.find(({ key }) => key === "My Notes")?.continueWith, undefined, "a spaced folder mentioned");
		assert.equal(items.find(({ key }) => key === "src")?.continueWith, "./src/");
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
			await fileSearch(gone.files, MACHINE, "/work", homeLookup(gone.files), "Mention this folder")("./x/", context),
			[],
			"no such folder: nothing found",
		);
		const away = refusing("unreachable");
		await assert.rejects(
			fileSearch(away.files, MACHINE, "/work", homeLookup(away.files), "Mention this folder")("./x/", context),
			/unreachable/,
			"an unreachable machine fails the search",
		);
	});
});
