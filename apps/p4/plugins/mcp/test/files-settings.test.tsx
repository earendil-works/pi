// The MCP files' Settings part seen from a session (`files-settings.tsx`) on page stand-ins, 20 file servers at one
// location: one server going from connected to connecting renders that server's row alone, though every report of the
// session's status arrives as new objects (a row takes only what it draws); in a server's open sheet, one tool's
// description changing renders that tool's row alone. The part in a browser on the real server: `files-page.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { useThing } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import type { McpTool } from "../contract.ts";
import { type FileStatus, McpFileStatus } from "../file-status.ts";
import { McpFilesKind } from "../files-kind.ts";
import { McpFilesSettings } from "../files-settings.tsx";

const pi = ids.workspace("pi");
const session = ids.session("s");
const files = ids.thing("files", McpFilesKind);

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The part, held as its host holds it, read only. */
function Part() {
	const hold = useThing(McpFilesKind, session, files, []);
	return hold.kind === "ready" ? (
		<McpFilesSettings held={hold.held} readOnly route={NO_ROUTE} thing={files} workspace={session} />
	) : null;
}

/** Server 0's tools: three, the first one's description `first`. */
const tools = (first: string): McpTool[] => [
	{ name: "read", title: "", description: first },
	{ name: "write", title: "", description: "Writes a file" },
	{ name: "list", title: "", description: "Lists a folder" },
];

/** The session's status: 20 servers at one location, server 0 `kind` with `firstTool`'s tools, every object new. */
function status(kind: "connected" | "connecting", firstTool: string): FileStatus {
	return {
		kind: "known",
		thing: files,
		places: [
			{
				machine: "local",
				folder: ids.folder("/work"),
				state: { kind: "read", files: [] },
				servers: Array.from({ length: 20 }, (_, n) => ({
					name: `server ${n}`,
					status: n === 0 && kind === "connecting" ? { kind, problem: null } : { kind: "connected" as const },
					tools: n === 0 ? tools(firstTool) : [],
				})),
			},
		],
	};
}

describe("the MCP files' servers on the page", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("renders only the server that changed, and in its sheet only the tool that changed", async () => {
		const reported = standInValue<FileStatus>(status("connected", "Reads a file"));
		page = await pageStandIns(
			{
				builtIns: ["things"],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					children: [
						{
							workspace: session,
							kind: SessionWorkspace.name,
							name: "Session",
							things: [{ thing: files, kind: McpFilesKind.name, name: "mcp.json", ticks: ["read"] }],
						},
					],
				},
				serve: [
					standIn(McpFilesKind, ({ answer }) => ({
						machineFile: () => constant(true),
						projectFile: () => constant(false),
						set: (args, ctx) => answer("set", args, ctx),
					})),
					{
						serve: (host) =>
							host.serve(
								McpFileStatus,
								(_params, _principal, _admitted, self) => ({ status: reported.watch(self) }),
								{ admit: () => constant(allow({})) },
							),
					},
				],
			},
			context,
		);
		page.render(<Part />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-mcp-file-server]").length, 20));
		page.rendered("ServerRow");
		reported.set(status("connecting", "Reads a file"));
		await waitFor(() => assert.equal(document.querySelectorAll('[data-mcp-status="connecting"]').length, 1));
		assert.deepEqual(page.rendered("ServerRow"), ["server 0"], "only server 0's row");
		await page.user.click(document.querySelector('[data-mcp-file-server="server 0"]')!);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-mcp-tool]").length, 3));
		page.rendered("ToolRow");
		reported.set(status("connecting", "Reads a file, whole"));
		await page.screen.findByText("Reads a file, whole");
		assert.deepEqual(page.rendered("ToolRow"), ["read"], "only the changed tool's row");
		assert.deepEqual(page.errors, []);
	});
});
