// The session's own view (`session-view.tsx`, `SessionScreen`) on page stand-ins: it reads only A's `main` of the
// session's agent thing (`useMainConversation`), so a change of A's `conversations` it doesn't show (a subagent's
// activity, a run starting) renders it not, while a reader of `conversations` on the same page sees the change; its
// conversation opener moves with the route the page shows, never with one of a render React dropped; showing it holds
// the session's presence (its reader is here). Over its conversation (`transcript-stand-ins.tsx`), on a phone: its
// transcript above its composer, an answer's Quote quoting it into the composer. A second plugin's card for a tool name
// and renderer for an entry kind are reported, the first by plugin name kept. Its rows, composer and bar are their own
// components' (`transcript-view.test.ts`, in a browser `session-view.test.ts`: the desktop's run with a live
// revocation, a swapped composer, the read marks).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	ordered,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import {
	AgentConversation,
	AgentKind,
	ConversationInfo,
	ConversationSetting,
	SessionPresence,
	SessionWorkspace,
} from "@earendil-works/p4/v1/sessions";
import { ids, PHONE } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInRows } from "@earendil-works/p4/v1/testing/page";
import { componentOf, useHeld, useWorkspace, type ViewRoute } from "@earendil-works/p4/v1/web";
import { useSessionAgent } from "@earendil-works/p4/v1/web/sessions";
import { waitFor } from "@testing-library/dom";
import { type ReactNode, Suspense, startTransition, use } from "react";
import probeSecond from "../../../test/plugins/transcript-probe-second/web.tsx";
import { AttachDrop, Transcript, type TranscriptProps, useOpenConversation } from "../contract.web.ts";
import { SessionScreen } from "../session-view.tsx";
import { type TranscriptWorld, transcriptWorld } from "./transcript-stand-ins.tsx";

const pi = ids.workspace("pi");
const session = ids.workspace("release-notes");
const agent = ids.thing("agent", AgentKind);
const main = "1" as ConversationKey;
const reviewer = "2" as ConversationKey;

/** A's conversations in a stable order, by key, as a test serves them. */
const Conversations = ordered(ConversationInfo, { key: ["conversation"] });

/** A's per-conversation choices, by key. */
const Settings = ordered(ConversationSetting, { key: ["conversation"] });

/** A conversation as the worker reports it, idle, last active at `at`. */
function report(conversation: ConversationKey, at: number): ConversationInfo {
	return {
		conversation,
		name: conversation,
		model: null,
		location: null,
		run: { kind: "idle" },
		lastActivityAt: at as EpochMs,
	};
}

/** The view's route with no piece: the main conversation. */
const ROUTE: ViewRoute<ConversationKey | undefined> = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The drop zone's stand-in: its children. */
function Around({ children }: { readonly children: ReactNode }) {
	return children;
}

/**
 * The transcript's stand-in: the conversation the view shows it, and how the feed both hold stands (the same object:
 * once it settled here, it did for the view too; a session's own host serves it, which a stand-in page has not: it
 * fails).
 */
function Shown({ session: of, conversation }: TranscriptProps) {
	const feed = useHeld(AgentConversation, conversation === undefined ? undefined : { session: of, conversation }, []);
	const open = useOpenConversation();
	return (
		<>
			<output data-shown="">{`${conversation ?? ""} ${feed.kind}`}</output>
			<button type="button" data-open-reviewer="" onClick={() => open?.(reviewer)} />
		</>
	);
}

/** A part that never finishes loading: a render that reaches it in a transition is dropped. */
function Never() {
	return use(NEVER);
}

const NEVER = new Promise<never>(() => {});

/** What reads A's conversations on the page: the reviewer's last activity. */
const CONVERSATIONS = ["conversations"] as const;

/** The session's view as its host draws it: the session held (reading nothing), the view once that is ready. */
function Screen({ route }: { readonly route: ViewRoute<ConversationKey | undefined> }) {
	const hold = useWorkspace(session, NO_READ);
	return hold.kind === "ready" ? <SessionScreen held={hold.held} route={route} workspace={session} /> : null;
}

/** A hold reading no member. */
const NO_READ = [] as const;

/** A reader of A's `conversations` beside the view, showing the reviewer's last activity. */
function Activity() {
	const hold = useSessionAgent(sessionOf(session), CONVERSATIONS);
	const row =
		hold.kind === "ready"
			? hold.held.data.conversations.rows.find((each) => each.conversation === reviewer)
			: undefined;
	return <output data-activity="">{row?.lastActivityAt ?? ""}</output>;
}

describe("the session's own view", () => {
	let page: PageStandIns;
	const conversations = standInRows("conversations", Conversations, [report(main, 1), report(reviewer, 2)]);
	const settings = standInRows("settings", Settings, [{ conversation: reviewer, name: "reviewer" }]);

	/** The sessions whose presence the page held, in order. */
	let present: string[] = [];

	beforeEach(async () => {
		present = [];
		conversations.set([report(main, 1), report(reviewer, 2)]);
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
							things: [{ thing: agent, kind: AgentKind.name, name: "Agents", ticks: ["read"] }],
						},
					],
				},
				components: [componentOf(AttachDrop, Around), componentOf(Transcript, Shown)],
				serve: [
					conversations,
					settings,
					{
						serve: (host) =>
							host.serve(
								SessionPresence,
								({ session: of }) => {
									present.push(of);
									return { count: constant(1), first: constant([]) };
								},
								{ admit: () => constant(allow({})) },
							),
					},
					standIn(AgentKind, ({ self, answer }) => ({
						conversations: conversations.list(self, "conversations").value,
						subagents: constant({ rows: [], moreAfter: false }),
						archivedSubagents: constant({ rows: [], moreAfter: false }),
						settings: settings.list(self, "settings").value,
						model: constant(null),
						location: constant(null),
						main: constant(main),
						setModel: (args, ctx) => answer("setModel", args, ctx),
						moveLocation: (args, ctx) => answer("moveLocation", args, ctx),
						setCompaction: (args, ctx) => answer("setCompaction", args, ctx),
						setMain: (args, ctx) => answer("setMain", args, ctx),
						addAgent: (args, ctx) => answer("addAgent", args, ctx),
						setTools: (args, ctx) => answer("setTools", args, ctx),
						archiveAgent: (args, ctx) => answer("archiveAgent", args, ctx),
					})),
				],
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	it("renders not at a change of A's conversations it doesn't show; a reader of them sees it", async () => {
		page.render(
			<>
				<Screen route={ROUTE} />
				<Activity />
			</>,
		);
		await waitFor(() => assert.equal(document.querySelector("[data-activity]")?.textContent, "2"));
		// The view shows A's main conversation (it read `main`), and its feed settled.
		await waitFor(() => assert.equal(document.querySelector("[data-shown]")?.textContent, `${main} failed`));
		assert.ok(page.rendered("SessionScreen").length > 0);
		// The reviewer works on: A's conversations change, its main conversation doesn't.
		conversations.set([report(main, 1), report(reviewer, 3)]);
		await waitFor(() => assert.equal(document.querySelector("[data-activity]")?.textContent, "3"));
		assert.deepEqual(page.rendered("SessionScreen"), [], "the view rendered for a change it doesn't show");
		assert.deepEqual(page.errors, []);
	});

	// Page audit round 2 (sessions-subagents-1 M3): the view shown outside the coding app counted no one as here.
	it("holds the session's presence while it shows: its reader is here", async () => {
		page.render(<Screen route={ROUTE} />);
		await waitFor(() => assert.deepEqual(present, [sessionOf(session)], "the session's presence held by the view"));
		assert.deepEqual(page.errors, []);
	});

	it("opens a conversation through the route the page shows, not one of a dropped render", async () => {
		const went: string[] = [];
		const route = (name: string): ViewRoute<ConversationKey | undefined> => ({
			value: undefined,
			inner: [],
			go: () => went.push(name),
			replace: () => {},
		});
		const shown = route("shown");
		page.render(
			<Suspense fallback={null}>
				<Screen route={shown} />
			</Suspense>,
		);
		await waitFor(() => assert.equal(document.querySelector("[data-shown]")?.textContent, `${main} failed`));
		// Another route, in a render that suspends: React keeps the page as it was and never commits it.
		startTransition(() =>
			page.render(
				<Suspense fallback={null}>
					<Screen route={route("dropped")} />
					<Never />
				</Suspense>,
			),
		);
		await new Promise((resolve) => setTimeout(resolve, 50));
		await page.user.click(document.querySelector("[data-open-reviewer]")!);
		assert.deepEqual(went, ["shown"]);
	});
});

/** The session `of`'s view as its host draws it (the main conversation): the view once the session is held. */
function ViewOf({ of }: { readonly of: WorkspaceId }) {
	const hold = useWorkspace(of, NO_READ);
	return hold.kind === "ready" ? <SessionScreen held={hold.held} route={ROUTE} workspace={of} /> : null;
}

// The desktop's run, a live revocation taking the composer and the Quote, stays in the browser (`session-view.test.ts`).
describe("the session's own view over its conversation (phone)", () => {
	const deploy = ids.workspace("deploy-fix");
	let w: TranscriptWorld | undefined;

	afterEach(async () => {
		const opened = w;
		w = undefined;
		if (opened === undefined) return;
		try {
			assert.deepEqual(opened.page.errors, []);
		} finally {
			await opened.close(context);
		}
	});

	it("draws its transcript above its composer; an answer's Quote quotes it into the composer", async () => {
		w = await transcriptWorld(
			{ sessions: [{ session: deploy, name: "Deploy fix" }], query: `?session=${deploy}`, viewport: PHONE },
			context,
		);
		w.page.render(<ViewOf of={deploy} />);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-transcript-session] [data-composer]") !== null, "the composer"),
		);
		await waitFor(() =>
			assert.ok(
				document.querySelector("[data-transcript-session] [data-transcript-edge='start']") !== null,
				"the transcript, from its start",
			),
		);
		await w.conversations.get(deploy)!.writes.answer({ text: "A finished answer." }, context);
		const quote = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-transcript-session] [data-transcript-quote]");
			assert.ok(found !== null, "the answer's Quote");
			return found;
		});
		await w.page.user.click(quote);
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
	const twice = ids.workspace("twice");
	let w: TranscriptWorld | undefined;

	afterEach(async () => {
		await w?.close(context);
		w = undefined;
	});

	it("keeps the first by plugin name and reports the second", async () => {
		w = await transcriptWorld(
			{
				sessions: [{ session: twice, name: "Twice" }],
				query: `?session=${twice}`,
				facets: [{ name: "transcript-probe-second", facet: probeSecond }],
			},
			context,
		);
		const probe = w.conversations.get(twice)!.probe;
		await probe.note({ from: "Leo", text: "hi" }, context);
		await probe.call({ tool: "probe_tool", what: "it", result: "ok" }, context);
		// The turn's answer: the call's result shows after it.
		await probe.stream({ text: "Probed.", deltas: 1 }, context);
		w.show();
		await waitFor(() => assert.ok(document.querySelector("[data-probe-note]") !== null, "the probe's note"));
		await waitFor(() => assert.ok(document.querySelector("[data-probe-result]") !== null, "the probe's result"));
		assert.ok(document.querySelector("[data-second-note]") === null, "not the second's note");
		assert.ok(document.querySelector("[data-second-result]") === null, "nor its result");
		// The page's host reports each conflict once: the tool card's and the renderer's.
		assert.deepEqual(
			w.page.errors.map((error) => JSON.stringify(error)).sort(),
			[
				{
					kind: "registry_conflict",
					registry: "pi.transcript.entry-renderers",
					message: '"p4-test-transcript-probe.note" is contributed twice',
					plugins: ["transcript-probe", "transcript-probe-second"],
				},
				{
					kind: "registry_conflict",
					registry: "pi.transcript.tool-cards",
					message: '"probe_tool" is contributed twice',
					plugins: ["transcript-probe", "transcript-probe-second"],
				},
			].map((error) => JSON.stringify(error)),
			"each conflict reported once",
		);
	});
});
