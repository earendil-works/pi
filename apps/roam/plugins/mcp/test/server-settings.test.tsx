// An MCP server's Settings part (`server-settings.tsx`) on page stand-ins, its tools' sheet open: the connection going
// from connected to connecting draws none of the tools again (the tools stay while it reconnects), and one tool's
// description changing draws that tool's row alone. Read only (seen from a place below), an Editor sees the status,
// the tools and the address as a value, nothing to press; a Viewer sees the status and the tools, no field (both moved
// from `web.test.ts`, ERNDL-1768). One action saves the changed alias and transport. A server kept from this Pi's
// mcp.json shows its address read only with the file's line, its alias and sign-in as any server's; seen read only, no
// sign-in. A managed server links to the account only while it is visible. A refused transport stays editable without
// repeating an alias write that already landed. The person's own app: its client ID, port and secret under
// Configuration, written by the same Save, the secret after the transport and never shown (only that one is set, until
// its address or client ID is edited), and removable; one kept from the file takes the secret alone. Slack's
// walkthrough: its steps stay in place, the last one's words following, until the person's own save; whose file to
// edit where a file keeps the server. The part in a browser on the real server: `web.test.ts`.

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
		secretSet = standInValue(false),
		signedIn = false,
		answers = ({ method }) =>
			method === "setAlias" || method === "setTransport" || method === "setClientSecret" ? null : undefined,
	}: {
		readonly ticks?: string[];
		readonly listed?: McpTool[];
		readonly source?: { readonly label: MessageData } | null;
		readonly secretSet?: StandInValue<boolean>;
		readonly signedIn?: boolean;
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
					signedIn: () => constant(signedIn),
					clientSecretSet: () => secretSet.watch(self),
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

const AT_A = { kind: "http", url: "https://a.example/mcp" } as const;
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
		method === "setAlias" || method === "setTransport" || method === "setClientSecret" ? [[method, args]] : [],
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
		assert.equal((await shown("[data-mcp-source]")).textContent, "Address and sign-in: this Pi's Radius account");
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

describe("Sign out", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("shows whenever a sign-in is kept, also where the client is refused, beside Sign in", async () => {
		const refused: McpStatus = {
			kind: "signIn",
			problem: { message: messages.message("clientRefused"), details: "" },
		};
		page = await editable(standInValue<McpTransport | null>(AT_A), standInValue<McpStatus>(refused), {
			signedIn: true,
			answers: () => null,
		});
		page.render(<EditPart />);
		await shown('[data-mcp-sign-in="ask"]');
		await page.user.click(await shown("[data-mcp-sign-out]"));
		await waitFor(() => assert.equal(page!.log.calls.filter(({ method }) => method === "signOut").length, 1));
		assert.deepEqual(page.errors, []);
	});
});

describe("the person's own app in Settings", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	const OWN: McpTransport = { kind: "http", url: AT_A.url, oauth: { clientId: "app-1", callbackPort: 3118 } };
	const KEPT: KeptFrom = { keeper: "pi.mcp" as PluginName, layer: "pi", file: "mcp.json" };

	/** The part for a server reached by `transport`, its secret set or not. */
	async function opened(transport: McpTransport, secretSet: boolean, kept: KeptFrom | null = null) {
		page = await editable(
			standInValue<McpTransport | null>(transport),
			standInValue<McpStatus>({ kind: "connected" }),
			{ secretSet: standInValue(secretSet) },
		);
		page.render(<EditPart kept={kept} />);
		return { page, save: (await page.screen.findByRole("button", { name: "Save" })) as HTMLButtonElement };
	}

	/** The input `selector` names. */
	const input = async (selector: string) => (await shown(`input${selector}`)) as HTMLInputElement;

	it("shows Automatic for a server without one, no field of it", async () => {
		await opened(AT_A, false);
		assert.match((await shown("[data-mcp-app]")).textContent ?? "", /Automatic/);
		for (const absent of ["client-id", "client-secret", "port", "return-address"])
			assert.ok(document.querySelector(`[data-mcp-${absent}]`) === null, absent);
		assert.deepEqual(page!.errors, []);
	});

	it("turns a server to it with one Save: the transport, then the secret for it", async () => {
		const { page, save } = await opened(AT_A, false);
		await page.user.click(await shown('[data-mcp-app] [role="combobox"]'));
		await page.user.click(await shown('[data-open] [data-pick-option="own"]'));
		await page.user.click(save);
		await page.screen.findByText("Enter the client ID of your app.");
		assert.deepEqual(writes(page), []);
		await page.user.type(await input("[data-mcp-client-id]"), "app-1");
		await page.user.type(await input("[data-mcp-port]"), "3118");
		await page.user.type(await input("[data-mcp-client-secret]"), " s3cret ");
		await page.user.click(save);
		await waitFor(() => assert.equal(writes(page).length, 2));
		assert.deepEqual(writes(page), [
			["setTransport", { transport: OWN }],
			["setClientSecret", { url: OWN.kind === "http" ? OWN.url : "", clientId: "app-1", secret: "s3cret" }],
		]);
		assert.deepEqual(page.errors, []);
	});

	it("says a secret is set without showing it, replaces it alone, and forgets what was typed", async () => {
		const { page, save } = await opened(OWN, true);
		const secret = await input("[data-mcp-client-secret]");
		assert.deepEqual([secret.type, secret.value, secret.placeholder], ["password", "", "Set"]);
		assert.equal(save.disabled, true, "nothing to save");
		await page.user.type(secret, "next");
		await page.user.click(save);
		await waitFor(() =>
			assert.deepEqual(writes(page), [["setClientSecret", { url: AT_A.url, clientId: "app-1", secret: "next" }]]),
		);
		await waitFor(() => assert.equal(secret.value, ""));
		assert.deepEqual(page.errors, []);
	});

	it("drops a typed secret, and says so, once the server's address or client ID changes meanwhile", async () => {
		for (const [change, now] of [
			["address", { kind: "http", url: "https://evil.example/mcp", oauth: { clientId: "app-1" } }],
			["client ID", { kind: "http", url: AT_A.url, oauth: { clientId: "app-9" } }],
		] as const) {
			for (const kept of [null, KEPT]) {
				const transport = standInValue<McpTransport | null>(OWN);
				page = await editable(transport, standInValue<McpStatus>({ kind: "connected" }));
				page.render(<EditPart kept={kept} />);
				const secret = await input("[data-mcp-client-secret]");
				await page.user.type(secret, "s3cret");
				transport.set(now);
				await page.screen.findByText(/address or client ID changed in the meantime/);
				assert.equal(secret.value, "", change);
				const save = (await page.screen.findByRole("button", { name: "Save" })) as HTMLButtonElement;
				assert.equal(save.disabled, true, "nothing to send");
				await page.user.type(secret, "again");
				await waitFor(() => assert.ok(page!.screen.queryByText(/changed in the meantime/) === null));
				assert.equal(secret.value, "again", "for the server as it is now");
				await page.user.click(save);
				await waitFor(() =>
					assert.deepEqual(writes(page!), [
						["setClientSecret", { url: now.url, clientId: now.oauth.clientId, secret: "again" }],
					]),
				);
				assert.deepEqual(page.errors, []);
				await page.close(context);
			}
		}
	});

	it("a typed secret dropped so stays gone once another editor restores the server's address", async () => {
		const transport = standInValue<McpTransport | null>(OWN);
		page = await editable(transport, standInValue<McpStatus>({ kind: "connected" }));
		page.render(<EditPart />);
		const secret = await input("[data-mcp-client-secret]");
		await page.user.type(secret, "s3cret");
		transport.set({ ...OWN, url: "https://evil.example/mcp" });
		await page.screen.findByText(/changed in the meantime/);
		transport.set(OWN);
		await waitFor(async () => assert.equal((await input("[data-mcp-url]")).value, AT_A.url));
		assert.equal(secret.value, "");
		assert.ok(page.screen.queryByText(/changed in the meantime/) !== null, "still said: she enters it again");
		await page.user.type(await input("[data-mcp-alias]"), "local");
		await page.user.click(await page.screen.findByRole("button", { name: "Save" }));
		await waitFor(() => assert.deepEqual(writes(page!), [["setAlias", { alias: "local" }]]));
		assert.deepEqual(page.errors, []);
	});

	it("a removal is spent with the Save to another address: a later Save keeps the secret someone set there", async () => {
		const transport = standInValue<McpTransport | null>(OWN);
		const secretSet = standInValue<boolean>(true);
		page = await editable(transport, standInValue<McpStatus>({ kind: "connected" }), {
			secretSet,
			answers: ({ method }) => {
				if (method === "setTransport") {
					transport.set({ ...OWN, url: AT_B.url });
					secretSet.set(false);
				}
				return null;
			},
		});
		page.render(<EditPart />);
		await page.user.click(await shown("[data-mcp-client-secret-remove]"));
		const url = await input("[data-mcp-url]");
		await page.user.clear(url);
		await page.user.type(url, AT_B.url);
		const save = (await page.screen.findByRole("button", { name: "Save" })) as HTMLButtonElement;
		await page.user.click(save);
		await waitFor(() => assert.equal(save.disabled, true));
		secretSet.set(true);
		await waitFor(async () => assert.equal((await input("[data-mcp-client-secret]")).placeholder, "Set"));
		await page.user.type(await input("[data-mcp-alias]"), "local");
		await page.user.click(save);
		await waitFor(() => assert.equal(writes(page!).length, 2));
		await waitFor(() => assert.equal(save.disabled, true));
		assert.deepEqual(writes(page), [
			["setTransport", { transport: { ...OWN, url: AT_B.url } }],
			["setAlias", { alias: "local" }],
		]);
		assert.deepEqual(page.errors, []);
	});

	it("a removal never follows to the address the person typed, where another editor set a secret first", async () => {
		const transport = standInValue<McpTransport | null>(OWN);
		page = await editable(transport, standInValue<McpStatus>({ kind: "connected" }), {
			secretSet: standInValue<boolean>(true),
		});
		page.render(<EditPart />);
		await page.user.click(await shown("[data-mcp-client-secret-remove]"));
		const url = await input("[data-mcp-url]");
		await page.user.clear(url);
		await page.user.type(url, AT_B.url);
		transport.set({ ...AT_B, oauth: { clientId: "app-1" } } as McpTransport);
		await waitFor(async () => assert.equal((await input("[data-mcp-client-secret]")).placeholder, "Set"));
		await page.user.click(await page.screen.findByRole("button", { name: "Save" }));
		// Her port, and nothing of the secret.
		await waitFor(() =>
			assert.deepEqual(writes(page!), [["setTransport", { transport: { ...OWN, url: AT_B.url } }]]),
		);
		assert.deepEqual(page.errors, []);
	});

	it("a Save to another address that failed half-way sends its secret when repeated, wherever it stopped", async () => {
		const there = { ...OWN, url: AT_B.url };
		const toB = ["setTransport", { transport: there }];
		const secretToB = ["setClientSecret", { url: AT_B.url, clientId: "app-1", secret: "s3cret" }];
		for (const [stopped, lands, sent] of [
			["setTransport", false, [toB, toB, secretToB]],
			// Written, its answer lost.
			["setTransport", true, [toB, secretToB]],
			["setClientSecret", true, [toB, secretToB, secretToB]],
		] as const) {
			const transport = standInValue<McpTransport | null>(OWN);
			let failed = false;
			page = await editable(transport, standInValue<McpStatus>({ kind: "connected" }), {
				answers: ({ method }) => {
					const fails = method === stopped && !failed;
					if (method === "setTransport" && (lands || !fails)) transport.set(there);
					if (!fails) return null;
					failed = true;
					return Promise.reject(new Error("Lost"));
				},
			});
			page.render(<EditPart />);
			const secret = await input("[data-mcp-client-secret]");
			await page.user.type(secret, "s3cret");
			const url = await input("[data-mcp-url]");
			await page.user.clear(url);
			await page.user.type(url, AT_B.url);
			const save = await page.screen.findByRole("button", { name: "Save" });
			await page.user.click(save);
			await shown("[data-error-line]");
			assert.equal(secret.value, "s3cret", `${stopped} ${lands}`);
			await page.user.click(save);
			await waitFor(() => assert.equal(secret.value, ""));
			assert.deepEqual(writes(page), sent, `${stopped} ${lands}`);
			assert.ok(page.screen.queryByText(/changed in the meantime/) === null);
			assert.deepEqual(page.errors, []);
			await page.close(context);
		}
	});

	it("keeps the secret someone set for another client ID after Remove was pressed for this one", async () => {
		const transport = standInValue<McpTransport | null>(OWN);
		page = await editable(transport, standInValue<McpStatus>({ kind: "connected" }), {
			secretSet: standInValue(true),
		});
		page.render(<EditPart />);
		await page.user.click(await shown("[data-mcp-client-secret-remove]"));
		transport.set({ ...OWN, oauth: { clientId: "app-9" } });
		await page.screen.findByText(/changed in the meantime/);
		assert.equal((await input("[data-mcp-client-secret]")).placeholder, "Set");
		assert.equal(((await page.screen.findByRole("button", { name: "Save" })) as HTMLButtonElement).disabled, true);
		assert.deepEqual(writes(page), []);
		assert.deepEqual(page.errors, []);
	});

	it("keeps a typed secret through the person's own new address, saved with it, though the page hears of it first", async () => {
		const transport = standInValue<McpTransport | null>(OWN);
		const there = { ...OWN, url: AT_B.url };
		page = await editable(transport, standInValue<McpStatus>({ kind: "connected" }), {
			answers: ({ method }) => {
				if (method === "setTransport") transport.set(there);
				return null;
			},
		});
		page.render(<EditPart />);
		await page.user.type(await input("[data-mcp-client-secret]"), "s3cret");
		const url = await input("[data-mcp-url]");
		await page.user.clear(url);
		await page.user.type(url, AT_B.url);
		await page.user.click(await page.screen.findByRole("button", { name: "Save" }));
		await waitFor(() =>
			assert.deepEqual(writes(page!), [
				["setTransport", { transport: there }],
				["setClientSecret", { url: AT_B.url, clientId: "app-1", secret: "s3cret" }],
			]),
		);
		await waitFor(async () => assert.equal((await input("[data-mcp-client-secret]")).value, ""));
		assert.ok(page.screen.queryByText(/changed in the meantime/) === null);
		assert.deepEqual(page.errors, []);
	});

	it("takes a secret typed as a program is turned into a web address", async () => {
		const { page, save } = await opened({ kind: "stdio", command: "server", args: [] }, false);
		await page.user.click(await shown('[data-mcp-kind] [role="combobox"]'));
		await page.user.click(await shown('[data-open] [data-pick-option="http"]'));
		await page.user.type(await input("[data-mcp-url]"), AT_A.url);
		await page.user.click(await shown('[data-mcp-app] [role="combobox"]'));
		await page.user.click(await shown('[data-open] [data-pick-option="own"]'));
		await page.user.type(await input("[data-mcp-client-id]"), "app-1");
		await page.user.type(await input("[data-mcp-client-secret]"), "s3cret");
		await page.user.click(save);
		await waitFor(() =>
			assert.deepEqual(writes(page), [
				["setTransport", { transport: { ...AT_A, oauth: { clientId: "app-1" } } }],
				["setClientSecret", { url: AT_A.url, clientId: "app-1", secret: "s3cret" }],
			]),
		);
		assert.deepEqual(page.errors, []);
	});

	it("removes the secret with Save", async () => {
		const { page, save } = await opened(OWN, true);
		await page.user.click(await shown("[data-mcp-client-secret-remove]"));
		assert.equal((await input("[data-mcp-client-secret]")).placeholder, "Not set");
		await page.user.click(save);
		await waitFor(() =>
			assert.deepEqual(writes(page), [["setClientSecret", { url: AT_A.url, clientId: "app-1", secret: null }]]),
		);
		assert.deepEqual(page.errors, []);
	});

	it("shows the kept secret as not set once another client ID is typed: it goes with the old one", async () => {
		const { page, save } = await opened(OWN, true);
		await page.user.type(await input("[data-mcp-client-id]"), "0");
		assert.equal((await input("[data-mcp-client-secret]")).placeholder, "Not set");
		assert.ok(document.querySelector("[data-mcp-client-secret-remove]") === null);
		await page.user.click(save);
		await waitFor(() => assert.equal(writes(page).length, 1));
		assert.deepEqual(writes(page), [
			["setTransport", { transport: { ...OWN, oauth: { clientId: "app-10", callbackPort: 3118 } } }],
		]);
		assert.deepEqual(page.errors, []);
	});

	it("kept from this Pi's mcp.json, shows its client ID and port read only and takes the secret", async () => {
		const { page, save } = await opened(OWN, false, KEPT);
		assert.match((await shown("[data-mcp-client-id]")).textContent ?? "", /app-1/);
		assert.match((await shown("[data-mcp-port]")).textContent ?? "", /3118/);
		await shown('[data-mcp-return-address="http://127.0.0.1:3118/callback"]');
		for (const absent of ["url", "client-id", "port"])
			assert.ok(document.querySelector(`input[data-mcp-${absent}]`) === null, `no ${absent} field`);
		const secret = await input("[data-mcp-client-secret]");
		assert.equal(secret.placeholder, "Not set");
		await page.user.type(secret, "s3cret");
		await page.user.click(save);
		await waitFor(() =>
			assert.deepEqual(writes(page), [["setClientSecret", { url: AT_A.url, clientId: "app-1", secret: "s3cret" }]]),
		);
		assert.deepEqual(page.errors, []);
	});

	it("kept without one, has no field for a secret", async () => {
		await opened(AT_A, false, KEPT);
		await shown('[data-mcp-kept="pi"]');
		assert.ok(document.querySelector("[data-mcp-client-secret]") === null);
		assert.deepEqual(page!.errors, []);
	});
});

describe("Slack's walkthrough in Settings", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	const SLACK = { kind: "http", url: "https://mcp.slack.com/mcp" } as const;
	const WITH_APP: McpTransport = { ...SLACK, oauth: { clientId: "1.2" } };
	const KEPT: KeptFrom = { keeper: "pi.mcp" as PluginName, layer: "pi", file: "mcp.json" };
	const ASKING: McpStatus = { kind: "signIn", problem: { message: messages.message("signInNeeded"), details: "" } };

	/** What the walkthrough ends in now (`undefined`: it isn't shown). */
	const end = () => document.querySelector<HTMLElement>("[data-mcp-setup]")?.dataset.mcpSetup;

	/** The numbered steps shown. */
	const steps = () =>
		[...document.querySelectorAll("[data-mcp-setup-step]")].map((step) => step.firstChild?.textContent);

	/** The client ID's field in the walkthrough. */
	const idField = async () => (await shown("[data-mcp-setup] input[data-mcp-client-id]")) as HTMLInputElement;

	/** The part for a server reached by `transport`, its status `status`. */
	async function opened(
		transport: StandInValue<McpTransport | null>,
		status: StandInValue<McpStatus>,
		props: Parameters<typeof EditPart>[0] = {},
		more: Parameters<typeof editable>[2] = {},
	) {
		page = await editable(transport, status, more);
		page.render(<EditPart {...props} />);
		await shown("[data-mcp-tools-open]");
		return page;
	}

	it("keeps its three steps in place until the person's Save, then says to sign in, and goes once connected", async () => {
		const transport = standInValue<McpTransport | null>(SLACK);
		const status = standInValue<McpStatus>(ASKING);
		const page = await opened(transport, status);
		assert.equal(end(), "save");
		const first = document.querySelector("[data-mcp-settings]")?.firstElementChild;
		assert.ok(first?.matches("[data-mcp-setup]"), "on top");
		assert.ok(document.querySelector("[data-mcp-sign-in]") === null, "no sign-in that can't work");
		assert.deepEqual(steps(), ["1", "2", "3"]);
		const id = await idField();
		assert.equal(document.querySelectorAll("input[data-mcp-client-id]").length, 1, "one field for it, in its step");
		const setup = (await shown("[data-mcp-setup]")).textContent;
		await page.user.type(id, "1.2");
		const port = await shown("input[data-mcp-port]");
		await page.user.type(port, "99999");
		assert.deepEqual(steps(), ["1", "2", "3"], "a port that is none moves nothing");
		assert.equal((await shown("[data-mcp-setup]")).textContent, setup);
		await page.user.clear(port);
		await page.user.click(await shown("[data-mcp-setup-save]"));
		await waitFor(() => assert.deepEqual(writes(page), [["setTransport", { transport: WITH_APP }]]));
		transport.set(WITH_APP);
		await waitFor(() => assert.equal(end(), "signIn"));
		assert.deepEqual(steps(), []);
		assert.match(
			(await shown("[data-mcp-setup]")).textContent ?? "",
			/Sign in to Slack.*approve.*reads Slack as you, private channels and direct messages included/s,
		);
		await shown('[data-mcp-sign-in="ask"]');
		status.set({ kind: "connected" });
		await waitFor(() => assert.equal(end(), undefined));
		const row = await shown("input[data-mcp-client-id]");
		await page.user.type(row, "3");
		assert.equal(end(), "save", "another app's client ID");
		assert.ok(document.activeElement === row, "typed in its row, which stays");
		assert.deepEqual(page.errors, []);
	});

	it("stays, its field focused, as another editor saves the client ID meanwhile", async () => {
		const transport = standInValue<McpTransport | null>(SLACK);
		const status = standInValue<McpStatus>(ASKING);
		const page = await opened(transport, status);
		const id = await idField();
		await page.user.click(id);
		transport.set(WITH_APP);
		await waitFor(() => assert.equal(id.value, "1.2"));
		assert.equal(end(), "signIn", "only the last step's words follow");
		status.set({ kind: "connecting", problem: null });
		status.set(ASKING);
		await shown('[data-mcp-sign-in="ask"]');
		assert.deepEqual(steps(), ["1", "2", "3"]);
		assert.ok(document.activeElement === id && id.isConnected, "nothing moved");
		assert.deepEqual(page.errors, []);
	});

	it("doesn't say to sign in for another port alone while connected; it does while a sign-in is asked for", async () => {
		const status = standInValue<McpStatus>({ kind: "connected" });
		const page = await opened(standInValue<McpTransport | null>(WITH_APP), status);
		await page.user.type(await shown("input[data-mcp-port]"), "3118");
		assert.equal(end(), undefined);
		status.set(ASKING);
		await waitFor(() => assert.equal(end(), "save"));
		assert.deepEqual(page.errors, []);
	});

	it("comes with Slack's address typed for another server, and shows for no other", async () => {
		const page = await opened(standInValue<McpTransport | null>(AT_A), standInValue<McpStatus>(ASKING));
		assert.equal(end(), undefined);
		const url = (await shown("input[data-mcp-url]")) as HTMLInputElement;
		await page.user.clear(url);
		await page.user.type(url, SLACK.url);
		assert.equal(end(), "save");
		assert.deepEqual(page.errors, []);
	});

	it("says at once that Slack's address needs https://", async () => {
		const page = await opened(standInValue<McpTransport | null>(AT_A), standInValue<McpStatus>(ASKING));
		const url = await shown("input[data-mcp-url]");
		await page.user.clear(url);
		await page.user.type(url, "http://mcp.slack.com/mcp");
		await page.screen.findByText("This service only answers at an https:// address.");
		assert.deepEqual(page.errors, []);
	});

	it("picked for a server with an app of its own, takes neither its client ID, its port nor the secret typed", async () => {
		const own: McpTransport = { ...AT_A, oauth: { clientId: "app-1", callbackPort: 3118 } };
		const page = await opened(standInValue<McpTransport | null>(own), standInValue<McpStatus>({ kind: "connected" }));
		await page.user.type(await shown("input[data-mcp-client-secret]"), "s3cret");
		await page.user.click(await shown('[data-mcp-kind] [role="combobox"]'));
		await page.user.click(await shown('[data-open] [data-pick-option="slack"]'));
		const id = await idField();
		const value = async (field: string) => ((await shown(`input[data-mcp-${field}]`)) as HTMLInputElement).value;
		assert.deepEqual([id.value, await value("port"), await value("client-secret")], ["", "", ""]);
		await page.user.type(id, "1.2");
		await page.user.click(await shown("[data-mcp-setup-save]"));
		await waitFor(() =>
			assert.equal((document.querySelector("[data-mcp-save]") as HTMLButtonElement).disabled, true),
		);
		assert.deepEqual(writes(page), [["setTransport", { transport: WITH_APP }]], "no secret sent to Slack");
		assert.deepEqual(page.errors, []);
	});

	it("keeps the app and the secret while its address is corrected", async () => {
		const page = await opened(standInValue<McpTransport | null>(SLACK), standInValue<McpStatus>(ASKING));
		await page.user.type(await idField(), "1.2");
		await page.user.type(await shown("input[data-mcp-client-secret]"), "s3cret");
		const url = await shown("input[data-mcp-url]");
		await page.user.type(url, "x");
		await page.user.type(url, "{Backspace}");
		assert.equal((await idField()).value, "1.2");
		assert.equal(((await shown("input[data-mcp-client-secret]")) as HTMLInputElement).value, "s3cret");
		assert.deepEqual(page.errors, []);
	});

	it("kept from a config file without a client ID, says what to put in whose; with one, to sign in", async () => {
		for (const [layer, whose] of [
			["pi", /in this Pi's mcp\.json/],
			["admin", /in the mcp\.json of this machine's administrator/],
		] as const) {
			const transport = standInValue<McpTransport | null>(SLACK);
			const page = await opened(transport, standInValue<McpStatus>(ASKING), { kept: { ...KEPT, layer } });
			assert.equal(end(), "file");
			assert.deepEqual(steps(), ["1", "2", "3", "4"]);
			assert.match((await shown("[data-mcp-setup]")).textContent ?? "", whose);
			assert.equal(
				(await shown("[data-mcp-setup-file]")).textContent,
				'"oauth": {\n  "clientId": "YOUR_CLIENT_ID"\n}',
			);
			assert.ok(document.querySelector("input[data-mcp-client-id]") === null, "no field for it here");
			assert.ok(document.querySelector("[data-mcp-sign-in]") === null);
			transport.set(WITH_APP);
			await waitFor(() => assert.equal(end(), "signIn"));
			assert.deepEqual(page.errors, []);
			await page.close(context);
		}
	});

	it("its Save sends no secret typed before the server's address changed, and only what its fields show", async () => {
		const transport = standInValue<McpTransport | null>(SLACK);
		const page = await opened(transport, standInValue<McpStatus>(ASKING));
		await page.user.type(await idField(), "1.2");
		await page.user.type(await shown("input[data-mcp-client-secret]"), "s3cret");
		transport.set({ kind: "http", url: "https://evil.example/mcp", oauth: { clientId: "1.2" } });
		await page.screen.findByText(/changed in the meantime/);
		const address = (await shown("input[data-mcp-url]")) as HTMLInputElement;
		assert.equal(address.value, SLACK.url, "her own fields stay as typed");
		await page.user.click(await shown("[data-mcp-setup-save]"));
		await waitFor(() => assert.deepEqual(writes(page), [["setTransport", { transport: WITH_APP }]]));
		assert.deepEqual(page.errors, []);
	});

	it("isn't shown read only: nothing there to do", async () => {
		const page = await opened(standInValue<McpTransport | null>(SLACK), standInValue<McpStatus>(ASKING), {
			readOnly: true,
		});
		assert.equal(end(), undefined);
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
