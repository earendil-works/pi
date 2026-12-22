// biome-ignore-all lint/suspicious/noTemplateCurlyInString: `${…}` here is pi-ai's source, quoted as it is written.
// Where pi-ai makes each login text Auth's form reads (`pi-ai-texts.ts`), for `pi-ai-texts.test.ts`: every site, as the
// whole expression pi-ai's source writes (its literal from the opening to the closing delimiter, and the call or field
// around it), what it makes at run time (its placeholders filled; a server's answer filled with `tok-SECRET`, which
// must never leave the server), and what the form says for it. A changed text, a prefix or suffix of it included, no
// longer finds its expression; a site the table misses no longer maps.

/** A message key of Auth's. */
type Key = string;

/** One place in pi-ai's source that makes a text the form reads. */
export type Site = {
	/** The file, under `packages/ai/src/`. */
	readonly file: string;
	/** The whole expression as the source writes it; its first literal is what the text is made from. */
	readonly source: string;
	/** The text it makes at run time. */
	readonly said: string;
	readonly kind: "question" | "option" | "note" | "failure";
	/** What the form says for it (`hidden`: a note left out). */
	readonly key: Key;
	/** For a failure: what its flow asked to paste (Anthropic's copy-code sign-in a code; the others an address). */
	readonly pasted?: "code" | "address";
	/** Other expressions the text depends on (the name a shared helper is given). */
	readonly with?: readonly (readonly [file: string, source: string])[];
};

const A = "auth/oauth/";

/** Every site, by flow. */
export const SITES: readonly Site[] = [
	// Anthropic.
	{
		file: `${A}anthropic.ts`,
		source: 'message: "Select Anthropic login method:",',
		said: "Select Anthropic login method:",
		kind: "question",
		key: "chooseMethod",
	},
	{
		file: `${A}anthropic.ts`,
		source: '{ id: ANTHROPIC_BROWSER_LOGIN_METHOD, label: "Browser login (default)" },',
		said: "Browser login (default)",
		kind: "option",
		key: "withBrowser",
	},
	{
		file: `${A}anthropic.ts`,
		source: '{ id: ANTHROPIC_COPY_CODE_LOGIN_METHOD, label: "Copy code login (headless)" },',
		said: "Copy code login (headless)",
		kind: "option",
		key: "pasteCode",
	},
	{
		file: `${A}anthropic.ts`,
		source:
			'"Complete login in your browser. If the browser is on another machine, paste the final redirect URL here.",',
		said: "Complete login in your browser. If the browser is on another machine, paste the final redirect URL here.",
		kind: "note",
		key: "hidden",
	},
	{
		file: `${A}anthropic.ts`,
		source: 'message: "Complete login in your browser, or paste the authorization code / redirect URL here:",',
		said: "Complete login in your browser, or paste the authorization code / redirect URL here:",
		kind: "question",
		key: "pasteAddress",
	},
	{
		file: `${A}anthropic.ts`,
		source: 'instructions: "Complete login in your browser, then copy the code Anthropic shows and paste it here.",',
		said: "Complete login in your browser, then copy the code Anthropic shows and paste it here.",
		kind: "note",
		key: "hidden",
	},
	{
		file: `${A}anthropic.ts`,
		source: 'message: "Paste the code Anthropic shows after you sign in:",',
		said: "Paste the code Anthropic shows after you sign in:",
		kind: "question",
		key: "pasteProviderCode",
	},
	{
		file: `${A}anthropic.ts`,
		source: 'interaction.notify({ type: "progress", message: "Exchanging authorization code for tokens..." });',
		said: "Exchanging authorization code for tokens...",
		kind: "note",
		key: "finishing",
	},
	{
		file: `${A}anthropic.ts`,
		source: 'if (parsed.state && parsed.state !== verifier) throw new Error("OAuth state mismatch");',
		said: "OAuth state mismatch",
		kind: "failure",
		key: "olderCode",
		pasted: "code",
	},
	{
		file: `${A}anthropic.ts`,
		source: 'if (parsed.state && parsed.state !== verifier) throw new Error("OAuth state mismatch");',
		said: "OAuth state mismatch",
		kind: "failure",
		key: "olderAddress",
		pasted: "address",
	},
	{
		file: `${A}anthropic.ts`,
		source: 'if (!parsed.code) throw new Error("Missing authorization code");',
		said: "Missing authorization code",
		kind: "failure",
		key: "noCode",
		pasted: "code",
	},
	{
		file: `${A}anthropic.ts`,
		source: 'if (!code) throw new Error("Missing authorization code");',
		said: "Missing authorization code",
		kind: "failure",
		key: "noCodeInAddress",
		pasted: "address",
	},
	{
		file: `${A}anthropic.ts`,
		source:
			"`Token exchange request failed. url=${TOKEN_URL}; redirect_uri=${redirectUri}; response_type=authorization_code; details=${formatErrorDetails(error)}`,",
		said: "Token exchange request failed. url=https://platform.claude.com/v1/oauth/token; redirect_uri=http://localhost:53692/callback; response_type=authorization_code; details=Error: HTTP request failed. status=400; body=tok-SECRET",
		kind: "failure",
		key: "notCompleted",
	},
	{
		file: `${A}anthropic.ts`,
		source:
			"`Token exchange returned invalid JSON. url=${TOKEN_URL}; body=${responseBody}; details=${formatErrorDetails(error)}`,",
		said: "Token exchange returned invalid JSON. url=https://platform.claude.com/v1/oauth/token; body=tok-SECRET; details=SyntaxError",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}callback-server.ts`,
		source: "finish({ error: new Error(`${providerName} authorization failed: ${description}`) });",
		said: "Anthropic authorization failed: tok-SECRET",
		kind: "failure",
		key: "refused",
		with: [[`${A}anthropic.ts`, 'providerName: "Anthropic",']],
	},

	// OpenAI Codex.
	{
		file: `${A}openai-codex.ts`,
		source: 'message: "Select OpenAI Codex login method:",',
		said: "Select OpenAI Codex login method:",
		kind: "question",
		key: "chooseMethod",
	},
	{
		file: `${A}openai-codex.ts`,
		source: '{ id: OPENAI_CODEX_BROWSER_LOGIN_METHOD, label: "Browser login (default)" },',
		said: "Browser login (default)",
		kind: "option",
		key: "withBrowser",
	},
	{
		file: `${A}openai-codex.ts`,
		source: '{ id: OPENAI_CODEX_DEVICE_CODE_LOGIN_METHOD, label: "Device code login (headless)" },',
		said: "Device code login (headless)",
		kind: "option",
		key: "codeElsewhere",
	},
	{
		file: `${A}openai-codex.ts`,
		source: 'instructions: "A browser window should open. Complete login to finish.",',
		said: "A browser window should open. Complete login to finish.",
		kind: "note",
		key: "hidden",
	},
	{
		file: `${A}openai-codex.ts`,
		source: 'message: "Complete login in your browser, or paste the authorization code / redirect URL here:",',
		said: "Complete login in your browser, or paste the authorization code / redirect URL here:",
		kind: "question",
		key: "pasteAddress",
	},
	{
		file: `${A}openai-codex.ts`,
		source: 'if (parsed.state && parsed.state !== state) throw new Error("State mismatch");',
		said: "State mismatch",
		kind: "failure",
		key: "olderAddress",
	},
	{
		file: `${A}openai-codex.ts`,
		source: 'if (!code) throw new Error("Missing authorization code");',
		said: "Missing authorization code",
		kind: "failure",
		key: "noCodeInAddress",
	},
	{
		file: `${A}openai-codex.ts`,
		source:
			'"OpenAI Codex device code login is not enabled for this server. Use browser login or verify the server URL.",',
		said: "OpenAI Codex device code login is not enabled for this server. Use browser login or verify the server URL.",
		kind: "failure",
		key: "noCodeSignIn",
	},
	{
		file: `${A}openai-codex.ts`,
		source:
			'`OpenAI Codex device code request failed with status ${response.status}${responseBody ? `: ${responseBody}` : ""}`,',
		said: "OpenAI Codex device code request failed with status 500: tok-SECRET",
		kind: "failure",
		key: "notCompleted",
	},
	{
		file: `${A}openai-codex.ts`,
		source: "throw new Error(`Invalid OpenAI Codex device code response: ${JSON.stringify(json)}`);",
		said: 'Invalid OpenAI Codex device code response: {"user_code":"tok-SECRET"}',
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}openai-codex.ts`,
		source: "message: `Invalid OpenAI Codex device auth token response: ${JSON.stringify(json)}`,",
		said: 'Invalid OpenAI Codex device auth token response: {"authorization_code":"tok-SECRET"}',
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}openai-codex.ts`,
		source:
			'message: `OpenAI Codex device auth failed with status ${response.status}${responseBody ? `: ${responseBody}` : ""}`,',
		said: "OpenAI Codex device auth failed with status 500: tok-SECRET",
		kind: "failure",
		key: "notCompleted",
	},
	{
		file: `${A}openai-codex.ts`,
		source:
			"throw new Error(`OpenAI Codex token ${operation} failed (${response.status}): ${text || response.statusText}`);",
		said: 'OpenAI Codex token exchange failed (400): {"access_token":"tok-SECRET"}',
		kind: "failure",
		key: "notCompleted",
		with: [[`${A}openai-codex.ts`, 'return readTokenResponse(response, "exchange");']],
	},
	{
		file: `${A}openai-codex.ts`,
		source: "throw new Error(`OpenAI Codex token ${operation} response missing fields: ${JSON.stringify(json)}`);",
		said: 'OpenAI Codex token exchange response missing fields: {"access_token":"tok-SECRET","refresh_token":"tok-SECRET"}',
		kind: "failure",
		key: "notUnderstood",
		with: [[`${A}openai-codex.ts`, 'return readTokenResponse(response, "exchange");']],
	},
	{
		file: `${A}openai-codex.ts`,
		source: 'throw new Error("Failed to extract accountId from token");',
		said: "Failed to extract accountId from token",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}openai-codex.ts`,
		source: 'throw new Error("Login cancelled");',
		said: "Login cancelled",
		kind: "failure",
		key: "cancelled",
	},
	{
		file: `${A}callback-server.ts`,
		source: "finish({ error: new Error(`${providerName} authorization failed: ${description}`) });",
		said: "OpenAI authorization failed: access_denied",
		kind: "failure",
		key: "refused",
		with: [[`${A}openai-codex.ts`, 'providerName: "OpenAI",']],
	},

	// OpenAI (Sign in with ChatGPT).
	{
		file: `${A}openai-chatgpt.ts`,
		source:
			'"Complete sign-in in your browser. If the callback does not complete, paste the final redirect URL here.",',
		said: "Complete sign-in in your browser. If the callback does not complete, paste the final redirect URL here.",
		kind: "note",
		key: "hidden",
	},
	{
		file: `${A}openai-chatgpt.ts`,
		source: 'message: "Complete login in your browser, or paste the final redirect URL here:",',
		said: "Complete login in your browser, or paste the final redirect URL here:",
		kind: "question",
		key: "pasteAddress",
	},
	{
		file: `${A}openai-chatgpt.ts`,
		source: 'interaction.notify({ type: "progress", message: "Exchanging authorization code for tokens..." });',
		said: "Exchanging authorization code for tokens...",
		kind: "note",
		key: "finishing",
	},
	{
		file: `${A}openai-chatgpt.ts`,
		source: 'if (state !== expectedState) throw new Error("OAuth state mismatch");',
		said: "OAuth state mismatch",
		kind: "failure",
		key: "olderAddress",
	},
	{
		file: `${A}openai-chatgpt.ts`,
		source: 'if (!code) throw new Error("Missing authorization code");',
		said: "Missing authorization code",
		kind: "failure",
		key: "noCodeInAddress",
	},
	{
		file: `${A}openai-chatgpt.ts`,
		source: 'if (!state) throw new Error("Missing OAuth state");',
		said: "Missing OAuth state",
		kind: "failure",
		key: "wholeAddress",
	},
	{
		file: `${A}openai-chatgpt.ts`,
		source: 'throw new Error("Paste the full callback URL from the browser");',
		said: "Paste the full callback URL from the browser",
		kind: "failure",
		key: "wholeAddress",
	},
	{
		file: `${A}openai-chatgpt.ts`,
		source: "throw new Error(`The pasted callback URL must start with ${REDIRECT_URI}`);",
		said: "The pasted callback URL must start with http://127.0.0.1:1455/auth/callback",
		kind: "failure",
		key: "otherAddress",
	},
	{
		file: `${A}openai-chatgpt.ts`,
		source: "if (error) throw new Error(`ChatGPT authorization failed: ${error}`);",
		said: "ChatGPT authorization failed: access_denied",
		kind: "failure",
		key: "refused",
	},
	{
		file: `${A}openai-chatgpt.ts`,
		source: "rejectResult(new Error(`ChatGPT authorization failed: ${error}`));",
		said: "ChatGPT authorization failed: access_denied",
		kind: "failure",
		key: "refused",
	},
	{
		file: `${A}openai-chatgpt.ts`,
		source:
			"`Port ${CALLBACK_PORT} is in use, probably by an unfinished login in another pi session or by the Codex CLI. Cancel that login and try again.`,",
		said: "Port 1455 is in use, probably by an unfinished login in another pi session or by the Codex CLI. Cancel that login and try again.",
		kind: "failure",
		key: "portTaken",
	},
	{
		file: `${A}openai-chatgpt.ts`,
		source:
			"throw new Error(`OpenAI OAuth token request failed (${response.status}): ${responseBody || response.statusText}`);",
		said: 'OpenAI OAuth token request failed (400): {"access_token":"tok-SECRET"}',
		kind: "failure",
		key: "notCompleted",
	},
	{
		file: `${A}openai-chatgpt.ts`,
		source: 'throw new Error("OpenAI OAuth token response must be an object");',
		said: "OpenAI OAuth token response must be an object",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}openai-chatgpt.ts`,
		source: "throw new Error(`OpenAI OAuth token response has invalid ${field}`);",
		said: "OpenAI OAuth token response has invalid access_token",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}openai-chatgpt.ts`,
		source: 'throw new Error("OpenAI OAuth token response has invalid expires_in");',
		said: "OpenAI OAuth token response has invalid expires_in",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}openai-chatgpt.ts`,
		source: "throw new Error(`OpenAI OAuth grant did not include ${DIRECT_TOKEN_SCOPE}`);",
		said: "OpenAI OAuth grant did not include api.connectors.invoke",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}openai-chatgpt.ts`,
		source: 'throw new Error("OpenAI OAuth token response did not contain an ID token");',
		said: "OpenAI OAuth token response did not contain an ID token",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}openai-chatgpt.ts`,
		source:
			'if (!clientId) throw new Error("OpenAI OAuth registration callback did not contain an issued client ID");',
		said: "OpenAI OAuth registration callback did not contain an issued client ID",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}openai-chatgpt.ts`,
		source: 'if (interaction.signal.aborted) throw new Error("Login cancelled");',
		said: "Login cancelled",
		kind: "failure",
		key: "cancelled",
	},

	// GitHub Copilot.
	{
		file: `${A}github-copilot.ts`,
		source: 'message: "GitHub Enterprise URL/domain (blank for github.com)",',
		said: "GitHub Enterprise URL/domain (blank for github.com)",
		kind: "question",
		key: "enterpriseAddress",
	},
	{
		file: `${A}github-copilot.ts`,
		source: 'if (trimmed && !enterpriseDomain) throw new Error("Invalid GitHub Enterprise URL/domain");',
		said: "Invalid GitHub Enterprise URL/domain",
		kind: "failure",
		key: "notEnterprise",
	},
	{
		file: `${A}github-copilot.ts`,
		source: 'interaction.notify({ type: "progress", message: "Enabling models..." });',
		said: "Enabling models...",
		kind: "note",
		key: "enablingModels",
	},
	{
		file: `${A}github-copilot.ts`,
		source: 'return { status: "failed", message: `Device flow failed: ${error}${descriptionSuffix}` };',
		said: "Device flow failed: access_denied: The user has denied your application access.",
		kind: "failure",
		key: "declined",
	},
	{
		file: `${A}github-copilot.ts`,
		source: 'return { status: "failed", message: `Device flow failed: ${error}${descriptionSuffix}` };',
		said: "Device flow failed: expired_token",
		kind: "failure",
		key: "codeRanOut",
	},
	{
		file: `${A}github-copilot.ts`,
		source: 'return { status: "failed", message: `Device flow failed: ${error}${descriptionSuffix}` };',
		said: "Device flow failed: unsupported_grant_type: tok-SECRET",
		kind: "failure",
		key: "notCompleted",
	},
	{
		file: `${A}github-copilot.ts`,
		source: "throw new Error(`${response.status} ${response.statusText}: ${text}`);",
		said: "503 Service Unavailable: upstream sign-in timed out tok-SECRET",
		kind: "failure",
		key: "notCompleted",
	},
	{
		file: `${A}github-copilot.ts`,
		source: "throw new Error(`${response.status} ${response.statusText}: ${await response.text()}`);",
		said: "502 Bad Gateway: tok-SECRET",
		kind: "failure",
		key: "notCompleted",
	},
	{
		file: `${A}github-copilot.ts`,
		source: 'throw new Error("Invalid Copilot models response");',
		said: "Invalid Copilot models response",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}github-copilot.ts`,
		source: 'throw new Error("Invalid device code response");',
		said: "Invalid device code response",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}github-copilot.ts`,
		source: 'throw new Error("Invalid device code response fields");',
		said: "Invalid device code response fields",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}github-copilot.ts`,
		source: 'throw new Error("Untrusted verification_uri in device code response");',
		said: "Untrusted verification_uri in device code response",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}github-copilot.ts`,
		source: 'return { status: "failed", message: "Invalid device token response" };',
		said: "Invalid device token response",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}github-copilot.ts`,
		source: 'throw new Error("Invalid Copilot token response");',
		said: "Invalid Copilot token response",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}github-copilot.ts`,
		source: 'throw new Error("Invalid Copilot token response fields");',
		said: "Invalid Copilot token response fields",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}github-copilot.ts`,
		source: 'if (interaction.signal.aborted) throw new Error("Login cancelled");',
		said: "Login cancelled",
		kind: "failure",
		key: "cancelled",
	},

	// Kimi For Coding.
	{
		file: `${A}kimi-coding.ts`,
		source:
			'throw new Error(`Kimi Code device authorization failed with status ${response.status}${text ? `: ${text}` : ""}`);',
		said: "Kimi Code device authorization failed with status 500: tok-SECRET",
		kind: "failure",
		key: "notCompleted",
	},
	{
		file: `${A}kimi-coding.ts`,
		source: "throw new Error(`Invalid Kimi Code device authorization response: ${JSON.stringify(json)}`);",
		said: 'Invalid Kimi Code device authorization response: {"x":"tok-SECRET"}',
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}kimi-coding.ts`,
		source: "throw new Error(`Kimi Code token ${operation} response missing fields: ${JSON.stringify(json)}`);",
		// The device poll's parse of the token endpoint's answer, the one a sign-in makes.
		said: 'Kimi Code token poll response missing fields: {"access_token":"tok-SECRET","refresh_token":"tok-SECRET"}',
		kind: "failure",
		key: "notUnderstood",
		with: [[`${A}kimi-coding.ts`, 'return { status: "complete", value: parseTokenResponse(json, "poll") };']],
	},
	{
		file: `${A}kimi-coding.ts`,
		source:
			'message: `Kimi Code device token request failed with status ${response.status}${text ? `: ${text}` : ""}`,',
		said: "Kimi Code device token request failed with status 502: tok-SECRET",
		kind: "failure",
		key: "notCompleted",
	},
	{
		file: `${A}kimi-coding.ts`,
		source:
			'message: `Kimi Code device token request failed (status ${response.status})${typeof error === "string" ? `: ${error}${description}` : ""}`,',
		said: "Kimi Code device token request failed (status 400): invalid_request: tok-SECRET",
		kind: "failure",
		key: "notCompleted",
	},
	{
		file: `${A}kimi-coding.ts`,
		source: 'return { status: "failed", message: "Kimi Code device authorization expired. Please restart login." };',
		said: "Kimi Code device authorization expired. Please restart login.",
		kind: "failure",
		key: "codeRanOut",
	},
	{
		file: `${A}kimi-coding.ts`,
		source: 'return { status: "failed", message: "Kimi Code login was denied." };',
		said: "Kimi Code login was denied.",
		kind: "failure",
		key: "declined",
	},

	// Meta.
	{
		file: `${A}meta.ts`,
		source: "throw new Error(`Meta device authorization failed with status ${response.status}${errorDetail(json)}`);",
		said: "Meta device authorization failed with status 500: tok-SECRET",
		kind: "failure",
		key: "notCompleted",
	},
	{
		file: `${A}meta.ts`,
		source: "throw new Error(`Invalid Meta device authorization response: ${JSON.stringify(json)}`);",
		said: 'Invalid Meta device authorization response: {"x":"tok-SECRET"}',
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}meta.ts`,
		source: 'return { status: "failed", message: "Meta login was denied." };',
		said: "Meta login was denied.",
		kind: "failure",
		key: "declined",
	},
	{
		file: `${A}meta.ts`,
		source: 'return { status: "failed", message: "Meta device authorization expired. Please restart login." };',
		said: "Meta device authorization expired. Please restart login.",
		kind: "failure",
		key: "codeRanOut",
	},
	{
		file: `${A}meta.ts`,
		source: "message: `Meta device token request failed with status ${response.status}${errorDetail(json)}`,",
		said: "Meta device token request failed with status 500: tok-SECRET",
		kind: "failure",
		key: "notCompleted",
	},
	{
		file: `${A}meta.ts`,
		source:
			"`Meta session expired (status ${response.status}). Run \\`/login meta\\` to sign in again.${errorDetail(json)}`,",
		said: "Meta session expired (status 401). Run `/login meta` to sign in again.: tok-SECRET",
		kind: "failure",
		key: "notAccepted",
	},
	{
		file: `${A}meta.ts`,
		source: "throw new Error(`Meta API key mint failed with status ${response.status}${errorDetail(json)}`);",
		said: "Meta API key mint failed with status 500: tok-SECRET",
		kind: "failure",
		key: "notCompleted",
	},
	{
		file: `${A}meta.ts`,
		source: 'throw new Error(`Meta did not issue an API key.${actionUrl ? ` Complete setup at ${actionUrl}` : ""}`);',
		said: "Meta did not issue an API key. Complete setup at https://developers.meta.com/setup",
		kind: "failure",
		key: "noApiKey",
	},
	{
		file: `${A}meta.ts`,
		source: 'throw new Error(`Meta did not issue an API key.${actionUrl ? ` Complete setup at ${actionUrl}` : ""}`);',
		said: "Meta did not issue an API key.",
		kind: "failure",
		key: "noApiKey",
	},
	{
		file: `${A}meta.ts`,
		source: 'interaction.notify({ type: "progress", message: "Enabling Meta Model API access..." });',
		said: "Enabling Meta Model API access...",
		kind: "note",
		key: "enablingAccess",
	},
	{
		file: `${A}meta.ts`,
		source: 'if (interaction.signal.aborted) throw new Error("Login cancelled");',
		said: "Login cancelled",
		kind: "failure",
		key: "cancelled",
	},

	// xAI.
	{
		file: `${A}xai.ts`,
		source: 'return new Error(`xAI OAuth ${action} failed (HTTP ${response.status})${detail ? `: ${detail}` : ""}`);',
		said: "xAI OAuth device authorization failed (HTTP 500): server_error: tok-SECRET",
		kind: "failure",
		key: "notCompleted",
		with: [[`${A}xai.ts`, 'throw requestFailure("device authorization", response);']],
	},
	{
		file: `${A}xai.ts`,
		source: 'return new Error(`xAI OAuth ${action} failed (HTTP ${response.status})${detail ? `: ${detail}` : ""}`);',
		said: "xAI OAuth device token polling failed (HTTP 500)",
		kind: "failure",
		key: "notCompleted",
		with: [
			[
				`${A}xai.ts`,
				'return { status: "failed", message: requestFailure("device token polling", response).message };',
			],
		],
	},
	{
		file: `${A}xai.ts`,
		source: "throw new Error(`Invalid xAI OAuth response field: ${field}`);",
		said: "Invalid xAI OAuth response field: user_code",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}xai.ts`,
		source: 'throw new Error("Untrusted verification URI in xAI OAuth response");',
		said: "Untrusted verification URI in xAI OAuth response",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}xai.ts`,
		source: "throw new Error(`xAI OAuth returned invalid JSON (HTTP ${response.status})`);",
		said: "xAI OAuth returned invalid JSON (HTTP 502)",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}xai.ts`,
		source: 'return { status: "failed", message: "xAI device authorization was denied" };',
		said: "xAI device authorization was denied",
		kind: "failure",
		key: "declined",
	},
	{
		file: `${A}xai.ts`,
		source: 'return { status: "failed", message: "xAI device code expired" };',
		said: "xAI device code expired",
		kind: "failure",
		key: "codeRanOut",
	},
	{
		file: `${A}xai.ts`,
		source: 'throw new Error("Login cancelled");',
		said: "Login cancelled",
		kind: "failure",
		key: "cancelled",
	},

	// Radius.
	{
		file: `${A}radius.ts`,
		source: "message: `Sign in to ${options.name}:`,",
		said: "Sign in to Radius:",
		kind: "question",
		key: "chooseMethod",
		with: [["providers/radius.ts", 'const name = options.name ?? "Radius";']],
	},
	{
		file: `${A}radius.ts`,
		source: '{ id: LOGIN_METHOD_BROWSER, label: "Sign in with browser (recommended)" },',
		said: "Sign in with browser (recommended)",
		kind: "option",
		key: "withBrowser",
	},
	{
		file: `${A}radius.ts`,
		source: 'label: "Sign in with device code (when signing in from another device)",',
		said: "Sign in with device code (when signing in from another device)",
		kind: "option",
		key: "codeElsewhere",
	},
	{
		file: `${A}radius.ts`,
		source:
			'if (!caught) interaction.notify({ type: "progress", message: `Listening for OAuth callback on ${redirectUri}` });',
		said: "Listening for OAuth callback on http://127.0.0.1:1456/oauth/callback",
		kind: "note",
		key: "waitingForYou",
	},
	{
		file: `${A}radius.ts`,
		source: 'instructions: "Continue in your browser.",',
		said: "Continue in your browser.",
		kind: "note",
		key: "hidden",
	},
	{
		file: `${A}radius.ts`,
		source:
			'"Continue in your browser. If the browser is on another machine, paste the final address from its address bar here:",',
		said: "Continue in your browser. If the browser is on another machine, paste the final address from its address bar here:",
		kind: "question",
		key: "pasteAddress",
	},
	{
		file: `${A}callback-server.ts`,
		source: 'throw new Error("Expected the full address from the browser\'s address bar");',
		said: "Expected the full address from the browser's address bar",
		kind: "failure",
		key: "wholeAddress",
	},
	{
		file: `${A}callback-server.ts`,
		source: 'if (state !== undefined && url.searchParams.get("state") !== state) throw new Error("State mismatch");',
		said: "State mismatch",
		kind: "failure",
		key: "olderAddress",
	},
	{
		file: `${A}callback-server.ts`,
		source: 'if (!code) throw new Error("Missing authorization code");',
		said: "Missing authorization code",
		kind: "failure",
		key: "noCodeInAddress",
	},
	{
		file: `${A}radius.ts`,
		source: 'throw await readOAuthResponseError(response, "Radius OAuth token request failed");',
		said: "Radius OAuth token request failed: invalid_grant: tok-SECRET",
		kind: "failure",
		key: "notCompleted",
		with: [[`${A}radius.ts`, "super(`${message}: ${detail}`);"]],
	},
	{
		file: `${A}radius.ts`,
		source: 'throw await readOAuthResponseError(response, "Radius OAuth device authorization failed");',
		said: "Radius OAuth device authorization failed: tok-SECRET",
		kind: "failure",
		key: "notCompleted",
		with: [[`${A}radius.ts`, "super(`${message}: ${detail}`);"]],
	},
	{
		file: `${A}radius.ts`,
		source: "`Could not load Radius OAuth config from ${gateway}: ${response.status} ${await response.text()}`,",
		said: "Could not load Radius OAuth config from https://radius.example: 503 tok-SECRET",
		kind: "failure",
		key: "notCompleted",
	},
	{
		file: `${A}radius.ts`,
		source: "throw new Error(`Invalid Radius OAuth config from ${gateway}`);",
		said: "Invalid Radius OAuth config from https://radius.example",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}radius.ts`,
		source: 'throw new Error("Radius OAuth device authorization response is missing required fields");',
		said: "Radius OAuth device authorization response is missing required fields",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}radius.ts`,
		source: 'throw new Error("Untrusted verification_uri in Radius OAuth device authorization response");',
		said: "Untrusted verification_uri in Radius OAuth device authorization response",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}radius.ts`,
		source: 'return { status: "failed", message: "Device authorization expired." };',
		said: "Device authorization expired.",
		kind: "failure",
		key: "codeRanOut",
	},
	{
		file: `${A}radius.ts`,
		source: 'return { status: "failed", message: "Device authorization was denied." };',
		said: "Device authorization was denied.",
		kind: "failure",
		key: "declined",
	},
	{
		file: `${A}radius.ts`,
		source: 'throw new Error("Login cancelled");',
		said: "Login cancelled",
		kind: "failure",
		key: "cancelled",
	},
	{
		file: `${A}callback-server.ts`,
		source: "finish({ error: new Error(`${providerName} authorization failed: ${description}`) });",
		said: "Radius authorization failed: access_denied",
		kind: "failure",
		key: "refused",
		with: [[`${A}radius.ts`, 'providerName: "Radius",']],
	},

	// OpenRouter.
	{
		file: `${A}openrouter.ts`,
		source: "message: `Listening for OpenRouter OAuth callback on ${callback.redirectUri}`,",
		said: "Listening for OpenRouter OAuth callback on http://127.0.0.1:41234/callback",
		kind: "note",
		key: "waitingForYou",
	},
	{
		file: `${A}openrouter.ts`,
		source:
			'"Complete sign-in in your browser. If the browser is on another machine, paste the final redirect URL here.",',
		said: "Complete sign-in in your browser. If the browser is on another machine, paste the final redirect URL here.",
		kind: "note",
		key: "hidden",
	},
	{
		file: `${A}openrouter.ts`,
		source: 'message: "Complete sign-in in your browser, or paste the authorization code / redirect URL here:",',
		said: "Complete sign-in in your browser, or paste the authorization code / redirect URL here:",
		kind: "question",
		key: "pasteAddress",
	},
	{
		file: `${A}openrouter.ts`,
		source: 'if (!code) throw new Error("Missing authorization code");',
		said: "Missing authorization code",
		kind: "failure",
		key: "noCodeInAddress",
	},
	{
		file: `${A}openrouter.ts`,
		source: 'interaction.notify({ type: "progress", message: "Exchanging authorization code for an API key..." });',
		said: "Exchanging authorization code for an API key...",
		kind: "note",
		key: "finishing",
	},
	{
		file: `${A}openrouter.ts`,
		source:
			'throw new Error(`OpenRouter OAuth key exchange failed (HTTP ${response.status})${detail ? `: ${detail}` : ""}`);',
		said: "OpenRouter OAuth key exchange failed (HTTP 400): tok-SECRET",
		kind: "failure",
		key: "notCompleted",
	},
	{
		file: `${A}openrouter.ts`,
		source: 'if (response.ok) throw new Error("OpenRouter OAuth returned invalid JSON");',
		said: "OpenRouter OAuth returned invalid JSON",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}openrouter.ts`,
		source: "throw new Error('OpenRouter OAuth response carries no \"key\"');",
		said: 'OpenRouter OAuth response carries no "key"',
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}openrouter.ts`,
		source: 'if (controller.signal.aborted) throw new Error("OpenRouter OAuth token exchange timed out");',
		said: "OpenRouter OAuth token exchange timed out",
		kind: "failure",
		key: "slowAnswer",
	},
	{
		file: `${A}openrouter.ts`,
		source: 'if (signal.aborted) throw new Error("Login cancelled");',
		said: "Login cancelled",
		kind: "failure",
		key: "cancelled",
	},
	{
		file: `${A}callback-server.ts`,
		source:
			"timer = setTimeout(() => finish({ error: new Error(`${providerName} sign-in timed out`) }), options.timeoutMs);",
		said: "OpenRouter sign-in timed out",
		kind: "failure",
		key: "slowAnswer",
		with: [
			[`${A}openrouter.ts`, 'providerName: "OpenRouter",'],
			[`${A}openrouter.ts`, "timeoutMs: LOGIN_TIMEOUT_MS,"],
		],
	},
	{
		file: `${A}callback-server.ts`,
		source: "finish({ error: new Error(`${providerName} authorization failed: ${description}`) });",
		said: "OpenRouter authorization failed: access_denied",
		kind: "failure",
		key: "refused",
		with: [[`${A}openrouter.ts`, 'providerName: "OpenRouter",']],
	},

	// Google AI Ultra plan. Its notice of the Unpaid Services terms has no key: it goes as pi-ai says it.
	{
		file: `${A}google-ai-ultra.ts`,
		source:
			'"Continue with Google in your browser. If the browser is on another machine, paste the final URL from its address bar here:",',
		said: "Continue with Google in your browser. If the browser is on another machine, paste the final URL from its address bar here:",
		kind: "question",
		key: "pasteAddress",
	},
	{
		file: `${A}google-ai-ultra.ts`,
		source: 'interaction.notify({ type: "progress", message: "Finishing sign-in..." });',
		said: "Finishing sign-in...",
		kind: "note",
		key: "finishing",
	},
	{
		file: `${A}google-ai-ultra.ts`,
		source: 'throw describeTokenError("Google sign-in failed", status, body);',
		said: "Google sign-in failed: 400 invalid_grant tok-SECRET",
		kind: "failure",
		key: "notCompleted",
		with: [
			[
				`${A}google-ai-ultra.ts`,
				'new Error(`${prefix}: ${status} ${body.error ?? ""} ${body.error_description ?? ""}`.trim())',
			],
		],
	},
	{
		file: `${A}google-ai-ultra.ts`,
		source: 'throw new Error("Google did not grant access to the Google AI Ultra plan. Try signing in again.");',
		said: "Google did not grant access to the Google AI Ultra plan. Try signing in again.",
		kind: "failure",
		key: "notAccepted",
	},
	{
		file: `${A}google-ai-ultra.ts`,
		source: 'if (!idToken) throw new Error("Google sign-in returned no ID token");',
		said: "Google sign-in returned no ID token",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}google-ai-ultra.ts`,
		source: 'throw new Error("Google sign-in returned an ID token that failed validation");',
		said: "Google sign-in returned an ID token that failed validation",
		kind: "failure",
		key: "notUnderstood",
	},
	{
		file: `${A}callback-server.ts`,
		source: "finish({ error: new Error(`${providerName} authorization failed: ${description}`) });",
		said: "Google AI Ultra plan authorization failed: access_denied",
		kind: "failure",
		key: "refused",
		with: [[`${A}google-ai-ultra.ts`, 'providerName: "Google AI Ultra plan",']],
	},

	// The shared device-code poller and callback server.
	{
		file: `${A}device-code.ts`,
		source: 'const TIMEOUT_MESSAGE = "Device flow timed out";',
		said: "Device flow timed out",
		kind: "failure",
		key: "codeRanOut",
	},
	{
		file: `${A}device-code.ts`,
		source:
			'"Device flow timed out after one or more slow_down responses. This is often caused by clock drift in WSL or VM environments. Please sync or restart the VM clock and try again.";',
		said: "Device flow timed out after one or more slow_down responses. This is often caused by clock drift in WSL or VM environments. Please sync or restart the VM clock and try again.",
		kind: "failure",
		key: "clockDrift",
	},
	{
		file: `${A}device-code.ts`,
		source: 'const CANCEL_MESSAGE = "Login cancelled";',
		said: "Login cancelled",
		kind: "failure",
		key: "cancelled",
	},
	{
		file: `${A}callback-server.ts`,
		source: 'const onAbort = () => finish({ error: new Error("Login cancelled") });',
		said: "Login cancelled",
		kind: "failure",
		key: "cancelled",
	},
];

/** Texts that come from elsewhere than pi-ai's source (Node; `publicText`): what the form says for each. */
export const OUTSIDE_TEXTS: readonly Pick<Site, "said" | "kind" | "key">[] = [
	// Node's own text for a request that reached no server.
	{ said: "fetch failed", kind: "failure", key: "unreachable" },
	// `publicText`'s for a pi-ai failure no rule takes, with the status it held.
	{ said: "HTTP 418", kind: "failure", key: "failedTo" },
];

/** pi-ai's OAuth flows the built-in model providers sign in with, and the helpers they share: every failure they throw. */
export const FLOW_FILES: readonly string[] = [
	"anthropic.ts",
	"openai-codex.ts",
	"openai-chatgpt.ts",
	"github-copilot.ts",
	"kimi-coding.ts",
	"meta.ts",
	"xai.ts",
	"radius.ts",
	"openrouter.ts",
	"google-ai-ultra.ts",
	"callback-server.ts",
	"device-code.ts",
].map((file) => `${A}${file}`);

/** Failures those files can throw that no sign-in in Pi Roam reaches, each with why: they need no rule. */
export const UNREACHED: readonly (readonly [file: string, source: string, why: string])[] = [
	[
		`${A}anthropic.ts`,
		"`HTTP request failed. status=${response.status}; url=${url}; body=${responseBody}`",
		"its callers wrap it in their own words (the token exchange's, the refresh's)",
	],
	[
		`${A}anthropic.ts`,
		"`Anthropic token refresh request failed. url=${TOKEN_URL}; details=${formatErrorDetails(error)}`",
		"a refresh, never a sign-in",
	],
	[
		`${A}anthropic.ts`,
		"`Anthropic token refresh returned invalid JSON. url=${TOKEN_URL}; body=${responseBody}; details=${formatErrorDetails(error)}`",
		"a refresh, never a sign-in",
	],
	[
		`${A}anthropic.ts`,
		"`Unknown Anthropic login method: ${method}`",
		"the server answers a choice only with one of its options",
	],
	[
		`${A}openai-codex.ts`,
		'"OpenAI Codex OAuth is only available in Node.js environments"',
		"Pi Roam's server runs on Node",
	],
	[
		`${A}openai-codex.ts`,
		"`OpenAI Codex token refresh error: ${error instanceof Error ? error.message : String(error)}`",
		"a refresh, never a sign-in",
	],
	[
		`${A}openai-codex.ts`,
		"`Unknown OpenAI Codex login method: ${method}`",
		"the server answers a choice only with one of its options",
	],
	[
		`${A}openai-chatgpt.ts`,
		'"Stored OpenAI OAuth credential does not contain an issued client ID; reconnect ChatGPT"',
		"a refresh, never a sign-in",
	],
	[
		`${A}openai-chatgpt.ts`,
		'"Sign in with ChatGPT requires a device ID (UUID) for this installation"',
		"Pi Roam gives every sign-in its device id (`credential-flows.ts`)",
	],
	[`${A}kimi-coding.ts`, '"Kimi Code token refresh aborted"', "a refresh, never a sign-in"],
	[
		`${A}kimi-coding.ts`,
		"`Kimi Code token refresh unauthorized (status ${response.status})${description}`",
		"a refresh, never a sign-in",
	],
	[
		`${A}kimi-coding.ts`,
		"`Kimi Code token refresh failed with status ${response.status}`",
		"a refresh, never a sign-in",
	],
	[
		`${A}kimi-coding.ts`,
		'`Kimi Code token refresh failed with status ${response.status}${text ? `: ${text}` : ""}`',
		"a refresh, never a sign-in",
	],
	[`${A}kimi-coding.ts`, '"Kimi Code token refresh failed"', "a refresh, never a sign-in"],
	[
		`${A}radius.ts`,
		"`Unknown ${options.name} sign-in method: ${loginMethod}`",
		"the server answers a choice only with one of its options",
	],
	[`${A}google-ai-ultra.ts`, '"Failed to export DPoP key"', "WebCrypto exports every field of a key it made"],
	[`${A}callback-server.ts`, '"OAuth callback server did not bind to TCP"', "a TCP listen always has a port"],
	[`${A}callback-server.ts`, '"OAuth callback server closed"', "only once the flow is done with its callback server"],
];

/**
 * Failures those files make from no literal (a value thrown on, a text from elsewhere), each as the scan shows it, with
 * where its text comes from: a site's or an `UNREACHED` entry's literal, or a failure outside pi-ai's source (a
 * request's, a parser's), which the server says in general words (`publicText`).
 */
export const DYNAMIC: readonly (readonly [file: string, made: string, why: string])[] = [
	[
		`${A}openai-codex.ts`,
		"throw error",
		"a request's own failure (Node's `fetch failed`, a parser's), which the server says in general words",
	],
	[
		`${A}openai-chatgpt.ts`,
		"throw error",
		"the callback server's listen failing other than on a taken port, which the server says in general words",
	],
	[`${A}openai-chatgpt.ts`, "throw error", "a failure of the flow's own, thrown on (its sites above)"],
	[`${A}github-copilot.ts`, "throw error", "a cancel, which ends the attempt as cancelled whatever its text"],
	[`${A}github-copilot.ts`, "throw error", "a cancel, which ends the attempt as cancelled whatever its text"],
	[`${A}kimi-coding.ts`, "new Error(String(error))", "a refresh, never a sign-in"],
	[
		`${A}kimi-coding.ts`,
		'{ status: "failed", message: error instanceof Error ? error.message : String(error) }',
		"the token poll's answer failing to parse: its site above (`token ${operation} response missing fields`, the poll's)",
	],
	[
		`${A}kimi-coding.ts`,
		'throw lastError ?? new Error("Kimi Code token refresh failed")',
		"a refresh, never a sign-in",
	],
	[`${A}meta.ts`, "throw e", "a failure of the flow's own, thrown on (its sites above)"],
	[
		`${A}xai.ts`,
		"throw error",
		"a request's own failure (Node's `fetch failed`, a parser's), which the server says in general words",
	],
	[
		`${A}xai.ts`,
		'{ status: "failed", message: requestFailure("device token polling", response).message }',
		"`requestFailure`'s text, its site above",
	],
	[`${A}xai.ts`, 'throw requestFailure("device authorization", response)', "`requestFailure`'s text, its site above"],
	[`${A}xai.ts`, 'throw requestFailure("token refresh", response)', "a refresh, never a sign-in"],
	[
		`${A}radius.ts`,
		"throw error",
		"a request's own failure (Node's `fetch failed`, a parser's), which the server says in general words",
	],
	[
		`${A}radius.ts`,
		"throw error",
		"a request's own failure (Node's `fetch failed`, a parser's), which the server says in general words",
	],
	[
		`${A}radius.ts`,
		"throw error",
		"the token poll's request failing or a response error of another code: a request's own failure, or its site above",
	],
	[`${A}radius.ts`, "throw error", "a response error of another code than the poll's known ones: its site above"],
	[
		`${A}openrouter.ts`,
		"throw error",
		"a request's own failure (Node's `fetch failed`, a parser's), which the server says in general words",
	],
	[
		`${A}google-ai-ultra.ts`,
		'new Error(`${prefix}: ${status} ${body.error ?? ""} ${body.error_description ?? ""}`.trim())',
		"`describeTokenError`'s text: the exchange's site above, or a refresh's, never a sign-in",
	],
	[
		`${A}google-ai-ultra.ts`,
		'throw describeTokenError("Google sign-in failed", status, body)',
		"`describeTokenError`'s text, its site above",
	],
	[
		`${A}google-ai-ultra.ts`,
		'throw describeTokenError("Google token refresh failed", status, body)',
		"a refresh, never a sign-in",
	],
	[`${A}google-ai-ultra.ts`, "new Error(SIGN_IN_AGAIN)", "a refresh, never a sign-in"],
	[`${A}google-ai-ultra.ts`, "new Error(SIGN_IN_AGAIN)", "a refresh, never a sign-in"],
	[
		`${A}callback-server.ts`,
		"new Error(String(error))",
		"a value thrown that is no Error, which the server says in general words",
	],
	[
		`${A}callback-server.ts`,
		"new Error(String(error))",
		"a value thrown that is no Error, which the server says in general words",
	],
	[
		`${A}callback-server.ts`,
		'new Error(interaction.signal.aborted ? "Login cancelled" : "OAuth redirect closed")',
		"the app's redirect wait ending: a cancel, or once the flow is done with the app's redirect",
	],
	[
		`${A}callback-server.ts`,
		"throw manualError",
		"the pasted answer's prompt failing: a cancel, or the flow's own failure",
	],
	[
		`${A}callback-server.ts`,
		"throw manualError",
		"the pasted answer's prompt failing: a cancel, or the flow's own failure",
	],
	[`${A}device-code.ts`, "new Error(cancelMessage)", "`CANCEL_MESSAGE`, its site above"],
	[`${A}device-code.ts`, "new Error(cancelMessage)", "`CANCEL_MESSAGE`, its site above"],
	[`${A}device-code.ts`, "new Error(CANCEL_MESSAGE)", "`CANCEL_MESSAGE`, its site above"],
	[`${A}device-code.ts`, "new Error(result.message)", "a poll's `failed` message, its sites above"],
	[
		`${A}device-code.ts`,
		"new Error(slowDownResponses > 0 ? SLOW_DOWN_TIMEOUT_MESSAGE : TIMEOUT_MESSAGE)",
		"the two `…_MESSAGE` constants, their sites above",
	],
];
