import {
	buildAuthorizeUrl,
	createPkcePair,
	exchangeCodeForTokens,
	fetchAuthServerMetadata,
	pollDeviceToken,
	randomState,
	refreshTokenGrant,
	requestDeviceCode,
	type TokenSet,
} from "@maincode-ai/matilda-client-sdk/auth/node";
import {
	authorizationCodeFromRedirect,
	catchOAuthRedirectInApp,
	startOAuthCallbackServer,
	type OAuthCallbackServer,
	waitForCallbackOrManualInput,
} from "./callback-server.ts";
import type {
	OAuthAuth,
	OAuthCredential,
	ProviderAuthInteraction,
} from "../types.ts";

const API_BASE_URL = "https://matilda.com/api";
const CLIENT_ID = "matilda-code";
const SCOPES = "openid offline_access";
const fetchWithSignal =
	(signal: AbortSignal): typeof fetch =>
	(input, init) =>
		fetch(input, { ...init, signal });

// The SDK binds server/business messages; show only Pi's retryable login steps in the web UI without exposing bodies.
function publicLoginError(error: unknown): Error {
	if (error instanceof Error) {
		const message = error.message;
		if (
			message.includes("aborted") ||
			message.includes("The operation was aborted")
		)
			return new Error("Login cancelled");
		if (
			message.includes("timed out") ||
			message.includes("expired_token") ||
			message.includes("Login timed out")
		)
			return new Error("Device flow timed out");
		if (message.includes("access_denied"))
			return new Error("Device authorization was denied.");
		if (
			[
				"State mismatch",
				"Missing authorization code",
				"Expected the full address from the browser's address bar",
			].includes(message)
		)
			return error;
	}
	return new Error("Matilda sign-in failed (HTTP 400).");
}

export function matildaCredential(tokens: TokenSet): OAuthCredential {
	if (!tokens.refreshToken)
		throw new Error("Matilda sign-in returned no refresh token");
	return {
		type: "oauth",
		access: tokens.accessToken,
		refresh: tokens.refreshToken,
		expires: tokens.expiresAt,
	};
}

export async function matildaLogin(
	interaction: ProviderAuthInteraction,
): Promise<OAuthCredential> {
	try {
		return await runMatildaLogin(interaction);
	} catch (error) {
		throw publicLoginError(error);
	}
}

async function runMatildaLogin(
	interaction: ProviderAuthInteraction,
): Promise<OAuthCredential> {
	const metadata = await fetchAuthServerMetadata(
		new URL(API_BASE_URL).origin,
	);
	const mode = await interaction.prompt({
		type: "select",
		message: "Matilda sign-in method",
		options: [
			{ id: "browser", label: "Sign in with browser (recommended)" },
			{ id: "device", label: "Device code login (headless)" },
		],
		default: "browser",
	});
	if (mode === "device") {
		const fetch = fetchWithSignal(interaction.signal);
		const device = await requestDeviceCode(
			metadata.device_authorization_endpoint ??
				`${new URL(API_BASE_URL).origin}/api/auth/device/code`,
			{ clientId: CLIENT_ID, scope: SCOPES },
			fetch,
		);
		interaction.notify({
			type: "device_code",
			userCode: device.userCode,
			verificationUri: device.verificationUri,
		});
		return matildaCredential(
			await pollDeviceToken(
				metadata.token_endpoint,
				{ clientId: CLIENT_ID, ...device },
				{ signal: interaction.signal },
				fetch,
			),
		);
	}

	const { codeVerifier: verifier, codeChallenge: challenge } =
		await createPkcePair();
	const state = randomState();
	const exchange = async (
		code: string,
		redirectUri: string,
	): Promise<OAuthCredential> =>
		matildaCredential(
			await exchangeCodeForTokens(metadata.token_endpoint, {
				clientId: CLIENT_ID,
				code,
				codeVerifier: verifier,
				redirectUri,
			}),
		);
	let callback: OAuthCallbackServer<OAuthCredential> | undefined =
		await catchOAuthRedirectInApp(interaction, {
			providerName: "Matilda",
			accepts: { type: "loopback", path: "/callback" },
			state,
			complete: exchange,
		});
	callback ??= await startOAuthCallbackServer({
		providerName: "Matilda",
		host: "127.0.0.1",
		port: 0,
		path: "/callback",
		state,
		complete: exchange,
		signal: interaction.signal,
		timeoutMs: 5 * 60 * 1000,
	});
	try {
		interaction.notify({
			type: "auth_url",
			url: buildAuthorizeUrl(metadata.authorization_endpoint, {
				clientId: CLIENT_ID,
				redirectUri: callback.redirectUri,
				codeChallenge: challenge,
				state,
				scope: SCOPES,
			}).href,
			instructions:
				"Complete sign-in in your browser. Company accounts continue through their configured SSO provider.",
		});
		const result = await waitForCallbackOrManualInput(
			interaction,
			callback,
			{
				message: "Paste the final redirect URL from your browser:",
				placeholder:
					"http://127.0.0.1:PORT/callback?code=...&state=...",
			},
		);
		if (result.type === "callback") return result.value;
		interaction.notify({
			type: "progress",
			message: "Exchanging authorization code for tokens...",
		});
		return exchange(
			authorizationCodeFromRedirect(result.input, "Matilda", state),
			callback.redirectUri,
		);
	} finally {
		callback.close();
	}
}

export const matildaOAuth: OAuthAuth = {
	name: "Matilda",
	login: matildaLogin,
	// AuthResource.discover() has no AbortSignal option; cancellation is checked before starting the request.
	refresh: async (stored, signal) => {
		signal.throwIfAborted();
		return matildaCredential(
			await refreshTokenGrant(
				`${API_BASE_URL}/auth/oauth/token`,
				CLIENT_ID,
				stored.refresh,
				fetchWithSignal(signal),
			),
		);
	},
	toAuth: async (stored) => ({
		type: "oauth",
		headers: { Authorization: `Bearer ${stored.access}` },
	}),
};
