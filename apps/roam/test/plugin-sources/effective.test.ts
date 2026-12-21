// The effective list of plugin sources (`src/plugin-sources/effective.ts`) and the start's plan over it
// (`src/plugin-sources/start.ts`): admin over file over app, a file's bad and doubled entries left out by label, each
// source's case (current, exact recovery, changed request, unshadowed, dropped; an owner's copy never promoted to the
// admin's; a committed target fetched exactly; another layer's record never current; an unshadowed file copy stopped;
// a file never read keeping its recorded sources), and the pending intents judged before the links are made, a copy
// counted only when it holds exactly the record's artifact.

// `/v1` first: the base's modules import it, and it re-exports the things layer's (import order).
import "@earendil-works/pi-roam/v1";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import type { Artifact, PluginSourceKey } from "@earendil-works/pi-roam/v1";
import { NO_PLUGIN_POLICY, type PluginPolicy } from "../../src/plugin-policy.ts";
import { COPY_MARK, copyPackage, writeCopyRecord } from "../../src/plugin-sources/disk.ts";
import {
	effectiveSources,
	type FileSources,
	type SourceDisk,
	sourcesInput,
} from "../../src/plugin-sources/effective.ts";
import { runningColumns, targetColumns } from "../../src/plugin-sources/records.ts";
import { parseSource, requestOf, type SourceSpec, symlinkName } from "../../src/plugin-sources/source.ts";
import { planStart } from "../../src/plugin-sources/start.ts";
import type { AppSourceBootstrap, SourceRecordBootstrap } from "../../src/selection-store.ts";

const HOME = "/home/ana";
const NOT_A_SOURCE = "no plugin source: write npm:<package>, git:<host>/<path>, a git URL or a folder";
const ROOT = "/data/plugin-sources";
const POLLS = "npm:@acme/polls" as PluginSourceKey;
const V1 = { kind: "npm", name: "@acme/polls", version: "1.0.0" } as const;
const V2 = { kind: "npm", name: "@acme/polls", version: "2.0.0" } as const;

/** The spec of `text`. */
function spec(text: string): SourceSpec {
	const parsed = parseSource(text, "/");
	if (parsed.kind === "refused") throw new Error(parsed.why);
	return parsed;
}

/** A record of `@acme/polls` in `layer` tracking `request`, running `running` from copy `copy`. */
function record(
	layer: "admin" | "file" | "app",
	request: string,
	overrides: Partial<SourceRecordBootstrap> = {},
): SourceRecordBootstrap {
	return {
		source: POLLS,
		layer,
		request,
		revision: 1,
		...runningColumns(V1),
		runningRequest: request,
		copy: "c1",
		...targetColumns(undefined),
		pending: "none",
		...overrides,
	};
}

/** The app's row of `@acme/polls`, approved at `version`. */
function appRow(request: string, version = "1.0.0"): AppSourceBootstrap {
	return { source: POLLS, request, artifactKind: "npm", npmName: "@acme/polls", version };
}

/** The Pi file listing `entries`. */
function file(...entries: unknown[]): FileSources {
	return {
		kind: "read",
		generation: 7,
		file: "/home/ana/.config/pi/server/default/pi.json",
		entries,
		places: new Map(),
	};
}

const NO_FILE: FileSources = { kind: "absent", generation: 7 };
const ALL_COMPLETE: SourceDisk = { complete: () => true };
const NONE_COMPLETE: SourceDisk = { complete: () => false };
const OPEN = { admin: [] as SourceSpec[], admits: () => true };

describe("effectiveSources: the layers", () => {
	it("merges by key, admin over file over app, the weaker ones shadowed", () => {
		const list = effectiveSources(
			{ admin: [spec("npm:@acme/polls@2.0.0")], admits: () => true },
			file("npm:@acme/polls@^1", "git:github.com/acme/suite@v3"),
			[appRow("npm:@acme/polls")],
			[],
			ALL_COMPLETE,
			ROOT,
			HOME,
		);
		const polls = list.byLink(symlinkName(POLLS));
		assert.equal(polls?.layer, "admin");
		assert.deepEqual(polls?.shadows, ["file", "app"]);
		assert.equal(polls?.pinned, true);
		const suite = list.byLink(symlinkName("git:github.com/acme/suite" as PluginSourceKey));
		assert.equal(suite?.layer, "file");
		assert.equal(suite?.generation, 7);
		assert.equal(suite?.label, "git:github.com/acme/suite@v3");
	});

	it("leaves out a bad entry as 'invalid source' and a second one of a key; a relative folder from the file's folder", () => {
		const list = effectiveSources(
			OPEN,
			file("https://ana:tok@github.com/x/y", "npm:polls", "npm:polls@1.0.0", 3, "./mine"),
			[],
			[],
			ALL_COMPLETE,
			ROOT,
			HOME,
		);
		assert.deepEqual(list.fileProblems, [
			{ index: 0, label: "invalid source", why: NOT_A_SOURCE },
			{ index: 2, label: "npm:polls@1.0.0", why: "listed twice" },
			{ index: 3, label: "invalid source", why: NOT_A_SOURCE },
		]);
		assert.ok(list.sources.some((source) => source.request === "dir:/home/ana/.config/pi/server/default/mine"));
	});

	it("an unreadable file keeps its last good entries; with none, nothing about the file's sources changes", () => {
		const held = {
			kind: "unreadable",
			generation: 8,
			held: { file: "/p/pi.json", entries: ["npm:polls"], places: new Map() },
		} as const;
		assert.equal(effectiveSources(OPEN, held, [], [], ALL_COMPLETE, ROOT, HOME).sources.length, 1);
		const none = { kind: "unreadable", generation: 8, held: undefined } as const;
		assert.equal(effectiveSources(OPEN, none, [], [], ALL_COMPLETE, ROOT, HOME).sources.length, 0);
	});

	it("a file never read whole keeps its sources as recorded: none dropped, the recorded one current", () => {
		const none = { kind: "unreadable", generation: 8, held: undefined } as const;
		const list = effectiveSources(OPEN, none, [], [record("file", "npm:@acme/polls@^1")], ALL_COMPLETE, ROOT, HOME);
		assert.deepEqual(list.dropped, []);
		assert.deepEqual(
			list.sources.map((source) => [source.layer, source.case, source.mayRun]),
			[["file", "current", V1]],
		);
	});

	it("tells origin and admission: an owner's folder is theirs; a refused owner source stays listed, not admitted", () => {
		const list = effectiveSources(
			{ admin: [spec("/opt/acme/tools")], admits: (key) => key !== POLLS },
			file("npm:@acme/polls", "/home/ana/code/mine"),
			[],
			[],
			ALL_COMPLETE,
			ROOT,
			HOME,
		);
		const by = (request: string) => list.sources.find((source) => source.request === request);
		assert.deepEqual(
			[by("dir:/opt/acme/tools")?.origin, by("dir:/home/ana/code/mine")?.origin, by("npm:@acme/polls")?.origin],
			["installed", "yours", "installed"],
		);
		assert.equal(by("npm:@acme/polls")?.admitted, false);
		assert.equal(by("dir:/opt/acme/tools")?.admitted, true);
	});
});

describe("sourcesInput", () => {
	it("leaves the admin's folders of repositories out: each is a root of its own, never also linked", () => {
		const admin = (text: string, folder?: "repository" | "repositories") => {
			const parsed = spec(text);
			return { spec: parsed, request: requestOf(parsed), label: text, ...(folder === undefined ? {} : { folder }) };
		};
		const policy: PluginPolicy = {
			...NO_PLUGIN_POLICY,
			sources: {
				specs: [
					admin("/opt/acme/suite", "repositories"),
					admin("/opt/acme/tools", "repository"),
					admin("npm:@acme/polls"),
				],
				origin: undefined,
			},
		};
		assert.deepEqual(
			sourcesInput(policy).admin.map((each) => requestOf(each)),
			["dir:/opt/acme/tools", "npm:@acme/polls"],
		);
	});
});

describe("effectiveSources: the cases", () => {
	/** `@acme/polls`'s case and wanted artifact for the given lists. */
	const caseOf = (
		input: typeof OPEN,
		layer: FileSources,
		app: readonly AppSourceBootstrap[],
		records: readonly SourceRecordBootstrap[],
		disk: SourceDisk = ALL_COMPLETE,
	) => {
		const source = effectiveSources(input, layer, app, records, disk, ROOT, HOME).byLink(symlinkName(POLLS));
		return { case: source?.case, wanted: source?.wanted, mayRun: source?.mayRun };
	};

	it("current: the record runs the effective request in its layer, its copy whole", () => {
		assert.deepEqual(caseOf(OPEN, file("npm:@acme/polls@^1"), [], [record("file", "npm:@acme/polls@^1")]), {
			case: "current",
			wanted: undefined,
			mayRun: V1,
		});
	});

	it("exact recovery: the copy is gone (a restore): the running artifact exactly, nothing running meanwhile", () => {
		assert.deepEqual(
			caseOf(OPEN, file("npm:@acme/polls@^1"), [], [record("file", "npm:@acme/polls@^1")], NONE_COMPLETE),
			{ case: "exact_recovery", wanted: V1, mayRun: undefined },
			"a gone copy is fetched again exactly",
		);
	});

	it("changed request: a new pin resolves; the old copy keeps serving meanwhile; a committed target is fetched", () => {
		assert.deepEqual(caseOf(OPEN, file("npm:@acme/polls@^2"), [], [record("file", "npm:@acme/polls@^1")]), {
			case: "changed",
			wanted: undefined,
			mayRun: V1,
		});
		const resolved = record("file", "npm:@acme/polls@^2", {
			runningRequest: "npm:@acme/polls@^1",
			...targetColumns(V2),
		});
		assert.deepEqual(caseOf(OPEN, file("npm:@acme/polls@^2"), [], [resolved]).wanted, V2);
	});

	it("unshadowed: the file dropped the key the app lists: the app's approved artifact exactly, no new resolution", () => {
		const running = record("file", "npm:@acme/polls@2.0.0", { ...runningColumns(V2) });
		assert.deepEqual(caseOf(OPEN, NO_FILE, [appRow("npm:@acme/polls")], [running]).case, "unshadowed");
		assert.deepEqual(caseOf(OPEN, NO_FILE, [appRow("npm:@acme/polls")], [running]).wanted, V1);
	});

	it("unshadowed: the file's copy stops; only the app's approved artifact may run for the app", () => {
		const running = record("file", "npm:@acme/polls@2.0.0", { ...runningColumns(V2) });
		assert.equal(caseOf(OPEN, NO_FILE, [appRow("npm:@acme/polls")], [running]).mayRun, undefined);
	});

	it("a committed target under the same request is fetched exactly, not current at the fallback", () => {
		// The startup commit's recovery of an owner's pending update to 2 whose copy a restore lost: the request (latest)
		// unchanged, the target kept, 1 serving meanwhile.
		const recovered = record("app", "npm:@acme/polls", { ...targetColumns(V2) });
		assert.deepEqual(
			caseOf(OPEN, NO_FILE, [appRow("npm:@acme/polls", "2.0.0")], [recovered]),
			{ case: "exact_recovery", wanted: V2, mayRun: V1 },
			"the committed target is wanted, not the fallback",
		);
	});

	it("another layer's record under the same request is a changed request of this layer, never current", () => {
		const apps = record("app", "npm:@acme/polls@^1");
		assert.deepEqual(caseOf(OPEN, file("npm:@acme/polls@^1"), [appRow("npm:@acme/polls@^1")], [apps]), {
			case: "changed",
			wanted: undefined,
			mayRun: V1,
		});
	});

	it("an owner's copy never serves as the admin's: promoted, it must be fetched for the admin", () => {
		const admin = { admin: [spec("npm:@acme/polls@1.0.0")], admits: () => true };
		assert.deepEqual(
			caseOf(admin, NO_FILE, [], [record("file", "npm:@acme/polls@1.0.0")]),
			{ case: "changed", wanted: undefined, mayRun: undefined },
			"an owner's copy is no admin's",
		);
	});

	it("dropped: no layer lists a record's key", () => {
		const list = effectiveSources(OPEN, NO_FILE, [], [record("file", "npm:@acme/polls")], ALL_COMPLETE, ROOT, HOME);
		assert.deepEqual(
			list.dropped.map((each) => each.source),
			[POLLS],
		);
	});
});

describe("planStart: pending intents before the links", () => {
	const made: string[] = [];
	after(async () => {
		for (const dir of made) await rm(dir, { recursive: true, force: true });
	});

	/** A copies folder holding a complete copy of each artifact by id. */
	async function copies(held: Readonly<Record<string, Artifact>> = {}): Promise<string> {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-plan-")));
		made.push(dir);
		for (const [id, artifact] of Object.entries(held)) {
			await mkdir(copyPackage(dir, id), { recursive: true });
			await writeFile(join(dir, id, COPY_MARK), "{}");
			const record = {
				source: POLLS,
				request: "npm:@acme/polls",
				artifact,
				deps: "installed",
				provisional: false,
				loadFailed: false,
			} as const;
			await writeCopyRecord(dir, id, record);
		}
		return dir;
	}

	const link = symlinkName(POLLS);

	it("links what may run and deletes the records no layer lists", async () => {
		const dir = await copies({ c1: V1 });
		const list = effectiveSources(
			OPEN,
			file("npm:@acme/polls"),
			[],
			[record("file", "npm:@acme/polls")],
			ALL_COMPLETE,
			ROOT,
			HOME,
		);
		assert.deepEqual(await planStart(list, dir), {
			links: new Map([[link, copyPackage(dir, "c1")]]),
			missing: [],
			changes: [],
		});
		const gone = effectiveSources(OPEN, NO_FILE, [], [record("file", "npm:@acme/polls")], ALL_COMPLETE, ROOT, HOME);
		assert.deepEqual(await planStart(gone, dir), {
			links: new Map(),
			missing: [],
			changes: [{ kind: "delete", source: POLLS }],
		});
	});

	it("a standing pending install with its copy whole is linked and becomes the running artifact", async () => {
		const dir = await copies({ c1: V1, c2: V2 });
		const pending = record("app", "npm:@acme/polls", {
			...targetColumns(V2),
			targetCopy: "c2",
			pending: "install",
			pendingWhy: "restart",
		});
		const list = effectiveSources(
			OPEN,
			NO_FILE,
			[appRow("npm:@acme/polls", "2.0.0")],
			[pending],
			ALL_COMPLETE,
			ROOT,
			HOME,
		);
		assert.deepEqual(await planStart(list, dir), {
			links: new Map([[link, copyPackage(dir, "c2")]]),
			missing: [],
			changes: [{ kind: "promote", source: POLLS, running: V2, copy: "c2" }],
		});
	});

	it("a pending install whose target copy holds another artifact is no copy of it: exact recovery of the target", async () => {
		const dir = await copies({ c1: V1, c2: V1 });
		const pending = record("app", "npm:@acme/polls", {
			...targetColumns(V2),
			targetCopy: "c2",
			pending: "install",
			pendingWhy: "restart",
		});
		const list = effectiveSources(
			OPEN,
			NO_FILE,
			[appRow("npm:@acme/polls", "2.0.0")],
			[pending],
			ALL_COMPLETE,
			ROOT,
			HOME,
		);
		assert.deepEqual((await planStart(list, dir)).changes, [{ kind: "recover", source: POLLS }]);
	});

	it("a standing pending install whose copy is gone becomes exact recovery of its target; the old one serves meanwhile", async () => {
		const dir = await copies({ c1: V1 });
		const pending = record("app", "npm:@acme/polls", {
			...targetColumns(V2),
			targetCopy: "c2",
			pending: "install",
			pendingWhy: "restart",
		});
		const list = effectiveSources(
			OPEN,
			NO_FILE,
			[appRow("npm:@acme/polls", "2.0.0")],
			[pending],
			ALL_COMPLETE,
			ROOT,
			HOME,
		);
		assert.deepEqual(await planStart(list, dir), {
			links: new Map([[link, copyPackage(dir, "c1")]]),
			missing: [],
			changes: [{ kind: "recover", source: POLLS }],
		});
	});

	it("a pending install whose request changed is superseded; the admin's pin never links an owner's target", async () => {
		const dir = await copies({ c1: V1, c2: V2 });
		const pending = record("file", "npm:@acme/polls@2.0.0", {
			...targetColumns(V2),
			targetCopy: "c2",
			pending: "install",
			pendingWhy: "restart",
		});
		const admin = { admin: [spec("npm:@acme/polls@3.0.0")], admits: () => true };
		const list = effectiveSources(admin, NO_FILE, [], [pending], ALL_COMPLETE, ROOT, HOME);
		assert.deepEqual(await planStart(list, dir), {
			links: new Map(),
			missing: [],
			changes: [{ kind: "supersede", source: POLLS }],
		});
	});

	it("a folder source whose folder is gone is missing, with no link", async () => {
		const dir = await copies();
		const mine = "dir:/home/ana/code/mine" as PluginSourceKey;
		const folder = {
			...record("file", "dir:/home/ana/code/mine"),
			source: mine,
			...runningColumns({ kind: "dir", path: "/home/ana/code/mine" }),
			copy: undefined,
		};
		const list = effectiveSources(OPEN, file("/home/ana/code/mine"), [], [folder], NONE_COMPLETE, ROOT, HOME);
		assert.deepEqual(await planStart(list, dir), { links: new Map(), missing: [mine], changes: [] });
	});
});
