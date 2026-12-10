// What a file is, read from its name (never the bytes): its extension (`extensionOf`, which viewers are listed by);
// media (`mediaOf`): a picture (raster formats an `img` draws), a sound or a video (formats an `audio` or `video`
// element plays), each with its MIME type, which the download route types these files by (every other file is
// `application/octet-stream`), all of them inert: an element decodes them, nothing runs them (SVG is left out: it is a
// document, not a picture), and the extensions of each kind; and a page (`isPage`): HTML, which the page route serves
// into a sandboxed frame.

/** A file shown as media: its element and its MIME type. */
export type Media = { readonly kind: "image" | "audio" | "video"; readonly type: string };

/** The media types by lower-case extension. */
const MEDIA: ReadonlyMap<string, Media> = new Map(
	(
		[
			["png", "image", "image/png"],
			["jpg", "image", "image/jpeg"],
			["jpeg", "image", "image/jpeg"],
			["gif", "image", "image/gif"],
			["webp", "image", "image/webp"],
			["avif", "image", "image/avif"],
			["bmp", "image", "image/bmp"],
			["ico", "image", "image/x-icon"],
			["mp3", "audio", "audio/mpeg"],
			["m4a", "audio", "audio/mp4"],
			["aac", "audio", "audio/aac"],
			["wav", "audio", "audio/wav"],
			["flac", "audio", "audio/flac"],
			["ogg", "audio", "audio/ogg"],
			["oga", "audio", "audio/ogg"],
			["opus", "audio", "audio/ogg"],
			["mp4", "video", "video/mp4"],
			["m4v", "video", "video/mp4"],
			["mov", "video", "video/quicktime"],
			["webm", "video", "video/webm"],
			["ogv", "video", "video/ogg"],
		] as const
	).map(([extension, kind, type]) => [extension, { kind, type }]),
);

/** How file `name` shows as media, else `undefined`. */
export function mediaOf(name: string): Media | undefined {
	const extension = extensionOf(name);
	return extension === undefined ? undefined : MEDIA.get(extension);
}

/** The extensions of media of kind `kind` (the viewers list them). */
export function mediaExtensions(kind: Media["kind"]): readonly string[] {
	return [...MEDIA].flatMap(([extension, media]) => (media.kind === kind ? [extension] : []));
}

/** The extensions of HTML pages. */
export const PAGE_EXTENSIONS: readonly string[] = ["html", "htm"];

/** Whether file `name` is an HTML page. */
export function isPage(name: string): boolean {
	const extension = extensionOf(name);
	return extension !== undefined && PAGE_EXTENSIONS.includes(extension);
}

/** File `name`'s extension, lower case without its dot; `undefined` for a name without one. */
export function extensionOf(name: string): string | undefined {
	const dot = name.lastIndexOf(".");
	// A name starting with its only dot (`.png`) is a hidden file without an extension.
	return dot <= 0 ? undefined : name.slice(dot + 1).toLowerCase();
}
