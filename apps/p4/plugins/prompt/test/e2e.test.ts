// The prompt plugin's sections in the real harness (`harnessWorld`: a worker's host with the things and harness
// plugins' worker facets, a fixture holding, a faux model). Instructions: Coding's and a project's reach the model's
// request in one section of the system prompt, after the harness's senders section, Coding's before the project's; a
// text changed between two requests sends that section again at the second; a thing the holding no longer lists is gone
// from the next request. AGENTS.md files, on This device in a temporary folder with a home of its own there (the
// environments plugin's worker facet gives the environment; the worker's machine, the server's, is the same one): the
// global file first and once, the working folder's last (folders above the test's folder may add theirs between),
// reach the request in their own sections, one per file, before the instructions' (registration order until ERNDL-1532
// decides it); a request with nothing changed sends no system message; a file edited sends only that file's section
// again, at the first request after the load's watcher reported it (`loads.ts`); the thing no longer held, the next
// request patches the first section to say no file applies (the sections stay, ERNDL-1417). The held things are the
// fixture's, their references stand-ins with a live state, Read, a name and (instructions) a text the test sets; their
// depths count from the session, as the holding's do (Coding 2, the project 1).

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, MachineV1, ThisDevice } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	fauxAssistantMessage,
	type HeldThing,
	interfaceSlot,
	type OpenHarness,
	ROOT_CONVERSATION_ID,
} from "@earendil-works/p4/v1/worker";
import { eventually } from "../../../test/until.ts";
import environmentsWorker from "../../environments/worker.ts";
import {
	FAUX,
	type HarnessWorld,
	harnessWorld,
	holdingOf,
	ModelProviderKind,
	PROVIDER,
	SENDER,
	SETTINGS,
} from "../../harness/test/world.ts";
import { AgentsFilesKind, InstructionsKind } from "../contract.ts";
import promptWorker from "../worker.ts";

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

/** The machine part's slot: where the sessions plugin's holding lists the machines for the environments plugin's part. */
const MACHINES_SLOT = interfaceSlot(MachineV1.name, "p4.environments");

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
			facets: [{ name: "p4.prompt", facet: promptWorker }],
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
		folder = await realpath(await mkdtemp(join(tmpdir(), "p4-prompt-e2e-")));
		home = process.env.HOME;
		// This device's environment resolves `~` with Node's `homedir()`, which reads `HOME`.
		process.env.HOME = join(folder, "home");
		const work = join(folder, "work");
		await mkdir(join(folder, "home/.pi/p4"), { recursive: true });
		await mkdir(work);
		await writeFile(join(folder, "home/.pi/p4/AGENTS.md"), "Answer briefly.");
		await writeFile(join(work, "AGENTS.md"), "Use npm.");
		world = await harnessWorld(context, {
			settings: { ...SETTINGS, location: { machine: DEVICE, folder: ids.folder(work) } },
			facets: [
				{ name: "p4.environments", facet: environmentsWorker },
				{ name: "p4.prompt", facet: promptWorker },
			],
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
		const keys = Object.keys(first ?? {}).filter(
			(key) => key === "senders" || key.startsWith("project_context_") || key === "workspace_instructions",
		);
		// One section per file, in file order (ERNDL-1417).
		const files = keys.filter((key) => key.startsWith("project_context_"));
		assert.deepEqual(keys, [
			"senders",
			...files.map((_, index) => `project_context_${index}`),
			"workspace_instructions",
		]);
		// The walk goes up to `/` on This device: files in the folders above the test's folder may come between.
		const section = files.map((key) => first![key]).join("\n\n");
		const globalFile = `<project_instructions path="${join(folder, "home/.pi/p4/AGENTS.md")}">\nAnswer briefly.\n</project_instructions>`;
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

		// The thing goes (removed, hidden, Read withheld): the sections stay, the first saying no file applies.
		world.hold(holding([]));
		await ask(harness, "three");
		const last = (await systemSections(harness)).at(-1)!;
		assert.equal(last.project_context_0, "No AGENTS.md files apply here.");
		assert.ok(
			Object.values(last).every((text) => text !== null),
			"patched, never removed",
		);
		assert.deepEqual(world.errors, []);
	});

	// kv-audit F2: a section that comes back out of order made Durable re-send the whole prompt.
	it("a move to a folder without AGENTS.md and back patches the sections, never removes and re-adds them all", async () => {
		folder = await realpath(await mkdtemp(join(tmpdir(), "p4-prompt-e2e-")));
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
			facets: [
				{ name: "p4.environments", facet: environmentsWorker },
				{ name: "p4.prompt", facet: promptWorker },
			],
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
		// Each move applies from the next run: every ask is one.
		world.settle(at(bare));
		await ask(harness, "in bare");
		world.settle(at(work));
		await ask(harness, "back in work");
		const [first, ...later] = await systemSections(harness);
		assert.ok(first?.senders !== undefined);
		assert.ok(later.length >= 2, "a patch for each move");
		for (const patch of later) {
			assert.ok(!("senders" in patch), "a patch, never the whole prompt again");
			assert.ok(
				Object.values(patch).every((text) => text !== null),
				"no section removed",
			);
		}
		assert.match(String(later.at(-1)!.project_context_0), /Use npm\./, "back with its file");
		assert.deepEqual(world.errors, []);
	});
});
