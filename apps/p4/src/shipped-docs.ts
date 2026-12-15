// The base's docs agents read (`pi:<topic>`, the docs plugin's): the overview, the plugin author's guides, the guides
// they link and the API reference, shipped in p4's package (`package.json` `files`), read through the plugin-file
// reader at p4's own folder. A topic not in the list is refused before any file is touched.

import type { Context } from "@earendil-works/chord/context";
import type { PluginText } from "./api/v1/shared/plugin-manifest.ts";
import { ROOT } from "./install.ts";
import { type FileStat, folderLocation, type PluginLocation, readPluginFile, statPluginFile } from "./plugin-files.ts";

/** A shipped doc: its topic, its file in p4's package, whether it may be read whole (else by section only). */
export type ShippedDoc = { readonly topic: string; readonly file: string; readonly whole: boolean };

/**
 * The base's docs agents read (`pi:<topic>`), in reading order: the overview, the guide to writing a plugin, the guides
 * it links, the API reference. The large references (things, sessions, the target API) are read by section only.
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
	{ topic: "things", file: "docs/things.md", whole: false },
	{ topic: "sessions", file: "docs/sessions.md", whole: false },
	{ topic: "target-api", file: "docs/target-api.md", whole: false },
];

/** p4's package folder as the reader's location (`docs/t.md` is topic `t`), its real path resolved at the first read. */
let packageLocation: Promise<PluginLocation> | undefined;

/** The answer for a topic not in the list. */
const NONE = { kind: "none" } as const;

/** Shipped doc `topic`'s metadata (`none` for a topic not in `SHIPPED_DOCS`). */
export function statShippedDoc(topic: string, context: Context): Promise<FileStat> {
	if (!shipped(topic)) return Promise.resolve(NONE);
	return packageFolder().then((location) => statPluginFile(location, { kind: "topic", topic }, context));
}

/** Shipped doc `topic`'s text, whole or its first `head` bytes (`none` for a topic not in `SHIPPED_DOCS`). */
export function readShippedDoc(topic: string, context: Context, head?: number): Promise<PluginText> {
	if (!shipped(topic)) return Promise.resolve(NONE);
	return packageFolder().then((location) => readPluginFile(location, { kind: "topic", topic }, context, head));
}

/** p4's package folder as the reader's location, made once. */
function packageFolder(): Promise<PluginLocation> {
	packageLocation ??= folderLocation(ROOT);
	return packageLocation;
}

/** Whether `topic` is one of `SHIPPED_DOCS`. */
function shipped(topic: string): boolean {
	return SHIPPED_DOCS.some((doc) => doc.topic === topic);
}
