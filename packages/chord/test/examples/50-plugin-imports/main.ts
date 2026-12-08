// Imports between plugins (slice 12 §2, §3; decisions "Contracts come from where the plugin's code came from", "A plugin
// is a folder of a repository"). A plugin carries the contract it was written against: plugins of one root import each
// other's files, and the files of a repository outside any plugin, by relative path, copied into the importer's
// script; a plugin of another repository takes them as a dependency pinned by an npm version or a git ref, inlined at
// the installed commit. Here: the app's root (`plugins/`, required), one repository whose `package.json` lists notes,
// search (its server facet using notes' shared contract, its web facet notes' web file) and peek (a server facet
// copying the repository's `shared/format.ts` and notes' web file); the user's root (`user/`) with Bob's stats plugin,
// whose `@bob/words` dependency is pinned to the first commit of a local git repository (`words/` committed twice; no
// network), and reach (a relative path out of its root: refused).
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/50-plugin-imports/main.ts
import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT } from "../../../src/context/index.ts";
import { int, local, str } from "../../../src/contracts/index.ts";
import { createHost } from "../../../src/host/index.ts";
import { createPlugins } from "../../../src/node/plugins/index.ts";
import * as v3server from "../49-plugin-api/app/v3/server.ts";
import * as v3 from "../49-plugin-api/app/v3.ts";

const context = BACKGROUND_CONTEXT;

// The example installs into a plugin: it works on a copy of its directories, removed at the end.
const copy = await mkdtemp(join(tmpdir(), "chord-example-50-"));
for (const dir of ["plugins", "user", "words"]) {
	await cp(fileURLToPath(new URL(`./${dir}/`, import.meta.url)), join(copy, dir), { recursive: true });
}

// 1. `@bob/words` in its own git repository: version 1 committed, then version 2. Bob pinned the first commit.
const git = (cwd: string, ...args: string[]) =>
	execFileSync("git", ["-c", "user.email=bob@example.com", "-c", "user.name=bob", ...args], { cwd, encoding: "utf8" });
const words = join(copy, "words");
git(words, "init", "--quiet");
git(words, "add", "--all");
git(words, "commit", "--quiet", "--message", "words 1");
const pinned = git(words, "rev-parse", "HEAD").trim();
const source = await readFile(join(words, "words.ts"), "utf8");
await writeFile(join(words, "words.ts"), source.replace('VERSION = "1"', 'VERSION = "2"'));
git(words, "commit", "--quiet", "--all", "--message", "words 2");
git(copy, "clone", "--quiet", "--bare", words, join(copy, "words.git"));
const stats = join(copy, "user", "stats", "package.json");
const manifest = JSON.parse(await readFile(stats, "utf8")) as { dependencies: Record<string, string> };
manifest.dependencies["@bob/words"] = `git+file://${join(copy, "words.git")}#${pinned}`;
await writeFile(stats, JSON.stringify(manifest, null, "\t"));
console.log("1. stats depends on", manifest.dependencies["@bob/words"].replace(copy, "…"));

// 2. The component: the app's root required, the user's not; the app's API (example 49's) for both kinds.
const plugins = createPlugins(
	{
		roots: [{ path: join(copy, "plugins"), required: true }, join(copy, "user")],
		api: { name: "@acme/app", versions: ["v3"] },
		kinds: {
			server: { platform: "node", hostPackages: ["@acme/app/v3", "@acme/app/v3/server"] },
			web: { platform: "browser", hostPackages: ["@acme/app/v3", "@acme/app/v3/web"] },
		},
		onError: (error) => console.log("plugins:", error.kind),
	},
	context,
);

// 3. Bob's dependencies, installed by npm into his plugin's node_modules (a git dependency at a ref is npm's own).
await plugins.installDependencies("stats", context);

// 4. The server loads both roots. The reach plugin of the user's root fails to build: it is left out and reported
//    (a plugin of a required root failing would make the load reject).
const modules = { "@acme/app/v3": v3, "@acme/app/v3/server": v3server };
const host = createHost({ onError: () => {} });
const report = await plugins.load(host, { kind: "server", core: [], modules }, context);
for (const { plugin, error } of report.failed) {
	console.log(`2. left out ${plugin}: ${(error as Error).message.split("\n").slice(1).join("; ")}`);
}
const Search = local("acme.search", { version: 1, params: {}, members: { hits: int() } });
const Stats = local("bob.stats", { version: 1, params: {}, members: { text: str() } });
console.log("3. search hits:", (await host.get(Search, {}, context)).hits.value);
console.log("   stats:", (await host.get(Stats, {}, context)).text.value);

// 5. What the search and peek plugins' builds copied: the notes plugin's files, the repository's shared file.
const built = await plugins.build(["search", "peek"], context);
for (const facet of built.facets) {
	if (facet.kind !== "script") continue;
	const copied = facet.copied.map((file) => file.slice(copy.length + 1));
	console.log(`4. ${facet.plugin} ${facet.facet} copied: ${copied.join(", ")}`);
}

await host.close(context);
plugins.close();
await rm(copy, { recursive: true, force: true });
