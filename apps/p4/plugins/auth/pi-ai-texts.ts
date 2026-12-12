// pi-ai's login texts in the person's words: the model providers' OAuth flows ask, tell and fail in pi-ai's English
// (the coding agent's terminal reads the same texts, so pi-ai keeps them), and the sign-in form shows each as one of
// Auth's messages, the provider named by the form; a note that only repeats the step above it is left out. A text no
// table lists is another flow's own, written for the person (the MCP server's), and shows as the flow said it. A
// failure's text may carry what a provider's server answered (a token endpoint's body among it): the server passes on
// only the part its entry matches (`publicText`) before the attempt reaches a page. The entries are pi-ai's texts whole,
// or patterns anchored on pi-ai's own words (one exception: Copilot's failures start with GitHub's status line,
// `503 Service Unavailable`, of which only the status is kept), whose match never runs past a status or an OAuth error
// code into what a server sent after them; `test/pi-ai-sites.ts` pins each to the expression in pi-ai's source that makes it, and every failure
// pi-ai's OAuth flows can make to an entry or a reason no sign-in meets it. A failure no entry has (a request's, a
// parser's) is said in general words by the providers' adapter (`signInFailure`), never as its text.

import type { MessageData } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";

/** A text of pi-ai's, whole, or a pattern of the texts it makes. */
type Said = string | RegExp;

/**
 * A question's rule: pi-ai's texts and the message they become; `placeholder: "theirs"` keeps the flow's placeholder (an
 * example the person reads), else its technical one (`code#state`, a loopback address) is left out.
 */
export type QuestionRule = {
	readonly said: readonly Said[];
	readonly as: (provider: string) => MessageData;
	readonly placeholder?: "theirs";
};

/** A choice's rule: pi-ai's texts and the message they become. */
export type OptionRule = { readonly said: readonly Said[]; readonly as: () => MessageData };

/**
 * A note's rule: pi-ai's texts and the message they become, or `hidden` for a note that only repeats the step above it;
 * `asks: "code"` for the note of a flow that asks for a code alone, not an address.
 */
export type NoteRule = {
	readonly said: readonly Said[];
	readonly as: ((provider: string) => MessageData) | "hidden";
	readonly asks?: "code";
};

/**
 * What a flow asked the person to paste: a code alone (Anthropic's copy-code sign-in), or the address the browser ended
 * on (every other flow that asks).
 */
export type Pasted = "code" | "address";

/**
 * A failure's rule: pi-ai's texts and the message they become for the provider and what was pasted; whether the page
 * shows pi-ai's text below the message (`shown`, for whoever looks into it); and what Try again does: `same` answers
 * the flow's choice as the person did (the failure was a wrong paste or the moment's), `choose` asks again (the way
 * itself failed, or another way may work: they pick). What of pi-ai's text may leave the server is what its entry
 * matches: a whole text, or a pattern's match, which covers pi-ai's words and a status or an OAuth error code, never
 * what a server sent after them; each pattern matches its own match again, so the part the page gets maps the same.
 */
export type FailureRule = {
	readonly said: readonly Said[];
	readonly as: (provider: string, pasted: Pasted) => MessageData;
	readonly detail: "shown" | "hidden";
	readonly retry: "same" | "choose";
};

/** A known failure as the person reads it: the message, pi-ai's text below it when shown, and what Try again does. */
export type Failure = {
	readonly message: MessageData;
	readonly detail: string | undefined;
	readonly retry: "same" | "choose";
};

/** The questions pi-ai's flows ask (a prompt's message). */
export const QUESTIONS: readonly QuestionRule[] = [
	{
		said: ["Select Anthropic login method:", "Select OpenAI Codex login method:", "Sign in to Radius:"],
		as: () => messages.message("chooseMethod"),
	},
	{
		said: ["GitHub Enterprise URL/domain (blank for github.com)"],
		as: () => messages.message("enterpriseAddress"),
		placeholder: "theirs",
	},
	{
		said: ["Paste the code Anthropic shows after you sign in:"],
		as: (provider) => messages.message("pasteProviderCode", provider),
	},
	{
		said: [
			"Complete login in your browser, or paste the authorization code / redirect URL here:",
			"Complete login in your browser, or paste the final redirect URL here:",
			"Complete sign-in in your browser, or paste the authorization code / redirect URL here:",
		],
		as: () => messages.message("pasteAddress"),
	},
];

/** The choices of pi-ai's questions (an option's label). */
export const OPTIONS: readonly OptionRule[] = [
	{
		said: ["Browser login (default)", "Sign in with browser (recommended)"],
		as: () => messages.message("withBrowser"),
	},
	{ said: ["Copy code login (headless)"], as: () => messages.message("pasteCode") },
	{
		said: ["Device code login (headless)", "Sign in with device code (when signing in from another device)"],
		as: () => messages.message("codeElsewhere"),
	},
];

/** What pi-ai's flows tell on the way (an address's instructions, progress). */
export const NOTES: readonly NoteRule[] = [
	// Under "Open <provider> to sign in": the question below says what to paste.
	{
		said: ["Complete login in your browser, then copy the code Anthropic shows and paste it here."],
		as: "hidden",
		asks: "code",
	},
	{
		said: [
			"Complete login in your browser. If the browser is on another machine, paste the final redirect URL here.",
			"A browser window should open. Complete login to finish.",
			"Complete sign-in in your browser. If the callback does not complete, paste the final redirect URL here.",
			"Complete sign-in in your browser. If the browser is on another machine, paste the final redirect URL here.",
			"Continue in your browser.",
		],
		as: "hidden",
	},
	{
		said: ["Exchanging authorization code for tokens...", "Exchanging authorization code for an API key..."],
		as: () => messages.message("finishing"),
	},
	{
		said: [
			/^Listening for OAuth callback on http:\/\/\S+$/,
			/^Listening for OpenRouter OAuth callback on http:\/\/\S+$/,
		],
		as: () => messages.message("waitingForYou"),
	},
	{ said: ["Enabling models..."], as: () => messages.message("enablingModels") },
	{
		said: ["Enabling Meta Model API access..."],
		as: (provider) => messages.message("enablingAccess", provider),
	},
];

/**
 * How pi-ai's flows fail (an error's message), first match wins: Copilot's denied and expired device codes before its
 * other device-flow failures. Each pattern starts at pi-ai's own words (but Copilot's, at GitHub's status line), so
 * what a server answered (the tail) never decides the rule.
 */
export const FAILURES: readonly FailureRule[] = [
	{
		said: ["OAuth state mismatch", "State mismatch"],
		as: (_provider, pasted) => (pasted === "code" ? messages.message("olderCode") : messages.message("olderAddress")),
		detail: "hidden",
		retry: "same",
	},
	{
		said: ["Missing authorization code"],
		as: (provider, pasted) => messages.message(pasted === "code" ? "noCode" : "noCodeInAddress", provider),
		detail: "hidden",
		retry: "same",
	},
	{
		said: ["Paste the full callback URL from the browser", "Missing OAuth state"],
		as: () => messages.message("wholeAddress"),
		detail: "hidden",
		retry: "same",
	},
	{
		said: [/^The pasted callback URL must start with http:\/\/\S+$/],
		as: () => messages.message("otherAddress"),
		detail: "hidden",
		retry: "same",
	},
	{
		said: [/^Port \d+ is in use, probably by an unfinished login in another pi session or by the Codex CLI\./],
		as: (provider) => messages.message("portTaken", provider),
		detail: "hidden",
		retry: "same",
	},
	{
		said: ["Invalid GitHub Enterprise URL/domain"],
		as: () => messages.message("notEnterprise"),
		detail: "hidden",
		retry: "same",
	},
	{
		said: [
			"Device flow timed out after one or more slow_down responses. This is often caused by clock drift in WSL or VM environments. Please sync or restart the VM clock and try again.",
		],
		as: (provider) => messages.message("clockDrift", provider),
		detail: "hidden",
		retry: "same",
	},
	{
		said: [
			"Device flow timed out",
			"Kimi Code device authorization expired. Please restart login.",
			"xAI device code expired",
			"Device authorization expired.",
			"Meta device authorization expired. Please restart login.",
			/^Device flow failed: expired_token(?=: |$)/,
		],
		as: () => messages.message("codeRanOut"),
		detail: "hidden",
		retry: "same",
	},
	{
		said: [
			"Kimi Code login was denied.",
			"xAI device authorization was denied",
			"Device authorization was denied.",
			"Meta login was denied.",
			/^Device flow failed: access_denied(?=: |$)/,
		],
		as: (provider) => messages.message("declined", provider),
		detail: "hidden",
		retry: "same",
	},
	{ said: ["Login cancelled"], as: () => messages.message("cancelled"), detail: "hidden", retry: "same" },
	// OpenRouter's is the one built-in flow whose callback server runs a timer. A browser that can't come back (a phone
	// reaching for this Pi's loopback address) may do with another way: the person picks.
	{
		said: ["OpenRouter sign-in timed out", "OpenRouter OAuth token exchange timed out"],
		as: (provider) => messages.message("slowAnswer", provider),
		detail: "hidden",
		retry: "choose",
	},
	{
		said: ["OAuth callback did not complete."],
		as: (provider) => messages.message("noReturn", provider),
		detail: "hidden",
		retry: "choose",
	},
	{
		said: [
			"OpenAI Codex device code login is not enabled for this server. Use browser login or verify the server URL.",
		],
		as: (provider) => messages.message("noCodeSignIn", provider),
		detail: "hidden",
		retry: "choose",
	},
	{
		said: [/^Meta did not issue an API key\.( Complete setup at https?:\/\/\S+)?$/],
		as: (provider) => messages.message("noApiKey", provider),
		detail: "shown",
		retry: "choose",
	},
	// Its text goes on to tell the coding agent's command to run.
	{
		said: [/^Meta session expired \(status \d+\)\./],
		as: (provider) => messages.message("notAccepted", provider),
		detail: "hidden",
		retry: "choose",
	},
	{
		said: [
			/^Token exchange request failed\./,
			/^OpenAI Codex token exchange failed \(\d+\)/,
			/^OpenAI OAuth token request failed \(\d+\)/,
			/^OpenRouter OAuth key exchange failed \(HTTP \d+\)/,
			/^Radius OAuth token request failed(?=: |$)/,
			/^Meta API key mint failed with status \d+/,
			/^OpenAI Codex device code request failed with status \d+/,
			/^OpenAI Codex device auth failed with status \d+/,
			/^Kimi Code device authorization failed with status \d+/,
			/^Kimi Code device token request failed with status \d+/,
			/^Kimi Code device token request failed \(status \d+\)/,
			/^Meta device authorization failed with status \d+/,
			/^Meta device token request failed with status \d+/,
			/^Radius OAuth device authorization failed(?=: |$)/,
			/^Could not load Radius OAuth config from \S+: \d{3}(?= |$)/,
			/^xAI OAuth device (authorization|token polling) failed \(HTTP \d+\)/,
			/^Device flow failed: [a-z_]+(?=: |$)/,
			// GitHub's answers, as Copilot's requests throw them: the status, its reason phrase (GitHub's: only the status
			// is kept), then the body.
			/^\d{3}(?=(?: [A-Za-z' -]*)?: |$)/,
		],
		as: (provider) => messages.message("notCompleted", provider),
		detail: "shown",
		retry: "choose",
	},
	{
		said: [
			// The error's code (ChatGPT's), or the provider's own words up to the description the browser brought back.
			/^ChatGPT authorization failed: [a-z_]+/,
			/^(Anthropic|OpenAI|OpenRouter|Radius) authorization failed(?=: |$)/,
		],
		as: (provider) => messages.message("refused", provider),
		detail: "shown",
		retry: "choose",
	},
	{
		said: [
			// The response pi-ai serializes after these words (a token endpoint's among them) stays on the server.
			/^Invalid OpenAI Codex device code response(?=: |$)/,
			/^Invalid OpenAI Codex device auth token response(?=: |$)/,
			/^Invalid Kimi Code device authorization response(?=: |$)/,
			/^Invalid Meta device authorization response(?=: |$)/,
			// The operation is the sign-in's: Codex's code exchange, Kimi's device poll.
			/^OpenAI Codex token exchange response missing fields(?=: |$)/,
			/^Kimi Code token poll response missing fields(?=: |$)/,
			/^Token exchange returned invalid JSON\./,
			/^Invalid xAI OAuth response field: [a-z_]+$/,
			/^xAI OAuth returned invalid JSON \(HTTP \d+\)$/,
			/^Invalid Radius OAuth config from https?:\/\/\S+$/,
			/^OpenAI OAuth token response has invalid [a-z_]+$/,
			/^OpenAI OAuth grant did not include \S+$/,
			"Invalid Copilot models response",
			"Invalid device code response",
			"Invalid device code response fields",
			"Invalid device token response",
			"Invalid Copilot token response",
			"Invalid Copilot token response fields",
			"Untrusted verification_uri in device code response",
			"Untrusted verification URI in xAI OAuth response",
			"Untrusted verification_uri in Radius OAuth device authorization response",
			"Radius OAuth device authorization response is missing required fields",
			"Failed to extract accountId from token",
			"OpenAI OAuth token response must be an object",
			"OpenAI OAuth token response did not contain an ID token",
			"OpenAI OAuth registration callback did not contain an issued client ID",
			"OpenRouter OAuth returned invalid JSON",
			'OpenRouter OAuth response carries no "key"',
		],
		as: (provider) => messages.message("notUnderstood", provider),
		detail: "shown",
		retry: "choose",
	},
	// Node's own text for a request that reached no server (pi-ai's fetch).
	{
		said: ["fetch failed"],
		as: (provider) => messages.message("unreachable", provider),
		detail: "shown",
		retry: "choose",
	},
	// The providers' adapter's for a pi-ai failure no rule takes, with the status it held (`signInFailure`).
	{
		said: [/^HTTP [1-5]\d\d$/],
		as: () => messages.message("failed"),
		detail: "shown",
		retry: "choose",
	},
];

/** Question `said` in the person's words, asked for `provider`; `undefined`: show it as the flow said it. */
export function questionOf(said: string, provider: string): MessageData | undefined {
	return ruleOf(QUESTIONS, said)?.as(provider);
}

/** The placeholder question `said` shows: the flow's own (`theirs`) unless its rule leaves a technical one out. */
export function placeholderOf(said: string, theirs: string | undefined): string | undefined {
	const rule = ruleOf(QUESTIONS, said);
	return rule === undefined || rule.placeholder === "theirs" ? theirs : undefined;
}

/** Choice `said` in the person's words; `undefined`: show it as the flow said it. */
export function optionOf(said: string): MessageData | undefined {
	return ruleOf(OPTIONS, said)?.as();
}

/**
 * Note `said` in the person's words, told for `provider`: its message, `hidden` for one that only repeats the step
 * above it, `undefined` to show it as the flow said it.
 */
export function noteOf(said: string, provider: string): MessageData | "hidden" | undefined {
	const rule = ruleOf(NOTES, said);
	if (rule === undefined) return undefined;
	return rule.as === "hidden" ? "hidden" : rule.as(provider);
}

/** What a flow that told `notes` (its addresses' instructions) asked the person to paste. */
export function pastedOf(notes: readonly string[]): Pasted {
	return notes.some((note) => ruleOf(NOTES, note)?.asks === "code") ? "code" : "address";
}

/**
 * Failure `said` in the person's words, for `provider`, after the person was asked to paste what `pasted` says (pi-ai's
 * text below it as its entry matches it, where its rule shows it); `undefined` for a text no table lists (another
 * flow's own words).
 */
export function failureOf(said: string, provider: string, pasted: Pasted): Failure | undefined {
	const found = failureEntryOf(said);
	if (found === undefined) return undefined;
	const { rule, kept } = found;
	return { message: rule.as(provider, pasted), detail: rule.detail === "shown" ? kept : undefined, retry: rule.retry };
}

/**
 * What of failure `said` may leave the server: a known failure as its entry matches it (pi-ai's words and a status or
 * an OAuth error code, never a server's body), any other as it is.
 */
export function publicText(said: string): string {
	return failureEntryOf(said)?.kept ?? said;
}

/**
 * The error a flow that ran pi-ai's login ends with when the login failed with `error`: a failure a rule takes, as its
 * entry matches it; any other (a text of pi-ai's no rule has yet, a request's or a parser's from below pi-ai) with no
 * text of its own, only the status it held (`HTTP 418`) or none at all, so the person reads "The sign-in failed." and
 * what a provider's server answered never reaches a page. A flow of its own words (the MCP server's) doesn't use it.
 */
export function signInFailure(error: unknown): Error {
	// A thrown value: an `Error` of pi-ai's, a request's, or anything a dependency throws.
	const said = error instanceof Error ? error.message.trim() : "";
	const known = failureEntryOf(said);
	if (known !== undefined) return new Error(known.kept);
	const status = STATUS.exec(said)?.[1];
	return new Error(status === undefined ? "" : `HTTP ${status}`);
}

/** Where pi-ai's texts hold an HTTP status: first (Copilot's), `status=` or `status ` or `(HTTP …)` or `(…)` after it. */
const STATUS = /(?:^|\bstatus[= ]|\(HTTP |\(status |\()([1-5]\d\d)\b/;

/** The failure rule that has `said`, and the part of it its entry matches (a whole text, or a pattern's match). */
function failureEntryOf(said: string): { readonly rule: FailureRule; readonly kept: string } | undefined {
	for (const rule of FAILURES) {
		for (const known of rule.said) {
			const kept = typeof known === "string" ? (known === said ? said : undefined) : known.exec(said)?.[0];
			if (kept !== undefined) return { rule, kept };
		}
	}
	return undefined;
}

/** The first of `rules` that has `said`, as a whole text or a pattern. */
function ruleOf<R extends { readonly said: readonly Said[] }>(rules: readonly R[], said: string): R | undefined {
	return rules.find((rule) =>
		rule.said.some((known) => (typeof known === "string" ? known === said : known.test(said))),
	);
}
