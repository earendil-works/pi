// pi-ai's login texts in the person's words, on the server, each said as one of Auth's messages (`Said`).
// pi-ai keeps its English texts because the coding agent's terminal reads the same ones. A text no table lists is
// another flow's own, written for the person, and goes as the flow said it; so does the Google AI Ultra plan's notice of
// Google's Unpaid Services terms, which Google asks for at sign-in: its words stay pi-ai's.
//
// A pi-ai failure's text may carry what a provider's server answered (a token endpoint's body): for a flow whose
// failures are pi-ai's, only what `publicText` keeps reaches a page, the part its entry matches or, for a failure no
// entry has, at most its HTTP status. Entries are pi-ai's texts whole or patterns anchored on pi-ai's own words (except
// Copilot's, which start with GitHub's status line, of which only the status is kept), whose match never runs past a
// status or an OAuth error code into what a server sent after them; `test/pi-ai-sites.ts` pins each to the expression
// in pi-ai's source that makes it, and every failure pi-ai's OAuth flows can make to an entry or a reason no attempt
// meets it.

import type { Failure, Said, SaidKey } from "./contract.ts";

/** A text of pi-ai's, whole, or a pattern of the texts it makes. */
type Text = string | RegExp;

/**
 * A question's rule: pi-ai's texts and the message they become; `placeholder: "theirs"` keeps the flow's placeholder (an
 * example the person reads), else its technical one (`code#state`, a loopback address) is left out.
 */
export type QuestionRule = {
	readonly said: readonly Text[];
	readonly as: SaidKey;
	readonly placeholder?: "theirs";
};

/** A choice's rule: pi-ai's texts and the message they become. */
export type OptionRule = { readonly said: readonly Text[]; readonly as: SaidKey };

/**
 * A note's rule: pi-ai's texts and the message they become, or `hidden` for a note that only repeats the step above it;
 * `asks: "code"` for the note of a flow that asks for a code alone, not an address.
 */
export type NoteRule = {
	readonly said: readonly Text[];
	readonly as: SaidKey | "hidden";
	readonly asks?: "code";
};

/**
 * What a flow asked the person to paste: a code alone (Anthropic's copy-code sign-in), or the address the browser ended
 * on (every other flow that asks).
 */
export type Pasted = "code" | "address";

/**
 * A failure's rule: pi-ai's texts and the message they become (another after a code alone was asked for); whether the
 * page shows pi-ai's text below the message (`shown`, for whoever looks into it); and what Try again does: `same`
 * answers the flow's choice as the person did (the failure was a wrong paste or the moment's), `choose` asks again (the
 * way itself failed, or another way may work: they pick). What of pi-ai's text may leave the server is what its entry
 * matches: a whole text, or a pattern's match, which covers pi-ai's words and a status or an OAuth error code, never
 * what a server sent after them; each pattern matches its own match again, so the part the page gets maps the same.
 */
export type FailureRule = {
	readonly said: readonly Text[];
	readonly as: SaidKey;
	/** The message after the flow asked for a code alone, where it differs. */
	readonly asCode?: SaidKey;
	readonly detail: "shown" | "hidden";
	readonly retry: "same" | "choose";
};

/** The questions pi-ai's flows ask (a prompt's message). */
export const QUESTIONS: readonly QuestionRule[] = [
	{
		said: ["Select Anthropic login method:", "Select OpenAI Codex login method:", "Sign in to Radius:"],
		as: "chooseMethod",
	},
	{
		said: ["GitHub Enterprise URL/domain (blank for github.com)"],
		as: "enterpriseAddress",
		placeholder: "theirs",
	},
	{
		said: ["Paste the code Anthropic shows after you sign in:"],
		as: "pasteProviderCode",
	},
	{
		said: [
			"Complete login in your browser, or paste the authorization code / redirect URL here:",
			"Complete login in your browser, or paste the final redirect URL here:",
			"Complete sign-in in your browser, or paste the authorization code / redirect URL here:",
			"Continue in your browser. If the browser is on another machine, paste the final address from its address bar here:",
			"Continue with Google in your browser. If the browser is on another machine, paste the final URL from its address bar here:",
		],
		as: "pasteAddress",
	},
];

/** The choices of pi-ai's questions (an option's label). */
export const OPTIONS: readonly OptionRule[] = [
	{
		said: ["Browser login (default)", "Sign in with browser (recommended)"],
		as: "withBrowser",
	},
	{ said: ["Copy code login (headless)"], as: "pasteCode" },
	{
		said: ["Device code login (headless)", "Sign in with device code (when signing in from another device)"],
		as: "codeElsewhere",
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
		said: [
			"Exchanging authorization code for tokens...",
			"Exchanging authorization code for an API key...",
			"Finishing sign-in...",
		],
		as: "finishing",
	},
	{
		said: [
			/^Listening for OAuth callback on http:\/\/\S+$/,
			/^Listening for OpenRouter OAuth callback on http:\/\/\S+$/,
		],
		as: "waitingForYou",
	},
	{ said: ["Enabling models..."], as: "enablingModels" },
	{
		said: ["Enabling Meta Model API access..."],
		as: "enablingAccess",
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
		as: "olderAddress",
		asCode: "olderCode",
		detail: "hidden",
		retry: "same",
	},
	{
		said: ["Missing authorization code"],
		as: "noCodeInAddress",
		asCode: "noCode",
		detail: "hidden",
		retry: "same",
	},
	{
		said: [
			"Paste the full callback URL from the browser",
			"Missing OAuth state",
			"Expected the full address from the browser's address bar",
		],
		as: "wholeAddress",
		detail: "hidden",
		retry: "same",
	},
	{
		said: [/^The pasted callback URL must start with http:\/\/\S+$/],
		as: "otherAddress",
		detail: "hidden",
		retry: "same",
	},
	{
		said: [/^Port \d+ is in use, probably by an unfinished login in another pi session or by the Codex CLI\./],
		as: "portTaken",
		detail: "hidden",
		retry: "same",
	},
	{
		said: ["Invalid GitHub Enterprise URL/domain"],
		as: "notEnterprise",
		detail: "hidden",
		retry: "same",
	},
	{
		said: [
			"Device flow timed out after one or more slow_down responses. This is often caused by clock drift in WSL or VM environments. Please sync or restart the VM clock and try again.",
		],
		as: "clockDrift",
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
		as: "codeRanOut",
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
		as: "declined",
		detail: "hidden",
		retry: "same",
	},
	{ said: ["Login cancelled"], as: "cancelled", detail: "hidden", retry: "same" },
	// OpenRouter's is the one built-in flow whose callback server's timer ends before Auth's own deadline. A browser that
	// can't come back (a phone reaching for this Pi's loopback address) may do with another way: the person picks.
	{
		said: ["OpenRouter sign-in timed out", "OpenRouter OAuth token exchange timed out"],
		as: "slowAnswer",
		detail: "hidden",
		retry: "choose",
	},
	{
		said: [
			"OpenAI Codex device code login is not enabled for this server. Use browser login or verify the server URL.",
		],
		as: "noCodeSignIn",
		detail: "hidden",
		retry: "choose",
	},
	{
		said: [/^Meta did not issue an API key\.( Complete setup at https?:\/\/\S+)?$/],
		as: "noApiKey",
		detail: "shown",
		retry: "choose",
	},
	// Meta's text goes on to tell the coding agent's command to run; Google's says the message again.
	{
		said: [
			/^Meta session expired \(status \d+\)\./,
			"Google did not grant access to the Google AI Ultra plan. Try signing in again.",
		],
		as: "notAccepted",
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
			/^Google sign-in failed: \d{3}(?= |$)/,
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
		as: "notCompleted",
		detail: "shown",
		retry: "choose",
	},
	{
		said: [
			// The error's code (ChatGPT's), or the provider's own words up to the description the browser brought back.
			/^ChatGPT authorization failed: [a-z_]+/,
			/^(Anthropic|OpenAI|OpenRouter|Radius|Google AI Ultra plan) authorization failed(?=: |$)/,
		],
		as: "refused",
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
			"Google sign-in returned no ID token",
			"Google sign-in returned an ID token that failed validation",
			"OpenRouter OAuth returned invalid JSON",
			'OpenRouter OAuth response carries no "key"',
		],
		as: "notUnderstood",
		detail: "shown",
		retry: "choose",
	},
	// Node's own text for a request that reached no server (pi-ai's fetch).
	{
		said: ["fetch failed"],
		as: "unreachable",
		detail: "shown",
		retry: "choose",
	},
	// `publicText`'s for a pi-ai failure no rule takes, with the status it held.
	{
		said: [/^HTTP [1-5]\d\d$/],
		as: "failedTo",
		detail: "shown",
		retry: "choose",
	},
];

/** Auth's message `key` as a sign-in's text. */
export function known(key: SaidKey): Said {
	return { kind: "known", key };
}

/** Question `said` in the person's words; as the flow said it where no rule has it. */
export function questionOf(said: string): Said {
	return saidOf(ruleOf(QUESTIONS, said)?.as, said);
}

/** The placeholder question `said` shows: the flow's own (`theirs`) unless its rule leaves a technical one out. */
export function placeholderOf(said: string, theirs: string | undefined): string | undefined {
	const rule = ruleOf(QUESTIONS, said);
	return rule === undefined || rule.placeholder === "theirs" ? theirs : undefined;
}

/** Choice `said` in the person's words; as the flow said it where no rule has it. */
export function optionOf(said: string): Said {
	return saidOf(ruleOf(OPTIONS, said)?.as, said);
}

/**
 * Note `said` in the person's words, `hidden` for one that only repeats the step above it; as the flow said it where no
 * rule has it.
 */
export function noteOf(said: string): Said | "hidden" {
	const as = ruleOf(NOTES, said)?.as;
	return as === "hidden" ? "hidden" : saidOf(as, said);
}

/** What a flow that told `notes` (its addresses' instructions) asked the person to paste. */
export function pastedOf(notes: readonly string[]): Pasted {
	return notes.some((note) => ruleOf(NOTES, note)?.asks === "code") ? "code" : "address";
}

/**
 * pi-ai's failure `said` as the person reads it, after the person was asked to paste what `pasted` says: in their words,
 * pi-ai's text below it as `publicText` passes it where its rule shows it; one no rule takes as signing in to the
 * provider failing, with at most the status it held.
 */
export function piAiFailure(said: string, pasted: Pasted): Failure {
	return failureOf(publicText(said), pasted) ?? { said: known("failedTo"), retry: "choose" };
}

/**
 * Failure `said` (as `publicText` passes it) in the person's words, after the person was asked to paste what `pasted`
 * says (pi-ai's text below it as its entry matches it, where its rule shows it); `undefined` for a text no table lists.
 */
export function failureOf(said: string, pasted: Pasted): Failure | undefined {
	const found = failureEntryOf(said);
	if (found === undefined) return undefined;
	const { rule, kept } = found;
	const key = pasted === "code" ? (rule.asCode ?? rule.as) : rule.as;
	return { said: known(key), ...(rule.detail === "shown" ? { detail: kept } : {}), retry: rule.retry };
}

/**
 * What of pi-ai's failure `said` may leave the server: a failure a rule takes, as its entry matches it (pi-ai's words
 * and at most a status or an OAuth error code); any other (a text of pi-ai's no rule has yet, a request's or a parser's
 * from below pi-ai) only the HTTP status it held (`HTTP 418`) or nothing, so the person reads that signing in failed and
 * what a provider's server answered never reaches a page.
 */
export function publicText(said: string): string {
	const known = failureEntryOf(said);
	if (known !== undefined) return known.kept;
	const status = STATUS.exec(said)?.[1];
	return status === undefined ? "" : `HTTP ${status}`;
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

/** Auth's message `key` where a rule gave one, else `said` as the flow said it. */
function saidOf(key: SaidKey | undefined, said: string): Said {
	return key === undefined ? { kind: "theirs", text: said } : known(key);
}

/** The first of `rules` that has `said`, as a whole text or a pattern. */
function ruleOf<R extends { readonly said: readonly Text[] }>(rules: readonly R[], said: string): R | undefined {
	return rules.find((rule) =>
		rule.said.some((known) => (typeof known === "string" ? known === said : known.test(said))),
	);
}
