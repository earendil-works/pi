// The session's own view (`session-view.tsx`, `SessionScreen`) in Chromium: it reads `main` from the session's
// summary (`useMainConversation`), so a change of the agent thing's `conversations` it doesn't show (a subagent's
// activity, a run starting) renders it not, while a reader of `conversations` on the same page sees the change; it
// provides no conversation opener (it has no area for a subagent's tab); showing it holds
// the session's presence (its reader is here). Over its conversation (`transcript-page.tsx`), on a phone: its
// transcript above its composer, an answer's Quote quoting it into the composer. A second plugin's card for a tool name
// and renderer for an entry kind are reported, the first by plugin name kept. Its rows, composer and bar are their own
// components' (`transcript-view.test.ts`, in the full app `session-view.test.ts`: the desktop's run with a live
// revocation, a swapped composer, the read marks).

// roam-test: plugins test/plugins/transcript-probe test/plugins/transcript-answer

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, SessionPresence, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { PHONE, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { componentOf, useHeld, useWorkspace, type ViewRoute } from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import { written } from "../../../test/coding-page.tsx";
import { asAgent } from "../../../test/component-world.node.ts";
import probeSecond from "../../../test/plugins/transcript-probe-second/web.tsx";
import { worldPage } from "../../../test/world-page.tsx";
import { AttachDrop, Transcript, type TranscriptProps, useOpenConversation } from "../contract.web.ts";
import { SessionScreen } from "../session-view.tsx";
import { transcriptPage } from "./transcript-page.tsx";

/** The view's route: no piece. */
const ROUTE: ViewRoute<undefined> = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The drop zone in the probe: its children. */
function Around({ children }: { readonly children: ReactNode }) {
	return children;
}

/**
 * The transcript probe shows the conversation and the state of the feed it holds with the view. The case makes the
 * hold fail so the view settles without a composer.
 */
function Shown({ session: of, conversation }: TranscriptProps) {
	const feed = useHeld(AgentConversation, conversation === undefined ? undefined : { session: of, conversation }, []);
	const open = useOpenConversation();
	return (
		<>
			<output data-shown="">{`${conversation ?? ""} ${feed.kind}`}</output>
			<output data-opener="">{open === undefined ? "none" : "some"}</output>
		</>
	);
}

/** What reads A's conversations on the page: the reviewer's last activity. */
const CONVERSATIONS = ["conversations"] as const;

/** A hold reading no member. */
const NO_READ = [] as const;

/** A reader of A's `conversations` beside the view, showing the reviewer's last activity. */
function Activity({ session, reviewer }: { readonly session: SessionId; readonly reviewer: ConversationKey }) {
	const hold = useSessionAgent(session, CONVERSATIONS);
	const row =
		hold.kind === "ready"
			? hold.held.data.conversations.rows.find((each) => each.conversation === reviewer)
			: undefined;
	return <output data-activity="">{row?.lastActivityAt ?? ""}</output>;
}

/** The session's own screen, its transcript and drop zone replaced with the probes above. */
async function opened() {
	const world = await worldPage(
		{ as: "owner", builtIns: [], components: [componentOf(AttachDrop, Around), componentOf(Transcript, Shown)] },
		async ({ team, place }) => ({ session: sessionOf(await place("Release notes", team, SessionWorkspace)) }),
	);
	world.page.calls.refuseHolds(AgentConversation, "No feed");
	return world;
}

describe("the session's own view", () => {
	it("renders not at a change of A's conversations it doesn't show; a reader of them sees it", async () => {
		const { session, page } = await opened();
		const writes = await written(page, session);
		const reviewer = await writes.branch({}, context);
		await asAgent(session, "addAgent", { conversation: reviewer, name: "Reviewer" });
		await writes.answer({ conversation: reviewer, text: "Started", at: 2 }, context);
		page.render(
			<>
				<ViewOf of={session} />
				<Activity session={session} reviewer={reviewer} />
			</>,
		);
		await waitFor(() => assert.equal(document.querySelector("[data-activity]")?.textContent, "2"));
		// The view shows A's main conversation (it read `main`), and its feed settled.
		await waitFor(() =>
			assert.equal(document.querySelector("[data-shown]")?.textContent, `${ROOT_CONVERSATION} failed`),
		);
		await page.loaded();
		assert.ok(page.rendered("SessionScreen").length > 0);
		// The reviewer works on: A's conversations change, its main conversation doesn't.
		await writes.answer({ conversation: reviewer, text: "Finished", at: 3 }, context);
		await waitFor(() => assert.equal(document.querySelector("[data-activity]")?.textContent, "3"));
		await page.loaded();
		assert.deepEqual(page.rendered("SessionScreen"), [], "the view rendered for a change it doesn't show");
	});

	// Page audit round 2 (sessions-subagents-1 M3): the view shown outside the coding app counted no one as here.
	it("holds the session's presence while it shows: its reader is here", async () => {
		const { session, page } = await opened();
		page.render(<ViewOf of={session} />);
		await page.loaded();
		const present = page.frames.holds().filter((f) => f.contract === SessionPresence.name);
		assert.deepEqual(
			present.map(({ params }) => JSON.parse(params).session),
			[session],
			"the session's presence held by the view",
		);
	});

	it("provides no conversation opener: a subagent opens only in a tab of the coding app's area", async () => {
		const { session, page } = await opened();
		page.render(<ViewOf of={session} />);
		await waitFor(() => assert.equal(document.querySelector("[data-opener]")?.textContent, "none"));
	});
});

/** The session `of`'s view as its host draws it (the main conversation): the view once the session is held. */
function ViewOf({ of }: { readonly of: WorkspaceId }) {
	const hold = useWorkspace(of, NO_READ);
	return hold.kind === "ready" ? <SessionScreen held={hold.held} route={ROUTE} workspace={of} /> : null;
}

// The desktop's run, a live revocation taking the composer and the Quote, stays in the browser (`session-view.test.ts`).
describe("the session's own view over its conversation (phone)", () => {
	it("draws its transcript above its composer; an answer's Quote quotes it into the composer", async () => {
		const { page, session } = await transcriptPage({ name: "Deploy fix", viewport: PHONE }, async () => ({}));
		page.render(<ViewOf of={session} />);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-transcript-session] [data-composer]") !== null, "the composer"),
		);
		await waitFor(() =>
			assert.ok(
				document.querySelector("[data-transcript-session] [data-transcript-edge='start']") !== null,
				"the transcript, from its start",
			),
		);
		const writes = await written(page, session);
		await writes.answer({ text: "A finished answer." }, context);
		const quote = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-transcript-session] [data-transcript-quote]");
			assert.ok(found !== null, "the answer's Quote");
			return found;
		});
		await page.loaded();
		await page.user.click(quote);
		await waitFor(() =>
			assert.ok(
				document
					.querySelector("[data-transcript-session] [data-message]")
					?.textContent?.includes("> A finished answer."),
				"quoted into the composer",
			),
		);
	});
});

describe("one card per tool name, one renderer per entry kind", () => {
	it("keeps the first by plugin name and reports the second", async () => {
		const world = await transcriptPage(
			{
				name: "Twice",
				facets: [{ name: "transcript-probe-second", facet: probeSecond }],
				expectErrors: "the second entry renderer and tool card conflict with the first",
			},
			async () => ({}),
		);
		const probe = await world.probe();
		await probe.note({ from: "Leo", text: "hi" }, context);
		await probe.call({ tool: "probe_tool", what: "it", result: "ok" }, context);
		// The turn's answer: the call's result shows after it.
		await probe.stream({ text: "Probed.", deltas: 1 }, context);
		world.show();
		await waitFor(() => assert.ok(document.querySelector("[data-probe-note]") !== null, "the probe's note"));
		await waitFor(() => assert.ok(document.querySelector("[data-probe-result]") !== null, "the probe's result"));
		await world.page.loaded();
		assert.ok(document.querySelector("[data-second-note]") === null, "not the second's note");
		assert.ok(document.querySelector("[data-second-result]") === null, "nor its result");
		// The page's host reports each conflict once: the tool card's and the renderer's.
		assert.deepEqual(
			world.page.errors.toSorted((a, b) =>
				(a as { registry: string }).registry.localeCompare((b as { registry: string }).registry),
			),
			[
				{
					kind: "registry_conflict",
					registry: "pi.transcript.entry-renderers",
					message: '"roam-test-transcript-probe.note" is contributed twice',
					plugins: ["transcript-probe", "transcript-probe-second"],
				},
				{
					kind: "registry_conflict",
					registry: "pi.transcript.tool-cards",
					message: '"probe_tool" is contributed twice',
					plugins: ["transcript-probe", "transcript-probe-second"],
				},
			],
			"each conflict reported once",
		);
	});
});
