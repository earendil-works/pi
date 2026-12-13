import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Api, Model, OAuthCredential, Provider } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	AgentSessionRuntime,
	type AgentSessionServices,
	type CreateAgentSessionRuntimeFactory,
	createAgentSessionFromServices,
} from "../../../src/core/agent-session-runtime.ts";
import { AuthStorage } from "../../../src/core/auth-storage.ts";
import { ModelRuntime } from "../../../src/core/model-runtime.ts";
import { SessionManager } from "../../../src/core/session-manager.ts";
import { InteractiveMode } from "../../../src/modes/interactive/interactive-mode.ts";
import { createHarness, type Harness } from "../harness.ts";

const providerId = "rotating-oauth";

const completeProviderAuthentication = Reflect.get(InteractiveMode.prototype, "completeProviderAuthentication") as (
	this: object,
	providerId: string,
	providerName: string,
	authType: "oauth" | "api_key",
	previousModel: Model<Api> | undefined,
) => Promise<void>;

function oauthProvider(
	refresh: (credential: OAuthCredential) => Promise<OAuthCredential>,
): Provider<"openai-completions"> {
	const model: Model<"openai-completions"> = {
		id: "model",
		name: "Model",
		api: "openai-completions",
		provider: providerId,
		baseUrl: "https://example.test/v1",
		reasoning: false,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 1000,
		maxTokens: 100,
	};
	return {
		id: providerId,
		name: providerId,
		auth: {
			oauth: {
				name: "OAuth",
				login: async () => {
					throw new Error("unused");
				},
				refresh,
				toAuth: async (credential) => ({ apiKey: credential.access }),
			},
		},
		getModels: () => [model],
		// A catalog refresh that needs the credential, as for an extension provider, resolves (and so
		// refreshes) an expired one.
		refreshModels: async () => {},
		stream: () => {
			throw new Error("unused");
		},
		streamSimple: () => {
			throw new Error("unused");
		},
	};
}

/**
 * An expired login in an auth.json file and a token endpoint whose response the test releases. A file,
 * not the in-memory store: reads of the in-memory store wait for a write in progress, so a new session
 * would wait for the old refresh, which pi's file store does not do.
 */
function createRotatingLogin(dir: string) {
	const authPath = join(dir, "auth.json");
	writeFileSync(
		authPath,
		JSON.stringify({
			[providerId]: { type: "oauth", access: "old-access", refresh: "old-refresh", expires: Date.now() - 1000 },
		}),
	);
	const credentials = AuthStorage.create(authPath);
	let refreshCount = 0;
	let markRefreshStarted!: () => void;
	const refreshStarted = new Promise<void>((resolve) => {
		markRefreshStarted = resolve;
	});
	let respond!: () => void;
	const response = new Promise<void>((resolve) => {
		respond = resolve;
	});
	const provider = oauthProvider(async () => {
		// The token endpoint has already spent "old-refresh" when this request is in flight.
		refreshCount++;
		markRefreshStarted();
		await response;
		return { type: "oauth", access: "new-access", refresh: "new-refresh", expires: Date.now() + 3_600_000 };
	});
	return { credentials, provider, refreshStarted, respond, refreshCount: () => refreshCount };
}

type RotatingLogin = ReturnType<typeof createRotatingLogin>;

async function createModelRuntime(login: RotatingLogin): Promise<ModelRuntime> {
	const modelRuntime = await ModelRuntime.create({
		credentials: login.credentials,
		modelsPath: null,
		allowModelNetwork: false,
	});
	modelRuntime.registerNativeProvider(login.provider);
	return modelRuntime;
}

async function expectSavedRotation(login: RotatingLogin): Promise<void> {
	expect(await login.credentials.read(providerId)).toMatchObject({ access: "new-access", refresh: "new-refresh" });
}

/** Resolves on the next macrotask, after promise chains that are already runnable. */
function settle(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("regression #11692: OAuth refresh in flight at shutdown", () => {
	const cleanups: Array<() => void> = [];

	afterEach(() => {
		while (cleanups.length > 0) {
			cleanups.pop()?.();
		}
		vi.restoreAllMocks();
	});

	function rotatingLogin(): RotatingLogin {
		const dir = mkdtempSync(join(tmpdir(), "pi-11692-"));
		cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
		return createRotatingLogin(dir);
	}

	/**
	 * A session runtime whose sessions run on their services' model runtime, as in pi. The first
	 * session gets `modelRuntime`; each replacement gets the one `nextModelRuntime` returns.
	 */
	async function createSessionRuntime(modelRuntime: ModelRuntime, nextModelRuntime: () => Promise<ModelRuntime>) {
		const harness: Harness = await createHarness();
		cleanups.push(() => harness.cleanup());
		const servicesFor = (runtime: ModelRuntime): AgentSessionServices => ({
			cwd: harness.tempDir,
			agentDir: harness.tempDir,
			modelRuntime: runtime,
			settingsManager: harness.settingsManager,
			resourceLoader: harness.session.resourceLoader,
			diagnostics: [],
		});
		const factory: CreateAgentSessionRuntimeFactory = async ({ sessionManager, sessionStartEvent }) => {
			const services = servicesFor(await nextModelRuntime());
			const created = await createAgentSessionFromServices({
				services,
				sessionManager,
				sessionStartEvent,
				noTools: "all",
			});
			return { ...created, services, diagnostics: [] };
		};
		const services = servicesFor(modelRuntime);
		const { session } = await createAgentSessionFromServices({
			services,
			sessionManager: SessionManager.inMemory(),
			noTools: "all",
		});
		return new AgentSessionRuntime(session, services, factory);
	}

	/** Every replacement gets a new model runtime on the same credentials, as in pi itself. */
	async function createReplacingSessionRuntime(login: RotatingLogin) {
		const modelRuntime = await createModelRuntime(login);
		const runtime = await createSessionRuntime(modelRuntime, () => createModelRuntime(login));
		return { runtime, modelRuntime };
	}

	it("dispose waits until the rotated token from a background catalog refresh is saved", async () => {
		const login = rotatingLogin();
		const { runtime, modelRuntime } = await createReplacingSessionRuntime(login);

		// The RPC startup catalog refresh runs in the background and is not awaited by shutdown.
		const catalogRefresh = modelRuntime.refresh({ allowNetwork: true, providers: [providerId] });
		await login.refreshStarted;

		let disposed = false;
		const disposing = runtime.dispose().then(() => {
			disposed = true;
		});
		await settle();
		expect(disposed).toBe(false);

		login.respond();
		await disposing;
		await expectSavedRotation(login);
		await catalogRefresh;
	});

	it("dispose waits for a refresh started on a model runtime that session replacements retired", async () => {
		const login = rotatingLogin();
		const { runtime, modelRuntime } = await createReplacingSessionRuntime(login);

		const catalogRefresh = modelRuntime.refresh({ allowNetwork: true, providers: [providerId] });
		await login.refreshStarted;

		// The token response is still held back, so these return without waiting for the old refresh.
		await expect(runtime.newSession()).resolves.toEqual({ cancelled: false });
		await expect(runtime.newSession()).resolves.toEqual({ cancelled: false });
		expect(runtime.session.modelRuntime).not.toBe(modelRuntime);

		let disposed = false;
		const disposing = runtime.dispose().then(() => {
			disposed = true;
		});
		await settle();
		expect(disposed).toBe(false);

		login.respond();
		await disposing;
		await expectSavedRotation(login);
		expect(login.refreshCount()).toBe(1);
		await catalogRefresh;
	});

	it("a retired model runtime starts no new OAuth refresh", async () => {
		const login = rotatingLogin();
		const { runtime, modelRuntime } = await createReplacingSessionRuntime(login);

		await runtime.newSession();
		// A background catalog refresh or a stale reference reaching the old runtime after the replacement.
		const refreshResult = await modelRuntime.refresh({ allowNetwork: true, providers: [providerId] });
		await expect(modelRuntime.getAuth(providerId)).rejects.toThrow();
		await runtime.dispose();

		expect(refreshResult.aborted).toBe(true);
		expect(login.refreshCount()).toBe(0);
		expect(await login.credentials.read(providerId)).toMatchObject({ refresh: "old-refresh" });
	});

	it("a refresh waiting for the auth.json lock when its model runtime retires sends no token request", async () => {
		const login = rotatingLogin();
		const { runtime, modelRuntime } = await createReplacingSessionRuntime(login);
		let releaseLock!: () => void;
		const lockReleased = new Promise<void>((resolve) => {
			releaseLock = resolve;
		});
		let markLockHeld!: () => void;
		const lockHeld = new Promise<void>((resolve) => {
			markLockHeld = resolve;
		});
		// Another writer (another pi process, a login) holds the lock.
		const holder = login.credentials.modify(providerId, async () => {
			markLockHeld();
			await lockReleased;
			return undefined;
		});
		await lockHeld;

		const auth = expect(modelRuntime.getAuth(providerId)).rejects.toThrow();
		await runtime.newSession();
		releaseLock();
		await holder;

		await auth;
		await runtime.dispose();
		expect(login.refreshCount()).toBe(0);
		expect(await login.credentials.read(providerId)).toMatchObject({ refresh: "old-refresh" });
	});

	it("a model runtime shared by every session stays usable after a replacement", async () => {
		const login = rotatingLogin();
		const modelRuntime = await createModelRuntime(login);
		// SDK factories may pass the same model runtime to every session.
		const runtime = await createSessionRuntime(modelRuntime, async () => modelRuntime);

		await runtime.newSession();
		const auth = modelRuntime.getAuth(providerId);
		await login.refreshStarted;
		login.respond();
		expect((await auth)?.auth.apiKey).toBe("new-access");
		await runtime.dispose();
	});

	it("a login's catalog refresh cut off by a session replacement reports no timeout", async () => {
		const login = rotatingLogin();
		const { runtime, modelRuntime } = await createReplacingSessionRuntime(login);
		// Tests run with PI_OFFLINE; the login's refresh must reach the network phase to refresh the token.
		const refresh = modelRuntime.refresh.bind(modelRuntime);
		vi.spyOn(modelRuntime, "refresh").mockImplementation((options) => refresh({ ...options, allowNetwork: true }));
		const context = {
			get session() {
				return runtime.session;
			},
			updateAvailableProviderCount: vi.fn(),
			footer: { invalidate: vi.fn() },
			updateEditorBorderColor: vi.fn(),
			showStatus: vi.fn(),
			showError: vi.fn(),
			showWarning: vi.fn(),
			maybeWarnAboutAnthropicSubscriptionAuth: vi.fn(),
			ui: { requestRender: vi.fn() },
		};

		// The login's background catalog refresh refreshes the expired token and waits for the response.
		await completeProviderAuthentication.call(context, providerId, "Rotating", "api_key", undefined);
		await login.refreshStarted;
		await runtime.newSession();
		await settle();

		expect(context.showWarning).not.toHaveBeenCalled();
		login.respond();
		await runtime.dispose();
		await expectSavedRotation(login);
	});
});
