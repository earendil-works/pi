// The form of the agents' sign-in ask (`sign-in-form.tsx`) on page stand-ins, the server held where the agents reached
// it: while it asks for a sign-in, its Sign in row in place, a finished sign-in kept through its Edit and then the
// request answered once connected. A server already connected offers Done. Without Edit, or for a server not
// reached over HTTP, it says the person can't sign in here, Decline left; a reply that failed says so; for someone who
// may not answer, nothing. The description names the server.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, type Static } from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandInValue,
	standIn,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { componentOf, type RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { SignInForm, type SignInFormProps } from "@earendil-works/pi-roam/v1/web/auth";
import { waitFor } from "@testing-library/dom";
import { McpServerKind, type McpStatus, type McpTransport } from "../contract.ts";
import { messages } from "../messages.ts";
import { McpSignInDescription, McpSignInForm } from "../sign-in-form.tsx";
import type { McpSignInRequest } from "../sign-in-request.ts";
import mcpWeb from "../web.tsx";

const pi = ids.workspace("pi");
const server = ids.thing("github", McpServerKind);
const challenge: McpStatus = { kind: "signIn", problem: { message: messages.message("signInNeeded"), details: "" } };

/** Auth's sign-in form, faked: Done hands attempt `a1` over. */
function FakeSignIn({ onDone }: SignInFormProps) {
	return (
		<button data-fake-done="" onClick={() => void onDone("a1" as AttemptId)} type="button">
			Done
		</button>
	);
}

/** What the form's answer and decline were called with, in order. */
type Replies = { kind: "answer" | "decline"; value?: unknown }[];

/** The form's props for the request about `server`, its replies recorded in `replies`. */
function props(
	replies: Replies,
): RequestFormProps<Static<typeof McpSignInRequest.input>, Static<typeof McpSignInRequest.answer>> {
	return {
		request: "r1" as never,
		workspace: pi,
		place: "Pi",
		openSheet: () => {},
		input: { server, workspace: pi },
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

/** A page whose server has `ticks`, `transport`, `status` and whether it is `signedIn`. */
function opened({
	ticks = ["read", "use", "edit"],
	transport = { kind: "http", url: "https://mcp.example/mcp" },
	status = standInValue<McpStatus>(challenge),
	signedIn = false,
}: {
	readonly ticks?: string[];
	readonly transport?: McpTransport;
	readonly status?: StandInValue<McpStatus>;
	readonly signedIn?: boolean;
} = {}): Promise<PageStandIns> {
	return pageStandIns(
		{
			builtIns: ["things"],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing: server, kind: McpServerKind.name, name: "GitHub", ticks }],
			},
			components: [componentOf(SignInForm, FakeSignIn)],
			facets: [{ name: "mcp", facet: mcpWeb }],
			// The sign-in kept: the one call the form makes on the server.
			answers: ({ method }) => (method === "signIn" ? null : undefined),
			serve: [
				standIn(McpServerKind, ({ self, answer }) => ({
					transport: () => constant(transport),
					status: () => status.watch(self),
					tools: () => constant([]),
					source: () => constant(null),
					alias: () => constant(""),
					inputSchemas: () => constant({}),
					outputSchemas: () => constant({}),
					instructions: () => constant(""),
					signedIn: () => constant(signedIn),
					clientSecretSet: () => constant(false),
					setClientSecret: (args, ctx) => answer("setClientSecret", args, ctx),
					setTransport: (args, ctx) => answer("setTransport", args, ctx),
					setAlias: (args, ctx) => answer("setAlias", args, ctx),
					reconnect: (ctx) => answer("reconnect", undefined, ctx),
					call: (args, ctx) => answer("call", args, ctx),
					startSignIn: (args, ctx) => answer("startSignIn", args, ctx),
					signIn: (args, ctx) => answer("signIn", args, ctx),
					signOut: (args, ctx) => answer("signOut", args, ctx),
				})),
			],
		},
		context,
	);
}

/** The element `selector` names, once it shows. */
function shown(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} shows`);
		return found;
	});
}

describe("the sign-in ask's form", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("keeps the sign-in through Edit and answers only once the server connects", async () => {
		const replies: Replies = [];
		const status = standInValue<McpStatus>(challenge);
		page = await opened({ status });
		page.render(<McpSignInForm {...props(replies)} />);
		await page.user.click(await shown('[data-mcp-sign-in="ask"] [data-fake-done]'));
		assert.deepEqual(
			page.log.calls.flatMap(({ method, args }) => (method === "signIn" ? [args] : [])),
			[{ attempt: "a1" }],
		);
		status.set({ kind: "connecting", problem: null });
		await page.screen.findByText(messages.in(undefined)("connecting"));
		assert.ok(document.querySelector("[data-mcp-sign-in-finish]") === null);
		assert.deepEqual(replies, []);
		status.set({ kind: "connected" });
		await waitFor(() => assert.deepEqual(replies, [{ kind: "answer", value: {} }]));
		assert.deepEqual(page.errors, []);
	});

	it("leaves a failed reconnect unanswered and offers Done only after recovery", async () => {
		const replies: Replies = [];
		const status = standInValue<McpStatus>(challenge);
		page = await opened({ status });
		page.render(<McpSignInForm {...props(replies)} />);
		await page.user.click(await shown('[data-mcp-sign-in="ask"] [data-fake-done]'));
		status.set({ kind: "failed", problem: { message: messages.message("failed"), details: "" } });
		await page.screen.findByText(messages.in(undefined)("failed"));
		assert.ok(document.querySelector("[data-mcp-sign-in-finish]") === null);
		await page.screen.findByText("Decline");
		status.set({ kind: "connected" });
		await shown("[data-mcp-sign-in-finish]");
		assert.deepEqual(replies, []);
	});

	it("offers Done for an already connected server, signed in or not", async () => {
		const replies: Replies = [];
		const status = standInValue<McpStatus>({ kind: "connected" });
		page = await opened({ status, signedIn: true });
		page.render(<McpSignInForm {...props(replies)} />);
		await shown("[data-mcp-sign-in-done]");
		assert.ok(document.querySelector("[data-mcp-sign-in]") === null, "no Sign in row");
		await page.user.click(await shown("[data-mcp-sign-in-finish]"));
		await waitFor(() => assert.deepEqual(replies, [{ kind: "answer", value: {} }]));
		await page.close(context);
		// Reached somewhere that needs no sign-in: nothing kept, and no Sign in row either.
		page = await opened({ status, signedIn: false });
		page.render(<McpSignInForm {...props([])} />);
		assert.equal((await shown("[data-mcp-sign-in-done]")).textContent, messages.in(undefined)("connected"));
		assert.ok(document.querySelector("[data-mcp-sign-in]") === null, "no Sign in row");
	});

	it("says when the person's reply didn't go through", async () => {
		page = await opened();
		page.render(<McpSignInForm {...props([])} failed />);
		await page.screen.findByText(messages.in(undefined)("signInRequestFailed"));
	});

	it("says the person can't sign in without Edit, or to a server not reached over HTTP, leaving Decline", async () => {
		const replies: Replies = [];
		page = await opened({ ticks: ["read"] });
		page.render(<McpSignInForm {...props(replies)} />);
		await shown("[data-mcp-sign-in-unavailable]");
		await page.user.click(await page.screen.findByText("Decline"));
		await waitFor(() => assert.deepEqual(replies, [{ kind: "decline" }]));
		await page.close(context);
		page = await opened({ transport: { kind: "stdio", command: "uvx", args: [] } });
		page.render(<McpSignInForm {...props([])} />);
		await shown("[data-mcp-sign-in-unavailable]");
	});

	it("leads to the server's Settings while its service still needs the person's own app; then signs in here", async () => {
		const slack = { kind: "http", url: "https://mcp.slack.com/mcp" } as const;
		page = await opened({ transport: slack });
		page.render(<McpSignInForm {...props([])} />);
		await waitFor(() =>
			assert.match(document.querySelector("[data-mcp-setup-needed]")?.textContent ?? "", /Slack needs its app/),
		);
		assert.equal(
			document.querySelector("[data-mcp-setup-open]")?.getAttribute("href"),
			`/at/w/${pi}/t/${server}/settings`,
		);
		assert.ok(document.querySelector("[data-mcp-sign-in]") === null, "no sign-in that can't work");
		await page.close(context);
		page = await opened({ transport: { ...slack, oauth: { clientId: "1.2" } } });
		page.render(<McpSignInForm {...props([])} />);
		await waitFor(() => assert.ok(document.querySelector('[data-mcp-sign-in="ask"]') !== null));
	});

	it("draws nothing for someone who may not answer", async () => {
		page = await opened();
		page.render(
			<>
				<McpSignInDescription input={{ server, workspace: pi }} />
				<McpSignInForm {...props([])} canAnswer={false} />
			</>,
		);
		await page.screen.findByText("Sign in to GitHub");
		assert.ok(document.querySelector("[data-mcp-sign-in-request]") === null, "no form");
		assert.deepEqual(
			page.log.calls.filter(({ contract }) => contract === McpServerKind.contract.name),
			[],
			"nothing called on the server",
		);
	});
});
