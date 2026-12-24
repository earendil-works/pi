// The form of the agents' sign-in ask (`sign-in-form.tsx`) in a page of its own on the real server, the server held where
// the agents reached it, at a fake MCP server with a sign-in of its own (`mcp-service.ts`): while it asks for a sign-in,
// its Sign in row in place, whose press opens the server's page in a tab, which signs in at once; that sign-in kept
// through its Edit and then the request answered once connected. A server already connected offers Done. Without Edit,
// or for a server not reached over HTTP, it says the person can't sign in here, Decline left; a reply that failed says
// so; for someone who may not answer, nothing. The description names the server.
// roam-test: server plugins/mcp/test/mcp-service.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Static, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { present, worldPage } from "../../../test/world-page.tsx";
import { type McpServerId, McpServerKind, type McpTransport } from "../contract.ts";
import { messages } from "../messages.ts";
import { McpSignInDescription, McpSignInForm } from "../sign-in-form.tsx";
import type { McpSignInRequest } from "../sign-in-request.ts";
import { finishedAttempt, mcpAnswers, mcpUrl, mcpWaits, reconnected, signedIn } from "./mcp-case.node.ts";

/** An MCP server of the page's, reached at `workspace`. */
type At = { readonly workspace: WorkspaceId; readonly thing: McpServerId };

/** The plugin's words, in English. */
const words = messages.in(undefined);

/** What the form's answer and decline were called with, in order. */
type Replies = { kind: "answer" | "decline"; value?: unknown }[];

/** The form's props for the request about the server `at`, its replies recorded in `replies`. */
function props(
	at: At,
	replies: Replies,
): RequestFormProps<Static<typeof McpSignInRequest.input>, Static<typeof McpSignInRequest.answer>> {
	return {
		request: "r1" as never,
		workspace: at.workspace,
		place: "Team",
		openSheet: () => {},
		input: { server: at.thing, workspace: at.workspace },
		why: "I need its issues.",
		asker: "Agents",
		mine: undefined,
		progress: { answered: 0, declined: 0, of: 1 },
		compact: true,
		status: "open",
		canAnswer: true,
		pending: false,
		failed: false,
		refreshing: false,
		draft: undefined,
		setDraft: () => {},
		answer: async (value) => {
			replies.push({ kind: "answer", value });
		},
		decline: async () => {
			replies.push({ kind: "decline" });
		},
	};
}

/**
 * An Editor of Team's page (a Viewer's: `as`), nothing drawn yet: the MCP server "GitHub" there, at the fake server's
 * address or reached as `transport` says. The fake asks for a sign-in unless `open`.
 */
async function opened({
	as = "editor",
	open = false,
	transport,
}: {
	readonly as?: "editor" | "viewer";
	readonly open?: boolean;
	readonly transport?: McpTransport;
} = {}) {
	await mcpAnswers({ open });
	const reached = transport ?? { kind: "http", url: await mcpUrl() };
	const { page, thing } = await worldPage({ as, builtIns: ["things", "auth", "mcp"] }, async ({ thing, team }) => ({
		thing: (await thing(McpServerKind, "GitHub", team, { transport: reached })) as McpServerId,
	}));
	const at: At = { workspace: page.team, thing };
	return { page, at };
}

/**
 * Presses the row's Sign in: the browser's tab signs in at the server, and the page hands the sign-in on that finished,
 * whose attempt is answered.
 */
async function signsIn({ page }: Awaited<ReturnType<typeof opened>>): Promise<{ readonly attempt: string }> {
	const handed = page.calls.hold(McpServerKind.contract, "signIn");
	await page.user.click(await present('[data-mcp-sign-in="ask"] [data-providers-start]'));
	const { args } = await handed.made;
	const attempt = await finishedAttempt(page.person);
	assert.deepEqual(args[0], { attempt });
	handed.release();
	return { attempt };
}

/** What the page's `signIn` calls handed the server. */
const signIns = ({ calls }: Awaited<ReturnType<typeof opened>>["page"]) =>
	calls.log.flatMap(({ method, args }) => (method === "signIn" ? [args[0]] : []));

describe("the sign-in ask's form", () => {
	it("keeps the sign-in through Edit and answers only once the server connects", async () => {
		const replies: Replies = [];
		const world = await opened();
		const { page, at } = world;
		page.render(<McpSignInForm {...props(at, replies)} />);
		// Once signed in, the server takes its time to answer.
		await mcpWaits(true);
		const signIn = await signsIn(world);
		await page.screen.findByText(words("connecting"));
		assert.ok(document.querySelector("[data-mcp-sign-in-finish]") === null);
		assert.deepEqual(replies, []);
		await mcpWaits(false);
		await waitFor(() => assert.deepEqual(replies, [{ kind: "answer", value: {} }]));
		await page.loaded();
		assert.deepEqual(signIns(page), [signIn], "handed on once");
	});

	it("leaves a failed reconnect unanswered and offers Done only after recovery", async () => {
		const replies: Replies = [];
		const world = await opened();
		const { page, at } = world;
		page.render(<McpSignInForm {...props(at, replies)} />);
		await present('[data-mcp-sign-in="ask"]');
		await mcpAnswers({ fail: 500 });
		await signsIn(world);
		await page.screen.findByText(words("failed"));
		assert.ok(document.querySelector("[data-mcp-sign-in-finish]") === null);
		await page.screen.findByText("Decline");
		await mcpAnswers({ fail: 0 });
		await reconnected(at.workspace, at.thing);
		await present("[data-mcp-sign-in-finish]");
		assert.deepEqual(replies, []);
	});

	it("offers Done for an already connected server, signed in", async () => {
		const replies: Replies = [];
		const { page, at } = await opened();
		await signedIn(page.person, at.workspace, at.thing);
		page.render(<McpSignInForm {...props(at, replies)} />);
		await present("[data-mcp-sign-in-done]");
		assert.ok(document.querySelector("[data-mcp-sign-in]") === null, "no Sign in row");
		await page.user.click(await present("[data-mcp-sign-in-finish]"));
		await waitFor(() => assert.deepEqual(replies, [{ kind: "answer", value: {} }]));
	});

	it("offers Done for an already connected server that needs no sign-in", async () => {
		const { page, at } = await opened({ open: true });
		page.render(<McpSignInForm {...props(at, [])} />);
		assert.equal((await present("[data-mcp-sign-in-done]")).textContent, words("connected"));
		await present("[data-mcp-sign-in-finish]");
		assert.ok(document.querySelector("[data-mcp-sign-in]") === null, "no Sign in row");
	});

	it("says when the person's reply didn't go through", async () => {
		const { page, at } = await opened();
		page.render(<McpSignInForm {...props(at, [])} failed />);
		await page.screen.findByText(words("signInRequestFailed"));
	});

	it("says the person can't sign in without Edit, leaving Decline", async () => {
		const replies: Replies = [];
		const { page, at } = await opened({ as: "viewer" });
		page.render(<McpSignInForm {...props(at, replies)} />);
		await present("[data-mcp-sign-in-unavailable]");
		await page.user.click(await page.screen.findByText("Decline"));
		await waitFor(() => assert.deepEqual(replies, [{ kind: "decline" }]));
	});

	it("says the person can't sign in to a server not reached over HTTP, leaving Decline", async () => {
		const { page, at } = await opened({ transport: { kind: "stdio", command: "uvx", args: [] } });
		page.render(<McpSignInForm {...props(at, [])} />);
		await present("[data-mcp-sign-in-unavailable]");
		await page.screen.findByText("Decline");
	});

	it("leads to the server's Settings while its service still needs the person's own app; then signs in here", async () => {
		const slack = { kind: "http", url: "https://mcp.slack.com/mcp" } as const;
		const { page, at } = await opened({ transport: slack });
		page.render(<McpSignInForm {...props(at, [])} />);
		await present("[data-mcp-sign-in-request]");
		await page.loaded();
		assert.match(document.querySelector("[data-mcp-setup-needed]")?.textContent ?? "", /Slack needs its app/);
		assert.equal(
			(await present("[data-mcp-setup-open]")).getAttribute("href"),
			`/at/w/${at.workspace}/t/${at.thing}/settings`,
		);
		await page.loaded();
		assert.ok(document.querySelector("[data-mcp-sign-in]") === null, "no sign-in that can't work");
		const transport = { ...slack, oauth: { clientId: "1.2" } };
		await ownerCalls(McpServerKind.name, at, "setTransport", { transport });
		await present('[data-mcp-sign-in="ask"]');
	});

	it("draws nothing for someone who may not answer", async () => {
		const { page, at } = await opened();
		page.render(
			<>
				<McpSignInDescription input={{ server: at.thing, workspace: at.workspace }} />
				<McpSignInForm {...props(at, [])} canAnswer={false} />
			</>,
		);
		await page.screen.findByText("Sign in to GitHub");
		await page.loaded();
		assert.ok(document.querySelector("[data-mcp-sign-in-request]") === null, "no form");
		assert.deepEqual(
			page.frames.holds().filter(({ contract }) => contract === McpServerKind.contract.name),
			[],
			"the server not held",
		);
		assert.deepEqual(
			page.calls.log.filter(({ contract }) => contract === McpServerKind.contract.name),
			[],
			"nothing called on it",
		);
	});
});
