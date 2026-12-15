// A child of build-memo.test.ts (Astra, worker bases round 3): two web surfaces on the relative entry `./page.ts`, one
// without a memo and one with, asked to build in a directory `first`, the process moving to `second` (another
// `page.ts`) in the same turn. The memo builds a relative entry every time, and starts that build in the turn it was
// asked, so both read `first`'s page, as two surfaces without a memo do. Exits 1 when they differ.

import { mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "../../../../src/context/index.ts";
import { createPlugins } from "../../../../src/node/plugins/index.ts";
import { BuildMemo, webSurface } from "../../../../src/node/surfaces/index.ts";

const root = process.cwd();
const [first, second] = [await mkdtemp(join(root, "first-")), await mkdtemp(join(root, "second-"))];
await writeFile(join(first, "page.ts"), 'console.log("first");\n');
await writeFile(join(second, "page.ts"), 'console.log("second");\n');
const plugins = createPlugins(
	{ roots: [], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
	context,
);
const surface = (memo?: BuildMemo) =>
	webSurface({ entry: "./page.ts", plugins, ...(memo === undefined ? {} : { memo }), routes: false }, context);
const [without, withMemo] = [surface(), surface(new BuildMemo({ under: [root] }))];
try {
	process.chdir(first);
	const builds = [without.build(), withMemo.build()];
	process.chdir(second);
	const [plain, memoized] = await Promise.all(builds);
	const read = (built: typeof plain) => (built.kind === "built" ? [...built.inputs.keys()] : built.kind);
	console.log(JSON.stringify({ without: read(plain), withMemo: read(memoized) }));
	process.exitCode = JSON.stringify(read(plain)) === JSON.stringify(read(memoized)) ? 0 : 1;
} finally {
	process.chdir(root);
	without.close();
	withMemo.close();
	plugins.close();
}
