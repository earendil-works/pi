// The schemas of the capabilities a native phone app speaks (`README.md`, "Native capabilities"): what the page asks
// of the device (a haptic, the share sheet, a row of keys) and what the app gives the page (a tapped key, shared text
// and files). Apart from `schemas.ts`, which holds the core and joins these to its messages. The limits a schema can't
// say are the readers' at the end.

import { arr, bool, lit, nul, obj, opt, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { VERSION } from "./wire.ts";

/** What a haptic feels like, by Apple's names: a selection's tick, an impact by weight, a notification's outcome. */
export const HapticStyle = union([
	lit("selection"),
	lit("light"),
	lit("medium"),
	lit("heavy"),
	lit("success"),
	lit("warning"),
	lit("error"),
]);

/** What a haptic feels like. */
export type HapticStyle = Static<typeof HapticStyle>;

/** The most keys a row has. */
export const KEYS_MAX = 16;

/** A key's id, the page's own: what the host names when it is tapped. */
const KeyId = str({ min: 1, max: 64 });

/**
 * A key of the row over the on-screen keyboard: `label` is its word, which assistive technology says; `symbol` an SF
 * Symbol the host draws instead where it knows it; `pressed`, a sticky key held now (Ctrl); `repeats`, the host sends
 * the key again while a finger holds it (an arrow).
 */
export const HostKey = obj({
	id: KeyId,
	label: str({ min: 1, max: 32 }),
	symbol: opt(str({ min: 1, max: 64 })),
	pressed: opt(bool()),
	repeats: opt(bool()),
});

/** A key of the row over the on-screen keyboard. */
export type HostKey = Static<typeof HostKey>;

/** The most text a share or a compose carries. */
export const SHARED_TEXT_MAX = 100_000;

/** The most files, and bytes in all of them, a compose carries. */
export const SHARED_FILES_MAX = 20;
export const SHARED_BYTES_MAX = 8 * 1_024 * 1_024;

/** A share's own id, the host's: the same however often it sends the share, also after the app started again. */
const ShareId = str({ min: 1, max: 64 });

/** The page's messages of these capabilities (`PageMessage`). */
export const NATIVE_PAGE_MESSAGES = [
	obj({ kind: lit("haptic"), version: lit(VERSION), style: HapticStyle }),
	obj({
		kind: lit("share"),
		version: lit(VERSION),
		title: opt(str({ min: 1, max: 256 })),
		text: opt(str({ min: 1, max: SHARED_TEXT_MAX })),
		url: opt(str({ min: 1, max: 8_192, pattern: "^https?://" })),
	}),
	obj({
		kind: lit("keys"),
		version: lit(VERSION),
		items: union([nul(), arr(HostKey, { min: 1, max: KEYS_MAX })]),
	}),
	obj({ kind: lit("composed"), version: lit(VERSION), id: ShareId }),
] as const;

/** A shared file: its name, its media type (empty: unknown) and its bytes in base64. */
const SharedFile = obj({
	name: str({ min: 1, max: 255, pattern: "^(?!\\.\\.?$)[^/\\u0000]+$" }),
	type: str({ max: 255 }),
	data: str({ max: Math.ceil(SHARED_BYTES_MAX / 3) * 4, pattern: "^[A-Za-z0-9+/]*={0,2}$" }),
});

/** The host's messages of these capabilities (`HostMessage`). */
export const NATIVE_HOST_MESSAGES = [
	obj({ kind: lit("key"), version: lit(VERSION), id: KeyId }),
	obj({
		kind: lit("compose"),
		version: lit(VERSION),
		id: ShareId,
		text: opt(str({ min: 1, max: SHARED_TEXT_MAX })),
		files: opt(arr(SharedFile, { min: 1, max: SHARED_FILES_MAX })),
	}),
	obj({ kind: lit("discard"), version: lit(VERSION), id: ShareId }),
] as const;

/** A page's message of these capabilities. */
type NativePageMessage = Static<(typeof NATIVE_PAGE_MESSAGES)[number]>;

/** A host's message of these capabilities. */
type NativeHostMessage = Static<(typeof NATIVE_HOST_MESSAGES)[number]>;

/** Why `message`, its shape checked, still doesn't fit, or `undefined`: a share of nothing, or a key named twice. */
export function nativePageFault(message: NativePageMessage): string | undefined {
	switch (message.kind) {
		case "share":
			return message.text === undefined && message.url === undefined ? "a share of neither text nor url" : undefined;
		case "keys":
			return repeated(message.items ?? []);
		default:
			return undefined;
	}
}

/** Why `message`, its shape checked, still doesn't fit, or `undefined`: a compose of nothing, or of too much. */
export function nativeHostFault(message: NativeHostMessage): string | undefined {
	if (message.kind !== "compose") return undefined;
	const { text, files = [] } = message;
	if (text === undefined && files.length === 0) return "a compose of neither text nor files";
	let bytes = 0;
	for (const { data } of files) {
		// atob accepts omitted padding but not a partial pair or a lone sextet.
		const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
		if (data.length % 4 === 1 || (padding !== 0 && data.length % 4 !== 0)) return "/files: invalid base64";
		bytes += Math.floor((data.length * 3) / 4) - padding;
	}
	return bytes > SHARED_BYTES_MAX ? `/files: ${bytes} bytes, at most ${SHARED_BYTES_MAX}` : undefined;
}

/** That an id of `items` repeats, or `undefined`. */
function repeated(items: readonly HostKey[]): string | undefined {
	const ids = new Set<string>();
	for (const { id } of items) {
		if (ids.has(id)) return `/items: the id ${id} repeats`;
		ids.add(id);
	}
	return undefined;
}
