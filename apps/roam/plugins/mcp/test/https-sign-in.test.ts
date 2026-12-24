// Managed MCP OAuth on Pi Roam's real server: an Editor's page on an admitted HTTPS origin starts it over its link
// (the origin Chord admitted the link from, never the page's input) and the browser returns to Auth's callback there,
// a navigation without credentials; a page on this machine's HTTP address signs in through a loopback listener. Bad
// returns don't spend the attempt, and neither replay nor a callback after cancellation or reload is accepted. Agents
// can call a tool after adoption and refresh; if the provider refuses HTTPS redirect registration, the explicit
// loopback-and-paste option still works. A server with the person's own client returns to the loopback address
// registered with its app from an HTTPS page too, finished there by the paste. Each case makes its own session, MCP
// thing, provider and people. They share one Pi except for the reload case, which edits its own copies of MCP and
// Auth. No Radius: the MCP server uses its own sign-in, without another plugin contributing a sign-in source.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { type IncomingMessage, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type Host,
	type PiRoamPrincipal,
	type Reference,
	sessionOf,
	until,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { OAUTH_CALLBACK_PATH as CALLBACK, CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, person, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { onlyBuiltIns } from "../../../test/support.ts";
import { kindE2E } from "../../../test/things/kind-e2e.ts";
import { eventually } from "../../../test/until.ts";
import { type McpOAuthClient, McpServerKind } from "../contract.ts";
import { OAUTH, OAUTH_LOOPBACK } from "../own.ts";
import { browse, oauthMcp } from "./oauth-server.ts";

const ORIGIN = "https://pi.example.test";
const OTHER_ORIGIN = "https://another.example.test";

/** Admits the two Pi names as HTTPS in Chord; traffic still goes only to the test server's loopback listener. */
const HOSTS_PLUGIN = `import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
export default defineFacet((_host, self) => self.contribute(Http, {
	hosts: ${JSON.stringify([new URL(ORIGIN).host, new URL(OTHER_ORIGIN).host])},
}));
`;

// MCP uses the machine registry; Secrets contributes to Backup; sessions to files (`PlaceFolders`). Only plugins change,
// never the base.
const leaveOut = onlyBuiltIns("sessions", "files", "mcp", "auth", "environments", "secrets", "backup");
// Backup still holds RadiusAccess. Serve it signed out so that hold doesn't stay unbound on a slow run.
const RADIUS_ACCESS = fileURLToPath(new URL("../../../test/plugins/radius-access/", import.meta.url));
let root: string;
let plugins: string[];
let shared: TestServer;

before(async () => {
	root = await mkdtemp(join(tmpdir(), "pi-roam-mcp-https-sign-in-"));
	const hosts = join(root, "hosts");
	await mkdir(hosts);
	await writeFile(join(hosts, "server.ts"), HOSTS_PLUGIN);
	await writeFile(
		join(hosts, "plugin.json"),
		JSON.stringify({ name: "hosts", version: "1.0.0", title: "Hosts", description: "The test's fake hosts." }),
	);
	plugins = [hosts, RADIUS_ACCESS];
	shared = await testServer({ plugins, leaveOut, bases: "installed" }, context);
});

after(async () => {
	try {
		if (shared) {
			await shared.close(context);
			assert.deepEqual(shared.errors, []);
		}
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

/** Creates a session holding a managed MCP server and an Editor. Its pages close with the case. */
async function setup(
	test: TestContext,
	provider: Parameters<typeof oauthMcp>[0] = {},
	pi = shared,
	oauth?: McpOAuthClient,
) {
	const pages: Host<PiRoamPrincipal>[] = [];
	const fake = await oauthMcp(provider);
	test.after(async () => {
		try {
			await Promise.all(pages.map((page) => page.close(context)));
		} finally {
			await fake.close();
		}
	});
	const machineOwner = await owner(pi, context);
	const params = await pi.host.root(async (ctx) => {
		const vault = await ctx.get(OneThing, { kind: FileVaultKind.name });
		await until(vault.thing, (thing) => thing !== "", within("the file vault", ctx));
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: machineOwner.person } as const;
		const { workspace } = await makeWorkspace(
			things,
			SessionWorkspace,
			{
				workspace: await things.pi({}, ctx),
				name: "OAuth",
				input: { model: null, location: null },
				by,
			},
			ctx,
		);
		const { thing } = await makeThing(
			things,
			McpServerKind,
			{
				workspace,
				name: "Fake",
				input: { transport: { kind: "http", url: fake.url, ...(oauth === undefined ? {} : { oauth }) } },
				by,
			},
			ctx,
		);
		return { workspace, thing };
	}, context);
	const editor = await person(pi, { name: "Editor", in: [params.workspace], role: "editor" }, context);
	return { pi, fake, params, editor, pages };
}

type World = Awaited<ReturnType<typeof setup>>;

/** An actual HTTP request to the listener, preserving the browser's Fetch Metadata headers. No cookies. */
async function send(port: number, url: URL, method: "GET", headers: Record<string, string>) {
	const response = await new Promise<IncomingMessage>((resolve, reject) => {
		request(
			{
				hostname: "127.0.0.1",
				port,
				path: url.pathname + url.search,
				method,
				headers: { host: url.host, ...headers },
			},
			resolve,
		)
			.on("error", reject)
			.end();
	});
	let body = "";
	response.setEncoding("utf8");
	for await (const chunk of response) body += chunk;
	return { status: response.statusCode, headers: response.headers, body };
}

/** Provider's redirect, as the unauthenticated browser's cross-site top-level navigation. */
function callback(w: World, url: URL) {
	return send(w.pi.port, url, "GET", {
		"sec-fetch-site": "cross-site",
		"sec-fetch-mode": "navigate",
		"sec-fetch-dest": "document",
	});
}

/** Calls a real MCP tool as the session's agents, through the managed server's Use tick. */
async function echo(w: World, text: string) {
	const result = await w.pi.host.root(
		async (ctx) => {
			const use = withTicks(await ctx.get(McpServerKind.contract, w.params), "use");
			assert.ok(use, "the session's agents can use the MCP server");
			return use.call({ tool: "echo", arguments: { text } }, ctx);
		},
		context,
		{ principal: { kind: "worker", session: sessionOf(w.params.workspace) } },
	);
	assert.deepEqual(result, { content: [{ type: "text", text }] });
}

/** Holds Edit and the Editor's own sign-ins once the MCP server's first challenge has arrived. */
async function editing(w: World, ctx: Ctx<PiRoamPrincipal>) {
	const edit = withTicks(await ctx.get(McpServerKind.contract, w.params), "edit");
	assert.ok(edit);
	await until(edit.status, (status) => status.kind === "signIn", within("the MCP server's challenge", ctx));
	return { edit, sign: await ctx.get(CredentialSignIns, { person: w.editor.person }) };
}

/** `who`'s page at `host` (the listener's own address by default): its hold of the MCP server's Edit, if granted. */
async function pageEdit(w: World, who: Extract<PiRoamPrincipal, { kind: "person" }>, host?: string) {
	const page = await w.pi.client(who, context, host === undefined ? {} : { host });
	w.pages.push(page);
	return withTicks(await page.get(McpServerKind.contract, w.params, context), "edit");
}

/** The Editor's start from a page on Pi's admitted HTTPS name, over its link: the attempt's id. */
async function startHttps(w: World) {
	const edit = await pageEdit(w, w.editor, new URL(ORIGIN).host);
	assert.ok(edit, "the Editor's page holds Edit");
	return edit.startSignIn({ method: OAUTH }, context);
}

type SignIns = Reference<typeof CredentialSignIns>;

/** Waits for the named attempt to ask its question or fail before getting there. */
function ready(sign: SignIns, id: string, ctx: Ctx<PiRoamPrincipal>) {
	return until(
		sign.attempt,
		(each) =>
			each?.attempt === id && (each.status === "ended" || (each.status === "working" && each.prompt !== null)),
		within("the authorization URL and paste question, or a refusal", ctx),
	);
}

/** Follows the authorization notice to the local fake provider's redirect. */
async function authorize(w: World, sign: SignIns, id: string, ctx: Ctx<PiRoamPrincipal>) {
	const asking = await ready(sign, id, ctx);
	assert.ok(asking?.status === "working" && asking.prompt !== null, "the flow offers a paste fallback");
	assert.equal(asking.prompt.type, "manual_code");
	const opened = asking.notices.find((notice) => notice.type === "auth_url");
	assert.ok(opened?.type === "auth_url");
	const url = new URL(opened.url);
	assert.equal(url.origin, new URL(w.fake.url).origin, "the provider is local");
	const redirect = url.searchParams.get("redirect_uri");
	assert.ok(redirect);
	const location = await browse(opened.url);
	assert.ok(location, "the provider redirects only to an exactly registered URI");
	return {
		back: new URL(location),
		redirect,
		attempt: asking.attempt,
		prompt: asking.prompt.prompt,
	};
}

/** The attempt that finished exchanging the OAuth response. */
async function finished(sign: SignIns, id: string, ctx: Ctx<PiRoamPrincipal>) {
	const ended = await until(
		sign.attempt,
		(each) => each?.attempt === id && (each.status === "done" || each.status === "ended"),
		within("the exchange's end", ctx),
	);
	assert.equal(ended?.status, "done");
	return ended;
}

describe("managed MCP HTTPS sign-in", () => {
	it("returns the browser to Pi only from an HTTPS page; an HTTP page's start listens on a loopback port", async (test) => {
		const w = await setup(test);
		const viewer = await person(w.pi, { name: "Viewer", in: [w.params.workspace], role: "viewer" }, context);
		assert.equal(await pageEdit(w, viewer, new URL(ORIGIN).host), undefined, "a start needs Edit");
		await w.pi.host.root(
			async (ctx) => {
				const { sign } = await editing(w, ctx);
				const edit = await pageEdit(w, w.editor);
				assert.ok(edit);
				const { redirect } = await authorize(w, sign, await edit.startSignIn({ method: OAUTH }, ctx), ctx);
				const local = new URL(redirect);
				assert.equal(local.hostname, "127.0.0.1");
				assert.notEqual(local.port, String(w.pi.port), "the flow's own listener, not Pi's callback");
				const { redirect: https, attempt } = await authorize(w, sign, await startHttps(w), ctx);
				assert.equal(https, `${ORIGIN}${CALLBACK}`);
				await sign.cancel({ attempt }, ctx);
			},
			context,
			{ principal: w.editor },
		);
	});

	it("returns to the own app's loopback address from an HTTPS page too, finished by the paste", async (test) => {
		const redirect = "http://127.0.0.1/callback";
		const w = await setup(test, { app: { clientId: "app-1", redirect } }, shared, { clientId: "app-1" });
		await w.pi.host.root(
			async (ctx) => {
				const { edit, sign } = await editing(w, ctx);
				const id = await startHttps(w);
				const { back, redirect: asked, prompt } = await authorize(w, sign, id, ctx);
				const local = new URL(asked);
				assert.deepEqual([local.protocol, local.hostname, local.pathname], ["http:", "127.0.0.1", "/callback"]);
				await sign.answer({ prompt, value: back.href }, ctx);
				await finished(sign, id, ctx);
				await edit.signIn({ attempt: id }, ctx);
				await until(edit.status, (status) => status.kind === "connected", within("connected", ctx));
				await echo(w, "own app");
			},
			context,
			{ principal: w.editor },
		);
	});

	it("spends only the valid, anonymous callback at the exact registered HTTPS URL, then calls and refreshes", async (test) => {
		const w = await setup(test);
		await w.pi.host.root(
			async (ctx) => {
				const { edit, sign } = await editing(w, ctx);
				const attempt = await startHttps(w);
				const { back, redirect } = await authorize(w, sign, attempt, ctx);
				assert.equal(redirect, `${ORIGIN}${CALLBACK}`);
				assert.equal(w.fake.registrations(), 1);
				const state = back.searchParams.get("state");
				const code = back.searchParams.get("code");
				assert.ok(state && code);
				const malformed = new URL(back);
				malformed.searchParams.append("state", state);
				const unknown = new URL(back);
				unknown.searchParams.set("state", `${state[0] === "A" ? "B" : "A"}${state.slice(1)}`);
				const wrongOrigin = new URL(`${back.pathname}${back.search}`, OTHER_ORIGIN);
				// Chord matches the decoded route, but the return URI has one exact path.
				const wrongPath = new URL(back);
				wrongPath.pathname = CALLBACK.replace("/callback", "/%63allback");
				const bad = await callback(w, malformed);
				assert.equal(bad.status, 400, "a duplicate state is malformed");
				for (const [reason, url] of [
					["unknown state", unknown],
					["wrong admitted origin", wrongOrigin],
					["encoded alias of the callback path", wrongPath],
				] as const) {
					const denied = await callback(w, url);
					assert.equal(denied.status, 400, reason);
					assert.equal(denied.body, bad.body, "the callback's rejection is generic");
				}
				assert.equal(w.fake.exchanges(), 0, "a bad return never reaches the token endpoint");
				const accepted = await callback(w, back);
				assert.equal(accepted.status, 200);
				assert.match(accepted.headers["content-type"] ?? "", /^text\/html\b/);
				assert.match(accepted.headers["cache-control"] ?? "", /\bno-store\b/);
				assert.equal(accepted.headers["referrer-policy"], "no-referrer");
				assert.match(accepted.body, /<html\b/i);
				assert.doesNotMatch(accepted.body, /<script\b/i);
				assert.ok(
					!accepted.body.includes(code) && !accepted.body.includes(state),
					"the page doesn't echo the callback values",
				);
				const replay = await callback(w, back);
				assert.equal(replay.status, 400);
				assert.equal(replay.body, bad.body);
				const ended = await finished(sign, attempt, ctx);
				assert.equal(ended.thing, w.params.thing);
				assert.equal(w.fake.exchanges(), 1);
				await edit.signIn({ attempt: ended.attempt }, ctx);
				await until(
					edit.status,
					(status) => status.kind === "connected",
					within("connected with the new credential", ctx),
				);
				await echo(w, "signed in");
				w.fake.expire();
				await edit.reconnect(ctx);
				await eventually(
					() => w.fake.refreshes(),
					(count) => count > 0,
				);
				await until(edit.status, (status) => status.kind === "connected", within("connected after refresh", ctx));
				await echo(w, "refreshed");
				assert.equal(w.fake.refreshes(), 1);
			},
			context,
			{ principal: w.editor },
		);
	});

	it("accepts a pasted HTTPS return and refuses its later arrival in the browser", async (test) => {
		const w = await setup(test);
		await w.pi.host.root(
			async (ctx) => {
				const { sign } = await editing(w, ctx);
				const { attempt, back, prompt } = await authorize(w, sign, await startHttps(w), ctx);
				await sign.answer({ prompt, value: back.href }, ctx);
				await finished(sign, attempt, ctx);
				assert.equal((await callback(w, back)).status, 400);
				assert.equal(w.fake.exchanges(), 1);
			},
			context,
			{ principal: w.editor },
		);
	});

	it("rejects a valid callback after cancelling its attempt", async (test) => {
		const w = await setup(test);
		await w.pi.host.root(
			async (ctx) => {
				const { sign } = await editing(w, ctx);
				const { attempt, back } = await authorize(w, sign, await startHttps(w), ctx);
				await sign.cancel({ attempt }, ctx);
				assert.equal((await callback(w, back)).status, 400);
				assert.equal(w.fake.exchanges(), 0);
			},
			context,
			{ principal: w.editor },
		);
	});

	it("says Pi received the reply, not that it signed in, when the exchange after it fails", async (test) => {
		const w = await setup(test);
		await w.pi.host.root(
			async (ctx) => {
				const { sign } = await editing(w, ctx);
				const { back, attempt } = await authorize(w, sign, await startHttps(w), ctx);
				// The provider is gone before the code is exchanged.
				await w.fake.close();
				const answer = await callback(w, back);
				assert.equal(answer.status, 200);
				assert.match(
					answer.body,
					/Pi received the reply\. You can close this tab and go back to Pi to finish signing in\./,
				);
				assert.doesNotMatch(answer.body, /Signed in/);
				const ended = await until(
					sign.attempt,
					(each) => each?.attempt === attempt && each.status !== "working",
					within("the exchange's end", ctx),
				);
				assert.equal(ended?.status, "ended");
			},
			context,
			{ principal: w.editor },
		);
	});

	it(
		"drops pending returns across MCP and Auth reloads and accepts a fresh sign-in",
		{ timeout: 120_000 },
		async (test) => {
			const edited = await kindE2E(["mcp", "auth"], context, plugins, { leaveOut, bases: "installed" });
			test.after(async () => {
				await edited.close();
				assert.deepEqual(edited.t.errors, []);
			});
			const w = await setup(test, {}, edited.t);
			await w.pi.host.root(
				async (ctx) => {
					const { edit, sign } = await editing(w, ctx);
					const pending = await authorize(w, sign, await startHttps(w), ctx);
					assert.equal((await edited.reload("mcp")).stopped, undefined);
					const interrupted = await until(
						sign.attempt,
						(each) => each?.attempt === pending.attempt && each.status === "ended",
						within("the attempt interrupted by the MCP reload", ctx),
					);
					assert.deepEqual(interrupted?.status === "ended" && interrupted.failure.said, {
						kind: "known",
						key: "stopped",
					});
					assert.equal((await callback(w, pending.back)).status, 400);
					assert.equal(w.fake.exchanges(), 0);

					const next = await authorize(w, sign, await startHttps(w), ctx);
					assert.equal((await edited.reload("auth")).stopped, undefined);
					await until(sign.attempt, (each) => each === null, within("Auth's new empty attempt", ctx));
					assert.equal((await callback(w, next.back)).status, 400);
					assert.equal(w.fake.exchanges(), 0);

					const fresh = await authorize(w, sign, await startHttps(w), ctx);
					assert.equal((await callback(w, fresh.back)).status, 200);
					const ended = await finished(sign, fresh.attempt, ctx);
					assert.equal(w.fake.exchanges(), 1);
					await edit.signIn({ attempt: ended.attempt }, ctx);
					await until(edit.status, (status) => status.kind === "connected", within("connected after Apply", ctx));
				},
				withAbortSignal(test.signal, context),
				{ principal: w.editor },
			);
		},
	);

	it("switches to an explicit loopback-and-paste sign-in when the provider refuses HTTPS registration", async (test) => {
		const w = await setup(test, { rejectHttpsRegistration: true });
		await w.pi.host.root(
			async (ctx) => {
				const { edit, sign } = await editing(w, ctx);
				const failed = await startHttps(w);
				assert.equal((await ready(sign, failed, ctx))?.status, "ended");
				assert.equal(w.fake.registrationRequests(), 1);
				assert.equal(w.fake.registrations(), 0, "the HTTPS client could not register");

				// The person's page on Pi's HTTPS name picks the loopback return.
				const page = await pageEdit(w, w.editor, new URL(ORIGIN).host);
				assert.ok(page);
				const attempt = await page.startSignIn({ method: OAUTH_LOOPBACK }, ctx);
				const { redirect, back, prompt } = await authorize(w, sign, attempt, ctx);
				const local = new URL(redirect);
				assert.equal(local.protocol, "http:");
				assert.equal(local.hostname, "127.0.0.1");
				await sign.answer({ prompt, value: back.href }, ctx);
				const ended = await finished(sign, attempt, ctx);
				assert.equal(w.fake.exchanges(), 1);
				await edit.signIn({ attempt: ended.attempt }, ctx);
				await until(edit.status, (status) => status.kind === "connected", within("connected after paste", ctx));
				await echo(w, "used the pasted redirect");
			},
			context,
			{ principal: w.editor },
		);
	});
});
