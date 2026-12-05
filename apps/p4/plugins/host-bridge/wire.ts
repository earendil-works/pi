// The host bridge's constants and bounds every message and transport uses (ERNDL-1474, sections 2 and 7), apart from
// the schemas (`bridge.ts`), so a script that only speaks the core (the signed-out page's, `signed-out.ts`) carries no
// schema code.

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
