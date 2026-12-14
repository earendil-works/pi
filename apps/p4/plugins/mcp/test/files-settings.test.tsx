// The MCP files' Settings part seen from a session (`files-settings.tsx`) on page stand-ins, 20 file servers at one
// location: one server going from connected to connecting renders that server's row alone, though every report of the
// session's status arrives as new objects (a row takes only what it draws); in a server's open sheet, one tool's
// description changing renders that tool's row alone. At a project it shows only the note and the switches, no servers
// (`files-page.test.ts` moved it, ERNDL-1768). The part in a browser on the real server: `files-page.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { useLocate, useThing } from "@earendil-works/p4/v1/web";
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

/** The part's page, the session's status `reported`, or failing (`"fails"`: the status can't be held). */
function opened(reported: ReturnType<typeof standInValue<FileStatus>> | "fails"): Promise<PageStandIns> {
	return pageStandIns(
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
							(_params, _principal, _admitted, self) => {
								if (reported === "fails") throw new Error("the board can't be read");
								return { status: reported.watch(self) };
							},
							{ admit: () => constant(allow({})) },
						),
				},
			],
		},
		context,
	);
}

/** One location's status: `servers` running, each with no tools, and `refused` entries left out of their files. */
function placed(
	servers: readonly string[],
	refused: readonly { readonly path: string; readonly server: string }[] = [],
): FileStatus {
	return {
		kind: "known",
		thing: files,
		places: [
			{
				machine: "local",
				folder: ids.folder("/work"),
				state: {
					kind: "read",
					files: refused.map(({ path, server }) => ({
						path,
						source: "machine" as const,
						found: true,
						off: false,
						problems: [{ server, reason: "uses auth" }],
					})),
				},
				servers: servers.map((name) => ({ name, status: { kind: "connected" as const }, tools: [] })),
			},
		],
	};
}

describe("the MCP files' sheets", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("a server's sheet goes, with its history entry, when the server stops while it is open", async () => {
		const reported = standInValue<FileStatus>(placed(["a", "b"]));
		page = await opened(reported);
		page.render(<Part />);
		const row = await waitFor(() => {
			const found = document.querySelector('[data-mcp-file-server="a"]');
			assert.ok(found !== null, "server a's row");
			return found;
		});
		await page.user.click(row);
		await waitFor(() => assert.ok(document.querySelector("[data-sheet-close]") !== null));
		const before = page.log.moves.length;
		reported.set(placed(["b"]));
		await waitFor(() => assert.ok(document.querySelector("[data-sheet-close]") === null));
		await waitFor(() =>
			assert.deepEqual(
				page!.log.moves.slice(before).map(({ kind }) => kind),
				["traverse"],
			),
		);
		assert.deepEqual(page.errors, []);
	});

	it("two entries of one name left out of two files open one sheet each", async () => {
		const both = [
			{ path: "/home/anna/.pi/p4/mcp.json", server: "x" },
			{ path: "/work/.pi/mcp.json", server: "x" },
		];
		page = await opened(standInValue<FileStatus>(placed([], both)));
		page.render(<Part />);
		const rows = await waitFor(() => {
			const found = document.querySelectorAll('[data-mcp-file-refused="x"]');
			assert.equal(found.length, 2);
			return found;
		});
		await page.user.click(rows[0]!);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-sheet-close]").length, 1));
		assert.equal(document.querySelectorAll("[data-mcp-file-reason]").length, 1, "one sheet");
		assert.deepEqual(page.errors, []);
	});

	it("a status that fails says why, not Not available", async () => {
		page = await opened("fails");
		page.render(<Part />);
		await waitFor(() => assert.ok((document.querySelector("[data-error-line]")?.textContent ?? "") !== ""));
		assert.ok(document.querySelector("[data-things-not-available]") === null, "not a refusal");
	});
});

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
		// Each server's own part renders with the new report; only server 0's row draws again.
		assert.equal(page.rendered("ServerRow").length, 1, "only server 0's row");
		await page.user.click(document.querySelector('[data-mcp-file-server="server 0"]')!);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-mcp-tool]").length, 3));
		page.rendered("ToolRow");
		reported.set(status("connecting", "Reads a file, whole"));
		await page.screen.findByText("Reads a file, whole");
		assert.deepEqual(page.rendered("ToolRow"), ["read"], "only the changed tool's row");
		assert.deepEqual(page.errors, []);
	});
});

const project = ids.workspace("project");

/** The part at the project, Pi's MCP files from above, and the kind of the place Locate answers it at. */
function AtProject() {
	const hold = useThing(McpFilesKind, project, files, []);
	// The part's own Locate (`ThingPart` holds it too): once this answers, the part has its answer.
	const located = useLocate({ kind: "thing", workspace: project, thing: files });
	return (
		<>
			<output data-at="">{located.kind === "ready" ? located.path.at(-1)?.kind : ""}</output>
			{hold.kind === "ready" ? (
				<McpFilesSettings held={hold.held} readOnly route={NO_ROUTE} thing={files} workspace={project} />
			) : null}
		</>
	);
}

describe("the MCP files' part at a project", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("shows only the switches at a project", async () => {
		page = await pageStandIns(
			{
				builtIns: ["things"],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [{ thing: files, kind: McpFilesKind.name, name: "mcp.json", ticks: ["read"] }],
					children: [{ workspace: project, kind: ids.kind("pi.coding.project"), name: "webshop" }],
				},
				serve: [
					standIn(McpFilesKind, ({ answer }) => ({
						machineFile: () => constant(true),
						projectFile: () => constant(false),
						set: (args, ctx) => answer("set", args, ctx),
					})),
				],
			},
			context,
		);
		page.render(<AtProject />);
		await waitFor(() =>
			assert.ok(document.querySelector('[data-mcp-files-switch="projectFile"]') !== null, "the switches"),
		);
		await waitFor(() => assert.equal(document.querySelector("[data-at]")?.textContent, "pi.coding.project"));
		assert.ok(
			document.querySelector("[data-mcp-files-places], [data-mcp-files-state]") === null,
			"no servers at a project",
		);
		assert.deepEqual(page.errors, []);
	});
});
