// What a file is, read from its name (never the bytes), from one table of the extensions Pi knows (`KNOWN`): each with
// its MIME type and how Pi treats such a file. Media (`mediaOf`): a picture (raster formats an `img` draws), a sound or
// a video (formats an `audio` or `video` element plays), all of them inert: an element decodes them, nothing runs them.
// A page (`isPage`): HTML, which the page route serves into a sandboxed frame. Every other known file is only named (an
// SVG is a document that runs scripts, not a picture: never drawn as one). Every known extension's MIME type is the
// plugin's contribution to `FileTypes` (`KNOWN_TYPES`), on the server and the page, where a name's type is read
// (`typeIn`). And its extension (`extensionOf`, which viewers and types are found by).

import type { TableItem } from "@earendil-works/pi-roam/v1";
import type { FileType } from "./contract.ts";

/** A file shown as media: its element and its MIME type. */
export type Media = { readonly kind: "image" | "audio" | "video"; readonly type: string };

/** How Pi treats a known file: as media of a kind, as a page, or only by its name. */
type Treated = Media["kind"] | "page" | "named";

/** The extensions Pi knows, lower case: each one's MIME type and how Pi treats such a file. */
const KNOWN: ReadonlyMap<string, { readonly type: string; readonly as: Treated }> = new Map(
	(
		[
			["png", "image/png", "image"],
			["jpg", "image/jpeg", "image"],
			["jpeg", "image/jpeg", "image"],
			["gif", "image/gif", "image"],
			["webp", "image/webp", "image"],
			["avif", "image/avif", "image"],
			["bmp", "image/bmp", "image"],
			["ico", "image/x-icon", "image"],
			["mp3", "audio/mpeg", "audio"],
			["m4a", "audio/mp4", "audio"],
			["aac", "audio/aac", "audio"],
			["wav", "audio/wav", "audio"],
			["flac", "audio/flac", "audio"],
			["ogg", "audio/ogg", "audio"],
			["oga", "audio/ogg", "audio"],
			["opus", "audio/ogg", "audio"],
			["mp4", "video/mp4", "video"],
			["m4v", "video/mp4", "video"],
			["mov", "video/quicktime", "video"],
			["webm", "video/webm", "video"],
			["ogv", "video/ogg", "video"],
			["html", "text/html", "page"],
			["htm", "text/html", "page"],
			["svg", "image/svg+xml", "named"],
			["pdf", "application/pdf", "named"],
			["css", "text/css", "named"],
			["js", "text/javascript", "named"],
			["mjs", "text/javascript", "named"],
			["json", "application/json", "named"],
			["md", "text/markdown", "named"],
			["markdown", "text/markdown", "named"],
			["txt", "text/plain", "named"],
			["csv", "text/csv", "named"],
			["xml", "application/xml", "named"],
			["yaml", "application/yaml", "named"],
			["yml", "application/yaml", "named"],
			["toml", "application/toml", "named"],
			["zip", "application/zip", "named"],
			["gz", "application/gzip", "named"],
			["tar", "application/x-tar", "named"],
			["wasm", "application/wasm", "named"],
		] as const
	).map(([extension, type, as]) => [extension, { type, as }]),
);

/** How file `name` shows as media, else `undefined`. */
export function mediaOf(name: string): Media | undefined {
	const known = knownOf(name);
	if (known === undefined) return undefined;
	const { type, as } = known;
	return as === "image" || as === "audio" || as === "video" ? { kind: as, type } : undefined;
}

/** The extensions of media of kind `kind` (the viewers list them). */
export function mediaExtensions(kind: Media["kind"]): readonly string[] {
	return extensionsTreated(kind);
}

/** The extensions of HTML pages. */
export const PAGE_EXTENSIONS: readonly string[] = extensionsTreated("page");

/** Whether file `name` is an HTML page. */
export function isPage(name: string): boolean {
	return knownOf(name)?.as === "page";
}

/** Every known extension with its MIME type: what the plugin adds to `FileTypes`. */
export const KNOWN_TYPES: readonly FileType[] = [...KNOWN].map(([extension, { type }]) => ({ extension, type }));

/** The MIME type file `name`'s extension says by `types` (`FileTypes`' value), else `undefined`. */
export function typeIn(types: ReadonlyMap<string, TableItem<FileType>> | undefined, name: string): string | undefined {
	const extension = extensionOf(name);
	return extension === undefined ? undefined : types?.get(extension)?.value.type;
}

/** What `KNOWN` says of file `name`'s extension. */
function knownOf(name: string): { readonly type: string; readonly as: Treated } | undefined {
	const extension = extensionOf(name);
	return extension === undefined ? undefined : KNOWN.get(extension);
}

/** The extensions of the files Pi treats as `as`, in `KNOWN`'s order. */
function extensionsTreated(as: Treated): readonly string[] {
	return [...KNOWN].flatMap(([extension, known]) => (known.as === as ? [extension] : []));
}

/** File `name`'s extension, lower case without its dot; `undefined` for a name without one. */
export function extensionOf(name: string): string | undefined {
	const dot = name.lastIndexOf(".");
	// A name starting with its only dot (`.png`) is a hidden file without an extension.
	return dot <= 0 ? undefined : name.slice(dot + 1).toLowerCase();
}
