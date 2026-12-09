// The instructions kind's harness part, given the instructions things an agent holds (real references, held as the
// session's worker on a server with the things plugin, `kindServer`): one prompt section, the preface and then each
// thing's text tagged with its id and name (escaped), in held order (nearest last); no tools and no namespace; none
// held, or none left with a text, the section says so in one line (it stays: ERNDL-1417); a text set or a
// thing renamed since the part was given changes what the same section renders; the agents taken out of a thing (a
// None row on it), the section given keeps the thing's last text (a reference keeps its last state) and the part given
// again without it leaves it out. Instructions are one per place, so several come from several places on the path.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import type { HarnessPart, HeldThing, PromptSection } from "@earendil-works/p4/v1/worker";
import { within } from "../../../test/until.ts";
import { BY, type KindServer, kindServer, refused } from "../../things/test/kind-server.ts";
import { TestArea } from "../../things/test/kinds.ts";
import { ThingHarnessParts } from "../../things/thing-harness.ts";
import { AgentsFilesKind, type InstructionsId, InstructionsKind } from "../contract.ts";
import promptServer from "../server.ts";

/** The prompt plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The session whose agent holds the instructions. */
const S1 = ids.session("s1");

let n: KindServer<typeof InstructionsKind>;
let s1: WorkspaceId;

beforeEach(async () => {
	n = await kindServer({ name: "pi.prompt", root: ROOT, server: promptServer }, InstructionsKind, context);
	s1 = await n.workspace(S1);
});

afterEach(() => n.close());

/**
 * Runs `fn` with s1's agent holding instructions `things` at `workspace` (s1 by default): the part given for them, and
 * the held things.
 */
const giving = <T>(
	things: readonly InstructionsId[],
	fn: (part: HarnessPart, ctx: Ctx<P4Principal>, held: readonly HeldThing<typeof InstructionsKind>[]) => Promise<T>,
	workspace: WorkspaceId = s1,
) => n.giving({ session: S1, workspace }, things, fn);

/** The part's sections, as a list (`Array.isArray` narrows a readonly array to `any[]`, so the single one is cast). */
const sections = (part: HarnessPart): readonly PromptSection[] =>
	part.prompt === undefined ? [] : Array.isArray(part.prompt) ? part.prompt : [part.prompt as PromptSection];

/** What `section` renders now (it reads no field of Durable's input). */
const render = (section: PromptSection | undefined) => section?.render({} as never, context);

describe("the instructions kind's harness part", () => {
	it("adds no tools, and its section saying so in one line when the session has no instructions", async () => {
		const contributed = (await n.worker(S1)).contributions(ThingHarnessParts);
		assert.deepEqual(
			contributed.flatMap(({ value }) => value.map(({ kind }) => kind)),
			[AgentsFilesKind.name, InstructionsKind.name],
		);
		await giving([], async (part) => {
			assert.deepEqual([part.tools, part.description], [undefined, undefined]);
			// Present all the same: the first instructions thing made patches it (ERNDL-1417).
			assert.equal(await render(sections(part)[0]), "No project specific instructions here.");
		});
	});

	it("puts all instructions in one prompt section, nearest last, skipping empty ones", async () => {
		// One per place: Pi's, s1's and those of a workspace below s1, where s1's agents are Editors too (s1 stands in
		// for a session: a workspace where its agents are Editors).
		const inner = await n.things.makeWorkspace(
			{ kind: TestArea.name, workspace: s1, name: "Inner", input: {}, by: BY },
			context,
		);
		const base = await n.thingIn(n.pi, "Base instructions", { text: "Run the tests first." });
		const empty = await n.thingIn(s1, "Empty");
		const rules = await n.thingIn(inner, 'Rules "A" & <B>', { text: "Use pnpm." });
		await giving(
			[base, empty, rules],
			async (part) => {
				const all = sections(part);
				assert.deepEqual(
					all.map(({ key }) => key),
					["workspace_instructions"],
				);
				assert.equal(
					await render(all[0]),
					[
						"Project specific instructions:",
						`<instructions id="${base}" name="Base instructions">\nRun the tests first.\n</instructions>`,
						`<instructions id="${rules}" name="Rules &quot;A&quot; &amp; &lt;B&gt;">\nUse pnpm.\n</instructions>`,
					].join("\n\n"),
				);
			},
			inner,
		);
	});

	it("with every text empty the section says there are none", async () => {
		const empty = await n.thingIn(s1, "Rules");
		await giving([empty], async (part) => {
			assert.equal(await render(sections(part)[0]), "No project specific instructions here.");
		});
	});

	it("an edited text shows up in the next request", async () => {
		const ann = await n.person("Ann", s1);
		const rules = await n.thingIn(s1, "Rules");
		await giving([rules], async (part, ctx, held) => {
			const [section] = sections(part);
			await n.holding(ann, s1, rules, (anns, annCtx) => anns.set!({ text: "Use pnpm." }, annCtx));
			await until(held[0]!.ref.text!, (text) => text === "Use pnpm.", within("the agent's text", ctx));
			assert.match(String(await render(section)), / name="Rules">\nUse pnpm\.\n<\/instructions>$/);
		});
	});

	it("a renamed thing shows up in the next request", async () => {
		const rules = await n.thingIn(s1, "Rules", { text: "Use pnpm." });
		await giving([rules], async (part, ctx, held) => {
			const [section] = sections(part);
			await n.things.rename({ thing: rules, name: "Project rules" }, context);
			await until(held[0]!.ref.name, (name) => name === "Project rules", within("the new name", ctx));
			assert.match(String(await render(section)), / name="Project rules">/);
		});
	});

	it("instructions the agent may no longer read drop out once the harness updates", async () => {
		const base = await n.thingIn(n.pi, "Base", { text: "Run the tests first." });
		const rules = await n.thingIn(s1, "Rules", { text: "Use pnpm." });
		await giving([base, rules], async (part, ctx, held) => {
			const [section] = sections(part);
			// The agents taken out of this one thing: a None row on it.
			await n.role(s1, rules, { kind: "agent", session: S1 }, "none");
			await until(held[1]!.ref.state, (state) => state.kind === "failed", within("the agent denied", ctx));
			assert.match(String(await render(section)), /Run the tests first\.[\s\S]*Use pnpm\./, "its last text");
		});
		await refused(n.granted({ kind: "worker", session: S1 }, s1, rules));
		await giving([base], async (part) => {
			const text = String(await render(sections(part)[0]));
			assert.match(text, /Run the tests first\./);
			assert.doesNotMatch(text, /Use pnpm/);
		});
	});
});
