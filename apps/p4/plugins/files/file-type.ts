// The files the Files pane shows as pictures, read from their names: raster formats an `img` draws in every browser the
// page supports. Never the bytes: the download route answers every file as `application/octet-stream`, and the pane
// types an image's bytes by this table before the page decodes them. SVG is left out: it is a document, not a picture.

/** The picture types by lower-case extension. */
const IMAGE_TYPES: ReadonlyMap<string, string> = new Map([
	["png", "image/png"],
	["jpg", "image/jpeg"],
	["jpeg", "image/jpeg"],
	["gif", "image/gif"],
	["webp", "image/webp"],
	["avif", "image/avif"],
	["bmp", "image/bmp"],
	["ico", "image/x-icon"],
]);

/** The MIME type of file `name` when the pane shows it as a picture, else `undefined`. */
export function imageType(name: string): string | undefined {
	const dot = name.lastIndexOf(".");
	// A name starting with its only dot (`.png`) is a hidden file without an extension.
	return dot <= 0 ? undefined : IMAGE_TYPES.get(name.slice(dot + 1).toLowerCase());
}
