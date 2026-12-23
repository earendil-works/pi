// An MCP server's Settings part (`server-settings.tsx`) in a page of its own on the real server, which connects to a fake MCP
// server (`mcp-service.ts`), its tools' sheet open: the connection going
// from connected to connecting draws none of the tools again (the tools stay while it reconnects), and one tool's
// description changing draws that tool's row alone. Read only (seen from a place below), an Editor sees the status,
// the tools and the address as a value, nothing to press; a Viewer sees the status and the tools, no field (both moved
// from `web.test.ts`, ERNDL-1768). One action saves the changed alias and transport. A server kept from this Pi's
// mcp.json shows its address read only with the file's line, its alias and sign-in as any server's; seen read only, no
// sign-in. A managed server links to the account only while it is visible. A refused transport stays editable without
// repeating an alias write that already landed. The part in a browser on the real server: `web.test.ts`.
// roam-test: server plugins/mcp/test/mcp-service.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { KeptFrom, PluginName, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { RadiusAccount } from "@earendil-works/pi-roam/v1/radius";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage, ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { homeFolder } from "../../../test/component-world.node.ts";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { radiusSignedIn } from "../../../test/radius-case.node.ts";
import { BY, gone, present, worldPage } from "../../../test/world-page.tsx";
import { type McpServerId, McpServerKind, type McpTransport } from "../contract.ts";
import { McpServerSettings, McpServerStatus } from "../server-settings.tsx";
import type { FakeTool } from "./fake-tools.ts";
import { mcpAnswers, mcpUrl, mcpWaits, reconnected } from "./mcp-case.node.ts";

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** An MCP server of the page's, reached at `workspace`. */
type At = { readonly workspace: WorkspaceId; readonly thing: McpServerId };

/** Its Settings part, held as its host holds it; read only, or kept from a file, where said. */
function Part({
	workspace,
	thing,
	readOnly = false,
	kept = null,
}: At & { readonly readOnly?: boolean; readonly kept?: KeptFrom | null }) {
	const hold = useThing(McpServerKind, workspace, thing, []);
	return hold.kind === "ready" ? (
		<McpServerSettings
			held={hold.held}
			readOnly={readOnly}
			kept={kept}
			route={NO_ROUTE}
			thing={thing}
			workspace={workspace}
		/>
	) : null;
}

/** The status line under its name, held as its host holds it. */
function Status({ workspace, thing }: At) {
	const hold = useThing(McpServerKind, workspace, thing, []);
	return hold.kind === "ready" ? (
		<McpServerStatus
			held={hold.held}
			readOnly={false}
			kept={null}
			route={NO_ROUTE}
			thing={thing}
			workspace={workspace}
		/>
	) : null;
}

/**
 * An Editor of Team's page, nothing drawn yet: the MCP server "Files" there, at the fake server's address. The fake
 * answers it, or asks for a sign-in (`asks`).
 */
async function opened({
	asks = false,
	...options
}: Omit<ComponentPageOptions, "address"> & { readonly asks?: boolean } = {}) {
	await mcpAnswers({ open: !asks });
	const url = await mcpUrl();
	const { page, thing } = await worldPage(
		{ builtIns: ["things", "auth", "mcp"], ...options },
		async ({ thing, team, someone }) => {
			// A maker is its thing's Admin: not the page's person.
			await someone("Maker");
			return {
				thing: (await thing(McpServerKind, "Files", team, { transport: { kind: "http", url } })) as McpServerId,
			};
		},
	);
	const at: At = { workspace: page.team, thing };
	return { page, at, url, other: `${url}?at=b` };
}

/** Another editor's new transport for the server. */
const changed = (at: At, transport: McpTransport) => ownerCalls(McpServerKind.name, at, "setTransport", { transport });

/** The writes the page's Save made. */
const writes = (page: ComponentPage) =>
	page.calls.log.flatMap(({ method, args }) =>
		method === "setAlias" || method === "setTransport" ? [[method, args[0]]] : [],
	);

/** The Save button, once shown. */
const saveOf = async (page: ComponentPage) =>
	(await page.screen.findByRole("button", { name: "Save" })) as HTMLButtonElement;

/** The field `selector` names, once shown. */
const field = async (selector: string) => (await present(selector)) as HTMLInputElement;

/** Ten tools, the first one's description `first`. */
const tools = (first: string): FakeTool[] =>
	Array.from({ length: 10 }, (_, n) => ({
		name: `tool${n}`,
		description: n === 0 ? first : `Tool ${n}`,
		inputSchema: { type: "object" },
	}));

describe("an MCP server's tools on the page", () => {
	it("draws no tool again while the connection changes, and only the tool that changed", async () => {
		await mcpAnswers({ tools: tools("Reads") });
		const { page, at } = await opened();
		page.render(<Part {...at} readOnly />);
		await page.user.click(await page.screen.findByText("Tools"));
		await waitFor(() => assert.equal(document.querySelectorAll("[data-mcp-tool]").length, 10));
		await present('[data-things-row-sheet] [data-mcp-status="connected"]');
		await page.loaded();
		page.rendered("ToolRow");
		page.rendered("ToolList");
		page.rendered("McpServerSettings");
		await mcpWaits(true);
		await reconnected(at.workspace, at.thing);
		// The part drew the new status (its problem lines and its Tools row follow it).
		await present('[data-things-row-sheet] [data-mcp-status="connecting"]');
		await page.loaded();
		assert.notEqual(page.rendered("McpServerSettings").length, 0);
		assert.deepEqual(page.rendered("ToolList"), [], "the list not drawn again while only the connection changed");
		await mcpAnswers({ tools: tools("Reads a file") });
		await mcpWaits(false);
		await waitFor(() =>
			assert.equal(document.querySelector('[data-mcp-tool="tool0"]')?.textContent, "tool0\nReads a file"),
		);
		await page.loaded();
		assert.deepEqual(page.rendered("ToolRow"), ["tool0"], "only the changed tool's row");
	});
});

describe("an MCP server's Settings with Edit", () => {
	it("follows another editor's new address while nothing is typed, so Save never reverts it", async () => {
		const { page, at, url, other } = await opened();
		page.render(<Part {...at} />);
		const address = await field("input[data-mcp-url]");
		assert.equal(address.value, url);
		await changed(at, { kind: "http", url: other });
		await waitFor(async () => assert.equal((await field("input[data-mcp-url]")).value, other));
		assert.equal((await saveOf(page)).disabled, true, "nothing to save");
	});

	it("uses one visible button for the alias and transport, writing only the drafts that changed", async () => {
		const { page, at, url: first, other } = await opened();
		page.render(<Part {...at} />);
		const alias = await field("input[data-mcp-alias]");
		const url = await field("input[data-mcp-url]");
		const save = await saveOf(page);
		assert.equal(alias.value, "", "its name's until set");
		assert.equal(save.disabled, true, "nothing to save");
		await page.user.type(alias, "github");
		assert.equal(save.disabled, false, "an alias edit enables Save");
		await page.user.click(save);
		await waitFor(() => assert.deepEqual(writes(page), [["setAlias", { alias: "github" }]]));
		await waitFor(() => assert.equal(save.disabled, true, "alias saved"));
		assert.equal(url.value, first, "the address stays");

		await page.user.clear(alias);
		await page.user.type(alias, "  local  ");
		await page.user.clear(url);
		await page.user.type(url, other);
		assert.ok(page.screen.getByRole("button", { name: /^Save/ }) === save);
		await page.user.click(save);
		await waitFor(() =>
			assert.deepEqual(writes(page), [
				["setAlias", { alias: "github" }],
				["setAlias", { alias: "local" }],
				["setTransport", { transport: { kind: "http", url: other } }],
			]),
		);
		// A new address closes the server for a moment: its part is drawn anew.
		await waitFor(async () => {
			assert.equal((await saveOf(page)).disabled, true, "both drafts saved");
			assert.deepEqual(
				[(await field("input[data-mcp-alias]")).value, (await field("input[data-mcp-url]")).value],
				["local", other],
				"as saved",
			);
		});
	});

	it("picks a program in place on a phone and retries only the refused transport", async () => {
		// The Pi's owner: only who may use This device runs a program there.
		const { page, at } = await opened({ as: "owner", viewport: PHONE });
		const folder = await homeFolder("work");
		page.render(<Part {...at} />);
		const first = page.calls.hold(McpServerKind.contract, "setTransport");
		await page.user.click(await present('[data-mcp-kind] [role="combobox"]'));
		await present('[data-open] [data-pick-option="http"][aria-selected="true"]');
		await page.user.click(await present('[data-open] [data-pick-option="stdio"]'));
		const command = await field("input[data-mcp-command]");
		await page.user.type(command, "server --local");
		await page.user.type(await present("input[data-mcp-folder]"), folder);
		await page.user.type(await present("input[data-mcp-alias]"), "local");
		assert.deepEqual(writes(page), []);
		await page.user.click(await present("[data-mcp-save]"));
		await first.made;
		await present("[data-mcp-reconnect]:disabled");
		first.refuse(new Error("Refused"));
		await present("[data-error-line]");
		assert.equal(command.value, "server --local");
		await page.user.click(await present("[data-mcp-save]"));
		await present("[data-mcp-save]:disabled");
		const transport = [
			"setTransport",
			{ transport: { kind: "stdio", command: "server", args: ["--local"], folder } },
		];
		await waitFor(() => assert.deepEqual(writes(page), [["setAlias", { alias: "local" }], transport, transport]));
		await gone("[data-error-line]");
	});

	it("keeps a sign-in requirement visible in the empty Tools drawer and reconnects from Settings", async () => {
		const { page, at } = await opened({ asks: true, viewport: PHONE });
		page.render(<Part {...at} />);
		await page.user.click(await present("[data-mcp-tools-open]"));
		await present('[data-things-row-sheet] [data-mcp-status="signIn"]');
		await page.screen.findByText("No tools available.");
		await page.user.keyboard("{Escape}");
		await gone("[data-things-row-sheet]");
		await page.user.click(await present("[data-mcp-reconnect]"));
		await waitFor(() => assert.equal(page.calls.log.filter(({ method }) => method === "reconnect").length, 1));
	});

	it("links a managed server to the visible Radius account, not to a local sign-in", async () => {
		await radiusSignedIn();
		const { page, account, server } = await worldPage(
			{ as: "outsider", builtIns: ["things", "preferences", "environments", "auth", "mcp", "radius"] },
			async ({ pi, role, things }) => {
				const rows = await things.placesIn(pi);
				const of = (kind: { readonly name: string }) => rows.find((row) => row.kind === kind.name)!.thing;
				await role(pi, "editor");
				await role(pi, "admin", { thing: of(RadiusAccount) });
				return { account: of(RadiusAccount), server: of(McpServerKind) as McpServerId };
			},
		);
		// Radius's own MCP server, asking for the account's sign-in once that is gone.
		await ownerCalls(RadiusAccount.name, { workspace: page.pi, thing: account }, "signOut", {});
		page.render(<Part thing={server} workspace={page.pi} />);
		await present('[data-mcp-problem="mcpSignedOut"]');
		const link = await present("a[data-mcp-account]");
		assert.equal(link.getAttribute("href"), `/at/w/${page.pi}/t/${account}/settings`);
		assert.ok(document.querySelector("[data-mcp-sign-in], [data-mcp-alias], [data-mcp-save]") === null);
		await present("[data-mcp-reconnect]");
		await page.things.setRole({
			workspace: page.pi,
			thing: account,
			party: { kind: "person", person: page.person },
			role: "none",
			source: BY,
			by: BY,
		});
		await gone("[data-mcp-account]");
		assert.equal((await present("[data-mcp-source]")).textContent, "Address and sign-in: this Pi's Radius account");
		await present("[data-mcp-tools-open]");
	});

	it("validates both drafts on Enter before writing either", async () => {
		const { page, at, url: first } = await opened();
		page.render(<Part {...at} />);
		const url = await field("input[data-mcp-url]");
		await page.user.clear(url);
		await page.user.type(url, "not a URL");
		await page.user.type(await present("input[data-mcp-alias]"), "github");
		await page.user.keyboard("{Enter}");
		await page.screen.findByText("Enter the server's address (http:// or https://).");
		assert.deepEqual(writes(page), []);
		assert.equal(url.value, "not a URL");
		await page.user.clear(url);
		await page.user.type(url, first);
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.deepEqual(writes(page), [["setAlias", { alias: "github" }]]));
		await waitFor(async () => assert.equal((await saveOf(page)).disabled, true));
		assert.deepEqual(writes(page), [["setAlias", { alias: "github" }]], "the address is what it was");
	});

	it("shows the sign-in in place, no sheet, and takes it away when the server stops being reached over HTTP", async () => {
		const { page, at } = await opened({ asks: true });
		page.render(<Part {...at} />);
		await present('[data-mcp-sign-in="ask"] [data-providers-start]');
		await page.loaded();
		const before = page.moves.length;
		await changed(at, { kind: "stdio", command: "server", args: [] });
		await gone("[data-mcp-sign-in]");
		assert.deepEqual(page.moves.slice(before), [], "no history entry to take back");
	});
});

describe("an MCP server's Settings, read only", () => {
	it("shows an Editor its address read only, nothing to press", async () => {
		const { page, at, url } = await opened();
		page.render(<Part {...at} readOnly />);
		const address = await present('[data-mcp-transport="http"] [data-mcp-url]');
		assert.ok(address.textContent?.includes(url), address.textContent ?? "");
		await present("[data-mcp-tools-open]");
		await page.loaded();
		for (const absent of ["[data-mcp-save]", "[data-mcp-reconnect]", "input"])
			assert.ok(document.querySelector(absent) === null, `no ${absent}`);
	});

	it("shows a Viewer the status and the tools, no field", async () => {
		const { page, at } = await opened({ as: "viewer" });
		page.render(
			<>
				<Status {...at} />
				<Part {...at} />
			</>,
		);
		await present('[data-mcp-status="connected"]');
		await present("[data-mcp-tools-open]");
		await page.loaded();
		assert.ok(document.querySelector("[data-mcp-url]") === null, "no address field");
		assert.ok(document.querySelector("[data-mcp-reconnect]") === null, "no Reconnect");
	});
});

describe("an MCP server kept from this Pi's mcp.json", () => {
	/** Kept by the mcp plugin from this Pi's file. */
	const KEPT: KeptFrom = { keeper: "pi.mcp" as PluginName, layer: "pi", file: "mcp.json" };

	it("shows its address read only with the file's line; its alias and sign-in work as for any server", async () => {
		const { page, at, url } = await opened({ asks: true });
		page.render(<Part {...at} kept={KEPT} />);
		const kept = await present('[data-mcp-kept="pi"]');
		assert.ok(kept.textContent?.includes(url), kept.textContent ?? "");
		assert.doesNotMatch(kept.textContent ?? "", /edit the file/, "the face's kept line says it, once");
		assert.ok(document.querySelector("input[data-mcp-url]") === null, "no address field");
		assert.equal((await saveOf(page)).disabled, true, "nothing to save");
		await present("input[data-mcp-alias]");
		await present('[data-mcp-sign-in="ask"] [data-providers-start]');
	});

	it("seen from a place below (read only), it offers no sign-in", async () => {
		const { page, at } = await opened({ asks: true });
		page.render(
			<>
				<Status {...at} />
				<Part {...at} kept={KEPT} readOnly />
			</>,
		);
		await present('[data-mcp-transport="http"] [data-mcp-url]');
		await present('[data-mcp-status="signIn"]');
		await page.loaded();
		for (const absent of ["[data-mcp-sign-in]", "input", "[data-mcp-save]"])
			assert.ok(document.querySelector(absent) === null, `no ${absent}`);
	});
});
