// The prompt plugin's sections in the real harness (`harnessWorld`: a worker's host with the things and harness
// plugins' worker facets, a fixture holding, a faux model). Instructions: Coding's and a project's reach the model's
// request in one section of the system prompt, after the harness's senders section, Coding's before the project's; a
// text changed between two requests sends that section again at the second; a thing the holding no longer lists is gone
// from the next request. AGENTS.md files, on This device in a temporary folder with a home of its own there (the
// environments plugin's worker facet gives the environment; the worker's machine, the server's, is the same one): the
// global file first and once, the working folder's last (folders above the test's folder may add theirs between),
// reach the request after a heading section (`project_context`), one section per file keyed by its path, before the
// instructions' (registration order until ERNDL-1532 decides it); a request with nothing changed sends no system
// message; a file edited sends only that file's section again, at the first request after the load's watcher reported
// it (`loads.ts`); a file created in a middle folder between two requests reaches the second (the load reads again on
// its watcher's report, before the request); the thing no longer held, the next request removes the heading and the
// files' sections; a move to a folder without AGENTS.md and back sends patches only, the working folder's section
// removed and back. The held things are the
// fixture's, their references stand-ins with a live state, Read, a name and (instructions) a text the test sets; their
// depths count from the session, as the holding's do (Coding 2, the project 1). Through a real session (`testHarness`,
// the sessions plugin's holding): Pi's AGENTS.md files hidden in the session, no AGENTS.md section is sent
// (none from above applies there, things-decisions 235); shown again, the global file is back. Through two real sibling
// sessions on one server: several instructions at Pi and one in session A reach A's request, Pi's by name then A's own;
// one of Pi's hidden in A leaves A's next request and still reaches B's; shown again, it is back in A's.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	collectedByKey,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type ThingId,
	ThingsList,
} from "@earendil-works/pi-roam/v1";
import { MachineV1, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	builtInPlugin,
	ids,
	pluginFacet,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { type HeldThing, interfaceSlot } from "@earendil-works/pi-roam/v1/worker/harness";
import { type MentionExpanderEntry, MentionExpanders, SlashRewrites } from "@earendil-works/pi-roam/v1/worker/mentions";
import {
	FAUX,
	type HarnessWorld,
	harnessWorld,
	holdingOf,
	ModelProviderKind,
	PROVIDER,
	SENDER,
	SETTINGS,
} from "../../../test/harness-world.ts";
import { eventually } from "../../../test/until.ts";
import { AgentsFilesKind, InstructionsKind } from "../contract.ts";
import promptWorker from "../worker.ts";

/** The prompt plugin's worker facet. */
const PROMPT_WORKER = { name: "pi.prompt", facet: promptWorker };

/**
 * A stand-in for the mentions plugin's worker facet: the registries the prompt plugin's worker joins (the skill
 * mention's expander, the templates' slash rewrite), served.
 */
const MENTIONS_WORKER = {
	name: "pi.mentions",
	facet: defineFacet((host) => {
		host.serve(MentionExpanders, {
			compose: (table, { report }) =>
				collectedByKey<MentionExpanderEntry>(table, (entry) => entry.type.name, report),
		});
		host.serve(SlashRewrites, { compose: (table) => table[0]?.value ?? null });
	}),
};

/** A stand-in reference's text, which the test changes between requests. */
type Value = { text: { value: string } };

/** Instructions thing `thing` as the holding gives it, held with Read; its stand-in reference reads `value`. */
const held = (thing: string, depth: number, value: Value) =>
	({
		thing,
		workspace: "w1",
		depth,
		kind: InstructionsKind.name,
		implements: "",
		ref: { ...value, name: { value: thing }, state: { value: { kind: "live" } }, granted: new Set(["read"]) },
		granted: new Set(["read"]),
	}) as unknown as HeldThing;

/** Pi's AGENTS.md files as the holding gives it, held with Read, every switch on. */
const AGENTS_FILES = {
	thing: "agents-files",
	workspace: "w1",
	depth: 3,
	kind: AgentsFilesKind.name,
	implements: "",
	ref: {
		name: { value: "AGENTS.md files" },
		state: { value: { kind: "live" } },
		granted: new Set(["read"]),
		serverGlobal: { value: true },
		machineGlobal: { value: true },
		workingFolder: { value: true },
	},
	granted: new Set(["read"]),
} as unknown as HeldThing;

/** This device's thing in the fixture. */
const DEVICE = ids.thing("this-device-1", ThisDevice);

/** This device as the holding gives it, held with Work. */
const DEVICE_HELD = {
	thing: DEVICE,
	workspace: ids.workspace("w1"),
	depth: 3,
	kind: ThisDevice.name,
	implements: MachineV1.name,
	ref: { name: { value: "This device" }, state: { value: { kind: "live" } }, granted: new Set(["work"]) },
	granted: new Set(["work"]),
} as unknown as HeldThing;

/** The machine part's slot: the holding's machines for the environments plugin's part, named as a Pi names it. */
const MACHINES_SLOT = interfaceSlot(MachineV1.name, "environments");

let world: HarnessWorld | undefined;
/** The AGENTS.md files case's folder: the machine's home and the working folder are in it. */
let folder: string | undefined;
/** `HOME` before the AGENTS.md files case, put back after it. */
let home: string | undefined;

afterEach(async () => {
	await world?.close(context);
	world = undefined;
	if (folder === undefined) return;
	if (home === undefined) delete process.env.HOME;
	else process.env.HOME = home;
	await rm(folder, { recursive: true, force: true });
	folder = undefined;
});

/** Submits `text` and waits for the faux model's answer. */
async function ask(harness: OpenHarness, text: string): Promise<void> {
	FAUX.setResponses([fauxAssistantMessage("ok")]);
	const id = await harness.submit(undefined, { text, requestId: `r-${text}`, author: SENDER }, context);
	assert.equal((await (await harness.durable.submission(id, context))!.wait(context)).status, "done");
}

/** The sections of each system message of the main conversation, in order: the model's prompt, request by request. */
async function systemSections(harness: OpenHarness): Promise<Record<string, string | null>[]> {
	const { messages } = await (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!.context(context);
	return messages.flatMap((message) => (message.role === "system" ? [message.sections ?? {}] : []));
}

describe("instructions in the harness", () => {
	it("reach the request after the senders section, Coding's before the project's", async () => {
		const coding: Value = { text: { value: "Run the tests first." } };
		const project: Value = { text: { value: "Use pnpm." } };
		world = await harnessWorld(context, {
			settings: SETTINGS,
			facets: [PROMPT_WORKER, MENTIONS_WORKER],
		});
		world.hold(
			holdingOf({
				[ModelProviderKind.name]: [PROVIDER],
				[InstructionsKind.name]: [held("coding-rules", 2, coding), held("project-rules", 1, project)],
			}),
		);
		const harness = await world.harness(context);
		await ask(harness, "one");
		const [first] = await systemSections(harness);
		const keys = Object.keys(first ?? {});
		assert.deepEqual(
			keys.filter((key) => key === "senders" || key === "workspace_instructions"),
			["senders", "workspace_instructions"],
		);
		assert.match(
			first!.workspace_instructions ?? "",
			/<instructions id="coding-rules" name="coding-rules">\nRun the tests first\.\n<\/instructions>\n\n<instructions id="project-rules" name="project-rules">\nUse pnpm\./,
		);

		project.text.value = "Use pnpm, never npm.";
		await ask(harness, "two");
		const all = await systemSections(harness);
		assert.equal(all.length, 2, "a second system message for the changed file");
		assert.deepEqual(Object.keys(all[1]!), ["workspace_instructions"]);
		assert.match(all[1]!.workspace_instructions ?? "", /Run the tests first\.[\s\S]*Use pnpm, never npm\./);

		// The project's rules go (deleted, moved out of reach, or the agents taken out): the holding publishes without
		// them, the part is given again, and the next request has Coding's alone.
		world.hold(
			holdingOf({
				[ModelProviderKind.name]: [PROVIDER],
				[InstructionsKind.name]: [held("coding-rules", 2, coding)],
			}),
		);
		await ask(harness, "three");
		const last = (await systemSections(harness)).at(-1)!;
		assert.match(last.workspace_instructions ?? "", /Run the tests first\./);
		assert.doesNotMatch(last.workspace_instructions ?? "", /pnpm/);
		assert.deepEqual(world.errors, []);
	});
});

describe("AGENTS.md files in the harness", () => {
	// Before the instructions' only by registration order in the plugin until ERNDL-1532 decides the sections' order.
	it("reach the request in their own section before the instructions', read again after an edit", async () => {
		folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-prompt-e2e-")));
		home = process.env.HOME;
		// This device's environment resolves `~` with Node's `homedir()`, which reads `HOME`.
		process.env.HOME = join(folder, "home");
		const work = join(folder, "work");
		await mkdir(join(folder, "home/.config/pi"), { recursive: true });
		await mkdir(work);
		await writeFile(join(folder, "home/.config/pi/AGENTS.md"), "Answer briefly.");
		await writeFile(join(work, "AGENTS.md"), "Use npm.");
		world = await harnessWorld(context, {
			settings: { ...SETTINGS, location: { machine: DEVICE, folder: ids.folder(work) } },
			facets: [await pluginFacet(builtInPlugin("environments"), "worker", context), PROMPT_WORKER, MENTIONS_WORKER],
		});
		const holding = (agentsFiles: readonly HeldThing[]) =>
			holdingOf({
				[ModelProviderKind.name]: [PROVIDER],
				[ThisDevice.name]: [DEVICE_HELD],
				[MACHINES_SLOT]: [DEVICE_HELD],
				[AgentsFilesKind.name]: agentsFiles,
				[InstructionsKind.name]: [held("project-rules", 1, { text: { value: "Write tests." } })],
			});
		world.hold(holding([AGENTS_FILES]));
		const harness = await world.harness(context);
		await ask(harness, "one");
		// Nothing changed: the next request sends no section again.
		await ask(harness, "unchanged");
		const [first, ...more] = await systemSections(harness);
		assert.equal(more.length, 0, "no new system message while the files stay as they are");
		// A file's section is keyed by its full path.
		const files = Object.keys(first ?? {}).filter((key) => key.startsWith("/"));
		const keys = Object.keys(first ?? {}).filter(
			(key) => key === "senders" || key === "project_context" || key === "workspace_instructions",
		);
		assert.deepEqual(keys, ["senders", "project_context", "workspace_instructions"]);
		const globalPath = join(folder, "home/.config/pi/AGENTS.md");
		assert.deepEqual(
			[files[0], files.at(-1)],
			[globalPath, join(work, "AGENTS.md")],
			"one section per file, in order",
		);
		// The walk goes up to `/` on This device: files in the folders above the test's folder may come between.
		const section = ["project_context", ...files].map((key) => first![key]).join("\n\n");
		const globalFile = `<project_instructions path="${globalPath}">\nAnswer briefly.\n</project_instructions>`;
		assert.ok(
			section.startsWith(`Project-specific instructions and guidelines:\n\n${globalFile}\n\n`),
			"the global file first, once",
		);
		const workFile = `<project_instructions path="${join(work, "AGENTS.md")}">\nUse npm.\n</project_instructions>`;
		assert.ok(section.endsWith(workFile), "the working folder's file last");
		assert.equal(section.split(globalFile).length, 2, "the global file once");

		await writeFile(join(work, "AGENTS.md"), "Use pnpm.");
		// The load reads again at the first request after its watcher reported the edit (within about two seconds).
		let tries = 0;
		const all = await eventually(
			async () => {
				// Each try its own request (a request id is sent once).
				await ask(harness, `two-${++tries}`);
				return systemSections(harness);
			},
			(sections) => sections.length > 1,
		);
		assert.equal(all.length, 2, "a second system message for the changed file");
		assert.deepEqual(Object.keys(all[1]!), [files.at(-1)], "one file's section patched, the others not sent again");
		assert.match(all[1]![files.at(-1)!] ?? "", /\nUse pnpm\.\n/);

		// The thing goes (removed, hidden, Read withheld): nothing about AGENTS.md is sent, the heading neither.
		world.hold(holding([]));
		await ask(harness, "three");
		const last = (await systemSections(harness)).at(-1)!;
		assert.equal(last.project_context, null, "the heading removed where no file applies");
		for (const key of files) assert.equal(last[key], null, `${key} removed`);
		assert.deepEqual(world.errors, []);
	});

	it("a file created in a middle folder between two requests reaches the second", async () => {
		folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-prompt-e2e-")));
		home = process.env.HOME;
		process.env.HOME = join(folder, "home");
		const deep = join(folder, "work/app/web");
		await mkdir(join(folder, "home"), { recursive: true });
		await mkdir(deep, { recursive: true });
		await writeFile(join(folder, "work/AGENTS.md"), "Use npm.");
		await writeFile(join(deep, "AGENTS.md"), "Use pnpm.");
		world = await harnessWorld(context, {
			settings: { ...SETTINGS, location: { machine: DEVICE, folder: ids.folder(deep) } },
			facets: [await pluginFacet(builtInPlugin("environments"), "worker", context), PROMPT_WORKER, MENTIONS_WORKER],
		});
		world.hold(
			holdingOf({
				[ModelProviderKind.name]: [PROVIDER],
				[ThisDevice.name]: [DEVICE_HELD],
				[MACHINES_SLOT]: [DEVICE_HELD],
				[AgentsFilesKind.name]: [AGENTS_FILES],
			}),
		);
		const harness = await world.harness(context);
		await ask(harness, "before");
		const middle = join(folder, "work/app/AGENTS.md");
		await writeFile(middle, "Use yarn.");
		// No request in between: the part gets the file's section once the load read again on its watcher's report.
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		await eventually(
			async () => (await root.agent(context)).sections.map(({ key }) => key),
			(keys) => keys.includes(middle),
		);
		await ask(harness, "after");
		const last = (await systemSections(harness)).at(-1)!;
		assert.match(last[middle] ?? "", /\nUse yarn\.\n/, "the new file's section in the next request");
		assert.deepEqual(world.errors, []);
	});

	it("a move to a folder without AGENTS.md and back sends patches, never the whole prompt again", async () => {
		folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-prompt-e2e-")));
		home = process.env.HOME;
		process.env.HOME = join(folder, "home");
		const work = join(folder, "work");
		const bare = join(folder, "bare");
		await mkdir(join(folder, "home"), { recursive: true });
		await mkdir(work);
		await mkdir(bare);
		await writeFile(join(work, "AGENTS.md"), "Use npm.");
		const at = (path: string) => ({ ...SETTINGS, location: { machine: DEVICE, folder: ids.folder(path) } });
		world = await harnessWorld(context, {
			settings: at(work),
			facets: [await pluginFacet(builtInPlugin("environments"), "worker", context), PROMPT_WORKER, MENTIONS_WORKER],
		});
		world.hold(
			holdingOf({
				[ModelProviderKind.name]: [PROVIDER],
				[ThisDevice.name]: [DEVICE_HELD],
				[MACHINES_SLOT]: [DEVICE_HELD],
				[AgentsFilesKind.name]: [AGENTS_FILES],
				[InstructionsKind.name]: [held("project-rules", 1, { text: { value: "Write tests." } })],
			}),
		);
		const harness = await world.harness(context);
		await ask(harness, "in work");
		// Each move applies from the next request: every ask makes one.
		world.settle(at(bare));
		await ask(harness, "in bare");
		world.settle(at(work));
		await ask(harness, "back in work");
		const [first, ...later] = await systemSections(harness);
		assert.ok(first?.senders !== undefined);
		assert.ok(later.length >= 2, "a patch for each move");
		const workFile = join(work, "AGENTS.md");
		for (const patch of later) assert.ok(!("senders" in patch), "a patch, never the whole prompt again");
		assert.ok(
			later.some((patch) => patch[workFile] === null),
			"the working folder's file removed in the folder without one",
		);
		assert.match(String(later.at(-1)![workFile]), /Use npm\./, "back with its file");
		assert.deepEqual(world.errors, []);
	});
});

/** The prompt plugin's folder and the mentions plugin's: their worker facets are the session's. */
const PROMPT = fileURLToPath(new URL("../", import.meta.url));
const MENTIONS = fileURLToPath(new URL("../../mentions/", import.meta.url));

// Mario, 2026-12-08 (things-decisions 235): hiding the AGENTS.md files from above means none are read there.
describe("AGENTS.md files hidden in a session", () => {
	let t: TestServer | undefined;
	let h: TestHarness | undefined;
	let homeFolder: string | undefined;
	let homeBefore: string | undefined;

	before(async () => {
		homeFolder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-prompt-hidden-")));
		homeBefore = process.env.HOME;
		// The server's machine's global file, read with Node's `homedir()`, which reads `HOME`.
		process.env.HOME = homeFolder;
		await mkdir(join(homeFolder, ".config/pi"), { recursive: true });
		await writeFile(join(homeFolder, ".config/pi/AGENTS.md"), "Answer briefly.");
		t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
		h = await testHarness(t, { plugins: [PROMPT, MENTIONS] }, context);
	});

	after(async () => {
		try {
			await h?.close(context);
			await t?.close(context);
		} finally {
			if (homeBefore === undefined) delete process.env.HOME;
			else process.env.HOME = homeBefore;
			if (homeFolder !== undefined) await rm(homeFolder, { recursive: true, force: true });
		}
	});

	/**
	 * The AGENTS.md sections of the next request, the heading's and the files' (keyed by their paths) joined, once `done`
	 * takes them (each try its own request).
	 */
	const firstSection = (done: (text: string) => boolean) => {
		let tries = 0;
		return eventually(async () => {
			h!.respond([fauxAssistantMessage("ok")]);
			assert.equal((await h!.ask(`try ${++tries}`, context)).status, "done");
			return [...h!.sections()]
				.flatMap(([key, text]) => (key === "project_context" || key.startsWith("/") ? [text] : []))
				.join("\n\n");
		}, done);
	};

	it("says no file applies while Pi's are hidden in the session, and reads the global file once shown again", async () => {
		const store = await thingsStore(t!.host, context);
		const pis = await t!.host.root(async (ctx) => {
			const pi = (await store.workspace(h!.workspace, ctx))!.parent;
			const things = await ctx.get(ThingsList, { workspace: pi, kind: AgentsFilesKind.name, from: "here" });
			// The list is sent only while followed: one look, then let go.
			const listed = await things.list.watch(ctx);
			const [row] = listed.value.rows;
			await listed.stop();
			return row!.thing;
		}, context);
		const switched = (shown: boolean) =>
			store.setSwitch({ workspace: h!.workspace, item: { kind: "thing", thing: pis }, shown }, context);
		await firstSection((text) => text.includes("Answer briefly."));
		await switched(false);
		assert.equal(
			await firstSection((text) => !text.includes("Answer briefly.")),
			"",
			"nothing about AGENTS.md sent while hidden",
		);
		await switched(true);
		await firstSection((text) => text.includes("Answer briefly."));
		assert.deepEqual(h!.errors, []);
	});
});

// Mario, 2026-12-14: a set of rules at a place; a session below hides those it doesn't want, its siblings keep them.
describe("instructions many at a place, one hidden in a session", () => {
	let t: TestServer | undefined;
	let a: TestHarness | undefined;
	let b: TestHarness | undefined;

	before(async () => {
		t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
		a = await testHarness(t, { plugins: [PROMPT, MENTIONS] }, context);
		b = await testHarness(t, { plugins: [PROMPT, MENTIONS] }, context);
	});

	after(async () => {
		await a?.close(context);
		await b?.close(context);
		await t?.close(context);
	});

	/** The instructions' ids in `h`'s next request, in order, once `done` takes them (each try its own request). */
	const sent = (h: TestHarness, done: (ids: readonly string[]) => boolean) => {
		let tries = 0;
		return eventually(async () => {
			h.respond([fauxAssistantMessage("ok")]);
			assert.equal((await h.ask(`try ${++tries}`, context)).status, "done");
			const section = h.sections().get("workspace_instructions") ?? "";
			return [...section.matchAll(/<instructions id="([^"]+)"/g)].map(([, id]) => id!);
		}, done);
	};

	it("reaches each session in name order, the session's own last; one hidden in A stays out of A's and in B's", async () => {
		const store = await thingsStore(t!.host, context);
		const pi = (await store.workspace(a!.workspace, context))!.parent;
		const by = { kind: "plugin", plugin: ids.plugin("pi.prompt") } as const;
		const make = (workspace: typeof pi, name: string, text: string) =>
			store.make({ kind: InstructionsKind.name, workspace, name, input: { text }, by }, context);
		const tests = await make(pi, "Tests", "Run the tests first.");
		const commits = await make(pi, "Commits", "Small commits.");
		const style = await make(pi, "Style", "Two spaces.");
		const own = await make(a!.workspace, "A's own", "Only in A.");
		const all = [commits, style, tests, own];
		assert.deepEqual(await sent(a!, (ids) => ids.length === 4), all, "Pi's by name, A's own last");
		assert.deepEqual(await sent(b!, (ids) => ids.length === 3), [commits, style, tests], "B: Pi's alone");

		const shown = (thing: ThingId, on: boolean) =>
			store.setSwitch({ workspace: a!.workspace, item: { kind: "thing", thing }, shown: on }, context);
		await shown(style, false);
		assert.deepEqual(await sent(a!, (ids) => !ids.includes(style)), [commits, tests, own], "hidden in A");
		assert.deepEqual(await sent(b!, (ids) => ids.length === 3), [commits, style, tests], "still in B");
		await shown(style, true);
		assert.deepEqual(await sent(a!, (ids) => ids.includes(style)), all, "shown again in A");
		assert.deepEqual([a!.errors, b!.errors], [[], []]);
	});
});
