// A settled call's card and its result (`rows/call-row.tsx`, `rows/results-row.tsx`) on page stand-ins, counting
// renders: a settled call's status is its result's, so a later run's start, and its end, render none of 20 settled
// calls' cards or results, and they follow none of their calls' live slots.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { pageStandIns } from "@earendil-works/p4/v1/testing/page";
import type { EntryRecord } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { LiveStore } from "../live-store.ts";
import { CallRow } from "../rows/call-row.tsx";
import { ResultsRow } from "../rows/results-row.tsx";
import type { CallRef, ResultRef } from "../rows.ts";
import { TranscriptContext, type TranscriptShared, useLiveSlice } from "../transcript-context.ts";

/** A live store flushed by the test, not by frames. */
function liveStore(): { readonly live: LiveStore; readonly flush: () => void } {
	let frame: (() => void) | undefined;
	const live = new LiveStore((flush) => {
		frame = flush;
		return () => {
			frame = undefined;
		};
	});
	return {
		live,
		flush: () => {
			const run = frame;
			frame = undefined;
			run?.();
		},
	};
}

/** 20 settled calls, each with its result (only the fields the cards read). */
const CALLS: readonly CallRef[] = Array.from({ length: 20 }, (_, at) => {
	const result = {
		id: at + 1,
		conversationId: 1,
		kind: "pi.tool-result",
		model: [
			{
				role: "toolResult",
				toolCallId: `call${at}`,
				content: [{ type: "text", text: `output ${at}` }],
				isError: false,
			},
		],
	} as unknown as EntryRecord;
	return {
		kind: "call",
		toolCall: `call${at}`,
		name: "test-tool",
		args: { input: "same" },
		entry: result,
		result,
		turn: undefined,
	};
});

/** The calls' results. */
const RESULTS: readonly ResultRef[] = CALLS.map((call) => ({ kind: "call", call }));

/** Whether a run goes on, shown: the change has reached the page once it shows. */
function Busy() {
	return <output data-busy="">{String(useLiveSlice("busy"))}</output>;
}

describe("a settled call", () => {
	it("renders not at a later run's start or end", async () => {
		const { live, flush } = liveStore();
		// The rows read the shared parts' live store and session; the calls have no images.
		const shared = { model: { live }, session: ids.session("session") } as unknown as TranscriptShared;
		const page = await pageStandIns({}, context);
		// jsdom has no animations; the code snippets' scroller asks for them.
		Element.prototype.getAnimations = () => [];
		try {
			page.render(
				<TranscriptContext value={shared}>
					{CALLS.map((call) => (
						<CallRow key={call.toolCall} call={call} />
					))}
					<ResultsRow results={RESULTS} inline={false} />
					<Busy />
				</TranscriptContext>,
			);
			await waitFor(() => assert.equal(document.querySelectorAll("[data-transcript-call]").length, 20));
			page.rendered("CallRow");
			page.rendered("Result");
			live.set({ "pi.live": { run: { taskId: 1, inputs: [], turns: 1 } } });
			flush();
			await waitFor(() => assert.equal(document.querySelector("[data-busy]")?.textContent, "true"));
			assert.deepEqual(page.rendered("CallRow"), [], "no card at a run's start");
			assert.deepEqual(page.rendered("Result"), [], "no result at a run's start");
			live.set({ "pi.live": {} });
			flush();
			await waitFor(() => assert.equal(document.querySelector("[data-busy]")?.textContent, "false"));
			assert.deepEqual(page.rendered("CallRow"), [], "no card at its end");
			assert.deepEqual(page.rendered("Result"), [], "no result at its end");
			assert.deepEqual(page.errors, []);
		} finally {
			await page.close(context);
		}
	});

	// Page audit round 2 (transcript-b P7): every settled card and result kept two live listeners for its life.
	it("follows none of its call's live slots", async () => {
		const { live } = liveStore();
		const followed: string[] = [];
		const subscribe = live.subscribe.bind(live);
		live.subscribe = (key, listener) => {
			followed.push(key);
			return subscribe(key, listener);
		};
		const shared = { model: { live }, session: ids.session("session") } as unknown as TranscriptShared;
		const page = await pageStandIns({}, context);
		Element.prototype.getAnimations = () => [];
		try {
			page.render(
				<TranscriptContext value={shared}>
					{CALLS.map((call) => (
						<CallRow key={call.toolCall} call={call} />
					))}
					<ResultsRow results={RESULTS} inline={false} />
				</TranscriptContext>,
			);
			await waitFor(() => assert.equal(document.querySelectorAll("[data-transcript-call]").length, 20));
			assert.deepEqual(
				followed.filter((key) => key.startsWith("slot:") || key.startsWith("nested:")),
				[],
			);
			assert.deepEqual(page.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
