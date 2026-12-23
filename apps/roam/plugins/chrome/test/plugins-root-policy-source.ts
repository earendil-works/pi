// `plugins-root.ts` for a Pi that starts under a device policy requiring a plugin source, its own pi.json turning the
// automatic update checks off (`// roam-test: server plugins/chrome/test/plugins-root-policy-source.ts`): the plugin
// acme.given, in a git repository of the process's own.

import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ComponentServer } from "../../../test/component-server.ts";
import { folders, gitRepository, plugin } from "../../../test/plugin-sources/sources-server.ts";
import { overRoot } from "./plugins-root.ts";

let repository: Promise<{ readonly source: string }> | undefined;

export async function server(): Promise<ComponentServer> {
	repository ??= gitRepository("given", plugin("acme.given"), folders().temp);
	const dataDir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-no-checks-")));
	await writeFile(join(dataDir, "pi.json"), JSON.stringify({ plugins: { updateChecks: false } }), { mode: 0o600 });
	const { close, ...root } = await overRoot({ dataDir });
	return {
		...root,
		policy: { "pi.json": { plugins: { sources: [(await repository).source] } } },
		close: async () => {
			await close?.();
			await rm(dataDir, { recursive: true, force: true });
		},
	};
}
