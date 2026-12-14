// An MCP server's Settings part (`server-settings.tsx`) on page stand-ins, its tools' sheet open: the connection going
// from connected to connecting draws none of the tools again (the tools stay while it reconnects), and one tool's
// description changing draws that tool's row alone. The part in a browser on the real server: `web.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { useThing } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { McpServerKind, type McpStatus, type McpTool } from "../contract.ts";
import { McpServerSettings } from "../server-settings.tsx";

const pi = ids.workspace("pi");
const server = ids.thing("files", McpServerKind);

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The part, held as its host holds it, read only. */
function Part() {
	const hold = useThing(McpServerKind, pi, server, []);
	return hold.kind === "ready" ? (
		<McpServerSettings held={hold.held} readOnly route={NO_ROUTE} thing={server} workspace={pi} />
	) : null;
}

/** Ten tools, the first one's description `first`, every object new. */
const tools = (first: string): McpTool[] =>
	Array.from({ length: 10 }, (_, n) => ({ name: `tool${n}`, title: "", description: n === 0 ? first : `Tool ${n}` }));

describe("an MCP server's tools on the page", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("draws no tool again while the connection changes, and only the tool that changed", async () => {
		const status = standInValue<McpStatus>({ kind: "connected" });
		const listed = standInValue<McpTool[]>(tools("Reads"));
		page = await pageStandIns(
			{
				builtIns: ["things"],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [{ thing: server, kind: McpServerKind.name, name: "Files", ticks: ["read"] }],
				},
				serve: [
					standIn(McpServerKind, ({ self, answer }) => ({
						transport: () => constant(null),
						status: () => status.watch(self),
						tools: () => listed.watch(self),
						source: () => constant(null),
						inputSchemas: () => constant({}),
						outputSchemas: () => constant({}),
						instructions: () => constant(""),
						signedIn: () => constant(false),
						setTransport: (args, ctx) => answer("setTransport", args, ctx),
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
		page.render(<Part />);
		await page.user.click(await page.screen.findByText("Tools"));
		await waitFor(() => assert.equal(document.querySelectorAll("[data-mcp-tool]").length, 10));
		page.rendered("ToolRow");
		page.rendered("ToolList");
		page.rendered("McpServerSettings");
		status.set({ kind: "connecting", problem: null });
		// The part drew the new status (its problem lines and its Tools row follow it).
		await waitFor(() => assert.notEqual(page!.rendered("McpServerSettings").length, 0));
		assert.deepEqual(page.rendered("ToolList"), [], "the list not drawn again while only the connection changed");
		listed.set(tools("Reads a file"));
		await page.screen.findByText("Reads a file");
		assert.deepEqual(page.rendered("ToolRow"), ["tool0"], "only the changed tool's row");
		assert.deepEqual(page.errors, []);
	});
});
