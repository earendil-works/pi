// What the docs plugin's own facets share: the docs object on the server that the agents' docs tools call (`Docs`),
// and the shapes of its answers. Not in a contract: only the plugin's own worker facet holds it.

import {
	arr,
	type Brand,
	bool,
	int,
	lit,
	MANIFEST_BOUNDS,
	method,
	obj,
	opt,
	PluginName,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { PluginEntryState } from "@earendil-works/pi-roam/v1/control";
import { docsPlugin } from "./plugin.ts";

/** A doc's id: a plugin's name (its README), `<name>:<topic>` (a file of its `docs/`), or `pi:<topic>` (the base's). */
export type DocId = Brand<string, "pi.docs.doc">;

/** A doc's id (see `DocId`). */
export const DocId = str<DocId>();

/** The longest id the listing can mint: a plugin's name (the manifest's bound), a colon, a file's name (255). */
export const DOC_ID_MAX = MANIFEST_BOUNDS.name + 1 + 255;

/** A section argument as typed: a key or a heading's text (a longer heading is read by its key). */
export const SECTION_ARG_MAX = 1000;

/**
 * A doc as listed: its id, title (the `# ` heading on its first non-blank line, else its id), summary (the paragraph after the title, at most
 * `SUMMARY_CHARS`), size in tokens (bytes / 3.5), whether it may be read whole (else by section only), and its file
 * on the server's machine (only for agents with Work on This device); or why it can't be read.
 */
export const DocRow = union([
	obj({
		kind: lit("doc"),
		doc: DocId,
		title: str(),
		summary: str(),
		tokens: int(),
		whole: bool(),
		path: opt(str()),
	}),
	obj({ kind: lit("unreadable"), doc: DocId, why: str() }),
]);

/** A doc as listed (see `DocRow`). */
export type DocRow = Static<typeof DocRow>;

/**
 * A plugin as the docs list it: its manifest's name, title and description, how it stands on the Plugins page (a
 * chosen plugin: on, off or on its way, never refused or shadowed), its folder (only with Work on This device), and
 * its docs: its README, then each `docs/<topic>.md` by name.
 */
export const PluginDocs = obj({
	plugin: PluginName,
	title: str(),
	description: str(),
	state: PluginEntryState,
	folder: opt(str()),
	docs: arr(DocRow),
});

/** A plugin as the docs list it (see `PluginDocs`). */
export type PluginDocs = Static<typeof PluginDocs>;

/**
 * Where Pi Roam's code is on the server's machine (`PI_ROAM_CODE`, `/v1/server`), each a folder's full path: Pi Roam's
 * package folder, the built-in plugins and the API (`src/api`, `src/web`) as source, the type declarations of Chord,
 * Durable and pi-ai, and Chord's docs.
 */
export const CodeRoot = obj({
	root: str(),
	plugins: str(),
	api: str(),
	web: str(),
	chord: str(),
	chordDocs: str(),
	durable: str(),
	ai: str(),
});

/**
 * The docs: Pi Roam's own (`pi:<topic>`), in their reading order; then every chosen plugin's, by name; and where Pi
 * Roam's code is (`root`, only for agents with Work on This device).
 */
export const DocsList = obj({ base: arr(DocRow), plugins: arr(PluginDocs), root: opt(CodeRoot) });

/** The docs listing (see `DocsList`). */
export type DocsList = Static<typeof DocsList>;

/**
 * One doc's text or one section's (`section`: the key answered); `chars` the requested span's size; with `part`, the
 * n-th of `parts` lossless pieces of the decoded text (a UTF-8 byte order mark is no text; `part` 0: the whole span,
 * asked without a part); its file only with Work.
 */
export const DocText = obj({
	kind: lit("text"),
	doc: DocId,
	title: str(),
	section: opt(str()),
	chars: int(),
	part: int(),
	parts: int(),
	text: str(),
	path: opt(str()),
});

/** One doc's text (see `DocText`). */
export type DocText = Static<typeof DocText>;

/**
 * One page of a doc's headings: each its key, level, title (at most `HEADING_CHARS`), its own text's size (`own`: to
 * the next heading of any level) and what reading its key answers (`span`).
 */
export const DocOutline = obj({
	kind: lit("outline"),
	doc: DocId,
	title: str(),
	page: int(),
	pages: int(),
	headings: arr(obj({ key: str(), level: int(), title: str(), own: int(), span: int() })),
});

/** One outline page (see `DocOutline`). */
export type DocOutline = Static<typeof DocOutline>;

/**
 * Pi Roam's docs and its plugins', for any session's agents (held by session workers only, admitted with their
 * session): `list` lists them, `read` answers one's text (or a section's, or a part of either), `outline` its headings
 * by page.
 */
export const Docs = docsPlugin.remote("docs", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: {
		list: method(obj({ prefix: opt(str({ min: 1, max: DOC_ID_MAX })) }), DocsList),
		read: method(
			obj({
				doc: str<DocId>({ min: 1, max: DOC_ID_MAX }),
				section: opt(str({ min: 1, max: SECTION_ARG_MAX })),
				part: opt(int({ min: 1 })),
			}),
			DocText,
		),
		outline: method(obj({ doc: str<DocId>({ min: 1, max: DOC_ID_MAX }), page: opt(int({ min: 1 })) }), DocOutline),
	},
});
