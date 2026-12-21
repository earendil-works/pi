// The mentions plugin on a session's worker (ERNDL-1496): a send's mentions expanded as the agent and placed after the
// said text (`Expansion` through `AgentConversation.submit`), and the composer's `check` (`Mentions`). Pins: a sent
// input stores each mention's place in the said text, its block count and outcome, and the model reads the sender
// block, the said text and the expansions in order; every block carries its subject's ids, also one the agent can't
// read, which expands to its ids and no content; a grant withdrawn after `check` expands unavailable; each mention read gets its share of the input's
// bytes (all cut, the input's total within its budget, the blocks' own text counted); a mention past the first 20 is
// `over` with its ids; a mention not read by the send's deadline (10 s from the submit) fails and the rest are
// sent; a type's error is reported and the model reads a fixed reason, a type's `forbidden` is unavailable; text is cut
// by lines across a mention's blocks and by UTF-8 bytes never inside a character; images: one per mention, four per
// input; the counters count the types' expansions and the cuts; a retry with one request id places one input; a
// subject its type refuses refuses the send; a mention of a type the worker doesn't have is `failed` and stored without
// its subject; more than `MENTIONS_MAX` mentions refuse the send; a said text starting with `/` is placed as the slash
// rewrite gives it, its mentions at their new places and numbered in that text's order, also without mentions, and is
// sent as typed when the `/` is not its first character or the rewrite fails (reported); people and agents expand to who they are; the
// `mentions` section is in the prompt; a reload of the plugin's worker facet loses nothing (between sends; during an
// expansion the old facet finishes it, one input, or the send is refused and its expansion cancelled when it never
// ends: nothing placed, nothing left running); `check` answers per mention
// for a holder of Send and refuses a reader, the session's own worker and the server. Thing kinds' mentions through
// the real holding: `things-type.test.ts`. The worker loads the sessions plugin's worker facet as a Pi builds it (its
// `AgentConversation`, its holding and its settings, followed from the agent thing), and a faux model under a test
// model provider thing in the session, chosen as the agent's model.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	epochNow,
	forbidden,
	isChordError,
	num,
	obj,
	type PiRoamPrincipal,
	plugin,
	type SessionId,
	str,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY, inputMentions } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, type SendPart } from "@earendil-works/pi-roam/v1/sessions";
import {
	builtInPlugin,
	ids,
	pluginFacet,
	ROOT_CONVERSATION,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import {
	type EntryRecord,
	type ExecutionEnv,
	fauxAssistantMessage,
	fauxProvider,
} from "@earendil-works/pi-roam/v1/worker";
import {
	type OpenHarness,
	type SessionObjects,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { FAUX_MODELS, FauxModelProvider } from "../../../test/faux-model-provider.ts";
import { type HarnessWorld, harnessWorld } from "../../../test/harness-world.ts";
import { type SessionsServer, sessionsServer, withModels } from "../../../test/sessions-server.ts";
import { eventually } from "../../../test/until.ts";
import { defineMentionType, MENTIONS_MAX, type MentionPart, Mentions, PartyMention } from "../contract.ts";
import { Expansion, mentionExpander, type Said, type SlashRewrite, SlashRewrites } from "../contract.worker.ts";
import { cutText, expandAt, INPUT_BUDGET, MENTION_BUDGET } from "../expansion.ts";
import { MENTIONS_TEXT } from "../section.ts";
import mentionsWorker from "../worker.ts";

const testNames = plugin("test");

/** A test type the agent reads while its id is in `readable`: its text is `text` (by id), else `note <id>`. */
const NoteMention = defineMentionType(testNames.id("note"), obj({ id: str() }));

/** A test type whose expansion never ends (until its context is cancelled). */
const SlowMention = defineMentionType(testNames.id("slow"), obj({ id: str() }));

/** A test type whose expansion throws `error` (by id): a type's bug, or its `forbidden`. */
const ThrowingMention = defineMentionType(testNames.id("throwing"), obj({ id: str() }));

/** A test type whose expansion waits for the test (`gated`), noting whether its context was cancelled. */
const GatedMention = defineMentionType(testNames.id("gated"), obj({ id: str() }));

/** The gated type's expansions so far, in order: release one, and whether its context was cancelled. */
const gated: { release: () => void; cancelled: boolean }[] = [];

/** A test type giving `count` 1x1 images and `lines` lines in each of two text blocks. */
const BulkMention = defineMentionType(testNames.id("bulk"), obj({ images: num(), lines: num() }));

/** A 1x1 PNG. */
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

/** What the test's slash rewrite does with a send (none: it gives nothing), and the texts it was asked about. */
let rewrite: ((said: Said) => Said | undefined) | undefined;
const asked: string[] = [];

/** The test's slash rewrite, as a prompt template's would be. */
const testRewrite: SlashRewrite = async (said) => {
	asked.push(said.text);
	return rewrite?.(said);
};

const readable = new Set<string>();
const texts = new Map<string, string>();
const errors = new Map<string, Error>();

/** A test type naming nothing the agents' tools take. */
const NO_IDS = () => [];

/** The test types on the worker. */
const TYPES = {
	name: "test.mentions",
	facet: defineFacet((_host, self) => {
		mentionExpander(self, NoteMention, {
			ids: ({ id }) => [["note", id]],
			available: ({ id }) => ({ kind: readable.has(id) ? "readable" : "unavailable" }),
			expand: async ({ id }) =>
				readable.has(id)
					? {
							kind: "expanded",
							attributes: [],
							content: [{ type: "text", text: texts.get(id) ?? `note ${id}` }],
						}
					: { kind: "unavailable" },
		});
		mentionExpander(self, SlowMention, {
			ids: NO_IDS,
			available: () => ({ kind: "readable" }),
			expand: (_subject, _at, _budget, ctx) =>
				new Promise((_resolve, reject) =>
					ctx.abortSignal?.addEventListener("abort", () => reject(new Error("cut"))),
				),
		});
		mentionExpander(self, ThrowingMention, {
			ids: NO_IDS,
			available: () => ({ kind: "readable" }),
			expand: async ({ id }) => {
				throw errors.get(id)!;
			},
		});
		mentionExpander(self, GatedMention, {
			ids: NO_IDS,
			available: () => ({ kind: "readable" }),
			expand: (_subject, _at, _budget, ctx) =>
				new Promise((resolve) => {
					const run = {
						release: () =>
							resolve({ kind: "expanded", attributes: [], content: [{ type: "text", text: "gated" }] }),
						cancelled: false,
					};
					ctx.abortSignal?.addEventListener("abort", () => {
						run.cancelled = true;
					});
					gated.push(run);
				}),
		});
		self.contribute(SlashRewrites, testRewrite);
		mentionExpander(self, BulkMention, {
			ids: NO_IDS,
			available: () => ({ kind: "readable" }),
			expand: async ({ images, lines }) => {
				const text = { type: "text", text: Array(lines).fill("l").join("\n") } as const;
				const image = { type: "image", data: PIXEL, mimeType: "image/png" } as const;
				return { kind: "expanded", attributes: [], content: [text, text, ...Array(images).fill(image)] };
			},
		});
	}),
};

/** How long a send waits for its mentions' reads: the harness's readiness bound, `READY_MS` (target-api §6), 10 s. */
const READY_MS = 10_000;

/** The mentions plugin as a worker loads it. */
const MENTIONS = { name: "pi.mentions", facet: mentionsWorker };

let s: SessionsServer;
let w: HarnessWorld;
let session: SessionId;
let telemetry: InMemoryTelemetryContext;
/** The faux model the agent's model provider thing gives: its answers the test sets. */
let faux: ReturnType<typeof fauxProvider>;

beforeEach(async () => {
	readable.clear();
	texts.clear();
	errors.clear();
	gated.length = 0;
	rewrite = undefined;
	asked.length = 0;
	s = await sessionsServer(context, await withModels(context));
	session = await s.session("Robot");
	// A test model provider thing in the session (its agents hold it), chosen as the agent's model by an Editor.
	const ann = await s.n.person("Ann");
	const provider = await testModelProvider(s.n, { workspace: session, by: ann }, context);
	faux = fauxProvider({ provider, models: [{ id: FAUX_MODELS[0]!.id, input: ["text", "image"] }] });
	const model = { provider, model: FAUX_MODELS[0]!.id, thinking: "off" } as const;
	await s.n.holding(ann, session, await s.agentOf(session), (agent, ctx) => agent.setModel!({ model }, ctx));
	/** The provider thing's part on the worker: the faux model while the agent holds it. */
	const models = defineFacet((_host, self) =>
		thingHarness(self, FauxModelProvider, (things) =>
			things.some(({ thing }) => thing === provider) ? { providers: [faux.provider] } : {},
		),
	);
	telemetry = new InMemoryTelemetryContext();
	w = await harnessWorld(context, {
		standIn: false,
		session,
		server: s.n.host,
		facets: [
			await pluginFacet(builtInPlugin("sessions"), "worker", context),
			{ name: "test.models", facet: models },
			MENTIONS,
			TYPES,
		],
		telemetry,
	});
	// The send waits for the model the agent thing chose to reach the worker's settings.
	await until(
		await w.host.registry(SessionSettings, context),
		(settings) => settings?.known === true && settings.model?.provider === provider,
		within("the agent's model", context),
	);
});

afterEach(async () => {
	await w.close(context);
	await s.close();
});

/** Runs `fn` as `principal`, in a call scope on the worker. */
function as<T>(principal: PiRoamPrincipal, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return w.host.root(fn, context, { principal });
}

/** A mention of `type` naming `subject`, labelled `label`. */
const mention = (type: { readonly name: string }, subject: unknown, label: string): MentionPart => ({
	kind: "mention",
	// A thing kind's mention type is named as the kind (`thingMention`): the same text, another brand.
	type: type.name as MentionPart["type"],
	subject,
	label,
});

/** Sends `parts` as `principal` with request id `requestId`; the input entry the main conversation got last. */
async function send(principal: PiRoamPrincipal, parts: SendPart[], requestId: string = uuidv7()): Promise<EntryRecord> {
	faux.setResponses([fauxAssistantMessage("ok")]);
	await as(principal, async (ctx) => {
		const feed = withTicks(await ctx.get(AgentConversation, { session, conversation: ROOT_CONVERSATION }), "send");
		await feed!.submit({ parts, whenBusy: "steer", requestId }, ctx);
	});
	const harness = await w.harness(context);
	await harness.durable.waitForIdle(context);
	const root = await harness.durable.root(context);
	const inputs = (await root.entries({ order: "ascending" }, 100, undefined, context)).items.filter(
		({ kind }) => kind === INPUT_ENTRY,
	);
	return inputs.at(-1)!;
}

/** The text blocks of `entry`'s user message (an image as `image`). */
const blocks = (entry: EntryRecord) =>
	(entry.model![0]!.content as readonly { type: string; text?: string }[]).map((block) => block.text ?? block.type);

/** What counter `name` (`pi.mentions.<name>`) counted on the worker. */
const counted = (name: string): number =>
	telemetry
		.getMetrics()
		.filter((metric) => metric.name === `pi.mentions.${name}`)
		.reduce((sum, metric) => sum + metric.value, 0);

/** UTF-8 bytes of `text`. */
const bytesOf = (text: string): number => new TextEncoder().encode(text).length;

describe("a send's mentions", () => {
	it("are stored with their places and block counts; the model reads sender, said text, then expansions in order", async () => {
		const ann = await s.n.person("Ann");
		readable.add("n1");
		const input = await send(ann, [
			mention(NoteMention, { id: "n1" }, "Plan"),
			" and ",
			mention(PartyMention, { kind: "person", person: ann.person }, "Ann"),
		]);
		assert.deepEqual(blocks(input), [
			`<sender kind="person" person="${ann.person}" name="Ann"/>`,
			"@Plan and @Ann",
			'<mention n="1" type="test__note" note="n1" label="Plan">',
			"note n1",
			"</mention>",
			`<mention n="2" type="pi__mentions__party" person="${ann.person}" label="Ann"/>`,
		]);
		assert.deepEqual(
			inputMentions(input).map(({ type, label, at, end, blocks, outcome }) => [
				type,
				label,
				at,
				end,
				blocks,
				outcome,
			]),
			[
				["test.note", "Plan", 0, 5, 3, "expanded"],
				["pi.mentions.party", "Ann", 10, 14, 1, "expanded"],
			],
			"each mention's place, block count and outcome",
		);
	});

	it("a mention the agent can't read carries its ids and no content", async () => {
		const ann = await s.n.person("Ann");
		texts.set("secret", "the secret text");
		const input = await send(ann, ["see ", mention(NoteMention, { id: "secret" }, "Q3 plan")]);
		assert.deepEqual(blocks(input).slice(2), [
			'<mention n="1" type="test__note" note="secret" label="Q3 plan" available="false" reason="this session\'s agents may not read it; a person can give them a role where it is"/>',
		]);
		assert.ok(!JSON.stringify(input.model).includes("the secret text"), "its text never reaches the model");
		assert.equal(inputMentions(input)[0]?.outcome, "unavailable");
	});

	it("a grant withdrawn after the check expands unavailable", async () => {
		const ann = await s.n.person("Ann");
		readable.add("n1");
		const checked = await as(ann, async (ctx) =>
			withTicks(await ctx.get(Mentions, { session, conversation: ROOT_CONVERSATION }), "send")!.check(
				{ mentions: [{ type: NoteMention.name, subject: { id: "n1" } }] },
				ctx,
			),
		);
		assert.deepEqual(checked, ["readable"]);
		readable.delete("n1");
		const input = await send(ann, [mention(NoteMention, { id: "n1" }, "Plan")]);
		assert.equal(inputMentions(input)[0]?.outcome, "unavailable");
	});

	it("each mention read gets its share of the input's bytes: all cut, with ids, within the input's total", async () => {
		const ann = await s.n.person("Ann");
		for (const id of ["a", "b", "c", "d", "e"]) {
			readable.add(id);
			texts.set(id, "x".repeat(MENTION_BUDGET.bytes + 10));
		}
		const parts = ["a", "b", "c", "d", "e"].flatMap((id) => [mention(NoteMention, { id }, id), " "]);
		const input = await send(ann, parts);
		assert.deepEqual(
			inputMentions(input).map(({ outcome }) => outcome),
			["cut", "cut", "cut", "cut", "cut"],
			"five share the input's 200 KB: each read, each cut",
		);
		const text = blocks(input);
		const share = Math.floor(INPUT_BUDGET.bytes / 5);
		for (const n of [1, 2, 3, 4, 5]) {
			const at = text.findIndex((block) => block.startsWith(`<mention n="${n}" `));
			assert.match(text[at]!, /note="[a-e]".*cut="the text past this message/, `mention ${n} keeps its id`);
			if (!text[at]!.endsWith("/>")) assert.ok(bytesOf(text[at + 1]!) <= share, `mention ${n} within its share`);
		}
		const total = text.slice(2).reduce((sum, block) => sum + bytesOf(block), 0);
		assert.ok(total <= INPUT_BUDGET.bytes, `the expansions' text, ${total} bytes, inside the input's budget`);
		assert.equal(counted("cut"), 5, "five cut");
	});

	it("a mention past the first 20 is over, with its ids; the counter counts the 20 expansions", async () => {
		const ann = await s.n.person("Ann");
		readable.add("n");
		const parts = Array.from({ length: 21 }, () => [mention(NoteMention, { id: "n" }, "n"), " "]).flat();
		const input = await send(ann, parts);
		const outcomes = inputMentions(input).map(({ outcome }) => outcome);
		assert.deepEqual(outcomes.slice(0, 20), Array(20).fill("expanded"));
		assert.equal(outcomes[20], "over", "the 21st not read");
		assert.equal(
			blocks(input).at(-1),
			'<mention n="21" type="test__note" note="n" label="n" over="past this message\'s first 20 mentions: not read"/>',
		);
		assert.equal(counted("expansions"), 20);
	});

	it(`more than ${MENTIONS_MAX} mentions refuse the send`, async () => {
		const ann = await s.n.person("Ann");
		const parts = Array.from({ length: MENTIONS_MAX + 1 }, () => [
			mention(NoteMention, { id: "n" }, "n"),
			" ",
		]).flat();
		await assert.rejects(send(ann, parts), (error) => isChordError(error, "invalid"));
	});

	it("fails a mention its type still reads at the deadline the expansion is given", async () => {
		const expanded = await w.host.root(
			async (ctx) =>
				(await ctx.get(Expansion, {})).expand(
					{
						conversation: ROOT_CONVERSATION,
						text: "@slow",
						mentions: [
							{
								type: SlowMention.name as MentionPart["type"],
								subject: { id: "s" },
								label: "slow",
								at: 0,
								end: 5,
							},
						],
						// Due already: the slow type is cut at once.
						deadline: epochNow(),
					},
					ctx,
				),
			context,
		);
		assert.deepEqual(
			expanded.mentions.map(({ mention, content }) => [
				mention.outcome,
				content.map((block) => block.type === "text" && block.text),
			]),
			[["failed", ['<mention n="1" type="test__slow" label="slow" failed="it took too long to read"/>']]],
		);
	});

	// Waits out the send's deadline, the harness's `READY_MS` (10 s): a slow case, every gate runs it in a lane of its own.
	it(
		"a mention not read by the send's deadline fails, and the rest are sent (slow)",
		{ timeout: 60_000 },
		async () => {
			const ann = await s.n.person("Ann");
			readable.add("n1");
			const started = Date.now();
			const input = await send(ann, [
				mention(SlowMention, { id: "s" }, "slow"),
				" ",
				mention(NoteMention, { id: "n1" }, "Plan"),
			]);
			assert.deepEqual(
				inputMentions(input).map(({ outcome }) => outcome),
				["failed", "expanded"],
			);
			assert.equal(
				blocks(input)[2],
				'<mention n="1" type="test__slow" label="slow" failed="it took too long to read"/>',
			);
			assert.ok(Date.now() - started >= READY_MS - 1000, "the deadline is the submit's, `READY_MS` from its start");
		},
	);

	it("a type's error is reported and the model reads a fixed reason; a type's forbidden is unavailable", async () => {
		const ann = await s.n.person("Ann");
		errors.set("t7", new Error("tally: you may not read t7"));
		errors.set("t8", forbidden("tally: Read was withdrawn"));
		const reported = mock.method(console, "error", () => undefined);
		try {
			const input = await send(ann, [
				mention(ThrowingMention, { id: "t7" }, "Tally"),
				" ",
				mention(ThrowingMention, { id: "t8" }, "Other"),
			]);
			const text = blocks(input);
			assert.equal(
				text[2],
				'<mention n="1" type="test__throwing" label="Tally" failed="it could not be read"/>',
				"an error: a fixed reason",
			);
			assert.equal(
				text[3],
				'<mention n="2" type="test__throwing" label="Other" available="false" reason="this session\'s agents may not read it; a person can give them a role where it is"/>',
				"a forbidden: unavailable",
			);
			assert.ok(!JSON.stringify(input.model).includes("you may not"), "the error's words stay out");
			assert.deepEqual(
				inputMentions(input).map(({ outcome }) => outcome),
				["failed", "unavailable"],
			);
			const lines = reported.mock.calls.map((call) => String(call.arguments[0]));
			assert.equal(lines.filter((line) => line.includes("tally: you may not read t7")).length, 1, "reported once");
			assert.ok(!lines.some((line) => line.includes("Read was withdrawn")), "a forbidden is no bug");
		} finally {
			reported.mock.restore();
		}
	});

	it("a mention's text is cut by lines across its blocks", async () => {
		const ann = await s.n.person("Ann");
		const input = await send(ann, [mention(BulkMention, { images: 0, lines: 1500 }, "Bulk")]);
		const text = blocks(input);
		assert.equal(text[3]!.split("\n").length, 1500, "the first block whole");
		assert.equal(text[4]!.split("\n").length, MENTION_BUDGET.lines - 1500, "the second cut to the lines left");
		assert.equal(inputMentions(input)[0]?.outcome, "cut");
	});

	it("images: one per mention, four per input", async () => {
		const ann = await s.n.person("Ann");
		const two = await send(ann, [mention(BulkMention, { images: 2, lines: 1 }, "Two")]);
		assert.equal(blocks(two).filter((block) => block === "image").length, 1, "one of a mention's two");
		assert.equal(inputMentions(two)[0]?.outcome, "cut");
		const parts = Array.from({ length: 5 }, () => [mention(BulkMention, { images: 1, lines: 1 }, "One"), " "]).flat();
		const five = await send(ann, parts);
		assert.equal(blocks(five).filter((block) => block === "image").length, 4, "four of five mentions' images");
		assert.deepEqual(
			inputMentions(five).map(({ outcome }) => outcome),
			["expanded", "expanded", "expanded", "expanded", "cut"],
		);
	});

	it("a retry with one request id places one input", async () => {
		const ann = await s.n.person("Ann");
		readable.add("n1");
		await send(ann, [mention(NoteMention, { id: "n1" }, "Plan")], "same");
		await send(ann, [mention(NoteMention, { id: "n1" }, "Plan")], "same");
		const root = await (await w.harness(context)).durable.root(context);
		const inputs = (await root.entries({ order: "ascending" }, 100, undefined, context)).items.filter(
			({ kind }) => kind === INPUT_ENTRY,
		);
		assert.equal(inputs.length, 1);
	});

	it("a subject its type refuses refuses the send; a type this worker doesn't have fails, stored without its subject", async () => {
		const ann = await s.n.person("Ann");
		await assert.rejects(
			send(ann, [mention(NoteMention, { other: 1 }, "Plan")]),
			(error) => isChordError(error, "invalid"),
			"a subject the type's schema refuses",
		);
		const gone = defineMentionType(testNames.id("gone"), obj({}));
		const input = await send(ann, [mention(gone, { secret: "s1" }, "Gone")]);
		assert.equal(inputMentions(input)[0]?.outcome, "failed");
		assert.equal(inputMentions(input)[0]?.subject, null, "a subject nothing checked is not stored");
		assert.equal(
			blocks(input)[2],
			'<mention n="1" type="test__gone" label="Gone" failed="this Pi has no mention type test__gone"/>',
		);
	});

	it("the session's own agent is told it is the one meant", async () => {
		const ann = await s.n.person("Ann");
		const input = await send(ann, [mention(PartyMention, { kind: "agent", session }, "pi"), " look"]);
		assert.deepEqual(blocks(input).slice(2), [
			`<mention n="1" type="pi__mentions__party" session="${session}" label="pi">`,
			"You: this session's agent.",
			"</mention>",
		]);
	});

	it("the mentions section is in the prompt, fixed text", async () => {
		const ann = await s.n.person("Ann");
		await send(ann, ["hi"]);
		const root = await (await w.harness(context)).durable.root(context);
		const systems = (await root.entries({ order: "ascending" }, 100, undefined, context)).items.filter(
			({ kind }) => kind === "pi.system",
		);
		const sections = (systems[0]!.model?.[0] as { sections?: Record<string, string | null> }).sections ?? {};
		assert.ok(sections.mentions?.includes(MENTIONS_TEXT), sections.mentions ?? "no mentions section");
	});
});

describe("a send starting with /", () => {
	it("is placed as the slash rewrite gives it, its mentions at their new places, numbered in that order", async () => {
		const ann = await s.n.person("Ann");
		readable.add("a");
		readable.add("b");
		// "/swap @A @B" becomes "B is @B, A is @A": the mentions swap places.
		rewrite = ({ mentions: [a, b] }) => ({
			text: "B is @B, A is @A",
			mentions: [
				{ ...b!, at: 5, end: 7 },
				{ ...a!, at: 14, end: 16 },
			],
		});
		const input = await send(ann, [
			"/swap ",
			mention(NoteMention, { id: "a" }, "A"),
			" ",
			mention(NoteMention, { id: "b" }, "B"),
		]);
		assert.deepEqual(asked, ["/swap @A @B"]);
		assert.deepEqual(blocks(input).slice(1), [
			"B is @B, A is @A",
			'<mention n="1" type="test__note" note="b" label="B">',
			"note b",
			"</mention>",
			'<mention n="2" type="test__note" note="a" label="A">',
			"note a",
			"</mention>",
		]);
		assert.deepEqual(
			inputMentions(input).map(({ label, at, end }) => [label, at, end]),
			[
				["B", 5, 7],
				["A", 14, 16],
			],
		);
	});

	it("is rewritten when it has no mentions too", async () => {
		const ann = await s.n.person("Ann");
		rewrite = () => ({ text: "Hello there.", mentions: [] });
		const input = await send(ann, ["/hello"]);
		assert.deepEqual(blocks(input).slice(1), ["Hello there."]);
	});

	it("is sent as typed when the rewrite gives nothing", async () => {
		const ann = await s.n.person("Ann");
		const input = await send(ann, ["/nope something"]);
		assert.deepEqual(asked, ["/nope something"]);
		assert.deepEqual(blocks(input).slice(1), ["/nope something"]);
	});

	it("is not rewritten when the / is not the text's first character", async () => {
		const ann = await s.n.person("Ann");
		rewrite = () => ({ text: "Hello there.", mentions: [] });
		const input = await send(ann, ["say /hello"]);
		assert.deepEqual(asked, []);
		assert.deepEqual(blocks(input).slice(1), ["say /hello"]);
	});

	it("is sent as typed when the rewrite fails, and the error is reported", async () => {
		const ann = await s.n.person("Ann");
		readable.add("a");
		rewrite = () => {
			throw new Error("templates: the disk is gone");
		};
		const reported = mock.method(console, "error", () => undefined);
		try {
			const input = await send(ann, ["/review ", mention(NoteMention, { id: "a" }, "A")]);
			assert.deepEqual(blocks(input).slice(1, 3), [
				"/review @A",
				'<mention n="1" type="test__note" note="a" label="A">',
			]);
			const lines = reported.mock.calls.map((call) => String(call.arguments[0]));
			assert.equal(lines.filter((line) => line.includes("rewriting a send")).length, 1, "reported once");
		} finally {
			reported.mock.restore();
		}
	});
});

describe("a reload", () => {
	/** The input entries of the main conversation. */
	const inputs = async () =>
		(
			await (
				await (await w.harness(context)).durable.root(context)
			).entries({ order: "ascending" }, 100, undefined, context)
		).items.filter(({ kind }) => kind === INPUT_ENTRY);

	it("of the plugin's worker facet while a send's expansion runs: the old facet finishes it, one input", async () => {
		const ann = await s.n.person("Ann");
		const sending = send(ann, [mention(GatedMention, { id: "g" }, "Gated")]);
		await eventually(() => gated.length === 1, Boolean);
		const reloading = w.reload(MENTIONS.name, context);
		gated[0]!.release();
		await reloading;
		const input = await sending;
		assert.equal((await inputs()).length, 1, "the send placed once");
		assert.equal(inputMentions(input)[0]?.outcome, "expanded");
		assert.equal(gated.length, 1, "expanded once");
		assert.deepEqual(w.errors, [], "nothing reported");
	});

	it("of the plugin's worker facet while an expansion never ends: the send is refused, nothing placed or running", async () => {
		const ann = await s.n.person("Ann");
		const sending = send(ann, [mention(GatedMention, { id: "g" }, "Gated")]);
		await eventually(() => gated.length === 1, Boolean);
		await w.reload(MENTIONS.name, context);
		await assert.rejects(sending, (error) => isChordError(error, "released"), "refused: the page puts it back");
		assert.equal((await inputs()).length, 0, "nothing placed");
		assert.ok(gated[0]!.cancelled, "the expansion's context ended with its facet");
	});

	it("of the plugin's worker facet between sends: the next send expands, nothing reported", async () => {
		const ann = await s.n.person("Ann");
		readable.add("n1");
		await send(ann, [mention(NoteMention, { id: "n1" }, "Plan")]);
		await w.reload(MENTIONS.name, context);
		const input = await send(ann, [mention(NoteMention, { id: "n1" }, "Plan"), " again"]);
		assert.equal(inputMentions(input)[0]?.outcome, "expanded");
		assert.deepEqual(w.errors, [], "no error from the reload");
	});
});

describe("the composer's check", () => {
	it("answers per mention, in order, for a holder of Send", async () => {
		const ann = await s.n.person("Ann");
		readable.add("n1");
		const answers = await as(ann, async (ctx) =>
			withTicks(await ctx.get(Mentions, { session, conversation: ROOT_CONVERSATION }), "send")!.check(
				{
					mentions: [
						{ type: NoteMention.name, subject: { id: "n1" } },
						{ type: NoteMention.name, subject: { id: "n2" } },
						{ type: PartyMention.name, subject: { kind: "person", person: ann.person } },
						{ type: NoteMention.name, subject: { wrong: true } },
						{ type: defineMentionType(testNames.id("gone"), obj({})).name, subject: {} },
					],
				},
				ctx,
			),
		);
		assert.deepEqual(answers, ["readable", "unavailable", "readable", "unavailable", "unavailable"]);
	});

	it("is a Send holder's: a reader gets no check; the session's worker and the server are refused", async () => {
		const ann = await s.n.person("Ann");
		const agent = await s.agentOf(session);
		// A Viewer row on the agent thing: below its Send (Participant), Read stays.
		await s.n.role(session, agent, { kind: "person", person: ann.person }, "viewer");
		const granted = await as(ann, async (ctx) => [
			...(await ctx.get(Mentions, { session, conversation: ROOT_CONVERSATION })).granted,
		]);
		assert.ok(!granted.includes("check"), "Read alone gives no check");
		for (const principal of [{ kind: "worker", session }, { kind: "server" }] as const) {
			await assert.rejects(
				as(principal, async (ctx) =>
					withTicks(await ctx.get(Mentions, { session, conversation: ROOT_CONVERSATION }), "send")!.check(
						{ mentions: [] },
						ctx,
					),
				),
				(error) => isChordError(error, "forbidden"),
				`a ${principal.kind} refused`,
			);
		}
	});
});

// Opus and Astra, ERNDL-710 review: the location was read again for the environment, so a move between the two reads
// gave machine B's environment under machine A's location.
describe("where a mention is read", () => {
	it("is the conversation's location read once, its environment asked for exactly that place", async () => {
		const a = { machine: ids.thing("machine-a"), folder: ids.folder("/a") };
		const b = { machine: ids.thing("machine-b"), folder: ids.folder("/b") };
		const reads: string[] = [];
		const asked: unknown[] = [];
		const env = {} as ExecutionEnv;
		// A stand-in harness whose conversation moves after its first read.
		const open = {
			location: async () => {
				reads.push("location");
				return reads.length === 1 ? a : b;
			},
			env: async (location: unknown) => {
				asked.push(location);
				return env;
			},
		} as unknown as OpenHarness;
		const tools = await expandAt(open, {} as SessionObjects, ROOT_CONVERSATION).tools(context);
		assert.deepEqual(reads, ["location"], "the location read once");
		assert.deepEqual(asked, [a], "the environment of the place read");
		assert.deepEqual(tools, { location: a, env });
	});
});

describe("cutting text", () => {
	it("keeps nothing for no lines, whole lines up to the limit, and never cuts inside a character", () => {
		assert.deepEqual(cutText("first\nsecond", 0, 100), { text: "", bytes: 0, lines: 0 }, "no lines: nothing");
		assert.deepEqual(cutText("first\nsecond", 1, 100), { text: "first", bytes: 5, lines: 1 });
		assert.deepEqual(cutText("first\nsecond", 2, 100), { text: "first\nsecond", bytes: 12, lines: 2 });
		assert.deepEqual(cutText("aé€", 10, 5), { text: "aé", bytes: 3, lines: 1 }, "€ (3 bytes) past 5");
		assert.deepEqual(
			cutText("a😀b", 10, 4),
			{ text: "a", bytes: 1, lines: 1 },
			"😀 (4 bytes, two UTF-16 units) past 4",
		);
		assert.deepEqual(cutText("a😀b", 10, 5), { text: "a😀", bytes: 5, lines: 1 });
	});

	it("reads no further than the limit", () => {
		const huge = "x".repeat(10_000_000);
		// Flat before timing: a repeated text is built lazily, and its first read would flatten it all.
		assert.equal(huge.charCodeAt(9_999_999), 120);
		const started = performance.now();
		assert.equal(cutText(huge, 1, 10).text, "x".repeat(10));
		assert.ok(performance.now() - started < 50, "a text far past the budget costs only the budget");
	});
});
