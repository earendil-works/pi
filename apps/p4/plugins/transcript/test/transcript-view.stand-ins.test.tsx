// The transcript on page stand-ins (`transcript-view.tsx` and its rows, `transcript-stand-ins.tsx`: the probe's page on
// a session whose conversation the probe's writes write as Durable would): a running call committed with its entry
// shows running without a composer; a skeleton until the view arrives, never the start for a long conversation, a
// missing conversation said; each message by its sender (the reader's at the end named You, anyone else's at the start
// under its sender line, a subagent's and another agent's after a robot, the sender block never shown); another
// plugin's message Someone's, committed and queued; one Queued note on each run of one sender queued the same way; a
// finished answer an article of its own, its foot Copy, Quote, then its time (a plugin's `AnswerFoot` the whole row,
// drawn from the data and the copy piece); the loading skeleton of question bubbles
// and answer lines; a quote as a short reference in plain text, the code after it the author's; the sender line of each
// kind of sender; a failed answer a notice, never an alert; an empty conversation its start; a reference in another
// block resolved on commit and on reopening; a compaction one marker breathing while it runs (its Cancel for a reader
// with Stop, naming its task, a later task in the same marker a Cancel of its own), a stop a marker at the start;
// another plugin's entry kind drawn by its renderer, none for a kind none draws; a chat message as its person's message,
// marked Chat; tool cards' words and results, live,
// then settled; a call's result after the turn's answer or in place. Scrolling, geometry, paint, the reader's motion
// setting, the production build's renders and the real link's timing stay in the browser: `transcript-view.test.ts`
// (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, deny, Request } from "@earendil-works/p4/v1";
import { ids, PHONE } from "@earendil-works/p4/v1/testing";
import type { StandInAnswers } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import type { ConversationTick } from "../../../test/conversation-stand-in.ts";
import answerFootReplaced from "../../../test/plugins/transcript-answer-foot-replaced/web.tsx";
import type { ProbeWrites } from "../../../test/plugins/transcript-probe/writes.ts";
import {
	party,
	READER,
	type TranscriptSession,
	type TranscriptWorld,
	transcriptWorld,
} from "./transcript-stand-ins.tsx";

const deploy = ids.workspace("deploy-fix");
const other = ids.workspace("other");
const leo = ids.person("leo");

it("renders committed replies and neutral request status even with the ask refused, and defers queued system replies", async () => {
	const world = await transcriptWorld(
		{
			sessions: [{ session: deploy, name: "Deploy fix" }],
			query: `?session=${deploy}`,
			builtIns: ["things", "translations-de"],
			serve: [
				{
					serve: (host) =>
						host.serve(Request, () => assert.fail("the request is refused"), {
							admit: () => constant(deny("the transcript alone gives no Request holder")),
						}),
				},
			],
		},
		context,
	);
	w = world;
	const { harness, probe } = world.conversations.get(deploy)!;
	const root = await harness.root(context);
	const reference = { request: "request-only-on-disk", toolCall: "call-only-on-disk" };
	const ask = { kind: "pi.things.request", data: reference };
	const reply = {
		kind: "pi.things.reply",
		data: { ...reference, status: "resolved", answer: { text: "<em>Tuesday</em>" } },
	};
	const content = 'Question status update (JSON): {"serverOnly": "never display"}';
	await root.submit({ type: "write", entry: ask }, context);
	await probe.busy({ on: true }, context);
	const queued = await root.submit({ type: "input", entry: reply, content, whenBusy: "steer" }, context);
	const status = { kind: "pi.things.request-status", data: { request: reference.request, status: "resolved" } };
	const statusNotice = await root.submit({ type: "input", entry: status, content, whenBusy: "steer" }, context);
	await probe.foreign({ text: "Ordinary queued input", queued: true }, context);
	world.show();
	await world.page.screen.findByText("Agent sent a request");
	await world.page.screen.findByText("Ordinary queued input");
	assert.ok(document.querySelector('[data-transcript-entry="pi.things.reply"]') === null);
	assert.ok(document.querySelector('[data-transcript-entry="pi.things.request-status"]') === null);
	assert.doesNotMatch(document.body.textContent!, /serverOnly|Tuesday|only-on-disk/);

	await harness.abortSubmission(queued.id, context, root.id);
	await harness.abortSubmission(statusNotice.id, context, root.id);
	await harness.commit(async (tx) => {
		await tx.appendEntry(root.id, { kind: ask.kind, data: { request: true, toolCall: "another-call" } });
		await tx.appendEntry(root.id, {
			...reply,
			model: [{ role: "user", content, timestamp: 1 }],
		});
		await tx.appendEntry(root.id, { kind: reply.kind, data: { ...reference, status: "declined" } });
		await tx.appendEntry(root.id, { ...status, model: [{ role: "user", content, timestamp: 2 }] });
		await tx.appendEntry(root.id, {
			kind: reply.kind,
			data: { ...reference, status: "resolved", answer: { text: 10 } },
		});
	}, context);
	const answer = await world.page.screen.findByText("<em>Tuesday</em>");
	assert.ok(answer.querySelector("em") === null);
	await world.page.screen.findByText("Question declined");
	await world.page.screen.findByText("Request resolved");
	assert.equal(world.page.screen.getAllByText("Question reply").length, 2, "readable and malformed reply labels");
	assert.equal(world.page.screen.getAllByText("Agent sent a request").length, 2, "refused and malformed asks");
	assert.equal(document.querySelectorAll('[data-transcript-entry="pi.things.reply"]').length, 3);
	assert.doesNotMatch(document.body.textContent!, /serverOnly|only-on-disk/);
	assert.ok(answer.closest("[data-transcript-user]") === null, "the reply has no attributed sender");
	world.page.behavior.setLanguage("de");
	await world.page.screen.findByText("Anfrage abgeschlossen");
	assert.deepEqual(world.page.errors, []);
});

let w: TranscriptWorld | undefined;

afterEach(async () => {
	await w?.close(context);
	w = undefined;
});

/** The world on Deploy fix (and the sessions `more`), the probe's page at `query`, not drawn yet. */
async function world(
	query = `?session=${deploy}`,
	options: {
		readonly more?: readonly TranscriptSession[];
		readonly people?: TranscriptSession["people"];
		readonly phone?: true;
		readonly ticks?: readonly ConversationTick[];
		readonly answers?: StandInAnswers;
	} = {},
): Promise<TranscriptWorld> {
	w = await transcriptWorld(
		{
			sessions: [
				{
					session: deploy,
					name: "Deploy fix",
					...(options.people === undefined ? {} : { people: options.people }),
					...(options.ticks === undefined ? {} : { ticks: options.ticks }),
				},
				...(options.more ?? []),
			],
			query,
			...(options.phone === undefined ? {} : { viewport: PHONE }),
			...(options.answers === undefined ? {} : { answers: options.answers }),
		},
		context,
	);
	return w;
}

/** The probe's writes into Deploy fix (or `session`). */
function probe(session = deploy): ProbeWrites {
	return w!.conversations.get(session)!.probe;
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Waits until nothing matches `selector`. */
function gone(selector: string): Promise<void> {
	return waitFor(() => assert.ok(document.querySelector(selector) === null, `${selector} gone`));
}

/** The arguments of the page's `cancelCompaction` calls so far, in order. */
function cancelled(): unknown[] {
	return w!.page.log.calls.filter(({ method }) => method === "cancelCompaction").map(({ args }) => args);
}

/** Every value `attribute` takes on the page from now on, each element's at its insertion and at each change. */
function recordAttribute(attribute: string): string[] {
	const values: string[] = [];
	const read = (node: Node) => {
		if (!(node instanceof window.Element)) return;
		for (const element of [node, ...node.querySelectorAll(`[${attribute}]`)]) {
			const value = element.getAttribute(attribute);
			if (value !== null) values.push(value);
		}
	};
	new window.MutationObserver((records) => {
		for (const record of records)
			if (record.type === "attributes") read(record.target);
			else for (const node of record.addedNodes) read(node);
	}).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: [attribute] });
	return values;
}

/** The user rows' texts and placement. */
function userRows(): { align: string | null; label: string | null; sender: string | null; said: string }[] {
	return [...document.querySelectorAll("[data-transcript-user]")].map((row) => ({
		align: row.getAttribute("data-align"),
		label: row.getAttribute("aria-label"),
		sender: row.querySelector("[data-transcript-sender]")?.textContent ?? null,
		said: [...row.querySelectorAll("p")].map((p) => p.textContent).join(" "),
	}));
}

/** The note above message `row` (a queued run's), or `null`. */
function noteOf(row: Element | undefined): string | null {
	const note = row?.previousElementSibling;
	return note?.matches("[data-transcript-note]") === true ? note.textContent : null;
}

describe("the transcript on page stand-ins", () => {
	// Opus, round 1 (must 1): drawn without a composer, the transcript let go of the view after every render and lost
	// the live change committed with a new entry.
	it("without a composer, a running call committed with its entry shows running", async () => {
		(await world(`?session=${deploy}&composer=0`)).show();
		await present("[data-transcript-edge='start']");
		await probe().say({ from: READER, text: "before the call" }, context);
		const id = await probe().slot({ tool: "lookup", what: "sleep 1", status: "running", output: "x" }, context);
		const line = () => [...document.querySelectorAll<HTMLElement>("[data-transcript-activity]")].at(-1);
		// The run's line goes on while the call runs (its newest item the call's), quiet once it settled.
		await waitFor(() =>
			assert.ok(
				line()?.dataset.active !== undefined &&
					line()?.querySelector("[data-current]")?.textContent?.includes("sleep 1"),
				"the line goes on with the call's words",
			),
		);
		await probe().settle({ toolCall: id, result: "done" }, context);
		await waitFor(() => assert.equal(line()?.dataset.active, undefined, "quiet once settled"));
		assert.deepEqual(w!.page.errors, []);
	});

	// Opus, round 1 (should 3): "Start of conversation" showed before the view arrived, and for good for a key of no
	// conversation.
	it("shows a skeleton until the view arrives, never the start for a long conversation; a missing one says so", async () => {
		await world();
		await probe().seed({ from: READER, count: 120 }, context);
		const edges = recordAttribute("data-transcript-edge");
		w!.show();
		await present("[data-transcript-scroller] [data-row-key]");
		await present("[data-transcript-edge]");
		assert.ok(!edges.includes("start"), `never the start: ${edges.join(",")}`);
		await w!.close(context);
		(await world(`?session=${deploy}&conversation=99&composer=0`)).show();
		await present("[data-transcript-missing]");
		assert.deepEqual(w!.page.errors, []);
	});

	// Ramiz's 0aadb2233 and c6fedb0e8 (p3), ERNDL-1485: who sent a message is the input entry's author. The desktop's run
	// stays in the browser (the names by the real people list).
	it("draws the reader's own message at the end side named You, anyone else's at the start under its sender line", async () => {
		await world(undefined, { people: [party(leo, "Leo")], phone: true });
		const write = probe();
		await write.say({ from: READER, text: "mine" }, context);
		// Stored as "Leo (then)": the page shows Leo's name now, looked up by id.
		await write.say({ from: { kind: "person", person: leo, name: "Leo (then)" }, text: "from Leo" }, context);
		// Nobody of that id is here: the name the entry stored.
		await write.say(
			{ from: { kind: "person", person: ids.person("gone"), name: "Mara" }, text: "from Mara" },
			context,
		);
		const report = { kind: "subagent", conversation: ids.conversation("3"), name: "reviewer" } as const;
		await write.say({ from: { ...report, outcome: "answered" }, text: "looks fine" }, context);
		await write.say({ from: { ...report, outcome: "failed" }, text: "no model" }, context);
		await write.say(
			{ from: { kind: "agent", session: ids.session("s2"), name: "Deploy fix" }, text: "from a coordinator" },
			context,
		);
		// Durable's own input (a hook's continuation): no author.
		await write.say({ text: "continue" }, context);
		w!.show();
		await waitFor(() => assert.equal(userRows().length, 7, "the subagent's two reports are messages too"));
		await waitFor(() =>
			assert.ok(
				userRows().some((row) => row.sender === "Leo"),
				"Leo's name now",
			),
		);
		assert.deepEqual(
			userRows(),
			[
				{ align: "end", label: "You", sender: null, said: "mine" },
				{ align: "start", label: null, sender: "Leo", said: "from Leo" },
				{ align: "start", label: null, sender: "Mara", said: "from Mara" },
				{ align: "start", label: null, sender: "reviewer", said: "looks fine" },
				{ align: "start", label: null, sender: "reviewer · failed", said: "no model" },
				{ align: "start", label: null, sender: "Deploy fix", said: "from a coordinator" },
				{ align: "start", label: null, sender: "Agent", said: "continue" },
			],
			"each message by its sender, the sender block never shown",
		);
		const status = [...document.querySelectorAll("[data-transcript-user]")].map(
			(row) => row.querySelector("time")?.previousElementSibling !== null,
		);
		assert.deepEqual(
			status,
			[true, false, false, false, false, false, false],
			"the reader's own has the status room, nobody else's has it",
		);
		assert.equal(
			document.querySelectorAll('[data-transcript-sender="subagent"] svg, [data-transcript-sender="agent"] svg')
				.length,
			4,
			"a robot before each agent's name",
		);
		assert.equal(
			document.querySelectorAll("[data-transcript-agent-output] [data-transcript-markdown]").length,
			2,
			"a report's words as Markdown",
		);
		assert.deepEqual(w!.page.errors, []);
	});

	// Opus S2 and Astra's should, round 1: another plugin's message, which the transcript can't read, is someone's it
	// doesn't know, committed and queued alike (never the reader's, never the agent's).
	it("draws another plugin's message without a renderer as Someone's, committed and queued", async () => {
		await world();
		await probe().foreign({ text: "lunch?", queued: false }, context);
		await probe().busy({ on: true }, context);
		await probe().foreign({ text: "lunch, queued?", queued: true }, context);
		w!.show();
		await waitFor(() => assert.equal(userRows().length, 2));
		assert.deepEqual(
			userRows().map(({ align, label, sender }) => ({ align, label, sender })),
			[
				{ align: "start", label: null, sender: "Someone" },
				{ align: "start", label: null, sender: "Someone" },
			],
			"each by a person the transcript does not know",
		);
		assert.deepEqual(w!.page.errors, []);
	});

	it("draws a drawn input as its author's message, its body by its kind's renderer, committed and queued", async () => {
		await world();
		// A plugin's news: a person's would be the reader's here, where the page knows no reader.
		const ci = { kind: "plugin", plugin: ids.plugin("acme.ci"), name: "CI" } as const;
		await probe().drawn({ from: ci, note: "page", text: "picked a", queued: false }, context);
		await probe().busy({ on: true }, context);
		await probe().drawn({ from: ci, note: "page", text: "picked b", queued: true }, context);
		w!.show();
		await waitFor(() =>
			assert.equal(document.querySelectorAll("[data-transcript-drawn] [data-probe-note]").length, 2),
		);
		assert.deepEqual(
			[...document.querySelectorAll("[data-transcript-drawn] [data-probe-note]")].map((note) => note.textContent),
			["page: picked a", "page: picked b"],
			"the renderer gets the plugin's data, the author apart",
		);
		assert.deepEqual(
			[...document.querySelectorAll("[data-transcript-drawn] [data-probe-note]")].map((note) =>
				note.getAttribute("data-probe-placed"),
			),
			["yes", "no"],
			"the placed entry for the committed one, none for the queued one",
		);
		assert.deepEqual(
			userRows().map(({ align, sender }) => ({ align, sender })),
			[
				{ align: "start", sender: "CI" },
				{ align: "start", sender: "CI" },
			],
			"each by its author, from the harness's record",
		);
		assert.ok(
			noteOf([...document.querySelectorAll("[data-transcript-user]")].at(-1))?.includes("Queued"),
			"the queued one with its note above it",
		);
		assert.deepEqual(w!.page.errors, []);
	});

	// Ramiz's c6fedb0e8 (p3), ERNDL-1485: a run of queued messages is one sender's, queued the same way.
	it("puts one Queued note on each run of one sender queued the same way", async () => {
		await world();
		const leos = { kind: "person", person: leo, name: "Leo" } as const;
		await probe().busy({ on: true }, context);
		await probe().queue({ from: leos, text: "Leo one" }, context);
		await probe().queue({ from: leos, text: "Leo two" }, context);
		await probe().queue({ from: READER, text: "mine" }, context);
		w!.show();
		const rows = () =>
			[...document.querySelectorAll("[data-transcript-user]")].map((row) => ({
				said: [...row.querySelectorAll("p")].map((p) => p.textContent).join(" "),
				note: noteOf(row),
				align: row.getAttribute("data-align"),
			}));
		// Once the page knows its reader (`Me`): before, every person's message is the reader's.
		await waitFor(() => assert.equal(rows()[0]?.align, "start", "Leo's at the start"));
		assert.deepEqual(
			rows(),
			[
				{ said: "Leo one", note: null, align: "start" },
				{ said: "Leo two", note: "Queued (follow-up)", align: "start" },
				{ said: "mine", note: "Queued (follow-up)", align: "end" },
			],
			"a note above the last of each sender's run",
		);
		assert.deepEqual(w!.page.errors, []);
	});

	// Ramiz's 4d05188c9 (p3): the agent's answer is Markdown in an article of its own, never a Message; its foot is the
	// transcript's own.
	it("draws a finished answer as an article of its own, its foot Copy and Quote, then its time", async () => {
		await world();
		await probe().stream({ text: "Both builds pass now.", deltas: 1 }, context);
		w!.show();
		const answer = await present('[data-transcript-answer="final"]');
		const time = answer.querySelector("time");
		assert.equal(answer.tagName, "ARTICLE");
		assert.ok(
			!answer.hasAttribute("data-align") && !answer.hasAttribute("aria-roledescription"),
			"an answer is no Message",
		);
		assert.deepEqual(
			[...(time?.parentElement?.querySelectorAll("button, time") ?? [])].map(
				(e) => e.getAttribute("aria-label") ?? "time",
			),
			["Copy answer", "Quote", "time"],
			"the actions first, the time at the end",
		);
		assert.match(time?.textContent ?? "", /^\d{2}:\d{2}$/);
		assert.deepEqual(w!.page.errors, []);
	});

	it("draws a plugin's answer foot where it replaces AnswerFoot: the row its own, from the data and the copy piece", async () => {
		w = await transcriptWorld(
			{
				sessions: [{ session: deploy, name: "Deploy fix" }],
				query: `?session=${deploy}`,
				facets: [{ name: "transcript-answer-foot-replaced", facet: answerFootReplaced }],
			},
			context,
		);
		await probe().stream({ text: "Both builds pass now.", deltas: 1 }, context);
		w.show();
		const foot = await present('[data-transcript-answer="final"] [data-test-my-foot]');
		assert.equal(foot.dataset.testMarkdown, "Both builds pass now.");
		assert.equal(foot.dataset.testQuotes, "yes", "the host quotes: the plugin may offer it");
		assert.deepEqual(
			[...foot.querySelectorAll("button, time")].map((e) => e.getAttribute("aria-label") ?? "time"),
			["Copy answer", "time"],
			"Copy, then the time, no Quote",
		);
		assert.ok(document.querySelector("[data-transcript-answer-foot]") === null, "the built-in foot replaced");
		assert.deepEqual(w.page.errors, []);
	});

	it("while a conversation loads, a progress bar of question bubbles and answer lines", async () => {
		await world(`?session=${deploy}&other=${other}`, { more: [{ session: other, name: "Loading" }] });
		await probe().say({ from: READER, text: "first" }, context);
		w!.show();
		await present("[data-transcript-scroller] [data-row-key]");
		// The other conversation's hold is held back: it stays loading until released.
		w!.page.frames.gate(other);
		await w!.page.user.click(await present("[data-probe-switch]"));
		const loading = await present("[data-transcript-loading]");
		const skeleton = {
			role: loading.getAttribute("role"),
			label: loading.getAttribute("aria-label"),
			bubbles: loading.querySelectorAll("[data-align='end']").length,
			answers: [...loading.children].filter((e) => !e.hasAttribute("data-align")).length,
		};
		w!.page.frames.release();
		assert.deepEqual(
			skeleton,
			{ role: "progressbar", label: "Loading the conversation", bubbles: 3, answers: 3 },
			"the skeleton: a progress bar of three questions and answers",
		);
		await gone("[data-transcript-loading]");
		await present("[data-transcript-edge='start']");
		assert.deepEqual(w!.page.errors, []);
	});

	// Ramiz's 0aadb2233 (p3): a person's message on Elanor's Message.
	it("shows a message's quote as a short reference in plain text, its own words below it", async () => {
		await world();
		await probe().say(
			{ from: READER, text: "> The **build** failed on `main`.\n> See the log.\n\nWhy did it fail?" },
			context,
		);
		w!.show();
		const row = await present("[data-transcript-user]");
		await waitFor(() => assert.ok(row.textContent?.includes("Why did it fail?"), "the message drawn"));
		assert.deepEqual(
			[...row.querySelectorAll("[data-transcript-quoted]")].map((e) => e.textContent),
			["The build failed on main. See the log."],
			"the quote in plain text",
		);
		assert.deepEqual(
			[...row.querySelectorAll("p")].map((e) => e.textContent),
			["Why did it fail?"],
			"the message's own words",
		);
		assert.deepEqual(w!.page.errors, []);
	});

	// Astra, the c6fedb0e8 look: the code in a reply right after a quote showed as a second quote.
	it("the code in a reply right after a quote is the author's own, not a second quote", async () => {
		await world();
		const code = "```shell\n> logfile\n```";
		await probe().say({ from: READER, text: `> earlier suggestion\n${code}` }, context);
		w!.show();
		await present("[data-transcript-user] [data-transcript-quoted]");
		assert.deepEqual(
			{
				quotes: [...document.querySelectorAll("[data-transcript-quoted]")].map((e) => e.textContent),
				own: [...document.querySelectorAll("[data-transcript-user] p")].map((e) => e.textContent),
			},
			{ quotes: ["earlier suggestion"], own: [code] },
			"one quote, the code the author's",
		);
		assert.deepEqual(w!.page.errors, []);
	});

	// Ramiz's c6fedb0e8 (p3): the shared sender line, placed by any transcript.
	it("the sender line names a person, a subagent after its robot, another agent", async () => {
		(await world("?senders=1")).show();
		const rows = () => [...document.querySelectorAll("[data-probe-sender]")];
		// Each bubble once its sender line drew (the token's component, then its words).
		await waitFor(() =>
			assert.ok(
				rows().length === 6 && rows().every((row) => row.textContent?.replace("said", "") !== ""),
				"every sender line drawn",
			),
		);
		assert.deepEqual(
			rows().map((row) => {
				const robot = row.querySelector("svg");
				return {
					text: row.textContent?.replace("said", ""),
					robot: robot === null ? "none" : robot.getAttribute("aria-label"),
				};
			}),
			[
				{ text: "Leo", robot: "none" },
				{ text: "Someone", robot: "none" },
				{ text: "reviewer", robot: "Agent" },
				{ text: "scout · failed", robot: "Agent" },
				{ text: "Deploy fix", robot: "Agent" },
				{ text: "Agent", robot: null },
			],
		);
		assert.deepEqual(w!.page.errors, []);
	});

	// Opus, round 2 recheck (R1): a failed answer's row was an alert, announced every time it scrolled into the band.
	it("shows a failed answer as a notice with its reason, never an alert", async () => {
		await world();
		await probe().failed({ error: "the provider said no" }, context);
		w!.show();
		const notice = await present('[data-transcript] [data-notice="negative"]');
		await waitFor(() => assert.ok(notice.textContent?.includes("the provider said no"), "its reason"));
		assert.ok(document.querySelector("[data-transcript] [role=alert]") === null, "no alert inside the transcript");
		assert.deepEqual(w!.page.errors, []);
	});

	// Astra, round 1 (must 10): the bench's empty session shows its start and no answer.
	it("an empty conversation shows its start and no answer", async () => {
		(await world()).show();
		await present("[data-transcript-edge='start']");
		assert.ok(document.querySelector("[data-transcript-answer]") === null, "no answer");
		assert.deepEqual(w!.page.errors, []);
	});

	it("resolves a reference in another block on commit and on reopening history", async () => {
		await world();
		const url = "https://example.com/guide";
		const answer = { text: `See [guide][g].\n\n[g]: ${url}`, deltas: 1, startedAt: ids.epochMs(777) };
		await probe().stream({ ...answer, commit: false }, context);
		w!.show();
		await present('[data-transcript-answer="note"]');
		await probe().stream(answer, context);
		const href = () => document.querySelector('[data-transcript-answer="final"] a')?.getAttribute("href");
		await waitFor(() => assert.equal(href(), url, "resolved on commit"));
		// Reopened: a page loading the conversation's history anew, on the same conversations.
		const conversations = w!.conversations.get(deploy)!;
		await w!.page.close(context);
		w = undefined;
		const again = await transcriptWorld(
			{ sessions: [{ session: deploy, name: "Deploy fix", conversations }], query: `?session=${deploy}` },
			context,
		);
		try {
			again.show();
			await waitFor(() => assert.equal(href(), url, "resolved on reopening history"));
			assert.deepEqual(again.page.errors, []);
		} finally {
			await again.close(context);
			await conversations.close(context);
		}
	});

	it("a compaction is one marker, breathing while it runs; a stop is a marker at the start", async () => {
		(await world()).show();
		await present("[data-transcript-edge='start']");
		await probe().say({ from: READER, text: "tidy up" }, context);
		await probe().compaction({ step: "start" }, context);
		const marker = () => document.querySelector<HTMLElement>("[data-transcript-marker=compacted]");
		await waitFor(() =>
			assert.ok(
				marker()?.dataset.active !== undefined && marker()?.textContent?.includes("Compacting context"),
				"Compacting context, breathing",
			),
		);
		assert.equal(marker()?.dataset.placement, "center");
		const compacting = marker();
		await probe().compaction({ step: "end" }, context);
		await waitFor(() => assert.ok(marker()?.textContent?.includes("Context compacted"), "Context compacted"));
		await waitFor(() => assert.equal(marker()?.dataset.active, undefined, "still once over"));
		assert.ok(compacting !== null && marker() === compacting, "the same element");
		await probe().stopped({ text: "Half an answer" }, context);
		const stopped = await present("[data-transcript-marker=stopped]");
		await waitFor(() => assert.ok(stopped.textContent?.includes("Stopped"), "Stopped"));
		assert.equal(stopped.dataset.placement, "start");
		assert.deepEqual(w!.page.errors, []);
	});

	it("a running compaction's marker has Cancel for a reader with Stop, which cancels its task", async () => {
		(await world(undefined, { answers: ({ method }) => (method === "cancelCompaction" ? null : undefined) })).show();
		await present("[data-transcript-edge='start']");
		await probe().say({ from: READER, text: "tidy up" }, context);
		await probe().compaction({ step: "start" }, context);
		const cancel = await present("[data-transcript-marker=compacted] [data-transcript-cancel-compaction]");
		assert.equal(cancel.getAttribute("aria-label"), "Cancel compaction");
		assert.equal(cancel.textContent, "Cancel");
		await w!.page.user.click(cancel);
		// The probe's compaction runs as task 7.
		await waitFor(() => assert.deepEqual(cancelled(), [{ task: 7 }]));
		// Over before the cancel took: "Context compacted", nothing to cancel.
		await probe().compaction({ step: "end" }, context);
		await waitFor(() =>
			assert.ok(
				document.querySelector("[data-transcript-marker=compacted]")?.textContent?.includes("Context compacted"),
			),
		);
		await gone("[data-transcript-cancel-compaction]");
		assert.deepEqual(w!.page.errors, []);
	});

	it("a later task in the same marker gets a Cancel of its own, sent while the earlier task's cancel is out", async () => {
		const held = Promise.withResolvers<null>();
		try {
			const answers: StandInAnswers = ({ method, args }) => {
				if (method !== "cancelCompaction") return undefined;
				// Task 7's cancel held out; any other's answered at once.
				return (args as { task: number }).task === 7 ? held.promise : null;
			};
			(await world(undefined, { answers })).show();
			await present("[data-transcript-edge='start']");
			await probe().say({ from: READER, text: "tidy up" }, context);
			await probe().compaction({ step: "start" }, context);
			const first = await present("[data-transcript-marker=compacted] [data-transcript-cancel-compaction]");
			const marker = document.querySelector("[data-transcript-marker=compacted]");
			await w!.page.user.click(first);
			await waitFor(() => assert.deepEqual(cancelled(), [{ task: 7 }]));
			await probe().compaction({ step: "start", task: 8 }, context);
			await waitFor(() =>
				assert.ok(document.querySelector("[data-transcript-cancel-compaction]") !== first, "a new Cancel"),
			);
			assert.ok(document.querySelector("[data-transcript-marker=compacted]") === marker, "the same marker");
			await w!.page.user.click(document.querySelector<HTMLElement>("[data-transcript-cancel-compaction]")!);
			await waitFor(() => assert.deepEqual(cancelled(), [{ task: 7 }, { task: 8 }]));
			assert.deepEqual(w!.page.errors, []);
		} finally {
			// The page's close waits on the held call.
			held.resolve(null);
		}
	});

	it("a running compaction's marker has no Cancel for a reader without Stop", async () => {
		(await world(undefined, { ticks: ["read", "send"] })).show();
		await present("[data-transcript-edge='start']");
		await probe().say({ from: READER, text: "tidy up" }, context);
		await probe().compaction({ step: "start" }, context);
		await waitFor(() =>
			assert.ok(
				document.querySelector("[data-transcript-marker=compacted]")?.textContent?.includes("Compacting context"),
			),
		);
		assert.ok(document.querySelector("[data-transcript-cancel-compaction]") === null, "no Cancel without Stop");
		assert.deepEqual(w!.page.errors, []);
	});

	it("draws another plugin's entry kind with its renderer, and nothing for a kind none draws", async () => {
		await world();
		await probe().say({ from: READER, text: "hello" }, context);
		await probe().note({ from: "Leo", text: "lunch?" }, context);
		w!.show();
		const note = await present("[data-probe-note]");
		assert.equal(note.textContent, "Leo: lunch?");
		assert.ok(
			document.querySelector('[data-transcript-entry="probe.unknown"]') === null,
			"nothing for a kind none draws",
		);
		assert.deepEqual(w!.page.errors, []);
	});

	it("draws a chat message as its person's message, marked Chat", async () => {
		await world();
		await probe().chat({ from: { kind: "person", person: leo, name: "Leo" }, text: "lunch?" }, context);
		await probe().chat({ from: READER, text: "at noon" }, context);
		w!.show();
		await waitFor(() => assert.equal(document.querySelectorAll("[data-transcript-user]").length, 2));
		const [leos, own] = [...document.querySelectorAll("[data-transcript-user]")];
		assert.equal(leos?.getAttribute("data-transcript-user"), "person");
		assert.ok(leos?.textContent?.includes("Leo"), "under Leo's sender line");
		assert.ok(leos?.textContent?.includes("lunch?"));
		assert.ok(leos?.textContent?.includes("Chat"), "marked Chat");
		assert.equal(own?.getAttribute("data-transcript-user"), "own");
		assert.deepEqual(w!.page.errors, []);
	});

	it("tool cards: a contributed card's words and result, the generic words for the rest; a result's live fields, then settled ones", async () => {
		await world();
		const write = probe();
		await write.call({ tool: "probe_tool", what: "the sky", result: "blue" }, context);
		await write.call({ tool: "lookup", what: "ls -la", result: "a\nb" }, context);
		await write.call({ tool: "lookup", what: "make", result: "", isError: true, code: "interrupted" }, context);
		await write.stream({ text: "Looked.", deltas: 1 }, context);
		w!.show();
		const first = await present("[data-probe-result]");
		assert.equal(first.textContent, "done: blue");
		// The probe's result in place splits the run: its own line, then the generic words for a tool without a card,
		// the interrupted call counted as failed.
		await waitFor(() =>
			assert.deepEqual(
				[...document.querySelectorAll("[data-transcript-activity] [data-current]")].map((each) => each.textContent),
				["Probed once, 1 step", "Used lookup 2 times, 2 steps, 1 failed"],
			),
		);
		const current = () =>
			[...document.querySelectorAll("[data-transcript-activity]")].at(-1)?.querySelector("[data-current]")
				?.textContent ?? "";
		const running = await write.slot(
			{ tool: "lookup", what: "sleep 9", status: "running", output: "first line" },
			context,
		);
		await waitFor(() => assert.ok(current().includes("lookup sleep 9"), "the running call's words"));
		await write.settle({ toolCall: running, result: "slept" }, context);
		// A probe call shown in place: its result right after it, live from its slot, then from its result.
		const result = (said: string) =>
			waitFor(() =>
				assert.ok(
					[...document.querySelectorAll("[data-probe-result]")].some((e) => e.textContent === said),
					`a result saying ${said}`,
				),
			);
		const id = await write.slot(
			{ tool: "probe_tool", what: "in place", status: "running", output: "first line" },
			context,
		);
		await result("running: first line");
		await write.settle({ toolCall: id, result: "all done" }, context);
		await result("done: all done");
		await write.slot({ tool: "probe_tool", what: "in place", status: "waiting", output: "" }, context);
		await result("parked: ");
		await write.busy({ on: false }, context);
		assert.deepEqual(w!.page.errors, []);
	});

	it("a call's result shows outside its run's line, in place right after the call: nothing after the answer", async () => {
		await world();
		const write = probe();
		await write.say({ from: READER, text: "probe twice" }, context);
		await write.call({ tool: "probe_tool", what: "the sky", result: "one" }, context);
		await write.call({ tool: "probe_tool", what: "in place", result: "two" }, context);
		await write.call({ tool: "bash", what: "ls", result: "a" }, context);
		await write.stream({ text: "Probed twice.", deltas: 1 }, context);
		w!.show();
		await waitFor(() => assert.equal(document.querySelectorAll("[data-probe-result]").length, 2));
		// The rows in order, each by what it shows: the result in place splits the run's line around it.
		const rows = [...document.querySelectorAll("[data-transcript-scroller] [data-row-key]")].flatMap((row) =>
			row.querySelector("[data-transcript-results]") !== null
				? [`results: ${row.textContent}`]
				: row.querySelector("[data-transcript-activity]") !== null
					? ["line"]
					: row.querySelector("[data-transcript-answer]") !== null
						? ["answer"]
						: row.querySelector("[data-transcript-user]") !== null
							? ["message"]
							: [],
		);
		// Each call on its line, its result in place right after it; the answer last.
		assert.deepEqual(rows, ["message", "line", "results: done: one", "line", "results: done: two", "line", "answer"]);
		assert.ok(
			document.querySelector("[data-transcript-activity] [data-probe-result]") === null,
			"no result inside a line",
		);
		assert.deepEqual(w!.page.errors, []);
	});
});
