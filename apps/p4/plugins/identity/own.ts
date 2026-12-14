// What the identity plugin's own facets share: the docs object on the server that the agents' docs tools call
// (`Docs`), and the shapes of its answers. Not in a contract: only the plugin's own worker facet holds it.

import { arr, type Brand, int, method, obj, PluginPath, Server, type Static, str } from "@earendil-works/p4/v1";
import { identityPlugin } from "./plugin.ts";

/** A doc's id: its plugin's path for the plugin's `README.md`, `<plugin>:<topic>` for its `docs/<topic>.md`. */
export type DocId = Brand<string, "pi.identity.doc">;

/** A doc's id (see `DocId`). */
export const DocId = str<DocId>();

/**
 * A doc as the listing shows it: its id, its title (its first `# ` heading, else its id), its summary (the paragraph
 * right after the title; empty when none) and its size in tokens (bytes / 3.5), so a reader knows the cost first.
 */
export const DocRow = obj({ doc: DocId, title: str(), summary: str(), tokens: int() });

/** A doc as the listing shows it (see `DocRow`). */
export type DocRow = Static<typeof DocRow>;

/**
 * Where plugins live: the built-in plugins' folder (their sources, to read as examples) and the owner's (`own`: where a
 * new plugin of theirs goes, one folder each).
 */
export const PluginRoots = obj({ builtIn: str(), own: str() });

/** Where plugins live (see `PluginRoots`). */
export type PluginRoots = Static<typeof PluginRoots>;

/**
 * Every doc of the plugins the server found, in plugin order (each plugin's `README.md` first, then its topics by
 * name); the plugins with no doc; and where plugins live.
 */
export const DocsList = obj({ docs: arr(DocRow), undocumented: arr(PluginPath), roots: PluginRoots });

/** The docs listing (see `DocsList`). */
export type DocsList = Static<typeof DocsList>;

/** One doc whole: its id, its title and its Markdown text. */
export const DocText = obj({ doc: DocId, title: str(), text: str() });

/** One doc whole (see `DocText`). */
export type DocText = Static<typeof DocText>;

/**
 * Pi Roam's docs and its plugins', for any session's agents (held by session workers only): `list()` lists them,
 * `read({ doc })` answers one, refusing an id the listing has not (`invalid`).
 */
export const Docs = identityPlugin.remote("docs", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		list: method(obj({}), DocsList),
		read: method(obj({ doc: str<DocId>({ min: 1, max: 1024 }) }), DocText),
	},
});
