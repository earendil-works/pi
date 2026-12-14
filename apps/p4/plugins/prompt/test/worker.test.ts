// The instructions kind's harness part, given the instructions things an agent holds (real references, held as the
// session's worker on a server with the things plugin, `kindServer`): one prompt section, the preface and then each
// thing's text tagged with its id and name (escaped), the farthest place's first and each place's by name (several at
// one place: instructions are any number per place), a rename reordering them at the next render; no tools and no
// namespace; none held, or none left with a text, the section is left out; a text set or a thing renamed since the part
// was given changes what the same section renders; the agents taken out of a thing (a None row on it), the section
// given keeps the thing's last text (a reference keeps its last state) and the part given again without it leaves it
// out.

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
import { ids, type KindServer, kindServer, Place, refused, within } from "@earendil-works/p4/v1/testing";
import type { PromptSection } from "@earendil-works/p4/v1/worker";
import { type HarnessPart, type HeldThing, ThingHarnessParts } from "@earendil-works/p4/v1/worker/harness";
import { BY } from "../../../test/things/kind-server.ts";
import { AgentsFilesKind, type InstructionsId, InstructionsKind, SkillsKind, TemplatesKind } from "../contract.ts";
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
	it("adds no tools, and no section when the session has no instructions", async () => {
		const contributed = (await n.worker(S1)).contributions(ThingHarnessParts);
		assert.deepEqual(
			contributed.flatMap(({ value }) => value.map(({ kind }) => kind)),
			[AgentsFilesKind.name, InstructionsKind.name, SkillsKind.name, TemplatesKind.name],
		);
		await giving([], async (part) => {
			assert.deepEqual([part.tools, part.description], [undefined, undefined]);
			assert.equal(await render(sections(part)[0]), undefined, "no section without a text");
		});
	});

	it("puts all instructions in one prompt section, nearest last, skipping empty ones", async () => {
		// Pi's, s1's and those of a workspace below s1, where s1's agents are Editors too (s1 stands in for a session: a
		// workspace where its agents are Editors).
		const inner = await n.things.makeWorkspace(
			{ kind: Place.name, workspace: s1, name: "Inner", input: {}, by: BY },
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

	// Mario, 2026-12-14: a set of rules at one place all apply, each place's in name order, the nearest place last.
	it("puts several at one place by name, after the places above; a rename reorders them", async () => {
		const base = await n.thingIn(n.pi, "Zebra base", { text: "From Pi." });
		const beta = await n.thingIn(s1, "beta rules", { text: "Second." });
		const alpha = await n.thingIn(s1, "Alpha rules", { text: "First." });
		// Given in no order the section keeps: it orders them itself.
		await giving([beta, alpha, base], async (part, ctx, held) => {
			const [section] = sections(part);
			const order = async () =>
				[...String(await render(section)).matchAll(/<instructions id="([^"]+)"/g)].map(([, id]) => id);
			assert.deepEqual(await order(), [base, alpha, beta], "Pi's first, then s1's by name");
			await n.things.rename({ thing: alpha, name: "gamma rules" }, context);
			const renamed = held.find(({ thing }) => thing === alpha)!;
			await until(renamed.ref.name, (name) => name === "gamma rules", within("the new name", ctx));
			assert.deepEqual(await order(), [base, beta, alpha], "reordered by the new name");
		});
	});

	it("leaves the section out when every text is empty", async () => {
		const empty = await n.thingIn(s1, "Rules");
		await giving([empty], async (part) => {
			assert.equal(await render(sections(part)[0]), undefined, "no section without a text");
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

// Astra's review: the fixture's depths were read place by place and a missing one taken as 0, so a move between the
// reads gave an order no holding ever gives. Now one server answer for the session's agents decides them.
describe("what the part is given (`kindServer`'s giving)", () => {
	const depths = (held: readonly HeldThing<typeof InstructionsKind>[]) => held.map(({ depth }) => depth);

	it("gives each thing its depth from the server's answer for the session's agents, after a move too", async () => {
		const inner = await n.things.makeWorkspace(
			{ kind: Place.name, workspace: s1, name: "Inner", input: {}, by: BY },
			context,
		);
		const zebra = await n.thingIn(n.pi, "Zebra", { text: "Zebra" });
		const alpha = await n.thingIn(inner, "Alpha", { text: "Alpha" });
		await giving([alpha, zebra], async (_part, _ctx, held) => assert.deepEqual(depths(held), [0, 2]), inner);
		await n.things.move({ from: n.pi, workspace: s1, thing: zebra }, context);
		await giving(
			[alpha, zebra],
			async (part, _ctx, held) => {
				assert.deepEqual(depths(held), [0, 1], "moved one place down");
				assert.match(String(await render(sections(part)[0])), /Zebra[\s\S]*Alpha/, "the place above first");
			},
			inner,
		);
	});

	// Astra's round-2 probe: a thing that comes into reach after the snapshot is read and before the worker holds it
	// (moved onto the path in between) is refused, never given a guessed depth.
	it("refuses a thing given only after its answers were read; the next give has its depth", async (t) => {
		const away = await n.things.makeWorkspace(
			{ kind: Place.name, workspace: n.pi, name: "Away", input: {}, by: BY },
			context,
		);
		const zebra = await n.thingIn(away, "Zebra", { text: "Zebra" });
		await n.worker(S1);
		const root = n.host.root.bind(n.host);
		// The give's worker root, right after its snapshot: the thing moves onto the session's path first.
		t.mock.method(
			n.host,
			"root",
			async (...args: Parameters<typeof root>) => {
				await n.things.move({ from: away, workspace: n.pi, thing: zebra }, context);
				return root(...args);
			},
			{ times: 1 },
		);
		await assert.rejects(
			giving([zebra], async () => assert.fail("given with no depth from the snapshot")),
			/isn't given to the session's agents there/,
		);
		await giving([zebra], async (_part, _ctx, held) => assert.deepEqual(depths(held), [1]));
	});

	it("refuses a thing the session's agents aren't given there", async () => {
		const elsewhere = await n.things.makeWorkspace(
			{ kind: Place.name, workspace: n.pi, name: "Elsewhere", input: {}, by: BY },
			context,
		);
		const away = await n.thingIn(elsewhere, "Away", { text: "Not on the path." });
		await refused(giving([away], async () => {}));
	});
});
