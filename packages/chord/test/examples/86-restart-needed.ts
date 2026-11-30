// A base change asks for a restart (decision "A base change answers restart needed"): a client surface's base bundle
// (the page's start code, the app's API, Chord, React) is built once, after the server starts, and an apply never
// rebuilds it. The app records the files the base read (`plugins.watchBase`); an edit of one is named in `base`, the
// plugins component's marks (a page that follows them shows the files live, and following reads nothing: the list is
// what the watcher's comparisons found), and `plugins.changedBase` names the changed files after a sweep of its own,
// which an app answers as "restart needed" (the app kit's `applyChanges` does). A restart builds the new base, and
// pages start over on it. Meanwhile the scripts object every page holds shows where the surface stands: `building`
// until its first set, then `built` with the set.
// Run from packages/chord (the base builds in a child process that loads Chord's built files: `npm run build` first):
//   node --conditions=source --experimental-strip-types test/examples/86-restart-needed.ts
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { BACKGROUND_CONTEXT } from "../../src/context/index.ts";
import { hostKind } from "../../src/contracts/index.ts";
import { createHost } from "../../src/host/index.ts";
import { WebScripts } from "../../src/index.ts";
import { createPlugins } from "../../src/node/plugins/index.ts";
import { webSurface } from "../../src/node/surfaces/index.ts";

const context = BACKGROUND_CONTEXT;
type Principal = { readonly kind: "server" };

// 1. A server with the web surface: the page's entry imports a module of the app's own code.
const dir = await realpath(await mkdtemp(join(tmpdir(), "chord-example-84-")));
await mkdir(join(dir, "plugins"));
await writeFile(join(dir, "greeting.ts"), 'export const greeting = "hello";\n');
await writeFile(join(dir, "main.ts"), 'import { greeting } from "./greeting.ts";\nconsole.log(greeting);\n');
const server = createHost<Principal>({
	address: hostKind("server")(),
	principal: { kind: "server" },
	onError: () => {},
});
const plugins = createPlugins(
	{ roots: [join(dir, "plugins")], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
	context,
);
const web = webSurface<Principal>({ plugins, entry: join(dir, "main.ts"), routes: false }, context);
await server.load([{ name: "chord.web", facet: web.facet }], context);

// 2. A page's view of the scripts object: building at first, then the set the surface published (no push: the
// object follows the surface's state, so a page holding it during the build gets the set when it lands).
const scripts = await server.get(WebScripts, {}, context);
const shown = (): string => {
	const state = scripts.scripts.value;
	return state.kind === "built" ? `built, base ${state.set.base}` : state.kind;
};
console.log("1. before the first build:", shown());
const built = await web.build();
if (built.kind === "failed") throw built.error;
await new Promise((resolve) => setTimeout(resolve, 0));
console.log("2. after it:", shown());

// 3. The app records what the base read; nothing differs yet. A page following the marks (here a watch) is told each
// time the list changes.
await plugins.watchBase(built.inputs);
const named = (files: readonly string[]) => files.map((path) => relative(dir, path));
console.log("3. recorded:", JSON.stringify({ base: named(plugins.state.value.base) }));
const marks = await plugins.state.watch(context);
// The marks change for plugins too (an apply's discovery and builds); `base` stays the same array until a base file's
// comparison changes the list, so a follower on the same host tells a change of the list by identity. One over a link
// (a page) gets a new array with every frame: it compares the files.
let seen = marks.value.base;
marks.start(async (call) => {
	if (call.kind !== "value" || call.value.base === seen) return;
	seen = call.value.base;
	console.log("   the follower sees:", JSON.stringify({ base: named(seen) }));
});

// 4. An edit of a file the base read: its event's comparison names it in `base`, and `changedBase` (after its sweep)
// gives the same files.
await writeFile(join(dir, "greeting.ts"), 'export const greeting = "hello again";\n');
while (plugins.state.value.base.length === 0) await new Promise((resolve) => setTimeout(resolve, 20));
const changed = await plugins.changedBase(context);
console.log("4. after the edit:", JSON.stringify({ restartNeeded: named(changed) }));

// 5. An apply rolls out plugins only: the page keeps its base until the server restarts.
await plugins.apply([web.step("web")], context);
console.log("5. after an apply:", shown() === `built, base ${built.base}` ? "the same base" : "another base");

// 6. Reverting the edit empties the list: the running base read these bytes.
await writeFile(join(dir, "greeting.ts"), 'export const greeting = "hello";\n');
while (plugins.state.value.base.length > 0) await new Promise((resolve) => setTimeout(resolve, 20));
console.log("6. after the revert:", JSON.stringify({ restartNeeded: await plugins.changedBase(context) }));

await marks.stop();
scripts.release();
web.close();
await server.close(context);
plugins.close();
await rm(dir, { recursive: true, force: true });
