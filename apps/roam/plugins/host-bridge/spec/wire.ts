// The wire's constants and code-point counting (`spec/README.md`), apart from the schemas, so the signed-out page's
// script, which only speaks the handshake, carries no schema code.

/** The bridge's version, which every message says. */
export const VERSION = 1;

/** The envelope's channel on the framed transport (`postMessage`). */
export const CHANNEL = "pi-host";

/** The event the app dispatches on `window` with each of its messages. */
export const HOST_EVENT = "pi-host";

/** The name of the app's WebKit message handler (the macOS app; WebView2's channel has no name). */
export const HANDLER = "piHost";

/** The most capabilities a host's `hello` names. */
export const CAPABILITIES_MAX = 16;

/** The most code points a capability's name has (a lone surrogate one). */
export const CAPABILITY_NAME_MAX = 64;

/**
 * Whether `value`, whatever the other side sent, says this bridge's version (a trust boundary: a message in another
 * version is ignored quietly, before its shape is checked).
 */
export function inThisVersion(value: unknown): value is { readonly version: number } {
	// Feature detection at the trust boundary: the version is the one field every version's messages keep.
	return typeof value === "object" && value !== null && "version" in value && value.version === VERSION;
}

/**
 * Where `text`'s first `max` code points end, in UTF-16 units (a lone surrogate one code point, as JSON Schema counts):
 * at most `2 * max` of them are read, never the rest of an overlong text. A text of at most `max` units has at most
 * `max` code points: nothing is read.
 */
export function codePointsEnd(text: string, max: number): number {
	if (text.length <= max) return text.length;
	let end = 0;
	for (let count = 0; count < max && end < text.length; count++) {
		const unit = text.charCodeAt(end);
		const low = end + 1 < text.length ? text.charCodeAt(end + 1) : 0;
		// A high surrogate followed by a low one is one code point; any other unit is one too.
		end += unit >= 0xd800 && unit <= 0xdbff && low >= 0xdc00 && low <= 0xdfff ? 2 : 1;
	}
	return end;
}
