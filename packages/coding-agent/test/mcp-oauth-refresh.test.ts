import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StreamableHttpTransport } from "@earendil-works/pi-mcp";
import {
	type McpOAuthServerStore,
	type McpOAuthSettings,
	McpSignInCancelledError,
	type OAuthChallenge,
	OAuthIssuerMismatchError,
} from "@earendil-works/pi-mcp/oauth";
import { afterEach, describe, expect, it } from "vitest";
import { InMemoryAuthStorageBackend } from "../src/core/auth-storage.ts";
import {
	createMcpAuthProvider,
	McpOAuthCredentialStore,
	type McpSignInPrompt,
	signInMcpServer,
} from "../src/extensions/mcp/oauth.ts";
import { McpServerConnection } from "../src/extensions/mcp/runtime.ts";
import { startOAuthMcpServer } from "./suite/mcp-oauth-server.ts";

describe("MCP OAuth refresh", () => {
	const cleanups: (() => Promise<void> | void)[] = [];

	afterEach(async () => {
		while (cleanups.length > 0) await cleanups.pop()?.();
	});

	async function signedIn() {
		const server = await startOAuthMcpServer();
		cleanups.push(server.close);
		const lockDir = mkdtempSync(join(tmpdir(), "pi-mcp-refresh-"));
		cleanups.push(() => rmSync(lockDir, { recursive: true, force: true }));
		// Stores sharing the credential file and lock directory stand in for separate pi processes.
		const backend = new InMemoryAuthStorageBackend();
		const process = () => {
			const store = new McpOAuthCredentialStore(backend, lockDir).forServer("test", server.url);
			const provider = createMcpAuthProvider({
				serverUrl: server.url,
				store,
				settings: () => ({}),
				onChallenge: () => {},
			});
			return { store, provider };
		};
		await signInMcpServer({
			serverUrl: server.url,
			store: process().store,
			settings: {},
			prompt: {
				showAuthorizationUrl: (url) => void fetch(url),
				promptForRedirectUrl: (signal) =>
					new Promise((resolve) => signal.addEventListener("abort", () => resolve(undefined), { once: true })),
			},
		});
		return { server, lockDir, process };
	}

	it("refreshes once when several processes find the same token rejected", async () => {
		const { server, lockDir, process } = await signedIn();
		server.expireAccessTokens();
		const processes = [process(), process(), process()];

		// The server rotates refresh tokens: a second refresh with refresh-1 would fail with invalid_grant.
		await Promise.all(
			processes.map(({ provider }) =>
				provider.onUnauthorized?.({
					response: new Response(null, { status: 401 }),
					serverUrl: new URL(server.url),
					fetch: globalThis.fetch,
					token: "access-1",
				}),
			),
		);

		expect(server.log.filter((entry) => entry === "token refresh")).toHaveLength(1);
		for (const { provider } of processes) expect(await provider.token()).toBe("access-2");
		// The lock is released.
		expect(readdirSync(lockDir)).toEqual([]);
	});

	it("cancels a sign-in that waits for another process's refresh", async () => {
		const { server, lockDir, process } = await signedIn();
		let release = () => {};
		let acquired = () => {};
		const lockTaken = new Promise<void>((resolve) => {
			acquired = resolve;
		});
		const held = process().store.withRefreshLock(
			() =>
				new Promise<void>((resolve) => {
					release = resolve;
					acquired();
				}),
		);
		// Without this the sign-in could take the lock first and refresh.
		await lockTaken;
		// The sign-in's store, recording its wait for the lock.
		const store = process().store;
		let waiting: Promise<unknown> | undefined;
		const recording: McpOAuthServerStore = {
			...store,
			withRefreshLock: (fn) => {
				const run = store.withRefreshLock(fn);
				waiting = run;
				return run;
			},
		};
		const controller = new AbortController();
		const signIn = signInMcpServer({
			serverUrl: server.url,
			store: recording,
			settings: {},
			prompt: { showAuthorizationUrl: () => {}, promptForRedirectUrl: async () => undefined },
			signal: controller.signal,
		});
		setTimeout(() => controller.abort(), 200);
		await expect(signIn).rejects.toBeInstanceOf(McpSignInCancelledError);

		release();
		await held;
		// The cancelled sign-in takes the lock once it is free and releases it without refreshing.
		await waiting;
		expect(server.log.filter((entry) => entry === "token refresh")).toHaveLength(0);
		expect(readdirSync(lockDir)).toEqual([]);
	});

	it("waits for a running refresh to save the new tokens", async () => {
		const { server, process } = await signedIn();
		server.expireAccessTokens();
		const { store, provider } = process();

		const refresh = provider.onUnauthorized?.({
			response: new Response(null, { status: 401 }),
			serverUrl: new URL(server.url),
			fetch: globalThis.fetch,
			token: "access-1",
		});
		await provider.settled();
		expect((await store.load())?.tokens?.access_token).toBe("access-2");
		await refresh;
	});
});

describe("MCP OAuth refresh with a configured client", () => {
	it("fails once with a clear message on a wrong secret, and connects with the right one without a new sign-in", async () => {
		const server = await startOAuthMcpServer({ clientSecret: "old" });
		const lockDir = mkdtempSync(join(tmpdir(), "pi-mcp-refresh-"));
		const credentials = new McpOAuthCredentialStore(new InMemoryAuthStorageBackend(), lockDir);
		const connect = (secret: string) =>
			new McpServerConnection({
				entry: {
					name: "test",
					config: { url: server.url, oauth: { clientId: "own", clientSecret: secret } },
					source: "test",
				},
				cwd: process.cwd(),
				createTransport: (_entry, _cwd, authProvider) =>
					new StreamableHttpTransport({ url: server.url, authProvider }),
				credentials,
				onTools: () => {},
			});
		try {
			await signInMcpServer({
				serverUrl: server.url,
				store: credentials.forServer("test", server.url),
				settings: { clientId: "own", clientSecret: "old" },
				prompt: {
					showAuthorizationUrl: (url) => void fetch(url),
					promptForRedirectUrl: (signal) =>
						new Promise((resolve) => signal.addEventListener("abort", () => resolve(undefined), { once: true })),
				},
			});
			server.setClientSecret("new");
			server.expireAccessTokens();
			const wrong = connect("old");
			await expect(wrong.getClient()).rejects.toThrow(
				/failed to connect: The authorization server rejected the configured OAuth client \(invalid_client\); check its client ID and secret, or sign in again/,
			);
			expect(wrong.state).toBe("failed");
			expect(server.tokenRequests).toHaveLength(2);
			await wrong.close();

			const right = connect("new");
			await right.getClient();
			expect(right.state).toBe("connected");
			expect(server.authorizations).toHaveLength(1);
			await right.close();
		} finally {
			await server.close();
			rmSync(lockDir, { recursive: true, force: true });
		}
	});
});

describe("MCP OAuth sign-in", () => {
	async function signIn(options: { iss?: string }, settings: (serverUrl: string) => McpOAuthSettings = () => ({})) {
		const server = await startOAuthMcpServer(options);
		try {
			await signInMcpServer({
				serverUrl: server.url,
				store: new McpOAuthCredentialStore(new InMemoryAuthStorageBackend()).forServer("test", server.url),
				settings: settings(server.url),
				prompt: {
					showAuthorizationUrl: (url) => void fetch(url),
					promptForRedirectUrl: (signal) =>
						new Promise((resolve) => signal.addEventListener("abort", () => resolve(undefined), { once: true })),
				},
			});
		} finally {
			await server.close();
		}
	}

	it("rejects an authorization response from another issuer", async () => {
		await expect(signIn({ iss: "https://attacker.example" })).rejects.toBeInstanceOf(OAuthIssuerMismatchError);
	});

	it("keeps the granted scope when the server asks for more", async () => {
		const server = await startOAuthMcpServer();
		try {
			const store = new McpOAuthCredentialStore(new InMemoryAuthStorageBackend()).forServer("test", server.url);
			const opened: URL[] = [];
			const signInWith = (challenge: OAuthChallenge) =>
				signInMcpServer({
					serverUrl: server.url,
					store,
					settings: {},
					challenge,
					prompt: {
						showAuthorizationUrl: (url) => {
							opened.push(url);
							void fetch(url);
						},
						promptForRedirectUrl: (signal) =>
							new Promise((resolve) =>
								signal.addEventListener("abort", () => resolve(undefined), { once: true }),
							),
					},
				});

			await signInWith({ scope: "issues:read" });
			// The token response names no scope, so the grant has the requested one.
			expect((await store.load())?.tokens?.scope).toBe("issues:read");
			// The step-up challenge lists only the missing scope. Requesting just that would lose
			// issues:read, so the next request would ask for sign-in again.
			await signInWith({ error: "insufficient_scope", scope: "issues:write" });
			expect(opened.map((url) => url.searchParams.get("scope"))).toEqual([
				"issues:read",
				"issues:read issues:write",
			]);
			expect((await store.load())?.tokens?.scope).toBe("issues:read issues:write");
		} finally {
			await server.close();
		}
	});

	// #10172
	it("uses the configured authorization server metadata URL", async () => {
		const settings = (serverUrl: string) => ({ authServerMetadataUrl: new URL("/missing", serverUrl) });
		await expect(signIn({}, settings)).rejects.toThrow("HTTP 404 loading authorization server metadata");
	});
});

// #10302
describe("MCP OAuth client ID metadata documents", () => {
	const cleanups: (() => Promise<void>)[] = [];
	const cimd: McpOAuthSettings = { clientRegistration: "cimd" };
	const dcr: McpOAuthSettings = { clientRegistration: "dcr" };

	afterEach(async () => {
		while (cleanups.length > 0) await cleanups.pop()?.();
	});

	async function startServer(options: { issParameter?: boolean; cimd?: boolean; redirectPath?: string }) {
		const server = await startOAuthMcpServer(options);
		cleanups.push(server.close);
		const store = new McpOAuthCredentialStore(new InMemoryAuthStorageBackend()).forServer("test", server.url);
		const browser: McpSignInPrompt = {
			showAuthorizationUrl: (url) => void fetch(url),
			promptForRedirectUrl: (signal) =>
				new Promise((resolve) => signal.addEventListener("abort", () => resolve(undefined), { once: true })),
		};
		const signIn = (settings: McpOAuthSettings, prompt = browser) =>
			signInMcpServer({ serverUrl: server.url, store, settings, prompt });
		return { server, store, signIn };
	}

	it("registers dynamically with dcr, even when the server supports documents", async () => {
		const { server, signIn } = await startServer({ cimd: true, issParameter: true });
		await signIn(dcr);
		expect(server.registrations).toHaveLength(1);
		expect(server.authorizations[0].get("client_id")).toBe("client-1");
	});

	// #11426
	it("uses pi's document by default when authorization responses name their issuer", async () => {
		const { server, store, signIn } = await startServer({ cimd: true, issParameter: true });
		await signIn({});
		const [authorization] = server.authorizations;
		expect(authorization.get("client_id")).toBe("https://pi.dev/oauth/client.json");
		const redirect = new URL(authorization.get("redirect_uri") ?? "");
		expect(`${redirect.hostname}${redirect.pathname}`).toBe("127.0.0.1/callback");
		expect(redirect.port).not.toBe("");
		expect(server.registrations).toEqual([]);
		expect(server.tokenRequests[0].get("client_id")).toBe("https://pi.dev/oauth/client.json");
		expect(server.tokenRequests[0].get("redirect_uri")).toBe(redirect.href);
		// The document is not stored, so signing in again refreshes the tokens instead of discarding them.
		expect((await store.load())?.clientInformation).toBeUndefined();
		await signIn({});
		expect(server.authorizations).toHaveLength(1);
		expect(server.tokenRequests[1].get("grant_type")).toBe("refresh_token");
		expect(server.tokenRequests[1].get("client_id")).toBe("https://pi.dev/oauth/client.json");
	});

	// #11426
	it("registers dynamically by default when the server does not support documents", async () => {
		const { server, signIn } = await startServer({ issParameter: true });
		await signIn({});
		expect(server.registrations).toHaveLength(1);
		expect(server.authorizations[0].get("client_id")).toBe("client-1");
	});

	// #11426
	it("registers dynamically by default with a client name", async () => {
		const { server, signIn } = await startServer({ cimd: true, issParameter: true });
		await signIn({ clientName: "Claude Code" });
		expect(server.registrations).toMatchObject([{ client_name: "Claude Code" }]);
	});

	// #11426
	it("keeps a registered client by default", async () => {
		const { server, store, signIn } = await startServer({ cimd: true, issParameter: true });
		await signIn(dcr);
		await signIn({});
		// The registered client's tokens are refreshed instead of signing in with the document.
		expect(server.authorizations).toHaveLength(1);
		expect(server.tokenRequests[1].get("grant_type")).toBe("refresh_token");
		expect(server.tokenRequests[1].get("client_id")).toBe("client-1");
		expect((await store.load())?.clientInformation?.client_id).toBe("client-1");
	});

	it("uses a document and callback path specific to the MCP server without the iss parameter", async () => {
		const { server, signIn } = await startServer({ cimd: true });
		await signIn(cimd);
		// Computed like Codex: the first 9 bytes of the SHA-256 of the MCP server URL.
		const id = createHash("sha256").update(server.url).digest().subarray(0, 9).toString("base64url");
		const [authorization] = server.authorizations;
		expect(authorization.get("client_id")).toBe(`https://pi.dev/oauth/${id}/client.json`);
		const redirect = new URL(authorization.get("redirect_uri") ?? "");
		expect(redirect.pathname).toBe(`/callback/${id}`);
		expect(server.registrations).toEqual([]);
		expect(server.tokenRequests[0].get("redirect_uri")).toBe(redirect.href);
	});

	it("replaces a registered client when switching to the document", async () => {
		const { server, store, signIn } = await startServer({ cimd: true, issParameter: true });
		await signIn(dcr);
		expect((await store.load())?.clientInformation?.client_id).toBe("client-1");
		await signIn(cimd);
		// The registered client's tokens are not refreshed with another client.
		expect(server.authorizations.map((authorization) => authorization.get("client_id"))).toEqual([
			"client-1",
			"https://pi.dev/oauth/client.json",
		]);
		expect((await store.load())?.clientInformation).toBeUndefined();
	});

	it("accepts the authorization response only on the server-specific redirect URI", async () => {
		// A mixed-up authorization server redirects to the shared callback path.
		const { signIn } = await startServer({ cimd: true, redirectPath: "/callback" });
		await expect(signIn(cimd)).rejects.toThrow("arrived on another redirect URI");

		// The same for a redirect URL pasted from the browser.
		const { signIn: signInByPaste } = await startServer({ cimd: true });
		let shown: URL | undefined;
		const paste: McpSignInPrompt = {
			showAuthorizationUrl: (url) => {
				shown = url;
			},
			promptForRedirectUrl: async () => {
				const redirect = new URL(shown?.searchParams.get("redirect_uri") ?? "");
				redirect.pathname = "/callback";
				redirect.search = `?code=code-1&state=${shown?.searchParams.get("state")}`;
				return redirect.href;
			},
		};
		await expect(signInByPaste(cimd, paste)).rejects.toThrow("does not match this sign-in's redirect URI");
	});

	it("fails instead of registering when the server does not support documents", async () => {
		const { server, signIn } = await startServer({ issParameter: true });
		await expect(signIn(cimd)).rejects.toThrow("does not support Client ID Metadata Documents");
		expect(server.registrations).toEqual([]);
	});
});
