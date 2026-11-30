/**
 * An error's own words, read for a person. What reaches the chat as an error's text is whatever the provider's client
 * threw: often an HTTP status followed by the response's JSON body
 * (`429 {"type":"error","error":{"type":"rate_limit_error","message":"…"},"request_id":"req_…"}`), sometimes a bare
 * word of the network layer ("fetch failed", "terminated"). This takes such a text apart: the sentence meant for
 * reading, and the codes (status, kind, request ID) that say exactly what it was, for looking it up or reporting it.
 * A text it does not recognise is the message as it is.
 *
 * It reads the text's structure, never its meaning: what kind of error it is, is the provider's to say, in its own
 * sentence. Every provider words and codes its errors differently, and telling the kinds apart is the provider
 * layer's work (pi-ai), where the response still has its status and body. The chat takes from there the one kind
 * that layer does determine and acts on, a context that is too long (error-detail.tsx).
 */
export type ErrorWords = {
	/** The provider's message, or the text itself. */
	readonly message: string;
	/** Whether `message` is words meant for reading; false for a text that is only data (JSON without a message). */
	readonly readable: boolean;
	/** The status, the provider's name for the error and the request's ID, as far as the text has them apart. */
	readonly codes: readonly string[];
};

/**
 * What the network layer says in a word, said in a sentence. These are not a provider's words but the server's own
 * runtime's, the same whoever was being called.
 */
const TERSE: Readonly<Record<string, string>> = {
	"fetch failed": "The provider could not be reached",
	terminated: "The connection to the provider was cut off",
};

const text = (value: unknown): string | undefined =>
	typeof value === "string" && value.trim() ? value.trim() : typeof value === "number" ? String(value) : undefined;

const record = (value: unknown): Record<string, unknown> | undefined =>
	value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;

/** The JSON object in `value`, from its first brace to its last, if that is one. */
function body(value: string): Record<string, unknown> | undefined {
	const start = value.indexOf("{");
	const end = value.lastIndexOf("}");
	if (start < 0 || end <= start) return undefined;
	try {
		return record(JSON.parse(value.slice(start, end + 1)));
	} catch {
		return undefined;
	}
}

export function errorWords(raw: string): ErrorWords {
	const whole = raw.trim();
	const terse = TERSE[whole.toLowerCase()];
	if (terse) return { message: terse, readable: true, codes: [whole] };
	// A leading HTTP status before a body ("429 {…}", "400: {…}").
	const status = /^([1-5]\d\d)\b[\s:]*(?=\{)/.exec(whole);
	const parsed = body(status ? whole.slice(status[0].length) : whole);
	// No body: the text is the message as it is, its status with it ("503 Service Unavailable: …"). Data that is not
	// an object with a message (a brace without sense) is not for reading.
	if (!parsed) return { message: whole, readable: !/^[{[]/.test(whole), codes: [] };
	// The shapes providers use: `{error: {message, type | code | status}}`, `{message, type}`, `{error: "…"}`,
	// `{detail: "…"}`.
	const inner = record(parsed.error) ?? parsed;
	const message = text(inner.message) ?? text(parsed.message) ?? text(parsed.error) ?? text(parsed.detail);
	if (!message) return { message: whole, readable: false, codes: [] };
	// The provider's name for the error: a word, not the number some put in `code` (that is the status).
	const kind =
		text(inner.type) ?? (typeof inner.code === "string" ? text(inner.code) : undefined) ?? text(inner.status);
	const request = text(parsed.request_id) ?? text(parsed.requestId);
	const codes = [status?.[1] ?? (typeof inner.code === "number" ? String(inner.code) : undefined), kind, request];
	return {
		message,
		readable: true,
		// Once each: a body's numeric code is its status.
		codes: codes.filter((code, index): code is string => code !== undefined && codes.indexOf(code) === index),
	};
}
