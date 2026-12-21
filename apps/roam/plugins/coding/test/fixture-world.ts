// The coding app's views over their fixtures in a browser (`fixture-page.tsx`): a test server on a copy of the
// built-in plugins (their tests left behind) with a page plugin `coding-fixtures` beside them, whose one facet is the
// fixture page, so it reads the coding plugin's models and fixtures by path, as the built-ins import each other (they
// aren't `/v1/web`'s: a coding text or rule stays a plugin's, reloaded with it). Signed in as the machine's owner;
// Home and the chrome left out, so the page is the fixture page alone.

import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner as machineOwner, type OpenedPage, openPage, type Viewport } from "@earendil-works/pi-roam/v1/testing";

/** The built-in plugins' folder. */
const PLUGINS = fileURLToPath(new URL("../../", import.meta.url));

/** The fixture page, the one test file the copy keeps (its path in the built-ins). */
const PAGE = join("coding", "test", "fixture-page.tsx");

/** A page of the coding fixtures' views at `viewport` (see the file's head); `close` removes the copy too. */
export async function fixturePage(viewport: Viewport): Promise<OpenedPage> {
	const dir = await mkdtemp(join(tmpdir(), "pi-roam-coding-fixtures-"));
	const builtIn = join(dir, "built-in");
	try {
		await cp(PLUGINS, builtIn, { recursive: true, filter: (source) => kept(relative(PLUGINS, source)) });
		await mkdir(join(builtIn, "coding-fixtures"));
		await writeFile(
			join(builtIn, "coding-fixtures", "plugin.json"),
			JSON.stringify({
				name: "pi.coding-fixtures",
				title: "Coding fixtures",
				description: "The coding views' fixtures.",
			}),
		);
		await writeFile(
			join(builtIn, "coding-fixtures", "web.tsx"),
			'export { default } from "../coding/test/fixture-page.tsx";\n',
		);
		const page = await openPage(
			{
				plugins: [],
				builtIn,
				leaveOut: ["chrome", "home", "onboarding"],
				viewport,
				as: async (server, ctx) =>
					({ kind: "person", person: (await machineOwner(server, ctx)).person, name: "Anna" }) as const,
			},
			context,
		);
		return { ...page, close: (ctx) => page.close(ctx).finally(() => rm(dir, { recursive: true, force: true })) };
	} catch (error) {
		await rm(dir, { recursive: true, force: true });
		throw error;
	}
}

/** Whether the copy takes the built-ins' file at `path`: all but the tests; the fixture page and its folder kept. */
function kept(path: string): boolean {
	const parts = path.split(sep);
	const test = parts.indexOf("test");
	if (test === -1) return true;
	return PAGE === path || (parts.length === test + 1 && path === join("coding", "test"));
}
