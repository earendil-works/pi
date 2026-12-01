import { createServer, type Server } from "node:http";
import { createConnection } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startOAuthCallbackServer, waitForCallbackOrManualInput } from "../src/auth/oauth/callback-server.ts";
import type { AuthPrompt, ProviderAuthInteraction } from "../src/auth/types.ts";

const nativeFetch = globalThis.fetch;

function callbackUrl(redirectUri: string, params: Record<string, string>): string {
	const url = new URL(redirectUri);
	for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
	return url.toString();
}

async function page(response: Response): Promise<{ status: number; contentType: string | null; body: string }> {
	return { status: response.status, contentType: response.headers.get("content-type"), body: await response.text() };
}

function interaction(prompt: (prompt: AuthPrompt) => Promise<string>, signal?: AbortSignal): ProviderAuthInteraction {
	return { signal: signal ?? new AbortController().signal, notify: () => {}, prompt };
}

/** A manual prompt that stays open until its signal aborts. */
function pendingPrompt(onPrompt?: (prompt: AuthPrompt) => void): (prompt: AuthPrompt) => Promise<string> {
	return (prompt) => {
		onPrompt?.(prompt);
		return new Promise((_, reject) => {
			prompt.signal?.addEventListener("abort", () => reject(new Error("prompt aborted")), { once: true });
		});
	};
}

describe.sequential("OAuth callback server", () => {
	const servers: { close(): void }[] = [];
	const start = async <T>(options: Partial<Parameters<typeof startOAuthCallbackServer<T>>[0]> = {}) => {
		const server = await startOAuthCallbackServer<T>({
			providerName: "Example",
			host: "127.0.0.1",
			port: 0,
			path: "/callback",
			state: "expected-state",
			complete: async (code) => `completed:${code}` as T,
			...options,
		});
		servers.push(server);
		return server;
	};

	afterEach(() => {
		for (const server of servers.splice(0)) server.close();
	});

	it("ignores stray requests and resolves with the completed code", async () => {
		const server = await start<string>();
		expect(server.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);

		const wrongPath = await page(await nativeFetch(new URL("/other", server.redirectUri)));
		expect(wrongPath.status).toBe(404);
		const wrongState = await page(await nativeFetch(callbackUrl(server.redirectUri, { code: "c", state: "other" })));
		expect(wrongState).toMatchObject({ status: 400, contentType: "text/html; charset=utf-8" });
		expect(wrongState.body).toContain("State mismatch.");
		const post = await nativeFetch(callbackUrl(server.redirectUri, { code: "c", state: "expected-state" }), {
			method: "POST",
		});
		expect(post.status).toBe(404);
		const missingCode = await page(await nativeFetch(callbackUrl(server.redirectUri, { state: "expected-state" })));
		expect(missingCode.status).toBe(400);

		const success = await page(
			await nativeFetch(callbackUrl(server.redirectUri, { code: "the-code", state: "expected-state" })),
		);
		expect(success).toMatchObject({ status: 200, contentType: "text/html; charset=utf-8" });
		expect(success.body).toContain("Authentication successful");
		expect(success.body).toContain("Signed in to Example.");
		expect(success.body).toContain('fill="#F09082"');
		expect(success.body).toContain('fill="#4D9ABF"');
		expect(success.body).toContain('fill="#F1BE58"');
		await expect(server.wait()).resolves.toBe("completed:the-code");
	});

	it("uses the redirect host and skips the state check when none is expected", async () => {
		const server = await start<string>({ redirectHost: "localhost", state: undefined });
		expect(server.redirectUri).toMatch(/^http:\/\/localhost:\d+\/callback$/);
		const response = await nativeFetch(callbackUrl(server.redirectUri, { code: "no-state" }));
		expect(response.status).toBe(200);
		await expect(server.wait()).resolves.toBe("completed:no-state");
	});

	it("shows completion failures on the page and rejects the wait", async () => {
		const server = await start<string>({
			complete: async () => {
				throw new Error("token exchange failed");
			},
		});
		const failure = await page(
			await nativeFetch(callbackUrl(server.redirectUri, { code: "c", state: "expected-state" })),
		);
		expect(failure.status).toBe(502);
		expect(failure.body).toContain("Example sign-in failed.");
		expect(failure.body).toContain("token exchange failed");
		await expect(server.wait()).rejects.toThrow("token exchange failed");
	});

	it("rejects the wait when the provider redirects with an error", async () => {
		const server = await start<string>();
		const failure = await page(
			await nativeFetch(
				callbackUrl(server.redirectUri, {
					error: "access_denied",
					error_description: "User denied access",
					state: "expected-state",
				}),
			),
		);
		expect(failure.status).toBe(400);
		expect(failure.body).toContain("User denied access");
		await expect(server.wait()).rejects.toThrow("Example authorization failed: User denied access");
	});

	it("completes only the first callback", async () => {
		let finishExchange: ((value: string) => void) | undefined;
		const server = await start<string>({
			complete: () =>
				new Promise<string>((resolve) => {
					finishExchange = resolve;
				}),
		});
		const url = callbackUrl(server.redirectUri, { code: "c", state: "expected-state" });
		const first = nativeFetch(url);
		await vi.waitFor(() => expect(finishExchange).toBeDefined());
		const second = await nativeFetch(url);
		expect(second.status).toBe(409);
		// A claimed callback keeps completing even when the caller switches to manual input.
		server.cancel();
		finishExchange?.("done");
		expect((await first).status).toBe(200);
		await expect(server.wait()).resolves.toBe("done");
	});

	it("resolves with undefined after cancel", async () => {
		const server = await start<string>();
		server.cancel();
		await expect(server.wait()).resolves.toBeUndefined();
		const late = await nativeFetch(callbackUrl(server.redirectUri, { code: "c", state: "expected-state" }));
		expect(late.status).toBe(409);
	});

	it("rejects the wait on abort and on timeout", async () => {
		const controller = new AbortController();
		const aborted = await start<string>({ signal: controller.signal });
		controller.abort();
		await expect(aborted.wait()).rejects.toThrow("Login cancelled");

		const timedOut = await start<string>({ timeoutMs: 10 });
		await expect(timedOut.wait()).rejects.toThrow("Example sign-in timed out");

		const alreadyAborted = new AbortController();
		alreadyAborted.abort();
		await expect(start<string>({ signal: alreadyAborted.signal })).rejects.toThrow("Login cancelled");
	});

	it("fails instead of picking another port when the requested port is taken", async () => {
		const blocker: Server = createServer();
		await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", resolve));
		try {
			const address = blocker.address();
			if (!address || typeof address === "string") throw new Error("blocker did not bind to TCP");
			await expect(start<string>({ port: address.port })).rejects.toMatchObject({ code: "EADDRINUSE" });
		} finally {
			blocker.close();
		}
	});

	// #12724
	it("closes spare preconnected sockets on close() so a retry on the same port is not hijacked", async () => {
		const first = await start<string>({ state: "state-1" });
		const port = Number(new URL(first.redirectUri).port);

		// Simulate a browser preconnect socket that has not sent a request yet.
		const spare = createConnection({ host: "127.0.0.1", port });
		await new Promise<void>((resolve, reject) => {
			spare.once("connect", resolve);
			spare.once("error", reject);
		});

		try {
			const closed = new Promise<boolean>((resolve) => {
				const timer = setTimeout(() => resolve(false), 500);
				spare.once("close", () => {
					clearTimeout(timer);
					resolve(true);
				});
			});

			first.close();
			expect(await closed).toBe(true);

			const second = await start<string>({ port, state: "state-2" });
			const response = await page(
				await nativeFetch(callbackUrl(second.redirectUri, { code: "retry-code", state: "state-2" })),
			);
			expect(response.status).toBe(200);
			await expect(second.wait()).resolves.toBe("completed:retry-code");
		} finally {
			spare.destroy();
		}
	});

	// #12724
	it("flushes the HTML page with Connection: close while still closing spare sockets when close() runs right after wait()", async () => {
		const successServer = await start<string>();
		const port = Number(new URL(successServer.redirectUri).port);
		const spare = createConnection({ host: "127.0.0.1", port });
		await new Promise<void>((resolve, reject) => {
			spare.once("connect", resolve);
			spare.once("error", reject);
		});
		const spareClosed = new Promise<boolean>((resolve) => {
			const timer = setTimeout(() => resolve(false), 500);
			spare.once("close", () => {
				clearTimeout(timer);
				resolve(true);
			});
		});

		try {
			const successWait = successServer.wait().finally(() => successServer.close());
			const successResponse = await nativeFetch(
				callbackUrl(successServer.redirectUri, { code: "flushed", state: "expected-state" }),
			);
			expect(successResponse.status).toBe(200);
			expect(successResponse.headers.get("connection")?.toLowerCase()).toBe("close");
			expect(await successResponse.text()).toContain("Signed in to Example.");
			await expect(successWait).resolves.toBe("completed:flushed");
			expect(await spareClosed).toBe(true);
		} finally {
			spare.destroy();
		}

		const errorServer = await start<string>();
		const errorWait = errorServer.wait().finally(() => errorServer.close());
		errorWait.catch(() => undefined);
		const errorResponse = await nativeFetch(
			callbackUrl(errorServer.redirectUri, {
				error: "access_denied",
				error_description: "Denied",
				state: "expected-state",
			}),
		);
		expect(errorResponse.status).toBe(400);
		expect(errorResponse.headers.get("connection")?.toLowerCase()).toBe("close");
		expect(await errorResponse.text()).toContain("Denied");
		await expect(errorWait).rejects.toThrow("Example authorization failed: Denied");
	});

	// #12724
	it("resolves wait() immediately even if the browser closes the tab while complete() is running", async () => {
		let finishComplete: ((value: string) => void) | undefined;
		const server = await start<string>({
			complete: () =>
				new Promise<string>((resolve) => {
					finishComplete = resolve;
				}),
		});
		const url = new URL(callbackUrl(server.redirectUri, { code: "closed-tab", state: "expected-state" }));
		const client = createConnection({ host: "127.0.0.1", port: Number(url.port) });
		await new Promise<void>((resolve, reject) => {
			client.once("connect", resolve);
			client.once("error", reject);
		});

		try {
			client.write(`GET ${url.pathname}${url.search} HTTP/1.1\r\nHost: 127.0.0.1:${url.port}\r\n\r\n`);
			await vi.waitFor(() => expect(finishComplete).toBeDefined());

			// Browser tab closes before token exchange finishes.
			const clientClosed = new Promise<void>((resolve) => client.once("close", resolve));
			client.destroy();
			await clientClosed;
			await new Promise((resolve) => setTimeout(resolve, 20));

			finishComplete?.("completed:closed-tab");
			let timer: ReturnType<typeof setTimeout> | undefined;
			const result = await Promise.race([
				server.wait(),
				new Promise<string>((_, reject) => {
					timer = setTimeout(() => reject(new Error("wait() hung after tab closed")), 500);
				}),
			]).finally(() => {
				if (timer) clearTimeout(timer);
			});
			expect(result).toBe("completed:closed-tab");
		} finally {
			client.destroy();
		}
	});
});

describe.sequential("waitForCallbackOrManualInput", () => {
	it("returns the browser callback and aborts the manual prompt", async () => {
		let manualSignal: AbortSignal | undefined;
		const server = await startOAuthCallbackServer({
			providerName: "Example",
			host: "127.0.0.1",
			port: 0,
			path: "/callback",
			complete: async (code) => code,
		});
		try {
			const result = waitForCallbackOrManualInput(
				interaction(
					pendingPrompt((prompt) => {
						manualSignal = prompt.signal;
					}),
				),
				server,
				{ message: "paste", placeholder: server.redirectUri },
			);
			await nativeFetch(callbackUrl(server.redirectUri, { code: "from-browser" }));
			await expect(result).resolves.toEqual({ type: "callback", value: "from-browser" });
			expect(manualSignal?.aborted).toBe(true);
		} finally {
			server.close();
		}
	});

	it("returns pasted input and stops waiting for the browser", async () => {
		const server = await startOAuthCallbackServer({
			providerName: "Example",
			host: "127.0.0.1",
			port: 0,
			path: "/callback",
			complete: async (code) => code,
		});
		try {
			const result = await waitForCallbackOrManualInput(
				interaction(async () => "pasted"),
				server,
				{
					message: "paste",
					placeholder: server.redirectUri,
				},
			);
			expect(result).toEqual({ type: "manual", input: "pasted" });
		} finally {
			server.close();
		}
	});

	it("uses only the manual prompt without a callback server", async () => {
		const result = await waitForCallbackOrManualInput(
			interaction(async () => "pasted"),
			undefined,
			{
				message: "paste",
				placeholder: "http://localhost/callback",
			},
		);
		expect(result).toEqual({ type: "manual", input: "pasted" });
	});

	it("propagates manual prompt failures", async () => {
		const server = await startOAuthCallbackServer({
			providerName: "Example",
			host: "127.0.0.1",
			port: 0,
			path: "/callback",
			complete: async (code) => code,
		});
		try {
			const result = waitForCallbackOrManualInput(
				interaction(async () => {
					throw new Error("prompt cancelled");
				}),
				server,
				{ message: "paste", placeholder: server.redirectUri },
			);
			await expect(result).rejects.toThrow("prompt cancelled");
		} finally {
			server.close();
		}
	});
});
