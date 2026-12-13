// Checks p4's own stored definitions against their committed files (data.md, "The repo check"): the base's
// (`src/things/stored.json`), every built-in plugin's and every recipe's (`stored.json` in each plugin's folder), as
// `p4 stored` checks a plugin repository, all of them together (a definition two of them declare fails in both). With
// `--write`, adds the declared versions a file lacks; never changes an entry. Prints each problem and exits 1 on any.
// Run: npm run check:stored (in apps/p4), or npm run check:stored -- --write

import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { PLUGINS, ROOT } from "../src/install.ts";
import {
	baseStored,
	checkedStored,
	type PluginStored,
	reportStored,
	repositoryStored,
	writtenStored,
} from "../src/stored-check.ts";

const { values } = parseArgs({ options: { write: { type: "boolean" } } });
const recipes = join(ROOT, "docs", "recipes");
const items: PluginStored[] = [await baseStored(), ...(await repositoryStored(PLUGINS, context))];
// A recipe is a plugin (its `plugin.ts`) or server code a recipe shows (`rc-ops`).
for (const recipe of await readdir(recipes, { withFileTypes: true })) {
	const dir = join(recipes, recipe.name);
	if (recipe.isDirectory() && (await readdir(dir)).includes("plugin.ts"))
		items.push(...(await repositoryStored(dir, context)));
}
reportStored(values.write === true ? await writtenStored(items) : checkedStored(items));
