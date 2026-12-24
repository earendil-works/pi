// An MCP server's Settings part (`server-settings.tsx`) in a page of its own on the real server, which connects to a
// fake MCP server (`mcp-service.ts`), its tools' sheet open: the connection going from connected to connecting draws
// none of the tools again (the tools stay while it reconnects), and one tool's description changing draws that tool's
// row alone. Read only (seen from a place below), an Editor sees the status, the tools and the address as a value,
// nothing to press; a Viewer sees the status and the tools, no field (both moved from `web.test.ts`, ERNDL-1768). One
// action saves the changed alias and transport. A server kept from this Pi's mcp.json shows its address read only with
// the file's line, its alias and sign-in as any server's; seen read only, no sign-in. A managed server links to the
// account only while it is visible. A refused transport stays editable without repeating an alias write that already
// landed. The person's own app: its client ID, port and secret under Configuration, written by the same Save, the
// secret after the app and never shown; a typed secret or a removal reaches no app but the one it was for, whoever
// changes the server meanwhile and wherever a Save stops (what Pi keeps is read from its store and Secrets). Slack's
// walkthrough: its steps stay in place, the last one's words following, until the person's own save; whose file to
// edit where a file keeps the server. The part in a browser on the real server: `web.test.ts`.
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
import { absent, BY, gone, present, worldPage } from "../../../test/world-page.tsx";
import { type McpServerId, McpServerKind, type McpTransport } from "../contract.ts";
import { McpServerSettings, McpServerStatus } from "../server-settings.tsx";
import type { FakeTool } from "./fake-tools.ts";
import { kept, mcpAnswers, mcpExpires, mcpUrl, mcpWaits, reconnected, signedIn } from "./mcp-case.node.ts";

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
 * An Editor of Team's page, nothing drawn yet: the MCP server "Files" there, at the fake server's address or reached as
 * `transport` says. The fake answers it, or asks for a sign-in (`asks`).
 */
async function opened({
	asks = false,
	transport,
	...options
}: Omit<ComponentPageOptions, "address"> & {
	readonly asks?: boolean;
	readonly transport?: McpTransport | ((url: string) => McpTransport);
} = {}) {
	await mcpAnswers({ open: !asks });
	const url = await mcpUrl();
	const reached = typeof transport === "function" ? transport(url) : (transport ?? { kind: "http", url });
	const { page, thing } = await worldPage(
		{ builtIns: ["things", "auth", "mcp"], ...options },
		async ({ thing, team, someone }) => {
			// A maker is its thing's Admin: not the page's person.
			await someone("Maker");
			return {
				thing: (await thing(McpServerKind, "Files", team, { transport: reached })) as McpServerId,
			};
		},
	);
	const at: At = { workspace: page.team, thing };
	return { page, at, url, other: `${url}?at=b` };
}

/** Another editor's new transport for the server. */
const changed = (at: At, transport: McpTransport) => ownerCalls(McpServerKind.name, at, "setTransport", { transport });

/** Another editor's client secret for the app the server signs in with, at `transport`. */
const secretSet = (at: At, transport: ReturnType<typeof ownApp>, secret: string) =>
	ownerCalls(McpServerKind.name, at, "setClientSecret", {
		url: transport.url,
		clientId: transport.oauth.clientId,
		secret,
	});

/** The person's own app `clientId` at `url`. */
const ownApp = (url: string, clientId: string, callbackPort?: number) =>
	({
		kind: "http",
		url,
		oauth: { clientId, ...(callbackPort === undefined ? {} : { callbackPort }) },
	}) as const;

/** The writes the page's Save made. */
const writes = (page: ComponentPage) =>
	page.calls.log.flatMap(({ method, args }) =>
		method === "setAlias" || method === "setTransport" || method === "setClientSecret" ? [[method, args[0]]] : [],
	);

/** The Save button, once shown. */
const saveOf = async (page: ComponentPage) =>
	(await page.screen.findByRole("button", { name: "Save" })) as HTMLButtonElement;

/** The field `selector` names, once shown. */
const field = async (selector: string) => (await present(selector)) as HTMLInputElement;

/** Empties the field `selector` names and types `text` there. */
async function retype(page: ComponentPage, selector: string, text: string): Promise<void> {
	const input = await field(selector);
	await page.user.clear(input);
	await page.user.type(input, text);
}

/** Picks `option` from the row `selector` names. */
async function pick(page: ComponentPage, selector: string, option: string): Promise<void> {
	await page.loaded();
	await page.user.click(await present(`${selector} [role="combobox"]`));
	await page.user.click(await present(`[data-open] [data-pick-option="${option}"]`));
}

/** Kept by the mcp plugin from this Pi's file. */
const KEPT: KeptFrom = { keeper: "pi.mcp" as PluginName, layer: "pi", file: "mcp.json" };

const URL_FIELD = "input[data-mcp-url]";
const CLIENT_ID = "input[data-mcp-client-id]";
const SECRET = "input[data-mcp-client-secret]";
const PORT = "input[data-mcp-port]";
const ALIAS = "input[data-mcp-alias]";
const REMOVE = "[data-mcp-client-secret-remove]";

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

describe("the person's own app in Settings", () => {
	it("starts at Automatic, no field of it, and is turned to with one Save: the app, then the secret for it", async () => {
		const { page, at, url } = await opened();
		page.render(<Part {...at} />);
		assert.match((await present("[data-mcp-app]")).textContent ?? "", /Automatic/);
		await page.loaded();
		for (const none of ["client-id", "client-secret", "port", "return-address"])
			assert.ok(absent(`[data-mcp-${none}]`), none);
		await pick(page, "[data-mcp-app]", "own");
		await page.user.click(await saveOf(page));
		await page.screen.findByText("Enter the client ID of your app.");
		assert.deepEqual(writes(page), []);
		await page.user.type(await field(CLIENT_ID), "app-1");
		await page.user.type(await field(PORT), "3118");
		await page.user.type(await field(SECRET), " s3cret ");
		await page.user.click(await saveOf(page));
		await waitFor(async () => assert.equal((await field(SECRET)).placeholder, "Set"));
		assert.deepEqual(writes(page), [
			["setTransport", { transport: ownApp(url, "app-1", 3118) }],
			["setClientSecret", { url, clientId: "app-1", secret: "s3cret" }],
		]);
		assert.deepEqual(await kept(at.thing), { transport: ownApp(url, "app-1", 3118), secret: "s3cret" });
	});

	it("says a secret is set without showing it, replaces it alone, and removes it", async () => {
		const { page, at, url } = await opened({ transport: (url) => ownApp(url, "app-1") });
		await secretSet(at, ownApp(url, "app-1"), "first");
		page.render(<Part {...at} />);
		const secret = await field(SECRET);
		const save = await saveOf(page);
		await waitFor(() => assert.deepEqual([secret.type, secret.value, secret.placeholder], ["password", "", "Set"]));
		assert.equal(save.disabled, true, "nothing to save");
		await page.user.type(secret, "next");
		await page.user.click(save);
		await waitFor(() => assert.equal(secret.value, ""));
		assert.deepEqual(writes(page), [["setClientSecret", { url, clientId: "app-1", secret: "next" }]]);
		assert.equal((await kept(at.thing)).secret, "next");
		// It goes with the client ID it was entered for.
		await page.user.type(await field(CLIENT_ID), "0");
		assert.equal(secret.placeholder, "Not set");
		assert.ok(absent(REMOVE));
		await retype(page, CLIENT_ID, "app-1");
		assert.equal(secret.placeholder, "Set");
		await page.user.click(await present(REMOVE));
		assert.equal(secret.placeholder, "Not set");
		await page.user.click(save);
		await waitFor(() => assert.equal(save.disabled, true));
		assert.deepEqual(writes(page).slice(1), [["setClientSecret", { url, clientId: "app-1", secret: null }]]);
		assert.equal((await kept(at.thing)).secret, null);
	});

	it("drops a typed secret for good with the app another editor takes the server from", async () => {
		const { page, at, url, other } = await opened({ transport: (url) => ownApp(url, "app-1") });
		page.render(<Part {...at} />);
		// Another client ID, another address, then the first ones again.
		for (const now of [ownApp(url, "app-9"), ownApp(other, "app-9"), ownApp(url, "app-1")]) {
			await page.user.type(await field(SECRET), "s3cret");
			assert.equal((await saveOf(page)).disabled, false, "to be sent");
			await changed(at, now);
			// A new transport closes the server for a moment: its part is drawn anew.
			await waitFor(async () => {
				assert.equal((await field(URL_FIELD)).value, now.url);
				assert.equal((await field(CLIENT_ID)).value, now.oauth.clientId);
			});
			await page.loaded();
			assert.equal((await field(SECRET)).value, "");
			assert.equal((await saveOf(page)).disabled, true, "nothing to send");
		}
		assert.deepEqual(writes(page), []);
	});

	it("takes a removal to no other app: a later Save keeps the secret someone set there", async () => {
		const { page, at, url } = await opened({ transport: (url) => ownApp(url, "app-1") });
		page.render(<Part {...at} />);
		/** Another editor sets the secret of the app the server has now, and the person saves an alias. */
		const aliasSaved = async (clientId: string, alias: string) => {
			await secretSet(at, ownApp(url, clientId), "theirs");
			await waitFor(async () => assert.equal((await field(SECRET)).placeholder, "Set"));
			await retype(page, ALIAS, alias);
			await page.user.click(await saveOf(page));
			await waitFor(async () => assert.equal((await saveOf(page)).disabled, true));
			assert.equal((await kept(at.thing)).secret, "theirs");
		};
		await secretSet(at, ownApp(url, "app-1"), "first");
		await page.user.click(await present(REMOVE));
		await retype(page, CLIENT_ID, "app-2");
		await page.user.click(await saveOf(page));
		await waitFor(async () => assert.equal((await saveOf(page)).disabled, true));
		await aliasSaved("app-2", "one");
		// The same with another editor's Save first, the person's client ID typed and not saved.
		await page.user.click(await present(REMOVE));
		await retype(page, CLIENT_ID, "app-3");
		await changed(at, ownApp(url, "app-3"));
		await waitFor(async () => assert.equal((await field(SECRET)).placeholder, "Not set"));
		await aliasSaved("app-3", "two");
		assert.deepEqual(writes(page), [
			["setTransport", { transport: ownApp(url, "app-2") }],
			["setAlias", { alias: "one" }],
			["setAlias", { alias: "two" }],
		]);
	});

	it("a Save to another app that failed half-way is repeated whole, or leaves the secret to enter again", async () => {
		const { page, at, url, other } = await opened({ transport: (url) => ownApp(url, "app-1") });
		await secretSet(at, ownApp(url, "app-1"), "first");
		page.render(<Part {...at} />);
		const lost = new Error("Lost");
		// Never written: all of it is still there to send.
		page.calls.refuse(McpServerKind.contract, "setTransport", lost);
		await retype(page, URL_FIELD, other);
		await page.user.type(await field(SECRET), "second");
		await page.user.click(await saveOf(page));
		await present("[data-error-line]");
		assert.equal((await field(SECRET)).value, "second");
		await page.user.click(await saveOf(page));
		await waitFor(async () => assert.equal((await field(SECRET)).placeholder, "Set"));
		const toSecond = ["setTransport", { transport: ownApp(other, "app-1") }];
		assert.deepEqual(writes(page), [
			toSecond,
			toSecond,
			["setClientSecret", { url: other, clientId: "app-1", secret: "second" }],
		]);
		assert.deepEqual(await kept(at.thing), { transport: ownApp(other, "app-1"), secret: "second" });
		// Written, then stopped: neither the secret typed nor the one before is the new app's.
		for (const [there, stop] of [
			[ownApp(other, "app-3"), "setTransport"],
			[ownApp(url, "app-3"), "setClientSecret"],
		] as const) {
			await page.user.type(await field(SECRET), "third");
			await retype(page, CLIENT_ID, there.oauth.clientId);
			await retype(page, URL_FIELD, there.url);
			if (stop === "setClientSecret") page.calls.refuse(McpServerKind.contract, stop, lost);
			const answer = stop === "setTransport" ? page.calls.holdAnswer(McpServerKind.contract, stop) : undefined;
			await page.user.click(await saveOf(page));
			await answer?.answered;
			answer?.refuse(lost);
			await waitFor(async () => {
				assert.equal((await field(URL_FIELD)).value, there.url);
				assert.equal((await field(SECRET)).value, "");
			});
			await page.loaded();
			assert.equal((await field(SECRET)).placeholder, "Not set");
			assert.equal((await saveOf(page)).disabled, true);
			assert.deepEqual(await kept(at.thing), { transport: there, secret: null });
		}
	});

	it("kept from this Pi's mcp.json, shows its client ID and port read only and takes the secret", async () => {
		const { page, at, url } = await opened({ transport: (url) => ownApp(url, "app-1", 3118) });
		page.render(<Part {...at} kept={KEPT} />);
		assert.match((await present("[data-mcp-client-id]")).textContent ?? "", /app-1/);
		assert.match((await present("[data-mcp-port]")).textContent ?? "", /3118/);
		await present('[data-mcp-return-address="http://127.0.0.1:3118/callback"]');
		const secret = await field(SECRET);
		await page.loaded();
		for (const none of [URL_FIELD, CLIENT_ID, PORT]) assert.ok(absent(none), `no ${none}`);
		assert.equal(secret.placeholder, "Not set");
		await page.user.type(secret, "s3cret");
		await page.user.click(await saveOf(page));
		await waitFor(() => assert.equal(secret.value, ""));
		assert.deepEqual(writes(page), [["setClientSecret", { url, clientId: "app-1", secret: "s3cret" }]]);
	});

	it("offers Sign out beside Sign in while the service refuses the client: the sign-in is kept", async () => {
		await mcpAnswers({ app: { clientId: "app-1", secret: "s3cret", redirect: "http://127.0.0.1/callback" } });
		const { page, at, url } = await opened({ asks: true, transport: (url) => ownApp(url, "app-1") });
		await secretSet(at, ownApp(url, "app-1"), "s3cret");
		await signedIn(page.person, at.workspace, at.thing);
		page.render(<Part {...at} />);
		await present('[data-mcp-sign-in="again"]');
		await secretSet(at, ownApp(url, "app-1"), "mistyped");
		await mcpExpires();
		await reconnected(at.workspace, at.thing);
		await present('[data-mcp-problem="clientRefused"]');
		await present('[data-mcp-sign-in="ask"]');
		await page.loaded();
		assert.ok(!absent("[data-mcp-sign-out]"));
		await page.user.click(await present("[data-mcp-sign-out]"));
		await gone("[data-mcp-sign-out]");
		assert.equal(page.calls.log.filter(({ method }) => method === "signOut").length, 1);
	});
});

describe("Slack's walkthrough in Settings", () => {
	const SLACK = { kind: "http", url: "https://mcp.slack.com/mcp" } as const;
	const WITH_APP = { ...SLACK, oauth: { clientId: "1.2" } } as const;

	/** What the walkthrough ends in now (`undefined`: it isn't shown). */
	const end = () => document.querySelector<HTMLElement>("[data-mcp-setup]")?.dataset.mcpSetup;

	/** The numbered steps shown. */
	const steps = () =>
		[...document.querySelectorAll("[data-mcp-setup-step]")].map((step) => step.firstElementChild?.textContent);

	/** The client ID's field in the walkthrough. */
	const idField = () => field(`[data-mcp-setup] ${CLIENT_ID}`);

	/** Whether nothing is wider than the window. */
	const fits = () => document.documentElement.scrollWidth <= document.documentElement.clientWidth;

	it("keeps its three steps in place until the person's Save, then says to sign in, and goes once connected: another port alone brings nothing back", async () => {
		const { page, at } = await opened({ asks: true, transport: SLACK, viewport: PHONE });
		page.render(<Part {...at} />);
		await present("[data-mcp-setup]");
		await page.loaded();
		assert.equal(end(), "save");
		assert.ok(
			document.querySelector("[data-mcp-settings]")!.firstElementChild!.matches("[data-mcp-setup]"),
			"on top",
		);
		assert.ok(absent("[data-mcp-sign-in]"), "no sign-in that can't work");
		assert.deepEqual(steps(), ["1", "2", "3"]);
		assert.ok(fits(), "on a phone");
		const id = await idField();
		assert.equal(document.querySelectorAll(CLIENT_ID).length, 1, "one field for it, in its step");
		const said = (await present("[data-mcp-setup]")).textContent;
		await page.user.type(id, "1.2");
		assert.ok(document.activeElement === id, "the field stays");
		await page.user.type(await field(PORT), "99999");
		assert.deepEqual(steps(), ["1", "2", "3"], "a port that is none moves nothing");
		assert.equal((await present("[data-mcp-setup]")).textContent, said);
		await page.user.clear(await field(PORT));
		await page.user.click(await present("[data-mcp-setup-save]"));
		await present('[data-mcp-setup="signIn"]');
		await present('[data-mcp-sign-in="ask"]');
		assert.deepEqual(writes(page), [["setTransport", { transport: WITH_APP }]]);
		assert.deepEqual(steps(), []);
		assert.match(
			(await present("[data-mcp-setup]")).textContent ?? "",
			/Sign in to Slack.*approve.*Pi asks Slack only for permission to read.*reads Slack as you/s,
		);
		await mcpAnswers({ open: true });
		await reconnected(at.workspace, at.thing);
		await gone("[data-mcp-setup]");
		const row = await field(CLIENT_ID);
		await page.user.type(row, "3");
		assert.equal(end(), "save", "another app's client ID");
		assert.ok(document.activeElement === row, "typed in its row, which stays");
		await retype(page, CLIENT_ID, "1.2");
		await page.user.type(await field(PORT), "3118");
		assert.equal(end(), undefined, "another port asks nobody to sign in");
		assert.equal((await saveOf(page)).disabled, false, "though it is to be saved");
		await mcpAnswers({ open: false });
		await reconnected(at.workspace, at.thing);
		await present('[data-mcp-setup="save"]');
	});

	it("comes with Slack's address typed, over https:// alone, and keeps what is typed as that is corrected", async () => {
		const { page, at } = await opened({ asks: true });
		page.render(<Part {...at} />);
		await present('[data-mcp-sign-in="ask"]');
		await page.loaded();
		assert.equal(end(), undefined, "for no other server");
		await retype(page, URL_FIELD, "http://mcp.slack.com/mcp");
		await page.screen.findByText("This service only answers at an https:// address.");
		await retype(page, URL_FIELD, SLACK.url);
		assert.ok(page.screen.queryByText("This service only answers at an https:// address.") === null);
		assert.equal(end(), "save");
		await page.user.type(await idField(), "1.2");
		await page.user.type(await field(SECRET), "s3cret");
		await page.user.click(await field(URL_FIELD));
		await page.user.keyboard("x{Backspace}");
		assert.deepEqual([(await idField()).value, (await field(SECRET)).value], ["1.2", "s3cret"]);
	});

	it("picked for a server with an app of its own, takes neither its client ID, its port nor the secret typed", async () => {
		const { page, at } = await opened({ transport: (url) => ownApp(url, "app-1", 3118) });
		page.render(<Part {...at} />);
		await page.user.type(await field(SECRET), "s3cret");
		await pick(page, "[data-mcp-kind]", "slack");
		const id = await idField();
		assert.deepEqual([id.value, (await field(PORT)).value, (await field(SECRET)).value], ["", "", ""]);
		await page.user.type(id, "1.2");
		await page.user.click(await present("[data-mcp-setup-save]"));
		await waitFor(async () => assert.equal((await field(URL_FIELD)).value, SLACK.url));
		await waitFor(async () => assert.equal((await saveOf(page)).disabled, true));
		assert.deepEqual(writes(page), [["setTransport", { transport: WITH_APP }]], "no secret sent to Slack");
		assert.deepEqual(await kept(at.thing), { transport: WITH_APP, secret: null });
	});

	it("kept from a config file, shows nothing read only, else what to put in whose, and to sign in once it has a client ID", async () => {
		const { page, at } = await opened({ asks: true, transport: SLACK, viewport: PHONE });
		page.render(<Part {...at} kept={KEPT} readOnly />);
		await present('[data-mcp-kept="pi"], [data-mcp-transport="http"]');
		await page.loaded();
		assert.equal(end(), undefined, "nothing there to do");
		for (const [layer, whose] of [
			["admin", /in the mcp\.json of this machine's administrator/],
			["pi", /in this Pi's mcp\.json/],
		] as const) {
			page.render(<Part key={layer} {...at} kept={{ ...KEPT, layer }} />);
			await present('[data-mcp-setup="file"]');
			await page.loaded();
			assert.match((await present("[data-mcp-setup]")).textContent ?? "", whose);
			assert.equal(end(), "file");
			assert.deepEqual(steps(), ["1", "2", "3", "4"]);
		}
		await page.loaded();
		const lines = await present("[data-mcp-setup-file]");
		assert.equal(lines.textContent, '"oauth": {\n  "clientId": "YOUR_CLIENT_ID"\n}');
		assert.ok(fits() && lines.getBoundingClientRect().right <= innerWidth, "the lines fit a phone");
		assert.ok(absent(CLIENT_ID), "no field for it here");
		assert.ok(absent("[data-mcp-sign-in]"));
		await changed(at, WITH_APP);
		await present('[data-mcp-setup="signIn"]');
		await present('[data-mcp-sign-in="ask"]');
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
		for (const none of ["[data-mcp-save]", "[data-mcp-reconnect]", "input"]) assert.ok(absent(none), `no ${none}`);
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
	it("shows its address read only with the file's line; its alias and sign-in work as for any server", async () => {
		const { page, at, url } = await opened({ asks: true });
		page.render(<Part {...at} kept={KEPT} />);
		const kept = await present('[data-mcp-kept="pi"]');
		assert.ok(kept.textContent?.includes(url), kept.textContent ?? "");
		assert.doesNotMatch(kept.textContent ?? "", /edit the file/, "the face's kept line says it, once");
		assert.ok(document.querySelector("input[data-mcp-url]") === null, "no address field");
		assert.ok(document.querySelector("[data-mcp-client-secret]") === null, "nor one for a secret without an app");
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
		for (const none of ["[data-mcp-sign-in]", "input", "[data-mcp-save]"]) assert.ok(absent(none), `no ${none}`);
	});
});
