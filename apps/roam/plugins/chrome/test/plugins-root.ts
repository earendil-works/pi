// The plugins the Plugins app's component tests find (`// roam-test: server plugins/chrome/test/plugins-root.ts`): a shared
// root of this user's Pis, the case's server's own, written before the server starts, which loads what loads of it. A
// case changes it, and adds to it before an apply, through `plugins-case.node.ts`. Each case has a server of its own.
//
// - `polls` (acme.polls 1.2.0): a README, a CHANGELOG, two topics, an icon Pi doesn't know, and it needs pi.files;
// - `folders` (acme.folders), and `finder` (acme.finder), which needs it;
// - `off` (acme.off): off by its manifest's default; `lost` (acme.lost), off too, which needs a plugin that isn't there;
// - `tally` (acme.tally), which a case may shadow with a copy in the Pi's own root;
// - `broken`: refused, its manifest naming no version.

import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ComponentServer } from "../../../test/component-server.ts";
import { manifest, SERVER } from "./plugins-root-files.ts";

/** Polls' page facet, which names what a case's page errors are found by (`pageErrors`). */
const WEB = [
	'import { defineFacet } from "@earendil-works/pi-roam/v1";',
	"function List(words) {",
	'	return [words, "polls first place"];',
	"}",
	"function Row(words) {",
	'	return [words, "polls second place"];',
	"}",
	"export default defineFacet(() => {",
	"	Object.assign(globalThis, { pollsParts: [List, Row] });",
	"});",
].join("\n");

/** Every file of the root, by its path. */
const FILES: Readonly<Record<string, string>> = {
	"polls/plugin.json": manifest("polls", { icon: "nope", requires: ["pi.files"] }),
	"polls/server.ts": SERVER,
	"polls/web.tsx": WEB,
	"polls/README.md": "# Polls\n\nVotes in a *workspace*.\n",
	"polls/CHANGELOG.md": "# Changelog\n\n## [1.2.0]\n\n- Faster\n",
	"polls/docs/getting-started.md": "Topic getting-started\n",
	"polls/docs/votes.md": "Topic votes\n",
	"folders/plugin.json": manifest("folders"),
	"folders/server.ts": SERVER,
	"finder/plugin.json": manifest("finder", { requires: ["acme.folders"] }),
	"finder/server.ts": SERVER,
	"off/plugin.json": manifest("off", { default: "off" }),
	"off/server.ts": SERVER,
	"lost/plugin.json": manifest("lost", { default: "off", requires: ["acme.gone"] }),
	"lost/server.ts": SERVER,
	"tally/plugin.json": manifest("tally"),
	"tally/server.ts": SERVER,
	"broken/plugin.json": manifest("broken", { version: undefined }),
	"broken/server.ts": SERVER,
};

let latest: string | undefined;

/** What a case did to this process, undone as its server closes, however the case ended. */
const undoing = new Set<() => Promise<void> | void>();

/** Has `undo` run as the case's server closes. */
export function undoneAtClose(undo: () => Promise<void> | void): void {
	undoing.add(undo);
}

/** The root of the server that started last: the case's. */
export function pluginsRoot(): string {
	if (latest === undefined) throw new Error("pluginsRoot: no server of this file starts with plugins-root.ts");
	return latest;
}

/** A server over a root of its own; `options` more of its options. */
export async function overRoot(options: ComponentServer["options"] = {}): Promise<ComponentServer> {
	const root = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-plugins-root-")));
	for (const [path, text] of Object.entries(FILES)) {
		await mkdir(dirname(join(root, path)), { recursive: true });
		await writeFile(join(root, path), text);
	}
	latest = root;
	const close = async () => {
		for (const undo of undoing) await undo();
		undoing.clear();
		await rm(root, { recursive: true, force: true });
	};
	return { options: { ...options, sharedRoot: root }, close };
}

export const server = (): Promise<ComponentServer> => overRoot();
