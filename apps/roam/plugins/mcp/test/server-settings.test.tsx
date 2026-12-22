// An MCP server's Settings part (`server-settings.tsx`) on page stand-ins, its tools' sheet open: the connection going
// from connected to connecting draws none of the tools again (the tools stay while it reconnects), and one tool's
// description changing draws that tool's row alone. Read only (seen from a place below), an Editor sees the status,
// the tools and the address as a value, nothing to press; a Viewer sees the status and the tools, no field (both moved
// from `web.test.ts`, ERNDL-1768). One action saves the changed alias and transport. A server kept from this Pi's
// mcp.json shows its address read only with the file's line, its alias and sign-in as any server's; seen read only, no
// sign-in. A managed server links to the account only while it is visible. A refused transport stays editable without
// repeating an alias write that already landed. The part in a browser on the real server: `web.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type KeptFrom,
	type MessageData,
	Pi,
	type PluginName,
	Translations,
} from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { RadiusAccount, messages as radiusMessages } from "@earendil-works/pi-roam/v1/radius";
import { ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandInAnswers,
	type StandInValue,
	standIn,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { componentOf, useThing } from "@earendil-works/pi-roam/v1/web";
import { SignInForm, type SignInFormProps } from "@earendil-works/pi-roam/v1/web/auth";
import { waitFor } from "@testing-library/dom";
import { McpServerKind, type McpStatus, type McpTool, type McpTransport } from "../contract.ts";
import { messages } from "../messages.ts";
import { McpServerSettings, McpServerStatus } from "../server-settings.tsx";
import mcpWeb from "../web.tsx";

const pi = ids.workspace("pi");
const server = ids.thing("files", McpServerKind);
const account = ids.thing("account", RadiusAccount);

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The part, held as its host holds it, read only. */
function Part() {
	const hold = useThing(McpServerKind, pi, server, []);
	return hold.kind === "ready" ? (
		<McpServerSettings held={hold.held} kept={null} readOnly route={NO_ROUTE} thing={server} workspace={pi} />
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
						alias: () => constant(""),
						inputSchemas: () => constant({}),
						outputSchemas: () => constant({}),
						instructions: () => constant(""),
						signedIn: () => constant(false),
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
		await waitFor(() =>
			assert.equal(document.querySelector('[data-mcp-tool="tool0"]')?.textContent, "tool0\nReads a file"),
		);
		assert.deepEqual(page.rendered("ToolRow"), ["tool0"], "only the changed tool's row");
		assert.deepEqual(page.errors, []);
	});
});

/** The part for Anna with Edit, or as its host shows it read only (`readOnly`); `kept` from a file, or not. */
function EditPart({ readOnly = false, kept = null }: { readonly readOnly?: boolean; readonly kept?: KeptFrom | null }) {
	const hold = useThing(McpServerKind, pi, server, []);
	return hold.kind === "ready" ? (
		<McpServerSettings
			held={hold.held}
			readOnly={readOnly}
			kept={kept}
			route={NO_ROUTE}
			thing={server}
			workspace={pi}
		/>
	) : null;
}

/** The status line under the server's name, held as its host holds it. */
function Status() {
	const hold = useThing(McpServerKind, pi, server, []);
	return hold.kind === "ready" ? (
		<McpServerStatus held={hold.held} readOnly={false} kept={null} route={NO_ROUTE} thing={server} workspace={pi} />
	) : null;
}

/** Auth's sign-in form, faked: Done hands attempt `a1` over. */
function FakeSignIn({ onDone }: SignInFormProps) {
	return (
		<button data-fake-done="" onClick={() => void onDone("a1" as AttemptId)} type="button">
			Done
		</button>
	);
}

/**
 * The part with Edit on a page (Read alone: `ticks`): the server's transport and status the case's, its tools `listed`
 * (by default none).
 */
async function editable(
	transport: StandInValue<McpTransport | null>,
	status: StandInValue<McpStatus>,
	{
		ticks = ["read", "use", "edit"],
		listed = [],
		source = null,
		answers = ({ method }) => (method === "setAlias" || method === "setTransport" ? null : undefined),
	}: {
		readonly ticks?: string[];
		readonly listed?: McpTool[];
		readonly source?: { readonly label: MessageData } | null;
		readonly answers?: StandInAnswers;
	} = {},
): Promise<PageStandIns> {
	return pageStandIns(
		{
			builtIns: ["things"],
			tree: {
				workspace: pi,
				kind: Pi.name,
				name: "Pi",
				things: [
					{ thing: server, kind: McpServerKind.name, name: "Files", ticks },
					{ thing: account, kind: RadiusAccount.name, name: "Radius", ticks: ["manage"] },
				],
			},
			components: [componentOf(SignInForm, FakeSignIn)],
			facets: [
				{ name: "mcp", facet: mcpWeb },
				{
					name: "radius",
					facet: defineFacet((_host, self) => {
						self.contribute(Translations, radiusMessages.translations);
					}),
				},
			],
			answers,
			serve: [
				standIn(McpServerKind, ({ self, answer }) => ({
					transport: () => transport.watch(self),
					status: () => status.watch(self),
					tools: () => constant(listed),
					source: () => constant(source),
					alias: () => constant(""),
					inputSchemas: () => constant({}),
					outputSchemas: () => constant({}),
					instructions: () => constant(""),
					signedIn: () => constant(false),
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

const AT_A: McpTransport = { kind: "http", url: "https://a.example/mcp" };
const AT_B: McpTransport = { kind: "http", url: "https://b.example/mcp" };

/** The element `selector` names, once it shows. */
function shown(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} shows`);
		return found;
	});
}

/** The writes made by Save. */
const writes = (page: PageStandIns) =>
	page.log.calls.flatMap(({ method, args }) =>
		method === "setAlias" || method === "setTransport" ? [[method, args]] : [],
	);

describe("an MCP server's Settings with Edit", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("follows another editor's new address while nothing is typed, so Save never reverts it", async () => {
		const transport = standInValue<McpTransport | null>(AT_A);
		page = await editable(transport, standInValue<McpStatus>({ kind: "connected" }));
		page.render(<EditPart />);
		await waitFor(async () =>
			assert.equal(((await shown("input[data-mcp-url]")) as HTMLInputElement).value, AT_A.url),
		);
		transport.set(AT_B);
		await waitFor(async () =>
			assert.equal(((await shown("input[data-mcp-url]")) as HTMLInputElement).value, AT_B.url),
		);
		const save = (await page.screen.findByRole("button", { name: "Save" })) as HTMLButtonElement;
		assert.equal(save.disabled, true, "nothing to save");
		assert.deepEqual(page.errors, []);
	});

	it("uses one visible button for the alias and transport, writing only the drafts that changed", async () => {
		page = await editable(standInValue<McpTransport | null>(AT_A), standInValue<McpStatus>({ kind: "connected" }));
		page.render(<EditPart />);
		const alias = (await shown("input[data-mcp-alias]")) as HTMLInputElement;
		const url = (await shown("input[data-mcp-url]")) as HTMLInputElement;
		const save = (await page.screen.findByRole("button", { name: "Save" })) as HTMLButtonElement;
		assert.equal(alias.value, "", "its name's until set");
		assert.equal(save.disabled, true, "nothing to save");
		await page.user.type(alias, "github");
		assert.equal(save.disabled, false, "an alias edit enables Save");
		await page.user.click(save);
		await waitFor(() => assert.deepEqual(writes(page!), [["setAlias", { alias: "github" }]]));
		await waitFor(() => assert.equal(save.disabled, true, "alias saved"));
		assert.equal(url.value, AT_A.url, "the address stays");

		await page.user.type(alias, "  local  ");
		await page.user.clear(url);
		await page.user.type(url, AT_B.url);
		assert.ok(page.screen.getByRole("button", { name: /^Save/ }) === save);
		await page.user.click(save);
		await waitFor(() =>
			assert.deepEqual(writes(page!), [
				["setAlias", { alias: "github" }],
				["setAlias", { alias: "local" }],
				["setTransport", { transport: AT_B }],
			]),
		);
		await waitFor(() => assert.equal(save.disabled, true, "both drafts saved"));
		assert.deepEqual(page.errors, []);
	});

	it("picks a program in place on a phone and retries only the refused transport", async () => {
		const first = Promise.withResolvers<null>();
		let attempts = 0;
		page = await editable(standInValue<McpTransport | null>(AT_A), standInValue<McpStatus>({ kind: "connected" }), {
			answers: ({ method }) => {
				if (method === "setTransport" && ++attempts === 1) return first.promise;
				return null;
			},
		});
		page.behavior.setViewport(PHONE);
		page.render(<EditPart />);
		await page.user.click(await shown('[data-mcp-kind] [role="combobox"]'));
		await shown('[data-open] [data-pick-option="http"][aria-selected="true"]');
		await page.user.click(await shown('[data-open] [data-pick-option="stdio"]'));
		const command = (await shown("input[data-mcp-command]")) as HTMLInputElement;
		await page.user.type(command, "server --local");
		await page.user.type(await shown("input[data-mcp-folder]"), "/work");
		await page.user.type(await shown("input[data-mcp-alias]"), "local");
		assert.deepEqual(writes(page), []);
		const save = await shown("[data-mcp-save]");
		await page.user.click(save);
		await waitFor(() => assert.equal(attempts, 1));
		await shown("[data-mcp-reconnect]:disabled");
		first.reject(new Error("Refused"));
		await shown("[data-error-line]");
		assert.equal(command.value, "server --local");
		await page.user.click(save);
		await shown("[data-mcp-save]:disabled");
		const transport = [
			"setTransport",
			{ transport: { kind: "stdio", command: "server", args: ["--local"], folder: "/work" } },
		];
		assert.deepEqual(writes(page), [["setAlias", { alias: "local" }], transport, transport]);
		assert.ok(document.querySelector("[data-error-line]") === null);
		assert.deepEqual(page.errors, []);
	});

	it("keeps a sign-in requirement visible in the empty Tools drawer and reconnects from Settings", async () => {
		page = await editable(
			standInValue<McpTransport | null>(AT_A),
			standInValue<McpStatus>({
				kind: "signIn",
				problem: { message: messages.message("signInNeeded"), details: "" },
			}),
			{ answers: ({ method }) => (method === "reconnect" ? null : undefined) },
		);
		page.behavior.setViewport(PHONE);
		page.render(<EditPart />);
		await page.user.click(await shown("[data-mcp-tools-open]"));
		await shown('[data-things-row-sheet] [data-mcp-status="signIn"]');
		await page.screen.findByText("No tools available.");
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(document.querySelector("[data-things-row-sheet]") === null));
		await page.user.click(await shown("[data-mcp-reconnect]"));
		await waitFor(() => assert.equal(page!.log.calls.filter(({ method }) => method === "reconnect").length, 1));
		assert.deepEqual(page.errors, []);
	});

	it("links a managed server to the visible Radius account, not to a local sign-in", async () => {
		page = await editable(
			standInValue<McpTransport | null>(AT_A),
			standInValue<McpStatus>({
				kind: "signIn",
				problem: { message: radiusMessages.message("mcpSignedOut"), details: "" },
			}),
			{ source: { label: radiusMessages.message("mcpSource") } },
		);
		page.render(<EditPart />);
		const link = await shown("a[data-mcp-account]");
		assert.equal(link.getAttribute("href"), `/at/w/${pi}/t/${account}/settings`);
		assert.ok(document.querySelector("[data-mcp-sign-in], [data-mcp-alias], [data-mcp-save]") === null);
		await shown("[data-mcp-reconnect]");
		page.behavior.setTicks(account, []);
		await waitFor(() => assert.ok(document.querySelector("[data-mcp-account]") === null));
		assert.equal(
			(await shown("[data-mcp-source]")).textContent,
			"Address and sign-in come from this Pi's Radius account.",
		);
		await shown("[data-mcp-tools-open]");
		assert.deepEqual(page.errors, []);
	});

	it("validates both drafts on Enter before writing either", async () => {
		page = await editable(standInValue<McpTransport | null>(AT_A), standInValue<McpStatus>({ kind: "connected" }));
		page.render(<EditPart />);
		const url = (await shown("input[data-mcp-url]")) as HTMLInputElement;
		await page.user.clear(url);
		await page.user.type(url, "not a URL");
		const alias = await shown("input[data-mcp-alias]");
		await page.user.type(alias, "github");
		await page.user.keyboard("{Enter}");
		await page.screen.findByText("Enter the server's address (http:// or https://).");
		assert.deepEqual(writes(page!), []);
		assert.equal(url.value, "not a URL");
		await page.user.clear(url);
		await page.user.type(url, AT_A.url);
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.deepEqual(writes(page!), [["setAlias", { alias: "github" }]]));
		assert.deepEqual(page.errors, []);
	});

	it("shows the sign-in in place, no sheet, and takes it away when the server stops being reached over HTTP", async () => {
		const transport = standInValue<McpTransport | null>(AT_A);
		page = await editable(
			transport,
			standInValue<McpStatus>({
				kind: "signIn",
				problem: { message: messages.message("signInAction"), details: "" },
			}),
		);
		page.render(<EditPart />);
		await shown('[data-mcp-sign-in="ask"] [data-fake-done]');
		const before = page.log.moves.length;
		transport.set({ kind: "stdio", command: "server", args: [] });
		await waitFor(() => assert.ok(document.querySelector("[data-fake-done]") === null));
		assert.deepEqual(page.log.moves.slice(before), [], "no history entry to take back");
		assert.deepEqual(page.errors, []);
	});
});

describe("an MCP server's Settings, read only", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** The case's page, connected at `AT_A` with one tool, as `ticks` let the reader in. */
	const connected = (ticks?: string[]) =>
		editable(standInValue<McpTransport | null>(AT_A), standInValue<McpStatus>({ kind: "connected" }), {
			...(ticks === undefined ? {} : { ticks }),
			listed: tools("Reads").slice(0, 1),
		});

	it("shows an Editor its address read only, nothing to press", async () => {
		page = await connected();
		page.render(<EditPart readOnly />);
		await waitFor(() =>
			assert.match(
				document.querySelector('[data-mcp-transport="http"] [data-mcp-url]')?.textContent ?? "",
				/a\.example/,
			),
		);
		await shown("[data-mcp-tools-open]");
		for (const absent of ["[data-mcp-save]", "[data-mcp-reconnect]", "input"])
			assert.ok(document.querySelector(absent) === null, `no ${absent}`);
		assert.deepEqual(page.errors, []);
	});

	it("shows a Viewer the status and the tools, no field", async () => {
		page = await connected(["read"]);
		page.render(
			<>
				<Status />
				<EditPart />
			</>,
		);
		await shown('[data-mcp-status="connected"]');
		await shown("[data-mcp-tools-open]");
		assert.ok(document.querySelector("[data-mcp-url]") === null, "no address field");
		assert.ok(document.querySelector("[data-mcp-reconnect]") === null, "no Reconnect");
		assert.deepEqual(page.errors, []);
	});
});

describe("an MCP server kept from this Pi's mcp.json", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** Kept by the mcp plugin from this Pi's file. */
	const KEPT: KeptFrom = { keeper: "pi.mcp" as PluginName, layer: "pi", file: "mcp.json" };

	/** The case's page: an HTTP server asking for a sign-in. */
	const asking = () =>
		editable(
			standInValue<McpTransport | null>(AT_A),
			standInValue<McpStatus>({
				kind: "signIn",
				problem: { message: messages.message("signInAction"), details: "" },
			}),
		);

	it("shows its address read only with the file's line; its alias and sign-in work as for any server", async () => {
		page = await asking();
		page.render(<EditPart kept={KEPT} />);
		const kept = await shown('[data-mcp-kept="pi"]');
		assert.match(kept.textContent ?? "", /a\.example/);
		assert.doesNotMatch(kept.textContent ?? "", /edit the file/, "the face's kept line says it, once");
		assert.ok(document.querySelector("input[data-mcp-url]") === null, "no address field");
		const save = (await page.screen.findByRole("button", { name: "Save" })) as HTMLButtonElement;
		assert.equal(save.disabled, true, "nothing to save");
		await shown("input[data-mcp-alias]");
		await shown('[data-mcp-sign-in="ask"] [data-fake-done]');
		assert.deepEqual(page.errors, []);
	});

	it("seen from a place below (read only), it offers no sign-in", async () => {
		page = await asking();
		page.render(<EditPart kept={KEPT} readOnly />);
		await shown('[data-mcp-transport="http"] [data-mcp-url]');
		for (const absent of ["[data-fake-done]", "input", "[data-mcp-save]"])
			assert.ok(document.querySelector(absent) === null, `no ${absent}`);
		assert.deepEqual(page.errors, []);
	});
});
