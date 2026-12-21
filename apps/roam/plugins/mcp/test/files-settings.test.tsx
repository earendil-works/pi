// The MCP files' Settings part seen from a session (`files-settings.tsx`) on page stand-ins, 20 file servers at one
// location: one server going from connected to connecting renders that server's row alone, though every report of the
// session's status arrives as new objects (a row takes only what it draws); in a server's open sheet, one tool's
// description changing renders that tool's row alone. A server by URL's sheet shows its address and, for a caller with
// Edit, Sign in while it asks for one, Sign in again and Sign out (of its key) while one is kept; a server a Settings
// server replaces says so. At a project it shows only the note and the switches, no servers
// (`files-page.test.ts` moved it, ERNDL-1768). The part in a browser on the real server: `files-page.test.ts`.
// The session's Settings overview reads the same array of names while the report stays the same. Source switches
// write independently, unlike a make form's checkboxes. Rejected entries expand beside the list without navigating.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MachineV1 } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { type MakeState, useLocate, useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useLayoutEffect } from "react";
import type { McpTool } from "../contract.ts";
import { useSessionFileServerNames } from "../contract.web.ts";
import { type FileStatus, McpFileStatus } from "../file-status.ts";
import { McpFilesKind, type McpFilesSwitches } from "../files-kind.ts";
import { McpFilesMake, McpFilesSettings } from "../files-settings.tsx";
import { serverKey } from "../own.ts";
import mcpWeb from "../web.tsx";

const pi = ids.workspace("pi");
const session = ids.session("s");
const files = ids.thing("files", McpFilesKind);

/** The session's machine. */
const LOCAL = ids.thing("local", MachineV1);

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The part, held as its host holds it, read only. */
function Part() {
	const hold = useThing(McpFilesKind, session, files, []);
	return hold.kind === "ready" ? (
		<McpFilesSettings held={hold.held} kept={null} readOnly route={NO_ROUTE} thing={files} workspace={session} />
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
				machine: LOCAL,
				folder: ids.folder("/work"),
				state: { kind: "read", files: [], replaced: [] },
				servers: Array.from({ length: 20 }, (_, n) => ({
					name: `server ${n}`,
					status: n === 0 && kind === "connecting" ? { kind, problem: null } : { kind: "connected" as const },
					tools: n === 0 ? tools(firstTool) : [],
					http: null,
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
					signIns: () => constant({}),
					set: (args, ctx) => answer("set", args, ctx),
					startSignIn: (args, ctx) => answer("startSignIn", args, ctx),
					signIn: (args, ctx) => answer("signIn", args, ctx),
					signOut: (args, ctx) => answer("signOut", args, ctx),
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
				machine: LOCAL,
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
					replaced: [],
				},
				servers: servers.map((name) => ({ name, status: { kind: "connected" as const }, tools: [], http: null })),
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

	it("two refusals with the same name expand independently, without a sheet or history step", async () => {
		const both = [
			{ path: "/home/anna/.config/pi/mcp.json", server: "x" },
			{ path: "/work/.pi/mcp.json", server: "x" },
		];
		const reported = standInValue<FileStatus>(placed([], both));
		page = await opened(reported);
		page.render(<Part />);
		const rows = await waitFor(() => {
			const found = document.querySelectorAll('[data-mcp-file-refused="x"]');
			assert.equal(found.length, 2);
			return found;
		});
		const before = page.log.moves.length;
		const paths = () => [...document.querySelectorAll("[data-mcp-file-path]")].map((one) => one.textContent);
		assert.deepEqual(paths(), []);
		await page.user.click(rows[0]!);
		await waitFor(() => assert.deepEqual(paths(), [both[0]!.path]));
		assert.equal(rows[0]!.getAttribute("aria-expanded"), "true");
		assert.equal(document.querySelector("[data-mcp-file-reason]")?.textContent, "uses auth");
		await page.user.click(rows[1]!);
		await waitFor(() =>
			assert.deepEqual(
				paths(),
				both.map(({ path }) => path),
			),
		);
		reported.set(placed([], [both[1]!]));
		await waitFor(() => assert.deepEqual(paths(), [both[1]!.path]));
		assert.ok(document.querySelector('[role="dialog"]') === null);
		assert.deepEqual(page.log.moves.slice(before), []);
		assert.deepEqual(page.errors, []);
	});

	it("follows a focused refusal to its server row but leaves focus elsewhere alone", async () => {
		const path = "/work/.pi/mcp.json";
		const reported = standInValue<FileStatus>(
			placed(
				[],
				[
					{ path, server: "a" },
					{ path, server: "b" },
				],
			),
		);
		page = await opened(reported);
		page.render(<Part />);
		const warning = await page.screen.findByRole("button", { name: /b · Not loaded/ });
		await page.user.click(warning);
		assert.ok(document.activeElement === warning);
		reported.set(placed(["b"], [{ path, server: "a" }]));
		await waitFor(() => assert.equal(document.activeElement?.getAttribute("data-mcp-file-server"), "b"));
		reported.set(placed(["a", "b"]));
		await waitFor(() => assert.ok(document.querySelector('[data-mcp-file-server="a"]')));
		assert.equal(document.activeElement?.getAttribute("data-mcp-file-server"), "b");
		assert.deepEqual(page.errors, []);
	});

	it("distinguishes reading, another effective setting, no servers and a missing machine", async () => {
		const reported = standInValue<FileStatus>({ kind: "reading" });
		page = await opened(reported);
		page.render(<Part />);
		const line = (key: string) =>
			waitFor(() =>
				assert.equal(document.querySelector("[data-mcp-files-state]")?.getAttribute("data-mcp-files-state"), key),
			);
		await line("filesReading");
		reported.set({ kind: "known", thing: ids.thing("other", McpFilesKind), places: [] });
		await line("filesOther");
		reported.set(placed([]));
		await line("filesNone");
		reported.set({
			kind: "known",
			thing: files,
			places: [{ machine: LOCAL, folder: ids.folder("/work"), servers: [], state: { kind: "noMachine" } }],
		});
		await line("filesNoMachine");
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

	it("keeps the names array across renders and updates it with the session's report", async () => {
		const reported = standInValue<FileStatus>(placed(["a", "b"]));
		page = await opened(reported);
		let names: readonly string[] | undefined;
		function Names({ step }: { readonly step: number }) {
			const current = useSessionFileServerNames(session);
			useLayoutEffect(() => {
				names = current;
			});
			return <output>{step}</output>;
		}
		page.render(<Names step={1} />);
		await waitFor(() => assert.deepEqual(names, ["a", "b"]));
		const first = names;
		page.render(<Names step={2} />);
		await page.screen.findByText("2");
		assert.equal(names, first, "the same names array while the status stays");
		reported.set(placed(["b"]));
		await waitFor(() => assert.deepEqual(names, ["b"]));
		assert.deepEqual(page.errors, []);
	});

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
						signIns: () => constant({}),
						set: (args, ctx) => answer("set", args, ctx),
						startSignIn: (args, ctx) => answer("startSignIn", args, ctx),
						signIn: (args, ctx) => answer("signIn", args, ctx),
						signOut: (args, ctx) => answer("signOut", args, ctx),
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
		await waitFor(() =>
			assert.equal(document.querySelector('[data-mcp-tool="read"]')?.textContent, "read\nReads a file, whole"),
		);
		assert.deepEqual(page.rendered("ToolRow"), ["read"], "only the changed tool's row");
		assert.deepEqual(page.errors, []);
	});
});

/** The part, held as its host holds it, editable. */
function EditablePart({ workspace = session }: { readonly workspace?: WorkspaceId }) {
	const hold = useThing(McpFilesKind, workspace, files, []);
	return hold.kind === "ready" ? (
		<McpFilesSettings
			held={hold.held}
			readOnly={false}
			kept={null}
			route={NO_ROUTE}
			thing={files}
			workspace={workspace}
		/>
	) : null;
}

/** The key of the server by URL "web" in these cases. */
const WEB_KEY = serverKey("mcp__web", "https://web.example/mcp", LOCAL);

/** One location's status: the server by URL "web", `kind`, and "docs" a Settings server replaces. */
function byUrl(kind: "signIn" | "connected"): FileStatus {
	const problem = { message: { namespace: "pi.mcp", key: "signInNeeded", params: [] }, details: "401" };
	return {
		kind: "known",
		thing: files,
		places: [
			{
				machine: LOCAL,
				folder: ids.folder("/work"),
				state: { kind: "read", files: [], replaced: [{ name: "docs", url: "https://docs.example/mcp" }] },
				servers: [
					{
						name: "web",
						status: kind === "signIn" ? { kind, problem } : { kind },
						tools: [],
						http: { url: "https://web.example/mcp", key: WEB_KEY },
					},
				],
			},
		],
	};
}

/** The editable part's page: the session's status `kind`, the thing's sign-ins `signIns`. */
function openedByUrl(kind: "signIn" | "connected", signIns: Record<string, string>): Promise<PageStandIns> {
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
						things: [{ thing: files, kind: McpFilesKind.name, name: "mcp.json", ticks: ["read", "edit"] }],
					},
				],
			},
			// The plugin's page facet: its texts.
			facets: [{ name: "mcp", facet: mcpWeb }],
			serve: [
				standIn(McpFilesKind, ({ answer }) => ({
					machineFile: () => constant(true),
					projectFile: () => constant(false),
					signIns: () => constant(signIns),
					set: (args, ctx) => answer("set", args, ctx),
					startSignIn: (args, ctx) => answer("startSignIn", args, ctx),
					signIn: (args, ctx) => answer("signIn", args, ctx),
					signOut: (args, ctx) => answer("signOut", args, ctx),
				})),
				{
					serve: (host) =>
						host.serve(
							McpFileStatus,
							(_params, _principal, _admitted, self) => ({
								status: standInValue<FileStatus>(byUrl(kind)).watch(self),
							}),
							{ admit: () => constant(allow({})) },
						),
				},
			],
		},
		context,
	);
}

/** Opens server "web"'s sheet. */
async function openWeb(page: PageStandIns): Promise<void> {
	const row = await waitFor(() => {
		const found = document.querySelector('[data-mcp-file-server="web"]');
		assert.ok(found !== null, "web's row");
		return found;
	});
	await page.user.click(row);
	await waitFor(() => assert.ok(document.querySelector("[data-mcp-file-url]") !== null, "its sheet"));
}

describe("a server by URL in the MCP files' part", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("offers Sign in in its sheet while it asks for one, and no Sign out", async () => {
		page = await openedByUrl("signIn", {});
		page.render(<EditablePart />);
		await openWeb(page);
		assert.equal(document.querySelector("[data-mcp-file-url]")?.textContent, "https://web.example/mcp");
		await waitFor(() => assert.ok(document.querySelector('[data-mcp-sign-in="ask"]') !== null, "Sign in"));
		assert.ok(document.querySelector("[data-mcp-sign-out]") === null, "nothing to sign out of");
		assert.deepEqual(page.errors, []);
	});

	it("keeps Sign in available to an inherited server's Editor when there are no tools", async () => {
		page = await openedByUrl("signIn", {});
		page.render(<Part />);
		await openWeb(page);
		const sheet = document.querySelector("[data-things-row-sheet]");
		assert.match(sheet?.textContent ?? "", /Needs you to sign in.*No tools available/);
		assert.ok(sheet?.querySelector('[data-mcp-sign-in="ask"]'));
		assert.equal(document.querySelectorAll("[data-mcp-files-switch][data-disabled]").length, 2);
		assert.deepEqual(page.errors, []);
	});

	it("offers Sign in again and Sign out while one is kept for its key; Sign out drops that key", async () => {
		page = await openedByUrl("connected", { [WEB_KEY]: "r1" });
		page.render(<EditablePart />);
		await openWeb(page);
		await waitFor(() => assert.ok(document.querySelector('[data-mcp-sign-in="again"]') !== null, "Sign in again"));
		await page.user.click(document.querySelector("[data-mcp-sign-out] button, [data-mcp-sign-out]")!);
		await waitFor(() =>
			assert.deepEqual(
				page!.log.calls.filter(({ method }) => method === "signOut").map(({ args }) => args),
				[{ key: WEB_KEY }],
			),
		);
	});

	it("says a server a Settings server replaces uses it", async () => {
		page = await openedByUrl("connected", {});
		page.render(<EditablePart />);
		await waitFor(() =>
			assert.match(
				document.querySelector('[data-mcp-file-replaced="docs"]')?.textContent ?? "",
				/Uses the MCP server added in Settings for https:\/\/docs\.example\/mcp/,
			),
		);
		assert.deepEqual(page.errors, []);
	});
});

describe("the mcp.json sources", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("writes each switch independently and retries a refused change from its saved value", async () => {
		const first = Promise.withResolvers<void>();
		const machine = standInValue<boolean>(true);
		const projectFile = standInValue<boolean>(false);
		let attempts = 0;
		page = await pageStandIns(
			{
				builtIns: ["things"],
				facets: [{ name: "mcp", facet: mcpWeb }],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [{ thing: files, kind: McpFilesKind.name, name: "mcp.json", ticks: ["read", "edit"] }],
					children: [{ workspace: project, kind: ids.kind("pi.coding.project"), name: "Project" }],
				},
				serve: [
					standIn(McpFilesKind, ({ self, answer }) => ({
						machineFile: () => machine.watch(self),
						projectFile: () => projectFile.watch(self),
						signIns: () => constant({}),
						set: async (change) => {
							if (change.machineFile !== undefined) {
								if (++attempts === 1) await first.promise;
								machine.set(change.machineFile);
							}
							if (change.projectFile !== undefined) projectFile.set(change.projectFile);
							return null;
						},
						startSignIn: (args, ctx) => answer("startSignIn", args, ctx),
						signIn: (args, ctx) => answer("signIn", args, ctx),
						signOut: (args, ctx) => answer("signOut", args, ctx),
					})),
				],
			},
			context,
		);
		page.render(<EditablePart workspace={pi} />);
		const home = await page.screen.findByRole("switch", { name: /The machine's file/ });
		const local = await page.screen.findByRole("switch", { name: /The project's file/ });
		await page.user.click(home);
		await waitFor(() => assert.ok(home.hasAttribute("data-disabled")));
		assert.equal(home.getAttribute("aria-checked"), "true");
		await page.user.click(local);
		await waitFor(() => assert.equal(local.getAttribute("aria-checked"), "true"));
		first.reject(new Error("Refused"));
		await waitFor(() => assert.ok(document.querySelector("[data-error-line]")));
		assert.equal(home.getAttribute("aria-checked"), "true");
		await page.user.click(home);
		await waitFor(() => assert.equal(home.getAttribute("aria-checked"), "false"));
		assert.ok(document.querySelector("[data-error-line]") === null);
		assert.deepEqual(
			page.log.calls.filter(({ method }) => method === "set").map(({ args }) => args),
			[{ machineFile: false }, { projectFile: true }, { machineFile: false }],
		);
		page.behavior.setTicks(files, ["read"]);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-mcp-files-switch][data-disabled]").length, 2));
		// An override starts from the two saved choices, even after losing Edit at Global.
		const states: MakeState<McpFilesSwitches>[] = [];
		page.render(
			<McpFilesMake
				blocked={false}
				workspace={project}
				overrides={files}
				onState={(state) => {
					states.push(state);
				}}
			/>,
		);
		await waitFor(() =>
			assert.deepEqual(states.at(-1), { kind: "ready", input: { machineFile: false, projectFile: true } }),
		);
		assert.deepEqual(page.errors, []);
	});

	it("keeps source selections in the Make draft with the same file paths", async () => {
		page = await pageStandIns({ builtIns: ["things"], facets: [{ name: "mcp", facet: mcpWeb }] }, context);
		const states: MakeState<McpFilesSwitches>[] = [];
		page.render(
			<McpFilesMake
				blocked={false}
				workspace={pi}
				onState={(state) => {
					states.push(state);
				}}
			/>,
		);
		const home = await page.screen.findByRole("checkbox", { name: "The machine's file" });
		const local = await page.screen.findByRole("checkbox", { name: "The project's file" });
		assert.ok(home.closest("label")?.textContent?.includes("~/.config/pi/mcp.json"));
		assert.ok(local.closest("label")?.textContent?.includes(".pi/mcp.json"));
		assert.deepEqual(states.at(-1), { kind: "ready", input: { machineFile: true, projectFile: false } });
		await page.user.click(home);
		await page.user.click(local);
		assert.deepEqual(states.at(-1), { kind: "ready", input: { machineFile: false, projectFile: true } });
		assert.deepEqual(
			page.log.calls.filter(({ method }) => method === "set"),
			[],
		);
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
				<McpFilesSettings
					held={hold.held}
					kept={null}
					readOnly
					route={NO_ROUTE}
					thing={files}
					workspace={project}
				/>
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
						signIns: () => constant({}),
						set: (args, ctx) => answer("set", args, ctx),
						startSignIn: (args, ctx) => answer("startSignIn", args, ctx),
						signIn: (args, ctx) => answer("signIn", args, ctx),
						signOut: (args, ctx) => answer("signOut", args, ctx),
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
