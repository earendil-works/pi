// The parts that hold a conversation's feed (`conversation-hold.ts`: the transcript, the steps view) on page stand-ins:
// a hold that failed says why (the hold's words), never "You can't read this conversation." nor "Press a run…" (a stand-in
// page's session host serves no feed unless the test does: its hold fails); a hold refused with words says those words
// (the feed served on the session's host, denying). The session's composer: over a feed it may send to, the session's
// agent thing refused or failed says so where the composer goes (no composer drawn without a word); a reader without
// Send gets nothing there.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Admit,
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	deny,
	type P4Principal,
	sessionOf,
} from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn } from "@earendil-works/p4/v1/testing/page";
import { useHeld, type ViewRoute } from "@earendil-works/p4/v1/web";
import { useSessionAgent } from "@earendil-works/p4/v1/web/sessions";
import { waitFor } from "@testing-library/dom";
import type { StepsSpot } from "../contract.web.ts";
import { ConversationModels } from "../conversation-model.ts";
import { RowEstimator } from "../list/estimate.ts";
import { KeptHeights } from "../list/heights.ts";
import { FRAMES } from "../live-store.ts";
import { messages } from "../messages.ts";
import { SessionComposerView } from "../session-composer.tsx";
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

/** The page: Pi > the session with its agent thing, the things plugin's `ErrorLine`, and the test's stand-ins. */
function sessionPage(serve: readonly StandIn[] = [], agentTicks: readonly string[] = []): Promise<PageStandIns> {
	return pageStandIns(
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
						things: [
							{ thing: ids.thing("agent", AgentKind), kind: AgentKind.name, name: "Agents", ticks: agentTicks },
						],
					},
				],
			},
			// `ErrorLine`, the transcript's catalogs for a host's words, and the registry its detail picker joins.
			builtIns: ["things", "transcript", "preferences"],
			serve,
		},
		context,
	);
}

/** The refusal belongs on the screen, never in the page's error reports. */
async function closeChecked(page: PageStandIns | undefined): Promise<void> {
	if (page === undefined) return;
	await page.close(context);
	assert.deepEqual(page.errors, []);
}

/** The transcript's parts, as its page facet makes them. */
const transcriptParts = () => ({
	models: new ConversationModels(FRAMES),
	heights: new KeptHeights(),
	estimator: new RowEstimator(),
	visits: new Map(),
});

describe("a conversation's hold that failed", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		page = await sessionPage();
	});

	afterEach(() => closeChecked(page));

	it("the transcript says why, not that the reader can't read it", async () => {
		const parts = transcriptParts();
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

/** The session's feed on its host, admitted by `admit` (as `admitBySessionAccess` grants ticks), `view` null. */
function feed(admit: Admit<typeof AgentConversation, P4Principal>): StandIn {
	return {
		session: sessionOf(session),
		serve: (host, calls) =>
			host.serve(
				AgentConversation,
				(params) => ({
					view: () => constant(null),
					returned: () => constant([]),
					entries: (args, ctx) =>
						calls.answer({ contract: AgentConversation.name, params, method: "entries", args }, ctx),
					image: (args, ctx) =>
						calls.answer({ contract: AgentConversation.name, params, method: "image", args }, ctx),
					submit: (args, ctx) =>
						calls.answer({ contract: AgentConversation.name, params, method: "submit", args }, ctx),
					withdraw: (args, ctx) =>
						calls.answer({ contract: AgentConversation.name, params, method: "withdraw", args }, ctx),
					take: (args, ctx) =>
						calls.answer({ contract: AgentConversation.name, params, method: "take", args }, ctx),
					compact: (args, ctx) =>
						calls.answer({ contract: AgentConversation.name, params, method: "compact", args }, ctx),
					cancelCompaction: (args, ctx) =>
						calls.answer({ contract: AgentConversation.name, params, method: "cancelCompaction", args }, ctx),
					abort: (ctx) =>
						calls.answer({ contract: AgentConversation.name, params, method: "abort", args: undefined }, ctx),
				}),
				{ admit },
			),
	};
}

// fix2-transcript (transcript-b P4, A2): an unavailable hold dropped the host's words for "You can't read this
// conversation."; untested then, as a stand-in page served no session's object.
describe("a conversation's hold refused with words", () => {
	let page: PageStandIns;
	// Any words of the host's: the session's composer's own sentence stands in for them.
	const words = messages.message("composerUnavailable");

	beforeEach(async () => {
		page = await sessionPage([feed(() => constant(deny("no access to this conversation", words)))]);
	});

	afterEach(() => closeChecked(page));

	it("the transcript says the host's words", async () => {
		page.render(
			<TranscriptView session={sessionOf(session)} conversation={conversation} parts={transcriptParts()} />,
		);
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-transcript-denied]")?.textContent,
				"You can't send to this conversation here.",
			),
		);
	});
});

/** Marks the page `data-known` once the conversation's feed is held and the session's agent thing failed. */
function Known() {
	const fed = useHeld(AgentConversation, { session: sessionOf(session), conversation }, NO_READ);
	const agent = useSessionAgent(sessionOf(session), AGENT_READ);
	return fed.kind === "ready" && agent.kind === "failed" ? <span data-known="" /> : null;
}

/** A hold reading no member. */
const NO_READ = [] as const;

/** What the composer reads of the agent thing. */
const AGENT_READ = ["settings", "model", "main"] as const;

// fix2-transcript (transcript-b P3): the session's agent thing refused or failed left no composer and no word; untested
// then, as a stand-in page served no session's feed for the composer to get past.
describe("the session's composer: Send on the feed, the agent thing held", () => {
	let page: PageStandIns | undefined;

	afterEach(() => closeChecked(page));

	/** The composer of the conversation, the agent thing let in with `agentTicks`. */
	async function composer(agentTicks: readonly string[], failing?: string) {
		page = await sessionPage([feed(() => constant(allow({ granted: ["read", "send"] })))], agentTicks);
		if (failing !== undefined) page.behavior.failHolds(AgentKind.contract, failing);
		page.render(
			<SessionComposerView
				session={sessionOf(session)}
				conversation={conversation}
				models={new ConversationModels(FRAMES)}
			/>,
		);
	}

	it("says the agent thing's failure where it would go", async () => {
		await composer(["read"], "The agents are down.");
		await waitFor(() =>
			assert.equal(document.querySelector("[data-error-line]")?.textContent, "The agents are down."),
		);
	});

	// The screens that draw it (the session's view, coding's frame) gate it too, but a host of `SessionComposer` that
	// doesn't (the probe page, a swapped one) leaves it to the composer.
	it("draws nothing for a reader without Send, not even the agent thing's failure", async () => {
		page = await sessionPage([feed(() => constant(allow({ granted: ["read"] })))], ["read"]);
		page.behavior.failHolds(AgentKind.contract, "The agents are down.");
		page.render(
			<>
				<Known />
				<div data-composer-slot="">
					<SessionComposerView
						session={sessionOf(session)}
						conversation={conversation}
						models={new ConversationModels(FRAMES)}
					/>
				</div>
			</>,
		);
		// Both known: a composer would draw at once, the agent thing's failure where it goes.
		await waitFor(() =>
			assert.ok(document.querySelector("[data-known]") !== null, "the feed held, the agent thing failed"),
		);
		assert.ok(
			document.querySelector("[data-composer-slot]")?.childElementCount === 0,
			"nothing where the composer goes without Send",
		);
	});

	it("says it can't send where the agent thing is refused", async () => {
		await composer([]);
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-error-line]")?.textContent,
				"You can't send to this conversation here.",
			),
		);
	});
});
