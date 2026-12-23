// A plugin root of 401 folders beside Pi Roam's own plugins (`// roam-test: server plugins/chrome/test/plugins-root-many.ts`),
// more than the Plugins page's object gives in two windows: each off, so none is built; the last one is acme.last.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ComponentServer } from "../../../test/component-server.ts";
import { overRoot, pluginsRoot } from "./plugins-root.ts";
import { manifest, SERVER } from "./plugins-root-files.ts";

export async function server(): Promise<ComponentServer> {
	const over = await overRoot();
	const folders = Array.from({ length: 401 }, (_, n) => (n === 400 ? "zz-last" : `zy-${String(n).padStart(3, "0")}`));
	await Promise.all(
		folders.map(async (folder) => {
			const name = folder === "zz-last" ? "acme.last" : `acme.${folder}`;
			await mkdir(join(pluginsRoot(), folder));
			await writeFile(join(pluginsRoot(), folder, "plugin.json"), manifest(folder, { name, default: "off" }));
			await writeFile(join(pluginsRoot(), folder, "server.ts"), SERVER);
		}),
	);
	return over;
}
