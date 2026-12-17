// The Changes pane (`changes-pane.tsx`, `ChangesPane`) on page stand-ins: a repository with no revisions (a clean
// working copy at its base) says nothing changed and asks for no files, rather than showing Loading for ever; one with
// a commit asks for that range's files. The layout picker always keeps one view selected.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type EpochMs,
	type FolderPath,
	ordered,
	sessionOf,
	Translations,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { AgentKind, ConversationInfo, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInRows,
} from "@earendil-works/p4/v1/testing/page";
import type { SidePartProps } from "@earendil-works/p4/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { ChangesPane } from "../changes-pane.tsx";
import { type Revision, type Stack, Vcs } from "../contract.ts";
import { messages } from "../messages.ts";

/** What the pane says of a range with no changes. */
const NOTHING = "Nothing changed in this range.";

const pi = ids.workspace("pi");
const session = ids.workspace("session");
const agent = ids.thing("agent", AgentKind);
const main = ids.conversation("1");
const where = { machine: "slayer" as MachineId, folder: "/home/a/pi" as FolderPath };

/** The session's main conversation, idle. */
const conversations = standInRows("conversations", ordered(ConversationInfo, { key: ["conversation"] }), [
	{
		conversation: main,
		name: "main",
		model: null,
		location: null,
		run: { kind: "idle" },
		lastActivityAt: ids.epochMs(1),
	},
]);

/** The session's agent thing: where its main conversation works and its runs (the pane reads both). */
const AGENT = standIn(AgentKind, ({ self, answer }) => ({
	conversations: conversations.list(self, "conversations").value,
	subagents: constant({ rows: [], moreAfter: false }),
	archivedSubagents: constant({ rows: [], moreAfter: false }),
	settings: constant({ rows: [], moreAfter: false }),
	model: constant(null),
	location: constant(where),
	main: constant(main),
	setModel: (args, ctx) => answer("setModel", args, ctx),
	moveLocation: (args, ctx) => answer("moveLocation", args, ctx),
	setCompaction: (args, ctx) => answer("setCompaction", args, ctx),
	setMain: (args, ctx) => answer("setMain", args, ctx),
	addAgent: (args, ctx) => answer("addAgent", args, ctx),
	setTools: (args, ctx) => answer("setTools", args, ctx),
	archiveAgent: (args, ctx) => answer("archiveAgent", args, ctx),
}));

/** A commit on the branch. */
const COMMIT: Revision = {
	revision: "c0ffee",
	kind: "commit",
	short: "c0ffee",
	title: "Change a thing",
	author: "Anna",
	at: 1 as EpochMs,
};

/** A repository on `main` with `revisions`. */
const stackOf = (revisions: readonly Revision[]): Stack => ({
	root: where.folder,
	backend: "git",
	branch: "main",
	base: { name: "origin/main", revision: "base" },
	revisions: [...revisions],
	cut: false,
});

/** The review: no comments, `stack` as the repository; its other calls recorded and answered by the case. */
function review(stack: Stack): StandIn {
	return {
		serve: (host, calls) => {
			// Every call names the contract and the session's review.
			const of = { contract: Vcs.name, params: { session: sessionOf(session) } };
			host.serve(
				Vcs,
				() => ({
					comments: constant({ rows: [], moreAfter: false }),
					list: async () => [],
					stack: async () => ({ kind: "repository", stack }),
					files: (args, ctx) => calls.answer({ ...of, method: "files", args }, ctx),
					patch: (args, ctx) => calls.answer({ ...of, method: "patch", args }, ctx),
					comment: (args, ctx) => calls.answer({ ...of, method: "comment", args }, ctx),
					reply: (args, ctx) => calls.answer({ ...of, method: "reply", args }, ctx),
					edit: (args, ctx) => calls.answer({ ...of, method: "edit", args }, ctx),
					resolve: (args, ctx) => calls.answer({ ...of, method: "resolve", args }, ctx),
					remove: (args, ctx) => calls.answer({ ...of, method: "remove", args }, ctx),
					send: (args, ctx) => calls.answer({ ...of, method: "send", args }, ctx),
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
}

const TEXTS = defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
});

/** The pane's side entry props: it reads no route. */
const PROPS: SidePartProps<undefined> = {
	session: sessionOf(session),
	conversation: main,
	// The pane never reads its route; a real one needs the transcript's host.
	route: undefined as never,
};

/** The page with the review of `stack`; `files` answered with no files. */
function opened(stack: Stack): Promise<PageStandIns> {
	return pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna" },
			facets: [{ name: "vcs-texts", facet: TEXTS }],
			answers: (call) => (call.method === "files" ? { files: [], cut: false } : undefined),
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [
					{
						workspace: session,
						kind: SessionWorkspace.name,
						name: "Session",
						things: [{ thing: agent, kind: AgentKind.name, name: "Agents", ticks: ["read"] }],
					},
				],
			},
			serve: [conversations, AGENT, review(stack)],
		},
		context,
	);
}

describe("the range shown", () => {
	let page: PageStandIns | undefined;

	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	/** Waits until the pane's notes read `text`. */
	const notes = (text: string) =>
		waitFor(() => assert.equal(document.querySelector("[data-vcs-pane]")?.textContent?.includes(text), true));

	it("says nothing changed for a stack with no revisions, asking for no files", async () => {
		page = await opened(stackOf([]));
		page.render(<ChangesPane {...PROPS} />);
		await notes(NOTHING);
		assert.equal(document.body.textContent?.includes("Loading…"), false);
		assert.deepEqual(
			page.log.calls.filter((call) => call.method === "files"),
			[],
		);
		assert.deepEqual(page.errors, []);
	});

	it("switches between the named diff layouts and cannot turn the selected one off", async () => {
		page = await opened(stackOf([COMMIT]));
		page.render(<ChangesPane {...PROPS} />);
		const unified = await page.screen.findByRole("button", { name: "Unified", pressed: true });
		const split = page.screen.getByRole("button", { name: "Split", pressed: false });
		for (const selected of [split, split, unified]) {
			await page.user.click(selected);
			assert.equal(split.getAttribute("aria-pressed"), String(selected === split));
			assert.equal(unified.getAttribute("aria-pressed"), String(selected === unified));
		}
		assert.deepEqual(page.errors, []);
	});

	it("asks for the files of a stack's range", async () => {
		page = await opened(stackOf([COMMIT]));
		page.render(<ChangesPane {...PROPS} />);
		await notes(NOTHING);
		// StrictMode replays the mount, so the first ask may be made and dropped: every ask is for the one range.
		const asks = page.log.calls.filter((call) => call.method === "files");
		assert.notEqual(asks.length, 0);
		for (const ask of asks)
			assert.deepEqual(ask.args, { at: where, range: { from: COMMIT.revision, to: COMMIT.revision } });
		assert.deepEqual(page.errors, []);
	});
});
