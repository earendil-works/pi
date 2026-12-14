// The parts that hold a conversation's feed (`conversation-hold.ts`: the transcript, the steps view) on page stand-ins:
// a hold that failed says why (the hold's words), never "You can't read this conversation." nor "Press a run…". A
// stand-in page has no session host to serve the feed: its hold fails.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { AgentKind, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import type { ViewRoute } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import type { StepsSpot } from "../contract.web.ts";
import { ConversationModels } from "../conversation-model.ts";
import { RowEstimator } from "../list/estimate.ts";
import { KeptHeights } from "../list/heights.ts";
import { FRAMES } from "../live-store.ts";
import { StepsView } from "../steps-view.tsx";
import { TranscriptView } from "../transcript-view.tsx";

const pi = ids.workspace("pi");
const session = ids.workspace("release-notes");
const conversation = "1" as ConversationKey;

/** The steps view's route at a run of the conversation. */
const SPOT: ViewRoute<StepsSpot | undefined> = {
	value: { conversation, run: "c0" },
	inner: [],
	go: () => {},
	replace: () => {},
};

describe("a conversation's hold that failed", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [
						{
							workspace: session,
							kind: SessionWorkspace.name,
							name: "Release notes",
							things: [{ thing: ids.thing("agent", AgentKind), kind: AgentKind.name, name: "Agents" }],
						},
					],
				},
				// `ErrorLine`, the things plugin's.
				builtIns: ["things"],
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	it("the transcript says why, not that the reader can't read it", async () => {
		const parts = {
			models: new ConversationModels(FRAMES),
			heights: new KeptHeights(),
			estimator: new RowEstimator(),
		};
		page.render(<TranscriptView session={sessionOf(session)} conversation={conversation} parts={parts} />);
		await waitFor(() => assert.ok(document.querySelector("[data-transcript-failed] [data-error-line]") !== null));
		assert.ok(document.querySelector("[data-transcript-denied]") === null, "no denied state");
	});

	it("the steps view says why, not to press a run", async () => {
		const models = new ConversationModels(FRAMES);
		page.render(<StepsView session={sessionOf(session)} conversation={conversation} route={SPOT} models={models} />);
		await waitFor(() => assert.ok(document.querySelector("[data-transcript-failed] [data-error-line]") !== null));
		assert.ok(!document.body.textContent?.includes("Press a run"));
	});
});
