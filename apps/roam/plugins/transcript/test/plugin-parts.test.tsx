// The places in the transcript where a plugin's component draws, on the probe's page over a real session: `RunHead`
// above each run of the agent, `MessageFoot` under a stored message, `RunLine` in place of a run's line. Each is drawn,
// where its contract says and with what its props promise, and nothing of them is there without a plugin. Which rows
// begin a run is `rows.test.ts`'s, what a run holds `run-source.test.ts`'s.

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useSyncExternalStore } from "react";
import { absent, present } from "../../../test/world-page.tsx";
import {
	MessageFoot,
	type MessageFootProps,
	RunHead,
	type RunHeadProps,
	RunLine,
	type RunLineProps,
} from "../contract.web.ts";
import { transcriptPage } from "./transcript-page.tsx";

/** The probe's page on a session, with `components` as a plugin contributes them. */
async function world(components: NonNullable<ComponentPageOptions["components"]> = []) {
	const world = await transcriptPage({ name: "Deploy fix", components }, async () => ({}));
	return { ...world, write: await world.probe() };
}

/** The rows drawn, in order: a run's head by its words, any other row by the kind its key starts with. */
const rows = () =>
	[...document.querySelectorAll<HTMLElement>("[data-transcript-scroller] [data-row-key]")].map(
		(row) => row.querySelector("[data-test-head]")?.textContent ?? row.dataset.rowKey!.split(":")[0]!,
	);

const Head = ({ after }: RunHeadProps) => <p data-test-head="">{`after ${after}`}</p>;

const Foot = ({ entry }: MessageFootProps) => <small data-test-foot={entry}>foot</small>;

/** A run as its steps' words, on an element of its own. */
function Steps({ run, root }: RunLineProps) {
	const { working, steps } = useSyncExternalStore(run.subscribe, run.get);
	const words = steps.map((step) =>
		step.kind === "call"
			? `${step.call.name} ${step.call.status}: ${step.call.output}`
			: `${step.kind}: ${step.text}`,
	);
	return (
		<div ref={root} data-test-run="">
			{[working ? "working" : "over", ...words].join(" | ")}
		</div>
	);
}

describe("a plugin's parts of the transcript", () => {
	it("are not there without a plugin: no row above a run, nothing under a message, the built-in line", async () => {
		const { write, reader, show, page } = await world();
		await write.say({ from: reader, text: "look" }, context);
		await write.call({ tool: "lookup", what: "ls", result: "a" }, context);
		await write.stream({ text: "Looked.", deltas: 1 }, context);
		show();
		await present('[data-transcript-answer="final"]');
		await page.loaded();
		assert.deepEqual(rows(), ["edge", "e", "act", "a"]);
		assert.equal(document.querySelector("[data-transcript-user]")?.childElementCount, 1, "the bubble alone");
		assert.equal(document.querySelectorAll("[data-transcript-activity]").length, 1);
	});

	it("RunHead: a row above each run, given what the run follows, the same element once the answer is stored", async () => {
		const { write, reader, show, page } = await world([
			componentOf(RunHead, Head),
			componentOf(MessageFoot, Foot), // tells the messages' entries
		]);
		const answer = { text: "Looked.", deltas: 1, startedAt: ids.epochMs(777) };
		await write.say({ from: reader, text: "look" }, context);
		await write.stream({ ...answer, commit: false }, context);
		show();
		await present('[data-transcript-answer="note"]');
		const first = await present("[data-test-head]");
		await write.stream(answer, context);
		await present('[data-transcript-answer="final"]');
		await write.say({ from: reader, text: "again" }, context);
		await write.stream({ text: "Looked again.", deltas: 1 }, context);
		await waitFor(() => assert.equal(document.querySelectorAll('[data-transcript-answer="final"]').length, 2));
		await page.loaded();
		const [one, two] = [...document.querySelectorAll<HTMLElement>("[data-test-foot]")].map((e) => e.dataset.testFoot);
		assert.deepEqual(rows(), ["edge", "e", `after ${one}`, "a", "e", `after ${two}`, "a"]);
		assert.ok(document.querySelector("[data-test-head]") === first, "mounted once for its run");
	});

	it("RunHead: a plugin that draws nothing above a run leaves no gap", async () => {
		const { write, reader, show, page } = await world([componentOf(RunHead, () => null)]);
		await write.say({ from: reader, text: "look" }, context);
		await write.stream({ text: "Looked.", deltas: 1 }, context);
		show();
		await present('[data-transcript-answer="final"]');
		await page.loaded();
		assert.equal((await present('[data-row-key^="head:"]')).getBoundingClientRect().height, 0);
	});

	it("MessageFoot: below every stored message on its bubble's side, whoever sent it, none under a queued one", async () => {
		const { write, reader, show, page } = await world([componentOf(MessageFoot, Foot)]);
		const ci = { kind: "plugin", plugin: ids.plugin("acme.ci"), name: "CI" } as const;
		await write.say({ from: reader, text: "look" }, context);
		await write.chat({ from: reader, text: "at noon" }, context);
		await write.drawn({ from: ci, note: "page", text: "build failed", queued: false }, context);
		await write.foreign({ text: "x".repeat(300), queued: false }, context); // another plugin's, without a renderer
		await write.busy({ on: true }, context);
		await write.queue({ from: reader, text: "and then" }, context);
		show();
		await waitFor(() => assert.equal(document.querySelectorAll("[data-transcript-user]").length, 5));
		await page.loaded();
		/** Each message's foot: whether it is below the bubble, and which of the bubble's sides it ends at. */
		const feet = () =>
			[...document.querySelectorAll("[data-transcript-user]")].map((message) => {
				const bubble = message.firstElementChild!.getBoundingClientRect();
				const foot = message.querySelector("[data-test-foot]")?.getBoundingClientRect();
				if (foot === undefined) return "none";
				const side =
					Math.abs(foot.right - bubble.right) < 1
						? "end"
						: Math.abs(foot.left - bubble.left) < 1
							? "start"
							: "off";
				return `${foot.top >= bubble.bottom ? "below" : "beside"} ${side}`;
			});
		assert.deepEqual(feet(), ["below end", "below end", "below start", "below start", "none"], "on a desktop");
		await page.setViewport(PHONE);
		await waitFor(() => assert.ok(matchMedia("(width < 48rem)").matches));
		assert.deepEqual(feet(), ["below end", "below end", "below start", "below start", "none"], "on a phone");
	});

	it("MessageFoot: is told who sent the message, one object for each, none where the entry names nobody", async () => {
		const given = new Map<number, Set<MessageFootProps["author"]>>();
		const { write, reader, show, page } = await world([
			componentOf(MessageFoot, ({ entry, author }) => {
				given.set(entry, (given.get(entry) ?? new Set()).add(author));
				return <small data-test-foot="">{author?.name ?? "nobody"}</small>;
			}),
		]);
		const mara = { kind: "person", person: ids.person("gone"), name: "Mara" } as const;
		const reviewer = {
			kind: "subagent",
			conversation: ids.conversation("3"),
			name: "reviewer",
			outcome: "answered",
		} as const;
		const ci = { kind: "plugin", plugin: ids.plugin("acme.ci"), name: "CI" } as const;
		await write.say({ from: reader, text: "look" }, context);
		await write.say({ from: mara, text: "look here" }, context);
		await write.chat({ from: mara, text: "at noon" }, context);
		await write.say({ from: reviewer, text: "looks fine" }, context);
		await write.drawn({ from: ci, note: "page", text: "build failed", queued: false }, context);
		await write.say({ text: "continue" }, context); // Durable's own
		await write.foreign({ text: "lunch?", queued: false }, context); // another plugin's kind
		show();
		await waitFor(() => assert.equal(document.querySelectorAll("[data-test-foot]").length, 7));
		await page.loaded();
		assert.deepEqual(
			[...given].sort(([one], [other]) => one - other).map(([, authors]) => [...authors]),
			[[reader], [mara], [mara], [reviewer], [ci], [undefined], [undefined]],
		);
	});

	it("MessageFoot: a long word under the reader's own message stays on a phone's screen", async () => {
		const { write, reader, show, page } = await world([
			componentOf(MessageFoot, () => <small data-test-foot="">{"x".repeat(300)}</small>),
		]);
		await write.say({ from: reader, text: "look" }, context);
		show();
		await page.setViewport(PHONE);
		await waitFor(() => assert.ok(matchMedia("(width < 48rem)").matches));
		assert.ok((await present("[data-test-foot]")).getBoundingClientRect().left >= 0);
	});

	it("RunLine: an answer fades in over a plugin's waiting line, not over one that showed a thought", async () => {
		const { write, reader, show } = await world([componentOf(RunLine, Steps, { replaces: true })]);
		await write.say({ from: reader, text: "look" }, context);
		await write.busy({ on: true }, context);
		show();
		const said = (words: string) =>
			waitFor(() => assert.equal(document.querySelector("[data-test-run]")?.textContent, words));
		await said("working");
		await write.stream({ text: "Here.", deltas: 1, startedAt: ids.epochMs(777), commit: true }, context);
		await present('[data-transcript-answer="final"][data-handover]');
		await write.say({ from: reader, text: "again" }, context);
		await write.busy({ on: true }, context);
		await said("working");
		await write.stream({ text: "", thinking: "Hm.", deltas: 1, startedAt: ids.epochMs(888), commit: false }, context);
		await said("working | thought: Hm.");
		// Another attempt's answer takes its place, with no thinking before its words.
		await write.stream({ text: "There.", deltas: 1, startedAt: ids.epochMs(999), commit: false }, context);
		const answer = await present('[data-transcript-answer="note"]');
		assert.equal(answer.dataset.transcriptAlone, "", "where the line stood");
		assert.equal(answer.dataset.handover, undefined);
	});

	it("RunLine: a plugin's in place of the built-in line, its run live, an answer of only thinking read by its root", async () => {
		const { write, reader, show } = await world([componentOf(RunLine, Steps, { replaces: true })]);
		await write.say({ from: reader, text: "look" }, context);
		await write.busy({ on: true }, context);
		show();
		const run = await present("[data-test-run]");
		assert.equal(run.textContent, "working");
		const said = (words: string) => waitFor(() => assert.equal(run.textContent, words));
		const call = await write.slot({ tool: "lookup", what: "ls", status: "running", output: "a" }, context);
		await said("working | lookup running: a");
		await write.settle({ toolCall: call, result: "a b" }, context);
		await said("over | lookup done: a b");
		assert.deepEqual(window.transcriptShown, []);
		await write.stream({ text: "", thinking: "Nothing to say.", deltas: 1, startedAt: ids.epochMs(777) }, context);
		await said("over | lookup done: a b | thought: Nothing to say.");
		await waitFor(() => assert.deepEqual(window.transcriptShown, [777]));
		assert.ok(run.isConnected, "one element from the first step to the last");
		assert.ok(absent("[data-transcript-activity]"), "no built-in line");
	});
});
