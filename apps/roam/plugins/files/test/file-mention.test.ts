// The `file` mention type in the real harness (`harnessWorld`: the environments, files and mentions plugins' worker
// facets, a fixture holding, a faux model; ERNDL-710): a session holding This device with Work, its main conversation
// working in a folder there, sends a mention of a file in it and the model reads the file's text with its machine and
// path; Work withheld (the holding drops This device), the conversation's tools have no environment and the next
// mention of it is unavailable: its ids (the machine and the path) reach the model, its text doesn't.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { MachineV1, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { INPUT_ENTRY, inputMentions } from "@earendil-works/pi-roam/v1/harness";
import type { MentionTypeName } from "@earendil-works/pi-roam/v1/mentions";
import { builtInPlugin, ids, pluginFacet, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { type EntryRecord, fauxAssistantMessage } from "@earendil-works/pi-roam/v1/worker";
import { type HeldThing, interfaceSlot } from "@earendil-works/pi-roam/v1/worker/harness";
import { Expansion } from "@earendil-works/pi-roam/v1/worker/mentions";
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
import { FileMention } from "../file-mention.ts";
import filesWorker from "../worker.ts";

/** This device's thing in the fixture. */
const DEVICE = ids.thing("this-device-1", ThisDevice);

/** This device as the holding gives it, held with Work. */
const DEVICE_HELD = {
	thing: DEVICE,
	workspace: ids.workspace("w1"),
	depth: 1,
	kind: ThisDevice.name,
	implements: MachineV1.name,
	// The fixture's reference: live with Work (the machine part checks both at the call), named.
	ref: { name: { value: "This device" }, state: { value: { kind: "live" } }, granted: new Set(["work"]) },
	granted: new Set(["work"]),
} as unknown as HeldThing;

/** The machine part's slot: the holding's machines for the environments plugin's part, named as a Pi names it. */
const MACHINES_SLOT = interfaceSlot(MachineV1.name, "environments");

/** A holding of the fixture's model provider and This device while `held`. */
const holding = (held: boolean) =>
	holdingOf({
		[ModelProviderKind.name]: [PROVIDER],
		[ThisDevice.name]: held ? [DEVICE_HELD] : [],
		[MACHINES_SLOT]: held ? [DEVICE_HELD] : [],
	});

let world: HarnessWorld | undefined;
let folder: string | undefined;

afterEach(async () => {
	await world?.close(context);
	world = undefined;
	if (folder !== undefined) await rm(folder, { recursive: true, force: true });
	folder = undefined;
});

/** Sends "@deploy.md" mentioning file `path` to the main conversation; the input placed. */
async function send(w: HarnessWorld, path: string, requestId: string): Promise<EntryRecord> {
	FAUX.setResponses([fauxAssistantMessage("ok")]);
	const harness = await w.harness(context);
	const mentions = [
		{
			type: FileMention.name as MentionTypeName,
			subject: { machine: DEVICE, path },
			label: "deploy.md",
			at: 0,
			end: 10,
		},
	];
	await w.host.root(async (ctx) => {
		const expansion = await ctx.get(Expansion, {});
		await harness.submit(
			undefined,
			{
				text: "@deploy.md",
				requestId,
				author: SENDER,
				mentions: (deadline, c) =>
					expansion.expand({ conversation: ROOT_CONVERSATION, text: "@deploy.md", mentions, deadline }, c),
			},
			ctx,
		);
	}, context);
	await harness.durable.waitForIdle(context);
	const root = await harness.durable.root(context);
	const entries = (await root.entries({ order: "ascending" }, 100, undefined, context)).items;
	return entries.filter(({ kind }) => kind === INPUT_ENTRY).at(-1)!;
}

it("reads a mentioned file through the conversation's tools; Work withheld, the mention is unavailable: its ids, no text", async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-file-mention-")));
	const path = join(folder, "deploy.md");
	await writeFile(path, "step one\nstep two\n");
	world = await harnessWorld(context, {
		holding: holding(true),
		settings: { ...SETTINGS, location: { machine: DEVICE, folder: ids.folder(folder) } },
		facets: [
			await pluginFacet(builtInPlugin("environments"), "worker", context),
			await pluginFacet(builtInPlugin("mentions"), "worker", context),
			{ name: "pi.files", facet: filesWorker },
		],
	});
	const read = await send(world, path, "r-read");
	assert.equal(inputMentions(read)[0]?.outcome, "expanded", "read through the tools' environment");
	const model = JSON.stringify(read.model);
	assert.ok(model.includes("step one\\nstep two"), "the file's text");
	assert.ok(model.includes(`path=\\"${path}\\"`), "its path, for the tools");
	world.hold(holding(false));
	const withheld = await send(world, path, "r-withheld");
	assert.equal(inputMentions(withheld)[0]?.outcome, "unavailable");
	assert.ok(JSON.stringify(withheld.model).includes(`path=\\"${path}\\"`), "its path, an id, once Work is withheld");
	assert.ok(!JSON.stringify(withheld.model).includes("step one"), "no text once Work is withheld");
	assert.deepEqual(world.errors, []);
});
