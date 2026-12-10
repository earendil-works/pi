// What the Files pane shows of a file as media, read from its name: a picture (raster formats an `img` draws), a sound
// or a video (formats an `audio` or `video` element plays), each with its MIME type. Never the bytes: the download route
// types these files by this table (every other file is `application/octet-stream`), and all of them are inert: an
// element decodes them, nothing runs them. SVG is left out: it is a document, not a picture.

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

/** How the pane shows file `name` as media, else `undefined`. */
export function mediaOf(name: string): Media | undefined {
	const dot = name.lastIndexOf(".");
	// A name starting with its only dot (`.png`) is a hidden file without an extension.
	return dot <= 0 ? undefined : MEDIA.get(name.slice(dot + 1).toLowerCase());
}
