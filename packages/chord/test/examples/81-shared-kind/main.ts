// Shared entries across plugin roots (ERNDL-1292; decision "A plugin's shared entries are imported from the plugin the
// app runs"): an app shares `kind` (`createPlugins({ shared: ["kind"] })`), so a plugin of any root imports another
// plugin's `kind.ts` by package name. Here the app's root (`app/`) has `@example/polls`, whose `kind.ts` declares the
// `Tally` contract and the kind's title; the user's root (`user/`) has `@user/counter` (serves `Tally`), `@user/board`
// (shows the title and the tally) and `@user/peek` (imports another file of polls: refused). Each importer inlines its
// own copy of the kind, and they match by name, version and fingerprint, never by object. An edit of the kind dirties
// both importers and one apply rebuilds them; the polls plugin removed, they fail naming it and keep their code.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/81-shared-kind/main.ts
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT } from "../../../src/context/index.ts";
import * as chord from "../../../src/index.ts";
import { createHost, local, str } from "../../../src/index.ts";
import { createPlugins } from "../../../src/node/plugins/index.ts";

const context = BACKGROUND_CONTEXT;

// The example edits files: it works on a copy of both roots, removed at the end.
const dir = await mkdtemp(join(tmpdir(), "chord-example-81-"));
await cp(fileURLToPath(new URL("./", import.meta.url)), dir, { recursive: true });
const app = join(dir, "app");
const user = join(dir, "user");

/** Waits until `ready()` holds (the watcher's events arrive on their own time). */
async function until(ready: () => boolean): Promise<void> {
	while (!ready()) await new Promise((resolve) => setTimeout(resolve, 10));
}

// 1. The component over two roots, sharing `kind`: `@example/polls/kind` is the loaded polls plugin's `kind.ts`.
const modules = { "@earendil-works/chord": chord };
const node = { platform: "node", hostPackages: Object.keys(modules) } as const;
const plugins = createPlugins(
	{ roots: [app, user], kinds: { server: node }, shared: ["kind"], onError: () => {} },
	context,
);
const server = createHost({ onError: () => {} });
const loaded = await plugins.load(server, { kind: "server", core: [], modules }, context);
for (const { plugin, built } of await plugins.scripts("server", context)) {
	const copied = built.kind === "script" ? built.copied.map((file) => file.slice(dir.length + 1)) : [];
	console.log(`1. ${plugin.name}: ${built.kind}, copied ${JSON.stringify(copied)}`);
}
for (const { plugin, error } of loaded.failed) console.log(`   ${plugin} left out: ${(error as Error).message}`);

// 2. Two copies of the kind, one contract: the board's `Tally` binds the counter's.
const Board = local("user.board", { version: 1, params: {}, members: { line: str() } });
const board = await server.get(Board, {}, context);
console.log("2. board:", board.line.value);

// 3. The kind changes on disk (a new title, the contract at version 2): the watcher dirties polls and both importers.
await writeFile(join(app, "polls", "title.ts"), 'export const title = "Polls v2";\n');
const kind = join(app, "polls", "kind.ts");
await writeFile(kind, (await readFile(kind, "utf8")).replace("version: 1", "version: 2"));
await until(() => plugins.state.value.dirty.length === 3);
console.log("3. dirty:", plugins.state.value.dirty);

// 4. One apply rebuilds both importers with the new kind.
const rolled = await plugins.apply([plugins.step("server", server)], context);
for (const { hosts } of rolled.steps) {
	for (const host of hosts) if (host.kind === "reloaded") console.log("4. changed:", host.report.plugins.changed);
}
await until(() => board.line.value.startsWith("Polls v2"));
console.log("   board:", board.line.value);

// 5. The polls plugin goes (its package.json removed): the next build builds its importers again, unnamed; they fail
//    naming it, keep their loaded code and stay dirty.
await rm(join(app, "polls", "package.json"));
const built = await plugins.build(["@example/polls"], context);
for (const facet of built.facets) {
	if (facet.kind === "failed") console.log(`5. ${facet.plugin}: ${facet.errors.join("; ")}`);
}
await plugins.rollout([plugins.step("server", server)], built, context);
console.log("   board:", board.line.value, "| dirty:", plugins.state.value.dirty);

await server.close(context);
plugins.close();
await rm(dir, { recursive: true, force: true });
