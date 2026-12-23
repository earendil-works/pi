// What the Plugins app's component tests do in the test process: what is in the plugin root
// (`plugins-root.ts`) changed as its owner edits it, and applied.

import { randomUUID } from "node:crypto";
import type { PathLike } from "node:fs";
import fs, { cp, mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import type { AddressInfo } from "node:net";
import { basename, dirname, join } from "node:path";
import { mock } from "node:test";
import { BACKGROUND_CONTEXT as context, type PluginPath } from "@earendil-works/pi-roam/v1";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { caseServer, owner } from "@earendil-works/pi-roam/v1/testing";
import { publishedFrame, reportPageError } from "../../../test/page-errors-report.ts";
import { gitRepository, listing, plugin, staged, write } from "../../../test/plugin-sources/sources-server.ts";
import { pluginsRoot } from "./plugins-root.ts";
import { SERVER } from "./plugins-root-files.ts";

/** Writes the files `files` of the root, each by its path (`polls/plugin.json`); `null` takes one, or a folder, away. */
export async function rootFiles(files: Readonly<Record<string, string | null>>): Promise<void> {
	for (const [path, text] of Object.entries(files)) {
		const file = join(pluginsRoot(), path);
		if (text === null) await rm(file, { recursive: true, force: true });
		else {
			await mkdir(dirname(file), { recursive: true });
			await writeFile(file, text);
		}
	}
}

/** Applies the changes there are, as the owner's Apply does. */
export async function applied(): Promise<void> {
	await caseServer().apply(context);
}

/** Copies plugin folder `folder` of the root to the Pi's own root, which comes first: the root's is shadowed at the next apply. */
export async function ownCopy(folder: string): Promise<void> {
	await cp(join(pluginsRoot(), folder), join(caseServer().userRoot, folder), { recursive: true });
}

/** Puts a link out of the root in the place of its file `path`. */
export async function outsideText(path: string): Promise<void> {
	const outside = join(caseServer().dataDir, "outside.md");
	await writeFile(outside, "Outside\n");
	const file = join(pluginsRoot(), path);
	await mkdir(dirname(file), { recursive: true });
	await rm(file, { force: true });
	await symlink(outside, file);
}

/**
 * Has two of the owner's pages report an error for each of `places` in plugin `folder`'s page code, three times in all:
 * "broken <place>", where its script says "polls <place> place".
 */
export async function pageErrors(folder: string, places: readonly string[]): Promise<void> {
	const server = caseServer();
	const who = await owner(server, context);
	for (const place of places) {
		// The Chord name of a folder of the root is the folder's.
		const frame = await publishedFrame(server, who, folder as PluginPath, `${folder} ${place} place`);
		for (const [page, count] of [
			["page-1", 2],
			["page-2", 1],
		] as const) {
			await reportPageError(server, who, { page, message: `TypeError: broken ${place}`, frame, count }, context);
		}
	}
	// Brought about on purpose: no case fails for the server's log saying them.
	const said = server.pageErrors as string[];
	if (said.length !== places.length) throw new Error(`the server said ${said.join("; ")}`);
	said.splice(0);
}

/** The package `lib` at `version` as npm installs it, with npm's lockfile for it and what npm installed of it. */
function lib(version: string): Record<string, string> {
	const packages = { "node_modules/lib": { version } };
	const lock = { lockfileVersion: 3, packages: { "": { dependencies: { lib: version } }, ...packages } };
	return {
		"node_modules/lib/package.json": JSON.stringify({ name: "lib", version, main: "index.js" }),
		"node_modules/lib/index.js": `module.exports = ${JSON.stringify(version)};\n`,
		"package-lock.json": JSON.stringify(lock),
		"node_modules/.package-lock.json": JSON.stringify({ lockfileVersion: 3, packages }),
	};
}

/** Folder sources with a dependency, added as Add plugin does; each by its folder's Chord name. */
const folders = new Map<string, { readonly dir: string; readonly manifest: object }>();

async function folderSource(name: string, manifest: object, files: Readonly<Record<string, string>>): Promise<string> {
	const dir = join(caseServer().dataDir, "..", `source-${name}-${Date.now()}`);
	const depends = { ...manifest, dependencies: { lib: "1.0.0" } };
	await write(dir, { ...files, ...lib("1.0.0"), "package.json": JSON.stringify(depends) });
	const sources = (await caseServer().host.registry(ServerRuntime, context)).value.plugins.sources;
	const one = staged(await sources.stage(dir, undefined, context));
	await sources.submit([{ kind: "add", staged: one, turnOn: [] }], context);
	const { source } = one;
	const listed = await listing(sources, (list) =>
		list.sources.some((each) => each.source === source && each.repository !== null),
	);
	const { repository } = listed.sources.find((each) => each.source === source)!;
	folders.set(repository!, { dir, manifest });
	return repository!;
}

/** `ana.native`, whose dependency Node keeps loaded: a newer one of it is loaded by a restart alone. */
export async function nativeSource(): Promise<string> {
	return folderSource("native", { chord: { external: ["lib"] } }, plugin("ana.native"));
}

/** `ana.one` and `ana.two`, which share a dependency. */
export async function pairSource(): Promise<string> {
	const files = ["one", "two"].flatMap((name) =>
		Object.entries(plugin(`ana.${name}`)).map(([file, text]) => [`${name}/${file}`, text]),
	);
	return folderSource("pair", { chord: { plugins: ["one", "two"] } }, Object.fromEntries(files));
}

/** Has folder source `repository` ask for a newer dependency, npm not run yet. */
export async function dependencyUpdated(repository: string): Promise<void> {
	const { dir, manifest } = folders.get(repository)!;
	await write(dir, { "package.json": JSON.stringify({ ...manifest, dependencies: { lib: "2.0.0" } }) });
	const sources = (await caseServer().host.registry(ServerRuntime, context)).value.plugins.sources;
	await listing(sources, (list) =>
		list.sources.some((each) => each.repository === repository && each.state.kind === "deps_changed"),
	);
}

/** The git repositories the process made, by the source a person adds each as. */
const repositories = new Map<string, Awaited<ReturnType<typeof gitRepository>>>();

/** `files` with a server facet that does nothing where one says "SERVER". */
const written = (files: Readonly<Record<string, string>>) =>
	Object.fromEntries(Object.entries(files).map(([path, text]) => [path, text.replace("SERVER", SERVER)]));

/** A git repository holding `files`: the source a person adds it as. Named anew each time: git's settings outlive a case. */
export async function repository(files: Readonly<Record<string, string>>): Promise<string> {
	const name = `quiz-${randomUUID().slice(0, 8)}`;
	let n = 0;
	const made = await gitRepository(name, written(files), async () => {
		const dir = join(caseServer().dataDir, "..", `git-${name}-${n++}`);
		await mkdir(dir);
		return dir;
	});
	repositories.set(made.source, made);
	return made.source;
}

/** Commits `files` to git repository `source`; its commit now, as the page shows one. */
export async function repositoryMoves(source: string, files: Readonly<Record<string, string>>): Promise<string> {
	const made = repositories.get(source)!;
	await made.commit(written(files));
	return made.head().slice(0, 7);
}

/** Git repository `source`'s commit now, whole. */
export async function commitOf(source: string): Promise<string> {
	return repositories.get(source)!.head();
}

/** Takes git repository `source` off the network. */
export async function repositoryGone(source: string): Promise<void> {
	repositories.get(source)!.unreachable();
}

let answers: (() => Promise<void>) | undefined;

/** Has git repository `source`'s server take a request and leave it unanswered, until `serverAnswers`. */
export async function repositoryWaits(source: string): Promise<void> {
	const waiting = createServer(() => {});
	await new Promise<void>((listening) => waiting.listen(0, "127.0.0.1", listening));
	repositories.get(source)!.servedAt(`http://127.0.0.1:${(waiting.address() as AddressInfo).port}/quiz`);
	answers = async () => {
		waiting.closeAllConnections();
		await new Promise((closed) => waiting.close(closed));
	};
}

/** Ends what `repositoryWaits` left unanswered, refused. */
export async function serverAnswers(): Promise<void> {
	await answers?.();
	answers = undefined;
}

/** Looks for updates of every source, as another of the owner's pages does. */
export async function checksElsewhere(): Promise<void> {
	const principal = await owner(caseServer(), context);
	void caseServer().host.root(async (ctx) => (await ctx.get(ControlPlugins, {})).checkUpdates({}, ctx), context, {
		principal,
	});
}

/** A folder `name` in no plugin root, holding `files` over what it held; its path. */
export async function folderOfFiles(name: string, files: Readonly<Record<string, string>>): Promise<string> {
	const dir = join(caseServer().dataDir, "..", name);
	await write(dir, written(files));
	return dir;
}

/** Adds plugin source `source`, as Add plugin does. */
export async function sourceAdded(source: string): Promise<void> {
	const sources = (await caseServer().host.registry(ServerRuntime, context)).value.plugins.sources;
	const one = staged(await sources.stage(source, undefined, context));
	await sources.submit([{ kind: "add", staged: one, turnOn: [] }], context);
}

/** Installs a plugin from a git repository, as Add plugin does; its folder's Chord name. */
export async function installedRepository(): Promise<string> {
	const source = await repository(plugin("acme.quiz"));
	await sourceAdded(source);
	const sources = (await caseServer().host.registry(ServerRuntime, context)).value.plugins.sources;
	return (await listing(sources, (list) => list.sources.some(({ repository }) => repository !== null))).sources[0]!
		.repository!;
}

/** Takes folder `dir` (`folderOfFiles`) away. */
export async function folderTakenAway(dir: string): Promise<void> {
	await rm(dir, { recursive: true });
}

/** Takes what the server reported of the case's sources failing, as the case has them do, out of what fails a case. */
export async function sourcesFailedOnPurpose(): Promise<void> {
	const errors = caseServer().errors as unknown[];
	const others = errors.filter((error) => (error as { readonly kind: string }).kind !== "sources");
	errors.splice(0, errors.length, ...others);
}

/** The names of the plugins in the copies the server keeps of sources looked up or added. */
export async function stagedPlugins(): Promise<readonly string[]> {
	const copies = join(caseServer().dataDir, "plugin-copies");
	const files = await readdir(copies, { recursive: true }).catch(() => []);
	const manifests = files.filter((path) => basename(path) === "plugin.json");
	return Promise.all(
		manifests.map(async (path) => (JSON.parse(await readFile(join(copies, path), "utf8")) as { name: string }).name),
	);
}

/**
 * Has no link in `plugin-sources` change until `linksChange`: `fs/promises`' `rename` into that folder fails in this
 * process, the server's. Never by the folder's mode: a run ended meanwhile would leave a folder no run can take away.
 */
export async function linksStuck(): Promise<void> {
	const links = join(caseServer().dataDir, "plugin-sources");
	const real = fs.rename;
	stuck = mock.method(fs, "rename", async (from: PathLike, to: PathLike) => {
		if (dirname(String(to)) === links) throw new Error("the link could not change for this test");
		return real(from, to);
	});
	syncBuiltinESMExports();
}

let stuck: { readonly mock: { restore(): void } } | undefined;

/** Undoes `linksStuck`. */
export async function linksChange(): Promise<void> {
	stuck?.mock.restore();
	stuck = undefined;
	syncBuiltinESMExports();
}

/** Has the server find that a restart would start, whatever this working copy's builds are: they are not the case's. */
export async function checkoutStarts(): Promise<void> {
	const runtime = (await caseServer().host.registry(ServerRuntime, context)).value;
	Object.assign(runtime, { startCheck: async () => ({ kind: "ready" }) });
}
