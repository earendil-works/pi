/**
 * Radius gateway OAuth flow.
 *
 * Radius is a pi-messages gateway. OAuth client APIs live on the configured
 * gateway; only the interactive browser authorization endpoint is discovered.
 * Model catalog loading is owned by the Radius provider.
 *
 * Browser sign-in sends the browser back to the app's redirect catcher when the app has one
 * (`AuthInteraction.catchRedirect`), else to this flow's own loopback callback server; pasting the
 * final address from the browser finishes it too.
 *
 * An app may name its product (`RadiusOAuthOptions.product`, such as `pi-roam`). Radius reads it
 * when the sign-in creates or finds an unfunded account and decides what to offer it; it grants
 * nothing, and a Radius that doesn't know it ignores it.
 *
 * NOTE: This module uses node:http (via callback-server.ts) for the OAuth callback server.
 * It is only intended for CLI use, not browser environments.
 */

import {
	assertRadiusCredentialGateway,
	normalizeRadiusGatewayUrl,
	type RadiusOAuthCredential,
} from "../../providers/radius-config.ts";
import type { OAuthAuth, OAuthCredential, ProviderAuthInteraction } from "../types.ts";
import {
	authorizationCodeFromRedirect,
	catchOAuthRedirectInApp,
	startOAuthCallbackServer,
	waitForCallbackOrManualInput,
} from "./callback-server.ts";
import { pollOAuthDeviceCodeFlow } from "./device-code.ts";
import { generatePKCE } from "./pkce.ts";
import { trustedHttpUrl } from "./trusted-url.ts";

const CALLBACK_HOST = "127.0.0.1";
const CALLBACK_PORT = 1456;
const CALLBACK_PATH = "/oauth/callback";
const TOKEN_EXPIRY_SKEW_MS = 60_000;
const LOGIN_METHOD_BROWSER = "browser";
const LOGIN_METHOD_DEVICE_CODE = "device-code";
const OAUTH_CLIENT_ID = "pi-gateway";
const OAUTH_SCOPE = "gateway offline_access";
const OAUTH_DEVICE_CODE_GRANT_TYPE = "urn:ietf:params:oauth:grant-type:device_code";

type RadiusOAuthDiscovery = {
	authorizationEndpoint: string;
};

type DeviceAuthorizationResponse = {
	device_code: string;
	user_code: string;
	verification_uri: string;
	verification_uri_complete?: string;
	expires_in: number;
	interval?: number;
};

async function loadRadiusOAuthDiscovery(gateway: string, signal: AbortSignal): Promise<RadiusOAuthDiscovery> {
	const response = await fetch(new URL("/v1/oauth", gateway), {
		headers: { accept: "application/json" },
		signal,
	});

	if (!response.ok) {
		throw new Error(
			`Could not load Radius OAuth config from ${gateway}: ${response.status} ${await response.text()}`,
		);
	}

	const discovery = (await response.json()) as Partial<RadiusOAuthDiscovery>;
	const authorizationEndpoint = trustedHttpUrl(discovery.authorizationEndpoint);
	if (!authorizationEndpoint) {
		throw new Error(`Invalid Radius OAuth config from ${gateway}`);
	}
	return { authorizationEndpoint };
}

class OAuthResponseError extends Error {
	readonly status: number;
	readonly oauthError?: string;

	constructor(status: number, oauthError: string | undefined, description: string | undefined, message: string) {
		const detail = oauthError
			? description
				? `${oauthError}: ${description}`
				: oauthError
			: description || String(status);
		super(`${message}: ${detail}`);
		this.status = status;
		this.oauthError = oauthError;
	}
}

async function readOAuthResponseError(response: Response, message: string): Promise<OAuthResponseError> {
	const text = await response.text().catch(() => "");
	let oauthError: string | undefined;
	let description: string | undefined;

	if (text) {
		try {
			const data = JSON.parse(text) as { error?: unknown; error_description?: unknown };
			oauthError = typeof data.error === "string" ? data.error : undefined;
			description = typeof data.error_description === "string" ? data.error_description : undefined;
		} catch {
			description = text;
		}
	}

	return new OAuthResponseError(response.status, oauthError, description, message);
}

async function requestOAuthToken(
	gateway: string,
	body: URLSearchParams,
	signal: AbortSignal,
): Promise<RadiusOAuthCredential> {
	let response: Response;
	try {
		response = await fetch(new URL("/v1/oauth/token", gateway), {
			method: "POST",
			headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
			body,
			signal,
		});
	} catch (error) {
		if (signal.aborted) {
			throw new Error("Login cancelled");
		}
		throw error;
	}

	if (!response.ok) {
		throw await readOAuthResponseError(response, "Radius OAuth token request failed");
	}

	const data = (await response.json()) as {
		access_token: string;
		refresh_token: string;
		expires_in: number;
		scope?: string;
	};

	return {
		type: "oauth",
		access: data.access_token,
		refresh: data.refresh_token,
		expires: Date.now() + data.expires_in * 1000 - TOKEN_EXPIRY_SKEW_MS,
		scope: data.scope,
		// The issuer, so another configured gateway later never gets these tokens.
		gateway: new URL(gateway).origin,
	};
}

async function loginWithBrowser(
	gateway: string,
	authorizationEndpoint: string,
	product: string | undefined,
	interaction: ProviderAuthInteraction,
): Promise<OAuthCredential> {
	const { verifier, challenge } = await generatePKCE();
	const state = crypto.randomUUID();
	const exchange = (code: string, redirectUri: string): Promise<OAuthCredential> =>
		requestOAuthToken(
			gateway,
			new URLSearchParams({
				grant_type: "authorization_code",
				client_id: OAUTH_CLIENT_ID,
				redirect_uri: redirectUri,
				code,
				code_verifier: verifier,
			}),
			interaction.signal,
		);
	const listen = (port: number) =>
		startOAuthCallbackServer({
			providerName: "Radius",
			host: CALLBACK_HOST,
			port,
			path: CALLBACK_PATH,
			state,
			complete: exchange,
			signal: interaction.signal,
		});

	// Radius accepts any loopback redirect with an explicit port. The app's catcher comes first; else this flow listens
	// on its usual port, then on a free one.
	const caught = await catchOAuthRedirectInApp(interaction, {
		providerName: "Radius",
		accepts: { type: "loopback" },
		state,
		complete: exchange,
	});
	const callback = caught ?? (await listen(CALLBACK_PORT).catch(() => listen(0)));
	const { redirectUri } = callback;

	try {
		const authorizeUrl = new URL(authorizationEndpoint);
		authorizeUrl.search = new URLSearchParams({
			response_type: "code",
			client_id: OAUTH_CLIENT_ID,
			redirect_uri: redirectUri,
			scope: OAUTH_SCOPE,
			code_challenge: challenge,
			code_challenge_method: "S256",
			handoff: "url",
			state,
			...(product === undefined ? {} : { product }),
		}).toString();
		if (!caught) interaction.notify({ type: "progress", message: `Listening for OAuth callback on ${redirectUri}` });
		interaction.notify({
			type: "auth_url",
			url: authorizeUrl.toString(),
			instructions: "Continue in your browser.",
		});

		const result = await waitForCallbackOrManualInput(interaction, callback, {
			message:
				"Continue in your browser. If the browser is on another machine, paste the final address from its address bar here:",
			placeholder: redirectUri,
		});
		if (result.type === "callback") return result.value;
		const code = authorizationCodeFromRedirect(result.input, "Radius", state);
		interaction.notify({ type: "progress", message: "Exchanging authorization code for tokens..." });
		return await exchange(code, redirectUri);
	} finally {
		callback.close();
	}
}

async function requestDeviceAuthorization(
	gateway: string,
	product: string | undefined,
	signal: AbortSignal,
): Promise<DeviceAuthorizationResponse> {
	let response: Response;
	try {
		response = await fetch(new URL("/v1/oauth/device", gateway), {
			method: "POST",
			headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({
				client_id: OAUTH_CLIENT_ID,
				scope: OAUTH_SCOPE,
				...(product === undefined ? {} : { product }),
			}),
			signal,
		});
	} catch (error) {
		if (signal.aborted) {
			throw new Error("Login cancelled");
		}
		throw error;
	}

	if (!response.ok) {
		throw await readOAuthResponseError(response, "Radius OAuth device authorization failed");
	}

	const data = (await response.json()) as Partial<DeviceAuthorizationResponse>;
	if (!data.device_code || !data.user_code || !data.verification_uri || !data.expires_in) {
		throw new Error("Radius OAuth device authorization response is missing required fields");
	}
	const verificationUri = trustedHttpUrl(data.verification_uri);
	if (!verificationUri) {
		throw new Error("Untrusted verification_uri in Radius OAuth device authorization response");
	}

	const verificationUriComplete = trustedHttpUrl(data.verification_uri_complete);

	return {
		device_code: data.device_code,
		user_code: data.user_code,
		verification_uri: verificationUri,
		...(verificationUriComplete === null ? {} : { verification_uri_complete: verificationUriComplete }),
		expires_in: data.expires_in,
		interval: data.interval,
	};
}

async function loginWithDeviceCode(
	gateway: string,
	product: string | undefined,
	interaction: ProviderAuthInteraction,
): Promise<OAuthCredential> {
	const device = await requestDeviceAuthorization(gateway, product, interaction.signal);
	interaction.notify({
		type: "device_code",
		userCode: device.user_code,
		verificationUri: device.verification_uri,
		...(device.verification_uri_complete === undefined
			? {}
			: { verificationUriComplete: device.verification_uri_complete }),
		intervalSeconds: device.interval,
		expiresInSeconds: device.expires_in,
	});

	return pollOAuthDeviceCodeFlow<OAuthCredential>({
		intervalSeconds: device.interval,
		expiresInSeconds: device.expires_in,
		signal: interaction.signal,
		poll: async () => {
			try {
				const credentials = await requestOAuthToken(
					gateway,
					new URLSearchParams({
						grant_type: OAUTH_DEVICE_CODE_GRANT_TYPE,
						client_id: OAUTH_CLIENT_ID,
						device_code: device.device_code,
					}),
					interaction.signal,
				);
				return { status: "complete", value: credentials };
			} catch (error) {
				if (!(error instanceof OAuthResponseError)) {
					throw error;
				}
				switch (error.oauthError) {
					case "authorization_pending":
						return { status: "pending" };
					case "slow_down":
						return { status: "slow_down" };
					case "expired_token":
						return { status: "failed", message: "Device authorization expired." };
					case "access_denied":
						return { status: "failed", message: "Device authorization was denied." };
					default:
						throw error;
				}
			}
		},
	});
}

export interface RadiusOAuthOptions {
	name: string;
	gateway: string;
	/** The app signing in, as Radius names its products (`pi-roam`); Radius decides what its new accounts are offered. */
	product?: string;
}

export function createRadiusOAuth(options: RadiusOAuthOptions): OAuthAuth {
	const gateway = normalizeRadiusGatewayUrl(options.gateway);

	return {
		name: options.name,

		async login(interaction): Promise<OAuthCredential> {
			const loginMethod = await interaction.prompt({
				type: "select",
				message: `Sign in to ${options.name}:`,
				options: [
					{ id: LOGIN_METHOD_BROWSER, label: "Sign in with browser (recommended)" },
					{
						id: LOGIN_METHOD_DEVICE_CODE,
						label: "Sign in with device code (when signing in from another device)",
					},
				],
				default: LOGIN_METHOD_BROWSER,
			});

			if (loginMethod === LOGIN_METHOD_DEVICE_CODE) {
				return loginWithDeviceCode(gateway, options.product, interaction);
			}
			if (loginMethod === LOGIN_METHOD_BROWSER) {
				const discovery = await loadRadiusOAuthDiscovery(gateway, interaction.signal);
				return loginWithBrowser(gateway, discovery.authorizationEndpoint, options.product, interaction);
			}
			throw new Error(`Unknown ${options.name} sign-in method: ${loginMethod}`);
		},

		async refresh(credential, signal): Promise<OAuthCredential> {
			assertRadiusCredentialGateway(credential, gateway);
			const refreshed = await requestOAuthToken(
				gateway,
				new URLSearchParams({
					grant_type: "refresh_token",
					client_id: OAUTH_CLIENT_ID,
					refresh_token: credential.refresh,
				}),
				signal,
			);
			return refreshed;
		},

		async toAuth(credential) {
			assertRadiusCredentialGateway(credential, gateway);
			return { apiKey: credential.access };
		},
	};
}
