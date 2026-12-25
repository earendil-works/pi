// The MCP files' Settings part seen from a session (`files-settings.tsx`) in a page of its own on the real server, what
// the session's worker runs told as its worker tells it (`McpFileReport`): 20 file servers at one
// location: one server going from connected to connecting renders that server's row alone, though every report of the
// session's status arrives as new objects (a row takes only what it draws); in a server's open sheet, one tool's
// description changing renders that tool's row alone. A server by URL's sheet shows its address and, for a caller with
// Edit, Sign in while it asks for one, Sign in again and Sign out (of its key) while one is kept; a server a Settings
// server replaces says so. At a project it shows only the note and the switches, no servers
// (`files-page.test.ts` moved it, ERNDL-1768). The part in a browser on the real server: `files-page.test.ts`.
// The session's Settings overview reads the same array of names while the report stays the same. Source switches
// write independently, unlike a make form's checkboxes. Rejected entries expand beside the list without navigating.
// roam-test: server plugins/mcp/test/mcp-service.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type InputOf, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage, ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import { type MakeState, useLocate, useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useLayoutEffect } from "react";
import { homeFolder } from "../../../test/component-world.node.ts";
import { BY, gone, present, worldPage } from "../../../test/world-page.tsx";
import type { McpTool } from "../contract.ts";
import { useSessionFileServerNames } from "../contract.web.ts";
import { type FileStatus, McpFileStatus } from "../file-status.ts";
import { type McpFilesId, McpFilesKind } from "../files-kind.ts";
import { McpFilesMake, McpFilesSettings } from "../files-settings.tsx";
import { serverKey } from "../own.ts";
import { mcpUrl, signedInForFile, workerReports } from "./mcp-case.node.ts";

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** Where a case's part is: the session, the Pi's MCP files and This device. */
type World = {
	readonly page: ComponentPage;
	readonly session: WorkspaceId;
	readonly files: McpFilesId;
	readonly machine: MachineId;
	/** Tells `status` as the session's worker. */
	reports(status: FileStatus): Promise<void>;
};

/** The owner's page, nothing drawn yet: the session "Session" in Pi, its MCP files the Pi's own. */
async function opened(options: Omit<ComponentPageOptions, "address"> = {}): Promise<World> {
	const { page, session } = await worldPage(
		{ as: "owner", builtIns: ["things", "auth", "mcp"], ...options },
		async ({ pi, place }) => ({ session: await place("Session", pi, SessionWorkspace) }),
	);
	const rows = await page.things.placesIn(page.pi);
	const of = (kind: { readonly name: string }) => rows.find((row) => row.kind === kind.name)!.thing;
	return {
		page,
		session,
		// The seeded thing of each kind.
		files: of(McpFilesKind) as McpFilesId,
		machine: of(ThisDevice) as unknown as MachineId,
		reports: (status) => workerReports(sessionOf(session), status),
	};
}

/** The part of MCP files `files` as their host holds it at `workspace`, read only unless `readOnly` is false. */
function Part({
	files,
	workspace,
	readOnly = true,
}: {
	readonly files: McpFilesId;
	readonly workspace: WorkspaceId;
	readonly readOnly?: boolean;
}) {
	const hold = useThing(McpFilesKind, workspace, files, []);
	return hold.kind === "ready" ? (
		<McpFilesSettings
			held={hold.held}
			kept={null}
			readOnly={readOnly}
			route={NO_ROUTE}
			thing={files}
			workspace={workspace}
		/>
	) : null;
}

/** Server 0's tools: three, the first one's description `first`. */
const tools = (first: string): McpTool[] => [
	{ name: "read", title: "", description: first },
	{ name: "write", title: "", description: "Writes a file" },
	{ name: "list", title: "", description: "Lists a folder" },
];

/** The session's status: 20 servers at one location, server 0 `kind` with `firstTool`'s tools, every object new. */
function twenty({ files, machine }: World, kind: "connected" | "connecting", firstTool: string): FileStatus {
	return {
		kind: "known",
		thing: files,
		places: [
			{
				machine,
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

/** One location's status: `servers` running, each with no tools, and `refused` entries left out of their files. */
function placed(
	{ files, machine }: World,
	servers: readonly string[],
	refused: readonly { readonly path: string; readonly server: string }[] = [],
): FileStatus {
	return {
		kind: "known",
		thing: files,
		places: [
			{
				machine,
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
	it("a server's sheet goes, with its history entry, when the server stops while it is open", async () => {
		const world = await opened();
		const { page, files, session } = world;
		await world.reports(placed(world, ["a", "b"]));
		page.render(<Part files={files} workspace={session} />);
		const row = await waitFor(() => {
			const found = document.querySelector('[data-mcp-file-server="a"]');
			assert.ok(found !== null, "server a's row");
			return found;
		});
		await page.user.click(row);
		await waitFor(() => assert.ok(document.querySelector("[data-sheet-close]") !== null));
		const before = page.moves.length;
		await world.reports(placed(world, ["b"]));
		await waitFor(() => assert.ok(document.querySelector("[data-sheet-close]") === null));
		await waitFor(() =>
			assert.deepEqual(
				page.moves.slice(before).map(({ kind }) => kind),
				["traverse"],
			),
		);
	});

	it("two refusals with the same name expand independently, without a sheet or history step", async () => {
		const both = [
			{ path: "/home/anna/.config/pi/mcp.json", server: "x" },
			{ path: "/work/.pi/mcp.json", server: "x" },
		];
		const world = await opened();
		const { page, files, session } = world;
		await world.reports(placed(world, [], both));
		page.render(<Part files={files} workspace={session} />);
		const rows = await waitFor(() => {
			const found = document.querySelectorAll('[data-mcp-file-refused="x"]');
			assert.equal(found.length, 2);
			return found;
		});
		const before = page.moves.length;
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
		await world.reports(placed(world, [], [both[1]!]));
		await waitFor(() => assert.deepEqual(paths(), [both[1]!.path]));
		assert.ok(document.querySelector('[role="dialog"]') === null);
		assert.deepEqual(page.moves.slice(before), []);
	});

	it("follows a focused refusal to its server row but leaves focus elsewhere alone", async () => {
		const path = "/work/.pi/mcp.json";
		const world = await opened();
		const { page, files, session } = world;
		await world.reports(
			placed(
				world,
				[],
				[
					{ path, server: "a" },
					{ path, server: "b" },
				],
			),
		);
		page.render(<Part files={files} workspace={session} />);
		const warning = await page.screen.findByRole("button", { name: /b · Not loaded/ });
		await page.user.click(warning);
		assert.ok(document.activeElement === warning);
		await world.reports(placed(world, ["b"], [{ path, server: "a" }]));
		await waitFor(() => assert.equal(document.activeElement?.getAttribute("data-mcp-file-server"), "b"));
		await world.reports(placed(world, ["a", "b"]));
		await present('[data-mcp-file-server="a"]');
		assert.equal(document.activeElement?.getAttribute("data-mcp-file-server"), "b");
	});

	it("distinguishes reading, another effective setting, no servers and a missing machine", async () => {
		const world = await opened();
		const { page, files, session, machine } = world;
		await world.reports({ kind: "reading" });
		page.render(<Part files={files} workspace={session} />);
		const line = (key: string) => present(`[data-mcp-files-state="${key}"]`);
		await line("filesReading");
		await world.reports({ kind: "known", thing: ids.thing("other", McpFilesKind), places: [] });
		await line("filesOther");
		await world.reports(placed(world, []));
		await line("filesNone");
		await world.reports({
			kind: "known",
			thing: files,
			places: [{ machine, folder: ids.folder("/work"), servers: [], state: { kind: "noMachine" } }],
		});
		await line("filesNoMachine");
	});

	it("a status that fails says why, not Not available", async () => {
		const { page, files, session } = await opened();
		page.calls.refuseHolds(McpFileStatus, "the board can't be read");
		page.render(<Part files={files} workspace={session} />);
		assert.notEqual((await present("[data-error-line]")).textContent, "");
		assert.ok(document.querySelector("[data-things-not-available]") === null, "not a refusal");
	});
});

describe("the MCP files' servers on the page", () => {
	it("keeps the names array across renders and updates it with the session's report", async () => {
		const world = await opened();
		const { page } = world;
		await world.reports(placed(world, ["a", "b"]));
		let names: readonly string[] | undefined;
		function Names({ step }: { readonly step: number }) {
			const current = useSessionFileServerNames(sessionOf(world.session));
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
		await world.reports(placed(world, ["b"]));
		await waitFor(() => assert.deepEqual(names, ["b"]));
	});

	it("renders only the server that changed, and in its sheet only the tool that changed", async () => {
		const world = await opened();
		const { page, files, session } = world;
		await world.reports(twenty(world, "connected", "Reads a file"));
		page.render(<Part files={files} workspace={session} />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-mcp-file-server]").length, 20));
		await page.loaded();
		page.rendered("ServerRow");
		await world.reports(twenty(world, "connecting", "Reads a file"));
		await waitFor(() => assert.equal(document.querySelectorAll('[data-mcp-status="connecting"]').length, 1));
		await page.loaded();
		// Each server's own part renders with the new report; only server 0's row draws again.
		assert.equal(page.rendered("ServerRow").length, 1, "only server 0's row");
		await page.user.click(await present('[data-mcp-file-server="server 0"]'));
		await waitFor(() => assert.equal(document.querySelectorAll("[data-mcp-tool]").length, 3));
		page.rendered("ToolRow");
		await world.reports(twenty(world, "connecting", "Reads a file, whole"));
		await waitFor(() =>
			assert.equal(document.querySelector('[data-mcp-tool="read"]')?.textContent, "read\nReads a file, whole"),
		);
		await page.loaded();
		assert.deepEqual(page.rendered("ToolRow"), ["read"], "only the changed tool's row");
	});
});

/** The server by URL "web" at `url` in these cases, and "docs" a Settings server replaces: one location's status. */
function byUrl({ files, machine }: World, kind: "signIn" | "connected", url: string): FileStatus {
	const problem = { message: { namespace: "pi.mcp", key: "signInNeeded", params: [] }, details: "401" };
	return {
		kind: "known",
		thing: files,
		places: [
			{
				machine,
				folder: ids.folder("/work"),
				state: { kind: "read", files: [], replaced: [{ name: "docs", url: "https://docs.example/mcp" }] },
				servers: [
					{
						name: "web",
						status: kind === "signIn" ? { kind, problem } : { kind },
						tools: [],
						http: { url, key: serverKey("mcp__web", url, machine) },
					},
				],
			},
		],
	};
}

/** Opens server "web"'s sheet. */
async function openWeb(page: ComponentPage): Promise<void> {
	await page.user.click(await present('[data-mcp-file-server="web"]'));
	await present("[data-mcp-file-url]");
}

const WEB = "https://web.example/mcp";

describe("a server by URL in the MCP files' part", () => {
	it("offers Sign in in its sheet while it asks for one, and no Sign out", async () => {
		const world = await opened();
		const { page, files, session } = world;
		await world.reports(byUrl(world, "signIn", WEB));
		page.render(<Part files={files} readOnly={false} workspace={session} />);
		await openWeb(page);
		assert.equal((await present("[data-mcp-file-url]")).textContent, WEB);
		await present('[data-mcp-sign-in="ask"] [data-providers-start]');
		await page.loaded();
		assert.ok(document.querySelector("[data-mcp-sign-out]") === null, "nothing to sign out of");
	});

	it("keeps Sign in available to an inherited server's Editor when there are no tools", async () => {
		const world = await opened();
		const { page, files, session } = world;
		await world.reports(byUrl(world, "signIn", WEB));
		page.render(<Part files={files} workspace={session} />);
		await openWeb(page);
		await page.loaded();
		const sheet = document.querySelector("[data-things-row-sheet]");
		assert.match(sheet?.textContent ?? "", /Needs you to sign in.*No tools available/);
		assert.ok(sheet?.querySelector('[data-mcp-sign-in="ask"]'));
		assert.equal(document.querySelectorAll("[data-mcp-files-switch][data-disabled]").length, 2);
	});

	it("offers Sign in again and Sign out while one is kept for its key; Sign out drops that key", async () => {
		const world = await opened();
		const { page, files, session, machine } = world;
		const url = await mcpUrl();
		await signedInForFile(page.person, { workspace: page.pi, thing: files, machine }, "web");
		await world.reports(byUrl(world, "connected", url));
		page.render(<Part files={files} readOnly={false} workspace={session} />);
		await openWeb(page);
		await present('[data-mcp-sign-in="again"] [data-providers-start]');
		await page.user.click(await present("[data-mcp-sign-out]"));
		await waitFor(() =>
			assert.deepEqual(
				page.calls.log.filter(({ method }) => method === "signOut").map(({ args }) => args[0]),
				[{ key: serverKey("mcp__web", url, machine) }],
			),
		);
		// None is kept any more, and the server asks for none.
		await gone("[data-mcp-sign-out]");
		await gone("[data-mcp-sign-in]");
	});

	it("says a server a Settings server replaces uses it", async () => {
		const world = await opened();
		const { page, files, session } = world;
		await world.reports(byUrl(world, "connected", WEB));
		page.render(<Part files={files} readOnly={false} workspace={session} />);
		assert.match(
			(await present('[data-mcp-file-replaced="docs"]')).textContent ?? "",
			/Uses the MCP server added in Settings for https:\/\/docs\.example\/mcp/,
		);
	});
});

/** What the page's own `set` calls asked, in order. */
const sets = (page: ComponentPage) =>
	page.calls.log.filter(({ method }) => method === "set").map(({ args }) => args[0]);

/** The Pi's MCP files' page for an Editor of the Pi, who loses that later, with the project "Project" below it. */
async function sources() {
	const { page, project } = await worldPage(
		{ as: "outsider", builtIns: ["things", "auth", "mcp"] },
		async ({ pi, place, role }) => {
			await role(pi, "editor");
			return { project: await place("Project", pi, Project, { folder: await homeFolder("project") }) };
		},
	);
	const row = (await page.things.placesIn(page.pi)).find(({ kind }) => kind === McpFilesKind.name);
	return { page, project, files: row!.thing as McpFilesId };
}

describe("the mcp.json sources", () => {
	it("writes each switch independently and retries a refused change from its saved value", async () => {
		const { page, project, files } = await sources();
		page.render(<Part files={files} readOnly={false} workspace={page.pi} />);
		const home = await page.screen.findByRole("switch", { name: /The machine's file/ });
		const local = await page.screen.findByRole("switch", { name: /The project's file/ });
		const first = page.calls.hold(McpFilesKind.contract, "set");
		await page.user.click(home);
		await first.made;
		await waitFor(() => assert.ok(home.hasAttribute("data-disabled")));
		assert.equal(home.getAttribute("aria-checked"), "true");
		await page.user.click(local);
		await waitFor(() => assert.equal(local.getAttribute("aria-checked"), "true"));
		first.refuse(new Error("Refused"));
		await present("[data-error-line]");
		assert.equal(home.getAttribute("aria-checked"), "true");
		await page.user.click(home);
		await waitFor(() => assert.equal(home.getAttribute("aria-checked"), "false"));
		assert.ok(document.querySelector("[data-error-line]") === null);
		assert.deepEqual(sets(page), [{ machineFile: false }, { projectFile: true }, { machineFile: false }]);
		await page.things.setRole({
			workspace: page.pi,
			party: { kind: "person", person: page.person },
			role: "viewer",
			source: BY,
			by: BY,
		});
		await waitFor(() => assert.equal(document.querySelectorAll("[data-mcp-files-switch][data-disabled]").length, 2));
		// An override starts from the two saved choices, even after losing Edit at Global.
		const states: MakeState<InputOf<typeof McpFilesKind>>[] = [];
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
			assert.deepEqual(states.at(-1), {
				kind: "ready",
				input: { machineFile: false, projectFile: true, disabled: [] },
			}),
		);
	});

	it("keeps source selections in the Make draft with the same file paths", async () => {
		const { page } = await sources();
		const states: MakeState<InputOf<typeof McpFilesKind>>[] = [];
		page.render(
			<McpFilesMake
				blocked={false}
				workspace={page.pi}
				onState={(state) => {
					states.push(state);
				}}
			/>,
		);
		const home = await page.screen.findByRole("checkbox", { name: "The machine's file" });
		const local = await page.screen.findByRole("checkbox", { name: "The project's file" });
		assert.ok(home.closest("label")?.textContent?.includes("~/.config/pi/mcp.json"));
		assert.ok(local.closest("label")?.textContent?.includes(".pi/mcp.json"));
		assert.deepEqual(states.at(-1), {
			kind: "ready",
			input: { machineFile: true, projectFile: false, disabled: [] },
		});
		await page.user.click(home);
		await page.user.click(local);
		await waitFor(() =>
			assert.deepEqual(states.at(-1), {
				kind: "ready",
				input: { machineFile: false, projectFile: true, disabled: [] },
			}),
		);
		assert.deepEqual(sets(page), []);
	});
});

describe("the MCP files' part at a project", () => {
	it("shows only the switches at a project", async () => {
		const { page, project, files } = await sources();
		page.render(
			<>
				<At files={files} workspace={project} />
				<Part files={files} workspace={project} />
			</>,
		);
		await present('[data-mcp-files-switch="projectFile"]');
		await waitFor(() => assert.equal(document.querySelector("[data-at]")?.textContent, Project.name));
		await page.loaded();
		assert.ok(
			document.querySelector("[data-mcp-files-places], [data-mcp-files-state]") === null,
			"no servers at a project",
		);
	});
});

/** The kind of the place Locate answers MCP files `files` at: the part's own Locate (`ThingPart` holds it too). */
function At({ files, workspace }: { readonly files: McpFilesId; readonly workspace: WorkspaceId }) {
	const located = useLocate({ kind: "thing", workspace, thing: files });
	return <output data-at="">{located.kind === "ready" ? located.path.at(-1)?.kind : ""}</output>;
}
