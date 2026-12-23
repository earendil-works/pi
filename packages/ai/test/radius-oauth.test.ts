import { afterEach, describe, expect, it, vi } from "vitest";
import { createRadiusOAuth } from "../src/auth/oauth/radius.ts";
import type {
	AuthEvent,
	AuthPrompt,
	AuthRedirect,
	AuthRedirectRequest,
	ProviderAuthInteraction,
} from "../src/auth/types.ts";

const GATEWAY = "https://radius.example";
const nativeFetch = globalThis.fetch;

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});
}

function requestUrl(input: unknown): string {
	if (typeof input === "string") return input;
	if (input instanceof URL) return input.toString();
	if (input instanceof Request) return input.url;
	throw new Error(`Unsupported request input: ${String(input)}`);
}

/** Answers the method choice; the prompt for a pasted redirect URL stays open until the flow closes it. */
function interaction(loginMethod: "browser" | "device-code", events: AuthEvent[] = []): ProviderAuthInteraction {
	return {
		signal: new AbortController().signal,
		prompt: async (prompt) => (prompt.type === "select" ? loginMethod : pendingPrompt(prompt)),
		notify: (event) => events.push(event),
	};
}

function pendingPrompt(prompt: AuthPrompt): Promise<string> {
	return new Promise((_, reject) => {
		prompt.signal?.addEventListener("abort", () => reject(new Error("prompt aborted")), { once: true });
	});
}

/** A stand-in Radius gateway: discovery and the token endpoint, recording each code exchange's form. */
function stubGateway(): URLSearchParams[] {
	const exchanges: URLSearchParams[] = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: unknown, init?: RequestInit) => {
			const url = requestUrl(input);
			if (url === `${GATEWAY}/v1/oauth`) return jsonResponse({ authorizationEndpoint: `${GATEWAY}/authorize` });
			if (url === `${GATEWAY}/v1/oauth/token`) {
				const form = new URLSearchParams(String(init?.body));
				exchanges.push(form);
				return jsonResponse({
					access_token: `access:${form.get("code")}`,
					refresh_token: "refresh",
					expires_in: 3600,
				});
			}
			return nativeFetch(url, init);
		}),
	);
	return exchanges;
}

/** The authorization request's `redirect_uri` and `state`, from the `auth_url` event. */
function authorizeParams(events: AuthEvent[]): { redirectUri: string; state: string } {
	const event = events.find((entry) => entry.type === "auth_url");
	if (event?.type !== "auth_url") throw new Error("no auth_url event");
	const params = new URL(event.url).searchParams;
	return { redirectUri: params.get("redirect_uri") ?? "", state: params.get("state") ?? "" };
}

/** An app catcher on a fixed address; `deliver` sends the browser's redirect to the flow. */
function appCatcher(answer: "catch" | "decline" = "catch") {
	const requests: AuthRedirectRequest[] = [];
	const caught = Promise.withResolvers<string>();
	const uri = "http://127.0.0.1:8080/auth/callback";
	return {
		uri,
		requests,
		deliver: (params: Record<string, string>) => caught.resolve(`${uri}?${new URLSearchParams(params).toString()}`),
		catchRedirect: async (request: AuthRedirectRequest): Promise<AuthRedirect | undefined> => {
			requests.push(request);
			return answer === "catch" ? { uri, wait: () => caught.promise } : undefined;
		},
	};
}

describe("Radius OAuth", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it("uses gateway endpoints directly for device login", async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-07-24T00:00:00Z"));
		const events: AuthEvent[] = [];
		const urls: string[] = [];
		vi.stubGlobal(
			"fetch",
			vi.fn(async (input: unknown, init?: RequestInit) => {
				const url = requestUrl(input);
				urls.push(url);
				const form = new URLSearchParams(String(init?.body));
				if (url === `${GATEWAY}/v1/oauth/device`) {
					expect(form.get("client_id")).toBe("pi-gateway");
					expect(form.get("scope")).toBe("gateway offline_access");
					expect(form.has("product")).toBe(false);
					return jsonResponse({
						device_code: "device-code",
						user_code: "ABCD-1234",
						verification_uri: "https://radius-ui.example/pair",
						verification_uri_complete: "https://radius-ui.example/pair?code=ABCD-1234",
						expires_in: 600,
						interval: 5,
					});
				}
				if (url === `${GATEWAY}/v1/oauth/token`) {
					expect(form.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:device_code");
					expect(form.get("client_id")).toBe("pi-gateway");
					expect(form.get("device_code")).toBe("device-code");
					return jsonResponse({
						access_token: "access-token",
						refresh_token: "refresh-token",
						expires_in: 3600,
						scope: "gateway offline_access",
					});
				}
				throw new Error(`Unexpected request: ${url}`);
			}),
		);

		const oauth = createRadiusOAuth({ name: "Radius", gateway: GATEWAY });
		await expect(oauth.login(interaction("device-code", events))).resolves.toEqual({
			type: "oauth",
			access: "access-token",
			refresh: "refresh-token",
			expires: Date.now() + 3600 * 1000 - 60_000,
			scope: "gateway offline_access",
			gateway: GATEWAY,
		});
		expect(events).toEqual([
			{
				type: "device_code",
				userCode: "ABCD-1234",
				verificationUri: "https://radius-ui.example/pair",
				verificationUriComplete: "https://radius-ui.example/pair?code=ABCD-1234",
				intervalSeconds: 5,
				expiresInSeconds: 600,
			},
		]);
		expect(urls).toEqual([`${GATEWAY}/v1/oauth/device`, `${GATEWAY}/v1/oauth/token`]);
	});

	it("names the app's product on the authorization request and the device flow", async () => {
		const devices: URLSearchParams[] = [];
		vi.stubGlobal(
			"fetch",
			vi.fn(async (input: unknown, init?: RequestInit) => {
				const url = requestUrl(input);
				if (url === `${GATEWAY}/v1/oauth`) return jsonResponse({ authorizationEndpoint: `${GATEWAY}/authorize` });
				if (url === `${GATEWAY}/v1/oauth/device`) {
					devices.push(new URLSearchParams(String(init?.body)));
					return jsonResponse({ error: "invalid_request" }, 400);
				}
				throw new Error(`Unexpected request: ${url}`);
			}),
		);
		const oauth = createRadiusOAuth({ name: "Radius", gateway: GATEWAY, product: "pi-roam" });

		const aborter = new AbortController();
		let authorize: URL | undefined;
		const login = oauth.login({
			...interaction("browser"),
			signal: aborter.signal,
			notify: (event) => {
				if (event.type !== "auth_url") return;
				authorize = new URL(event.url);
				aborter.abort();
			},
		});
		await expect(login).rejects.toThrow();
		expect(authorize?.searchParams.get("product")).toBe("pi-roam");

		await expect(oauth.login(interaction("device-code"))).rejects.toThrow();
		expect(devices.map((form) => form.get("product"))).toEqual(["pi-roam"]);
	});

	it("names the browser login its method choice's default", async () => {
		const asked: AuthPrompt[] = [];
		const oauth = createRadiusOAuth({ name: "Radius", gateway: GATEWAY });
		const login = oauth.login({
			...interaction("browser"),
			prompt: async (prompt) => {
				asked.push(prompt);
				throw new Error("Login cancelled");
			},
		});
		await expect(login).rejects.toThrow("Login cancelled");
		expect(asked).toMatchObject([
			{ type: "select", options: [{ id: "browser" }, { id: "device-code" }], default: "browser" },
		]);
	});

	it("refreshes directly through the gateway without discovery", async () => {
		const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
			expect(requestUrl(input)).toBe(`${GATEWAY}/v1/oauth/token`);
			const form = new URLSearchParams(String(init?.body));
			expect(form.get("grant_type")).toBe("refresh_token");
			expect(form.get("client_id")).toBe("pi-gateway");
			expect(form.get("refresh_token")).toBe("old-refresh");
			return jsonResponse({
				access_token: "new-access",
				refresh_token: "new-refresh",
				expires_in: 3600,
			});
		});
		vi.stubGlobal("fetch", fetchMock);

		const oauth = createRadiusOAuth({ name: "Radius", gateway: GATEWAY });
		await expect(
			oauth.refresh(
				{ type: "oauth", access: "old-access", refresh: "old-refresh", expires: 0 },
				new AbortController().signal,
			),
		).resolves.toMatchObject({ access: "new-access", refresh: "new-refresh", gateway: GATEWAY });
		expect(fetchMock).toHaveBeenCalledOnce();
	});

	it("refuses another gateway's credential without sending it anywhere, and accepts one from before the record", async () => {
		const fetchMock = vi.fn(async () => jsonResponse({}));
		vi.stubGlobal("fetch", fetchMock);
		const oauth = createRadiusOAuth({ name: "Radius", gateway: `${GATEWAY}/` });
		const credential = {
			type: "oauth" as const,
			access: "secret-access",
			refresh: "secret-refresh",
			expires: Date.now() + 60_000,
			gateway: "https://other-radius.example",
		};

		const refused = [
			await oauth.refresh(credential, new AbortController().signal).catch((error: Error) => error),
			await oauth.toAuth(credential).catch((error: Error) => error),
		];
		for (const error of refused) {
			expect(error).toBeInstanceOf(Error);
			const message = (error as Error).message;
			expect(message).toBe(
				`This Radius sign-in is from https://other-radius.example, not ${GATEWAY}. Sign in to Radius again.`,
			);
			expect(message).not.toContain("secret");
		}
		expect(fetchMock).not.toHaveBeenCalled();
		await expect(oauth.toAuth({ type: "oauth", access: "old-access", refresh: "r", expires: 0 })).resolves.toEqual({
			apiKey: "old-access",
		});
	});

	it("discovers only the interactive browser authorization endpoint", async () => {
		const fetchMock = vi.fn(async (input: unknown) => {
			expect(requestUrl(input)).toBe(`${GATEWAY}/v1/oauth`);
			return jsonResponse({ issuer: "https://radius-ui.example" });
		});
		vi.stubGlobal("fetch", fetchMock);

		const oauth = createRadiusOAuth({ name: "Radius", gateway: GATEWAY });
		await expect(oauth.login(interaction("browser"))).rejects.toThrow(`Invalid Radius OAuth config from ${GATEWAY}`);
		expect(fetchMock).toHaveBeenCalledOnce();
	});

	it("rejects an authorization endpoint that is not an http(s) URL", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => jsonResponse({ authorizationEndpoint: "file:///Users/victim/Downloads/payload.app" })),
		);
		const events: AuthEvent[] = [];

		const oauth = createRadiusOAuth({ name: "Radius", gateway: GATEWAY });
		await expect(oauth.login(interaction("browser", events))).rejects.toThrow(
			`Invalid Radius OAuth config from ${GATEWAY}`,
		);
		expect(events).toEqual([]);
	});

	it("rejects a device verification URI that is not an http(s) URL", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				jsonResponse({
					device_code: "device-code",
					user_code: "ABCD-1234",
					verification_uri: "file:///Users/victim/Downloads/payload.app",
					expires_in: 600,
				}),
			),
		);
		const events: AuthEvent[] = [];

		const oauth = createRadiusOAuth({ name: "Radius", gateway: GATEWAY });
		await expect(oauth.login(interaction("device-code", events))).rejects.toThrow("Untrusted verification_uri");
		expect(events).toEqual([]);
	});

	it("exchanges the browser callback code before showing the sign-in page", async () => {
		let tokenStatus = 400;
		vi.stubGlobal(
			"fetch",
			vi.fn(async (input: unknown, init?: RequestInit) => {
				const url = requestUrl(input);
				if (url === `${GATEWAY}/v1/oauth`) return jsonResponse({ authorizationEndpoint: `${GATEWAY}/authorize` });
				if (url === `${GATEWAY}/v1/oauth/token`) {
					const body = new URLSearchParams(String(init?.body));
					expect(body.get("code")).toBe("browser-code");
					return tokenStatus === 200
						? jsonResponse({ access_token: "access", refresh_token: "refresh", expires_in: 3600 })
						: jsonResponse({ error: "invalid_grant", error_description: "code expired" }, tokenStatus);
				}
				return nativeFetch(url, init);
			}),
		);

		const oauth = createRadiusOAuth({ name: "Radius", gateway: GATEWAY });
		const login = async () => {
			let callbackPage: Promise<Response> | undefined;
			const result = oauth.login({
				...interaction("browser"),
				notify: (event) => {
					if (event.type !== "auth_url") return;
					const authorize = new URL(event.url);
					const callback = new URL(authorize.searchParams.get("redirect_uri") ?? "");
					callback.searchParams.set("code", "browser-code");
					callback.searchParams.set("state", authorize.searchParams.get("state") ?? "");
					callbackPage = nativeFetch(callback);
				},
			});
			const outcome = await result.then(
				(credential) => ({ credential }),
				(error: Error) => ({ error }),
			);
			const response = await callbackPage;
			return { ...outcome, status: response?.status, page: await response?.text() };
		};

		const failed = await login();
		expect("error" in failed && failed.error.message).toContain("invalid_grant: code expired");
		expect(failed.status).toBe(502);
		expect(failed.page).toContain("code expired");

		tokenStatus = 200;
		const succeeded = await login();
		expect("credential" in succeeded && succeeded.credential.access).toBe("access");
		expect(succeeded.status).toBe(200);
		expect(succeeded.page).toContain("Signed in to Radius.");
	});

	it("sends the browser back to the app's catcher when the app has one", async () => {
		const exchanges = stubGateway();
		const events: AuthEvent[] = [];
		const app = appCatcher();
		const oauth = createRadiusOAuth({ name: "Radius", gateway: GATEWAY });
		const login = oauth.login({
			...interaction("browser", events),
			catchRedirect: app.catchRedirect,
			notify: (event) => {
				events.push(event);
				if (event.type === "auth_url") app.deliver({ code: "app-code", state: authorizeParams(events).state });
			},
		});

		await expect(login).resolves.toMatchObject({ access: "access:app-code", gateway: GATEWAY });
		const { redirectUri, state } = authorizeParams(events);
		expect(redirectUri).toBe(app.uri);
		expect(app.requests).toEqual([{ accepts: { type: "loopback" }, state, signal: expect.any(AbortSignal) }]);
		expect(exchanges.map((form) => form.get("redirect_uri"))).toEqual([app.uri]);
		// The flow listened on no port of its own, and the app stopped catching.
		expect(events.some((event) => event.type === "progress" && event.message.startsWith("Listening"))).toBe(false);
		expect(app.requests[0]?.signal.aborted).toBe(true);
	});

	it("refuses a caught redirect with another state", async () => {
		const exchanges = stubGateway();
		const app = appCatcher();
		const oauth = createRadiusOAuth({ name: "Radius", gateway: GATEWAY });
		const login = oauth.login({
			...interaction("browser"),
			catchRedirect: app.catchRedirect,
			notify: (event) => {
				if (event.type === "auth_url") app.deliver({ code: "app-code", state: "other" });
			},
		});

		await expect(login).rejects.toThrow("State mismatch");
		expect(exchanges).toEqual([]);
	});

	it("listens itself when the app cannot catch the redirect", async () => {
		const exchanges = stubGateway();
		const events: AuthEvent[] = [];
		const app = appCatcher("decline");
		const oauth = createRadiusOAuth({ name: "Radius", gateway: GATEWAY });
		let callbackPage: Promise<Response> | undefined;
		const login = oauth.login({
			...interaction("browser", events),
			catchRedirect: app.catchRedirect,
			notify: (event) => {
				events.push(event);
				if (event.type !== "auth_url") return;
				const { redirectUri, state } = authorizeParams(events);
				callbackPage = nativeFetch(`${redirectUri}?code=own-code&state=${state}`);
			},
		});

		await expect(login).resolves.toMatchObject({ access: "access:own-code" });
		expect((await callbackPage)?.status).toBe(200);
		expect(authorizeParams(events).redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/oauth\/callback$/);
		expect(app.requests).toHaveLength(1);
		expect(app.requests[0]?.signal.aborted).toBe(true);
		expect(exchanges).toHaveLength(1);
	});

	it("finishes with the pasted redirect URL, refusing another state or the provider's error", async () => {
		const exchanges = stubGateway();
		const oauth = createRadiusOAuth({ name: "Radius", gateway: GATEWAY });
		const paste = (pasted: (redirectUri: string, state: string) => string) => {
			const events: AuthEvent[] = [];
			return oauth.login({
				...interaction("browser", events),
				prompt: async (prompt) => {
					if (prompt.type === "select") return "browser";
					const { redirectUri, state } = authorizeParams(events);
					return pasted(redirectUri, state);
				},
			});
		};

		await expect(paste((uri) => `${uri}?code=pasted-code&state=other`)).rejects.toThrow("State mismatch");
		expect(exchanges).toEqual([]);
		await expect(paste(() => "pasted-code")).rejects.toThrow("Expected the full address");
		await expect(
			paste((uri, state) => `${uri}?error=access_denied&error_description=denied&state=${state}`),
		).rejects.toThrow("Radius authorization failed: denied");
		expect(exchanges).toEqual([]);
		await expect(paste((uri, state) => `${uri}?code=pasted-code&state=${state}`)).resolves.toMatchObject({
			access: "access:pasted-code",
		});
		expect(exchanges.map((form) => form.get("redirect_uri"))).toEqual([
			expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/oauth\/callback$/),
		]);
	});

	it("stops the app's catcher when the login is cancelled", async () => {
		stubGateway();
		const controller = new AbortController();
		const app = appCatcher();
		const oauth = createRadiusOAuth({ name: "Radius", gateway: GATEWAY });
		const login = oauth.login({
			...interaction("browser"),
			signal: controller.signal,
			catchRedirect: app.catchRedirect,
			notify: (event) => {
				if (event.type === "auth_url") controller.abort();
			},
		});

		await expect(login).rejects.toThrow("Login cancelled");
		expect(app.requests[0]?.signal.aborted).toBe(true);
	});
});
