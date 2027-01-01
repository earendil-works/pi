// The base's docs agents read (`pi:<topic>`, the docs plugin's): the overview, the plugin author's guides, the guides
// they link, the changelog and the API reference, shipped in Pi Roam's package (`package.json` `files`), read through the plugin-file
// reader at Pi Roam's own folder. A topic not in the list is refused before any file is touched.
//
// A doc read whole is answered whole, so it keeps a plugin text's bound (`PLUGIN_TEXT_MAX`, one method answer). A
// section-only doc is never answered whole: the server reads it whole at each call and answers one section or part, so
// it is read as large as it is (the API reference is past 1 MiB), and what bounds the answer is its largest section,
// which `plugins/docs/test/doc-text.test.ts` holds under `PLUGIN_TEXT_MAX`; `test/shipped-docs.test.ts` holds every
// whole doc under it.

import type { Context } from "@earendil-works/chord/context";
import type { PluginText } from "./api/v1/shared/plugin-manifest.ts";
import { REAL_ROOT } from "./install.ts";
import {
	type FileStat,
	folderLocation,
	type PluginFile,
	type PluginTextAt,
	readOwnFile,
	readPluginFile,
	readPluginFileAt,
	statPluginFile,
} from "./plugin-files.ts";

/**
 * A shipped doc: its topic, its file in Pi Roam's package, whether it may be read whole (else by section only), and the
 * title and summary it is listed with where the file can't say them itself (else its head's: its title line and the
 * paragraph after it).
 */
export type ShippedDoc = {
	readonly topic: string;
	readonly file: string;
	readonly whole: boolean;
	readonly listed?: { readonly title: string; readonly summary: string };
};

/**
 * The base's docs agents read (`pi:<topic>`), in reading order: the overview, the guide to writing a plugin, the guides
 * it links, what each release changed, the API reference. The large references (things, sessions, the target API) are read by section only.
 */
export const SHIPPED_DOCS: readonly ShippedDoc[] = [
	{ topic: "pi-roam", file: "docs/pi-roam.md", whole: true },
	{ topic: "writing-plugins", file: "docs/writing-plugins.md", whole: true },
	{ topic: "plugins", file: "docs/plugins.md", whole: true },
	{ topic: "recipes", file: "docs/recipes.md", whole: true },
	{ topic: "names", file: "docs/names.md", whole: true },
	{ topic: "testing", file: "docs/testing.md", whole: true },
	{ topic: "data", file: "docs/data.md", whole: true },
	{ topic: "harness", file: "docs/harness.md", whole: true },
	{ topic: "page", file: "docs/page.md", whole: true },
	{ topic: "apps", file: "docs/apps.md", whole: true },
	{ topic: "ui-extension-points", file: "docs/ui-extension-points.md", whole: true },
	{
		topic: "changelog",
		file: "CHANGELOG.md",
		whole: true,
		// The release script needs the newest version's heading right below the title, so the file has no paragraph there.
		listed: {
			title: "Pi Roam's changelog",
			summary:
				"What each release of Pi Roam changed, newest first, and what broke: who is hit, what they see and what to " +
				"change, with code before and after. Read it when you update a plugin to a newer Pi Roam, or when something " +
				"stopped working after an update: Breaking Changes and Changed of every version above the one you come from. A " +
				"version is a section (`outline: true` lists them); `[Unreleased]` is what has no version yet.",
		},
	},
	{ topic: "things", file: "docs/things.md", whole: false },
	{ topic: "sessions", file: "docs/sessions.md", whole: false },
	{ topic: "target-api", file: "docs/target-api.md", whole: false },
];

/**
 * Pi Roam's package folder (its real path, resolved at the start) as the reader's location: a topic `t` is its
 * `docs/t.md`, the changelog its `CHANGELOG.md`.
 */
const PACKAGE = folderLocation(REAL_ROOT);

/** Shipped doc `doc`'s file as the reader names it. */
function fileOf({ topic, file }: ShippedDoc): PluginFile {
	return file === "CHANGELOG.md" ? { kind: "changelog" } : { kind: "topic", topic };
}

/** The answer for a topic not in the list. */
const NONE = { kind: "none" } as const;

/** Shipped doc `topic`'s metadata (`none` for a topic not in `SHIPPED_DOCS`). */
export function statShippedDoc(topic: string, context: Context): Promise<FileStat> {
	const doc = shipped(topic);
	return doc === undefined ? Promise.resolve(NONE) : statPluginFile(PACKAGE, fileOf(doc), context);
}

/**
 * Shipped doc `topic`'s text, whole (a section-only doc as large as it is) or its first `head` bytes (`none` for a
 * topic not in `SHIPPED_DOCS`).
 */
export function readShippedDoc(topic: string, context: Context, head?: number): Promise<PluginText> {
	const doc = shipped(topic);
	if (doc === undefined) return Promise.resolve(NONE);
	const file = fileOf(doc);
	if (head !== undefined || doc.whole) return readPluginFile(PACKAGE, file, context, head);
	return readOwnFile(PACKAGE, file, context).then(({ text }) => text);
}

/**
 * Shipped doc `topic`'s whole text (a section-only doc as large as it is) and the path it was read at, from one open
 * (`none` for a topic not in `SHIPPED_DOCS`).
 */
export function readShippedDocAt(topic: string, context: Context): Promise<PluginTextAt> {
	const doc = shipped(topic);
	if (doc === undefined) return Promise.resolve({ text: NONE, path: undefined });
	const file = fileOf(doc);
	return doc.whole ? readPluginFileAt(PACKAGE, file, context) : readOwnFile(PACKAGE, file, context);
}

/** The one of `SHIPPED_DOCS` with topic `topic`. */
function shipped(topic: string): ShippedDoc | undefined {
	return SHIPPED_DOCS.find((doc) => doc.topic === topic);
}
