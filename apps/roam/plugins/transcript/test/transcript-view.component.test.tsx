// The transcript in Chromium (`transcript-view.tsx` and its rows, `transcript-page.tsx`: the probe's page on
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
// setting, the production build's renders and the real link's timing stay in the full app: `transcript-view.test.ts`
// (ERNDL-1768).

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Request, sessionOf } from "@earendil-works/pi-roam/v1";
import { AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, PHONE, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { heldProbe } from "../../../test/held-probe.ts";
import answerFootReplaced from "../../../test/plugins/transcript-answer-foot-replaced/web.tsx";
import { gone, present } from "../../../test/world-page.tsx";
import { transcriptPage } from "./transcript-page.tsx";

it("renders committed replies and neutral request status even with the ask refused, and defers queued system replies", async () => {
	const world = await transcriptPage({ name: "Deploy fix", builtIns: ["things", "translations"] }, async () => ({}));
	const probe = await world.probe();
	const queued = await probe.queueReplies({}, context);
	await probe.foreign({ text: "Ordinary queued input", queued: true }, context);
	world.show();
	await world.page.screen.findByText("Agent sent a request");
	await world.page.screen.findByText("Ordinary queued input");
	// The server has no request with that id. Wait out its refusal: the placeholder alone also shows while loading.
	await world.page.loaded();
	assert.ok(
		world.page.frames
			.holds()
			.some((f) => f.contract === Request.name && JSON.parse(f.params).request === "request-only-on-disk"),
	);
	assert.equal(world.page.calls.log.filter((call) => call.contract === Request.name).length, 0, "no Read grant");
	assert.ok(document.querySelector('[data-transcript-entry="pi.things.reply"]') === null);
	assert.ok(document.querySelector('[data-transcript-entry="pi.things.request-status"]') === null);
	assert.doesNotMatch(document.body.textContent!, /serverOnly|Tuesday|only-on-disk/);

	await probe.placeReplies(queued, context);
	const answer = await world.page.screen.findByText("<em>Tuesday</em>");
	assert.ok(answer.querySelector("em") === null);
	await world.page.screen.findByText("Question declined");
	await world.page.screen.findByText("Request resolved");
	await world.page.loaded();
	assert.equal(world.page.screen.getAllByText("Question reply").length, 2, "readable and malformed reply labels");
	assert.equal(world.page.screen.getAllByText("Agent sent a request").length, 2, "refused and malformed asks");
	assert.equal(document.querySelectorAll('[data-transcript-entry="pi.things.reply"]').length, 3);
	assert.doesNotMatch(document.body.textContent!, /serverOnly|only-on-disk/);
	assert.ok(answer.closest("[data-transcript-user]") === null, "the reply has no attributed sender");
	world.page.setLanguage("de");
	await world.page.screen.findByText("Anfrage erledigt");
});

/** The transcript probe on Deploy fix, the worker's writer and the reader. */
async function world({
	phone = false,
	as = "participant",
	query = "",
	foot = false,
	leo = false,
	second = false,
}: {
	phone?: boolean;
	as?: "participant" | "viewer";
	query?: string;
	foot?: boolean;
	leo?: boolean;
	second?: boolean;
} = {}) {
	const world = await transcriptPage(
		{
			name: "Deploy fix",
			as,
			...(phone ? { viewport: PHONE } : {}),
			facets: foot ? [{ name: "transcript-answer-foot-replaced", facet: answerFootReplaced }] : [],
		},
		async ({ someone, role, place, team }, session) => {
			const person = leo ? await someone("Leo") : undefined;
			if (person !== undefined) await role(session, "viewer", { person });
			return { person, other: second ? sessionOf(await place("Loading", team, SessionWorkspace)) : undefined };
		},
	);
	if (query !== "" || world.other !== undefined)
		history.replaceState(
			history.state,
			"",
			`/probe?session=${world.session}&${world.other === undefined ? query : `other=${world.other}`}`,
		);
	return { ...world, write: await world.probe() };
}

/** The arguments of the page's `cancelCompaction` calls so far, in order. */
function cancelled(page: ComponentPage): unknown[] {
	return page.calls.log.filter(({ method }) => method === "cancelCompaction").map(({ args }) => args[0]);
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

/** The note in message `row`'s bubble (a queued run's), or `null`. */
function noteOf(row: Element | undefined): string | null {
	return row?.querySelector("[data-transcript-note]")?.textContent ?? null;
}

describe("the transcript", () => {
	// Opus, round 1 (must 1): drawn without a composer, the transcript let go of the view after every render and lost
	// the live change committed with a new entry.
	it("without a composer, a running call committed with its entry shows running", async () => {
		const w = await world({ query: "composer=0" });
		w.show();
		await present("[data-transcript-edge='start']");
		await w.write.say({ from: w.reader, text: "before the call" }, context);
		const id = await w.write.slot({ tool: "lookup", what: "sleep 1", status: "running", output: "x" }, context);
		const line = () => [...document.querySelectorAll<HTMLElement>("[data-transcript-activity]")].at(-1);
		// The run's line goes on while the call runs (its newest item the call's), quiet once it settled.
		await waitFor(() =>
			assert.ok(
				line()?.dataset.active !== undefined &&
					line()?.querySelector("[data-current]")?.textContent?.includes("sleep 1"),
				"the line goes on with the call's words",
			),
		);
		await w.write.settle({ toolCall: id, result: "done" }, context);
		await waitFor(() => assert.equal(line()?.dataset.active, undefined, "quiet once settled"));
	});

	// Opus, round 1 (should 3): "Start of conversation" showed before the view arrived, and for good for a key of no
	// conversation.
	it("shows a skeleton until the view arrives, never the start for a long conversation; a missing one says so", async () => {
		const w = await world();
		await w.write.seed({ from: w.reader, count: 120 }, context);
		const edges = recordAttribute("data-transcript-edge");
		w.show();
		await present("[data-transcript-scroller] [data-row-key]");
		await present("[data-transcript-edge]");
		assert.ok(!edges.includes("start"), `never the start: ${edges.join(",")}`);
		w.page.render(null);
		await gone("[data-transcript-scroller]");
		history.replaceState(history.state, "", `/probe?session=${w.session}&conversation=99&composer=0`);
		w.show();
		await present("[data-transcript-missing]");
	});

	// Ramiz's 0aadb2233 and c6fedb0e8 (p3), ERNDL-1485: who sent a message is the input entry's author. The desktop’s run
	// stays in the full app.
	it("draws the reader's own message at the end side named You, anyone else's at the start under its sender line", async () => {
		const w = await world({ phone: true, leo: true });
		const { write } = w;
		await write.say({ from: w.reader, text: "mine" }, context);
		// Stored as "Leo (then)": the page shows Leo's name now, looked up by id.
		await write.say({ from: { kind: "person", person: w.person!, name: "Leo (then)" }, text: "from Leo" }, context);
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
		w.show();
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
	});

	// Opus S2 and Astra's should, round 1: another plugin's message, which the transcript can't read, is someone's it
	// doesn't know, committed and queued alike (never the reader's, never the agent's).
	it("draws another plugin's message without a renderer as Someone's, committed and queued", async () => {
		const w = await world();
		await w.write.foreign({ text: "lunch?", queued: false }, context);
		await w.write.busy({ on: true }, context);
		await w.write.foreign({ text: "lunch, queued?", queued: true }, context);
		w.show();
		await waitFor(() => assert.equal(userRows().length, 2));
		assert.deepEqual(
			userRows().map(({ align, label, sender }) => ({ align, label, sender })),
			[
				{ align: "start", label: null, sender: "Someone" },
				{ align: "start", label: null, sender: "Someone" },
			],
			"each by a person the transcript does not know",
		);
	});

	it("draws a drawn input as its author's message, its body by its kind's renderer, committed and queued", async () => {
		const w = await world();
		// A plugin's news: a person's would be the reader's here, where the page knows no reader.
		const ci = { kind: "plugin", plugin: ids.plugin("acme.ci"), name: "CI" } as const;
		await w.write.drawn({ from: ci, note: "page", text: "picked a", queued: false }, context);
		await w.write.busy({ on: true }, context);
		await w.write.drawn({ from: ci, note: "page", text: "picked b", queued: true }, context);
		w.show();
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
			"the queued one with its note",
		);
	});

	// Ramiz's c6fedb0e8 (p3), ERNDL-1485: a run of queued messages is one sender's, queued the same way.
	it("puts one Queued note on each run of one sender queued the same way", async () => {
		const w = await world({ leo: true });
		const leos = { kind: "person", person: w.person!, name: "Leo" } as const;
		await w.write.busy({ on: true }, context);
		await w.write.queue({ from: leos, text: "Leo one" }, context);
		await w.write.queue({ from: leos, text: "Leo two" }, context);
		await w.write.queue({ from: w.reader, text: "mine" }, context);
		w.show();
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
			"a note at the end of each sender's run",
		);
	});

	// Ramiz's 4d05188c9 (p3): the agent's answer is Markdown in an article of its own, never a Message; its foot is the
	// transcript's own.
	it("draws a finished answer as an article of its own, its foot Copy and Quote, then its time", async () => {
		const w = await world();
		await w.write.stream({ text: "Both builds pass now.", deltas: 1 }, context);
		w.show();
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
	});

	// WebKit: a foot appears a few frames after the run ends, once the last letter shows.
	it("keeps the reader's row through the last letter and the answer's foot", async (t) => {
		const w = await world();
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		await w.write.seed({ count: 48, from: w.reader }, context);
		await w.write.say({ text: "What moved?", from: w.reader }, context);
		w.show();
		const list = await present("[data-transcript-scroller][data-reversed]");
		const startedAt = ids.epochMs(Date.now());
		await w.write.stream({ text: "The theme", startedAt, deltas: 1, commit: false }, context);
		await present("[data-transcript-answer] [data-revealing]");
		list.dispatchEvent(new Event("touchstart"));
		list.dispatchEvent(new WheelEvent("wheel", { deltaY: -600 }));
		list.scrollTop = -600;
		list.dispatchEvent(new Event("scroll"));
		const row = [...list.querySelectorAll("[data-row-key]")].find(
			(element) => element.getBoundingClientRect().bottom > list.getBoundingClientRect().top,
		)!;
		const before = row.getBoundingClientRect().top;
		const text = "The theme moved to src/ui/, so I pointed the import there. ".repeat(12);
		await w.write.stream({ text, startedAt, deltas: 1 }, context);
		await waitFor(() => {
			const last = [...list.querySelectorAll("[data-transcript-answer]")].at(-1);
			assert.ok(
				last?.textContent?.includes("pointed the import") && last.querySelector("[data-transcript-answer-foot]"),
			);
		});
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		assert.equal(list.scrollTop, -600);
		assert.ok(Math.abs(row.getBoundingClientRect().top - before) < 1, "still reading the same row");
		list.dispatchEvent(new Event("touchend"));
	});

	it("draws a plugin's answer foot where it replaces AnswerFoot: the row its own, from the data and the copy piece", async () => {
		const w = await world({ foot: true });
		await w.write.stream({ text: "Both builds pass now.", deltas: 1 }, context);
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
	});

	it("while a conversation loads, a progress bar of question bubbles and answer lines", async () => {
		const w = await world({ second: true });
		await w.write.say({ from: w.reader, text: "first" }, context);
		w.show();
		await present("[data-transcript-scroller] [data-row-key]");
		// The other conversation's hold is held back: it stays loading until released.
		await w.page.loaded();
		w.page.frames.gate(w.other!);
		await w.page.user.click(await present("[data-probe-switch]"));
		const loading = await present("[data-transcript-loading]");
		const skeleton = {
			role: loading.getAttribute("role"),
			label: loading.getAttribute("aria-label"),
			bubbles: loading.querySelectorAll("[data-align='end']").length,
			answers: [...loading.children].filter((e) => !e.hasAttribute("data-align")).length,
		};
		w.page.frames.release();
		assert.deepEqual(
			skeleton,
			{ role: "progressbar", label: "Loading the conversation…", bubbles: 3, answers: 3 },
			"the skeleton: a progress bar of three questions and answers",
		);
		await gone("[data-transcript-loading]");
		await present("[data-transcript-edge='start']");
	});

	// Ramiz's 0aadb2233 (p3): a person's message on Elanor's Message.
	it("shows a message's quote as a short reference in plain text, its own words below it", async () => {
		const w = await world();
		await w.write.say(
			{ from: w.reader, text: "> The **build** failed on `main`.\n> See the log.\n\nWhy did it fail?" },
			context,
		);
		w.show();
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
	});

	// Astra, the c6fedb0e8 look: the code in a reply right after a quote showed as a second quote.
	it("the code in a reply right after a quote is the author's own, not a second quote", async () => {
		const w = await world();
		const code = "```shell\n> logfile\n```";
		await w.write.say({ from: w.reader, text: `> earlier suggestion\n${code}` }, context);
		w.show();
		await present("[data-transcript-user] [data-transcript-quoted]");
		assert.deepEqual(
			{
				quotes: [...document.querySelectorAll("[data-transcript-quoted]")].map((e) => e.textContent),
				own: [...document.querySelectorAll("[data-transcript-user] p")].map((e) => e.textContent),
			},
			{ quotes: ["earlier suggestion"], own: [code] },
			"one quote, the code the author's",
		);
	});

	// Ramiz's c6fedb0e8 (p3): the shared sender line, placed by any transcript.
	it("the sender line names a person, a subagent after its robot, another agent", async () => {
		const w = await transcriptPage({ name: "Deploy fix" }, async () => ({}));
		history.replaceState(history.state, "", "/probe?senders=1");
		w.show();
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
	});

	// Opus, round 2 recheck (R1): a failed answer's row was an alert, announced every time it scrolled into the band.
	it("shows a failed answer as a notice with its reason, never an alert", async () => {
		const w = await world();
		await w.write.failed({ error: "the provider said no" }, context);
		w.show();
		const notice = await present('[data-transcript] [data-notice="negative"]');
		await waitFor(() => assert.ok(notice.textContent?.includes("the provider said no"), "its reason"));
		assert.ok(document.querySelector("[data-transcript] [role=alert]") === null, "no alert inside the transcript");
	});

	// Astra, round 1 (must 10): the bench's empty session shows its start and no answer.
	it("an empty conversation shows its start and no answer", async () => {
		const w = await world();
		w.show();
		await present("[data-transcript-edge='start']");
		assert.ok(document.querySelector("[data-transcript-answer]") === null, "no answer");
	});

	it("resolves a reference in another block on commit and on reopening history", async () => {
		const w = await world();
		const url = "https://example.com/guide";
		const answer = { text: `See [guide][g].\n\n[g]: ${url}`, deltas: 1, startedAt: ids.epochMs(777) };
		await w.write.stream({ ...answer, commit: false }, context);
		w.show();
		await present('[data-transcript-answer="note"]');
		await w.write.stream(answer, context);
		const href = () => document.querySelector('[data-transcript-answer="final"] a')?.getAttribute("href");
		await waitFor(() => assert.equal(href(), url, "resolved on commit"));
		// Release the feed, then reopen the same history through a new reference. ConversationModels keys by feed.view.
		const held = heldProbe(w.page.host);
		const feeds = () => w.page.frames.holds().filter((f) => f.contract === AgentConversation.name);
		const old = feeds()[0]!.id;
		w.page.render(null);
		await gone("[data-transcript-scroller]");
		await waitFor(() => {
			held.drain();
			assert.equal(
				held.state(AgentConversation, { session: w.session, conversation: ROOT_CONVERSATION }),
				undefined,
			);
			assert.ok(w.page.frames.sent().some((f) => f.kind === "release" && f.id === old));
		});
		w.show();
		await waitFor(() => assert.equal(href(), url, "resolved on reopening history"));
		assert.equal(feeds().length, 2);
		assert.notEqual(feeds()[1]!.id, old);
	});

	it("a compaction is one marker, breathing while it runs; a stop is a marker at the start", async () => {
		const w = await world();
		w.show();
		await present("[data-transcript-edge='start']");
		await w.write.say({ from: w.reader, text: "tidy up" }, context);
		await w.write.compaction({ step: "start" }, context);
		const marker = () => document.querySelector<HTMLElement>("[data-transcript-marker=compacted]");
		await waitFor(() =>
			assert.ok(
				marker()?.dataset.active !== undefined && marker()?.textContent?.includes("Compacting context"),
				"Compacting context, breathing",
			),
		);
		assert.equal(marker()?.dataset.placement, "center");
		const compacting = marker();
		await w.write.compaction({ step: "end" }, context);
		await waitFor(() => assert.ok(marker()?.textContent?.includes("Context compacted"), "Context compacted"));
		await waitFor(() => assert.equal(marker()?.dataset.active, undefined, "still once over"));
		assert.ok(compacting !== null && marker() === compacting, "the same element");
		await w.write.stopped({ text: "Half an answer" }, context);
		const stopped = await present("[data-transcript-marker=stopped]");
		await waitFor(() => assert.ok(stopped.textContent?.includes("Stopped"), "Stopped"));
		assert.equal(stopped.dataset.placement, "start");
	});

	it("a running compaction's marker has Cancel for a reader with Stop, which cancels its task", async () => {
		const w = await world();
		w.show();
		await present("[data-transcript-edge='start']");
		await w.write.say({ from: w.reader, text: "tidy up" }, context);
		await w.write.compaction({ step: "start" }, context);
		const cancel = await present("[data-transcript-marker=compacted] [data-transcript-cancel-compaction]");
		assert.equal(cancel.getAttribute("aria-label"), "Cancel compaction");
		assert.equal(cancel.textContent, "Cancel");
		await w.page.user.click(cancel);
		// The probe's compaction runs as task 7.
		await waitFor(() => assert.deepEqual(cancelled(w.page), [{ task: 7 }]));
		// Over before the cancel took: "Context compacted", nothing to cancel.
		await w.write.compaction({ step: "end" }, context);
		await waitFor(() =>
			assert.ok(
				document.querySelector("[data-transcript-marker=compacted]")?.textContent?.includes("Context compacted"),
			),
		);
		await gone("[data-transcript-cancel-compaction]");
	});

	it("a later task in the same marker gets a Cancel of its own, sent while the earlier task's cancel is out", async () => {
		const w = await world();
		const held = w.page.calls.hold(AgentConversation, "cancelCompaction");
		w.show();
		await present("[data-transcript-edge='start']");
		await w.write.say({ from: w.reader, text: "tidy up" }, context);
		await w.write.compaction({ step: "start" }, context);
		const first = await present("[data-transcript-marker=compacted] [data-transcript-cancel-compaction]");
		const marker = document.querySelector("[data-transcript-marker=compacted]");
		await w.page.user.click(first);
		await waitFor(() => assert.deepEqual(cancelled(w.page), [{ task: 7 }]));
		await w.write.compaction({ step: "start", task: 8 }, context);
		const next = await waitFor(() => {
			const cancel = document.querySelector<HTMLElement>("[data-transcript-cancel-compaction]");
			assert.ok(cancel !== null && cancel !== first, "a new Cancel");
			return cancel;
		});
		assert.ok(document.querySelector("[data-transcript-marker=compacted]") === marker, "the same marker");
		await w.page.user.click(next);
		await waitFor(() => assert.deepEqual(cancelled(w.page), [{ task: 7 }, { task: 8 }]));
		await held.made;
		held.release();
		await w.page.loaded();
	});

	it("a running compaction's marker has no Cancel for a reader without Stop", async () => {
		// Send and Stop come together from Participant on. A Viewer reads without Stop.
		const w = await world({ as: "viewer" });
		w.show();
		await present("[data-transcript-edge='start']");
		await w.write.say({ from: w.reader, text: "tidy up" }, context);
		await w.write.compaction({ step: "start" }, context);
		await waitFor(() =>
			assert.ok(
				document.querySelector("[data-transcript-marker=compacted]")?.textContent?.includes("Compacting context"),
			),
		);
		await w.page.loaded();
		assert.ok(document.querySelector("[data-transcript-cancel-compaction]") === null, "no Cancel without Stop");
	});

	it("draws another plugin's entry kind with its renderer, and nothing for a kind none draws", async () => {
		const w = await world();
		await w.write.say({ from: w.reader, text: "hello" }, context);
		await w.write.note({ from: "Leo", text: "lunch?" }, context);
		w.show();
		const note = await present("[data-probe-note]");
		assert.equal(note.textContent, "Leo: lunch?");
		assert.ok(
			document.querySelector('[data-transcript-entry="probe.unknown"]') === null,
			"nothing for a kind none draws",
		);
	});

	it("draws a chat message as its person's message, marked Chat", async () => {
		const w = await world({ leo: true });
		await w.write.chat({ from: { kind: "person", person: w.person!, name: "Leo" }, text: "lunch?" }, context);
		await w.write.chat({ from: w.reader, text: "at noon" }, context);
		w.show();
		await waitFor(() => assert.equal(document.querySelectorAll("[data-transcript-user]").length, 2));
		// Until Me arrives the transcript draws both as the reader's.
		await w.page.loaded();
		const [leos, own] = [...document.querySelectorAll("[data-transcript-user]")];
		assert.equal(leos?.getAttribute("data-transcript-user"), "person");
		assert.ok(leos?.textContent?.includes("Leo"), "under Leo's sender line");
		assert.ok(leos?.textContent?.includes("lunch?"));
		assert.ok(leos?.textContent?.includes("Chat"), "marked Chat");
		assert.equal(own?.getAttribute("data-transcript-user"), "own");
	});

	it("tool cards: a contributed card's words and result, the generic words for the rest; a result's live fields, then settled ones", async () => {
		const w = await world();
		const { write } = w;
		await write.call({ tool: "probe_tool", what: "the sky", result: "blue" }, context);
		await write.call({ tool: "lookup", what: "ls -la", result: "a\nb" }, context);
		await write.call({ tool: "lookup", what: "make", result: "", isError: true, code: "interrupted" }, context);
		await write.stream({ text: "Looked.", deltas: 1 }, context);
		w.show();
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
	});

	it("a call's result shows outside its run's line, in place right after the call: nothing after the answer", async () => {
		const w = await world();
		const { write } = w;
		await write.say({ from: w.reader, text: "probe twice" }, context);
		await write.call({ tool: "probe_tool", what: "the sky", result: "one" }, context);
		await write.call({ tool: "probe_tool", what: "in place", result: "two" }, context);
		await write.call({ tool: "bash", what: "ls", result: "a" }, context);
		await write.stream({ text: "Probed twice.", deltas: 1 }, context);
		w.show();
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
	});
});
