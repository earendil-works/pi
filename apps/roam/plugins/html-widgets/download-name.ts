// The name a widget's file is saved under (`pi.download`): the widget's text, made a plain file name the person can
// trust as it shows, its real extension kept.

/** The longest name, in UTF-8 bytes: within every file system's 255, with room for a browser's " (1)". */
const NAME_BYTES_MAX = 200;

/** The longest ending after the last dot that counts as an extension, the dot included. */
const EXTENSION_MAX = 17;

/** The most of a widget's text that is looked at. */
const TEXT_MAX = 4_096;

const ENCODER = new TextEncoder();

/**
 * `text` as a file name: no control, bidi or other invisible characters, no path separators nor what Windows refuses,
 * one space for any white space (a long run would push the extension out of sight), no dots or spaces around it, at
 * most `NAME_BYTES_MAX` bytes cut before its extension; `download` when nothing is left.
 */
export function downloadName(text: string): string {
	const name = text
		.slice(0, TEXT_MAX)
		.toWellFormed()
		.replace(/\p{Cf}/gu, "")
		.replace(/[\s\p{Cc}]+/gu, (run) => (/\s/.test(run) ? " " : ""))
		.replace(/[/\\:*?"<>|]/g, "_")
		.replace(/^[. ]+|[. ]+$/g, "");
	if (name === "") return "download";
	const dot = name.lastIndexOf(".");
	const extension = dot > 0 && name.length - dot <= EXTENSION_MAX ? name.slice(dot) : "";
	let room = NAME_BYTES_MAX - ENCODER.encode(extension).length;
	let base = "";
	for (const character of name.slice(0, name.length - extension.length)) {
		room -= ENCODER.encode(character).length;
		if (room < 0) break;
		base += character;
	}
	return `${base.trimEnd()}${extension}`;
}
