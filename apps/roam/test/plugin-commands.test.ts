// The bodies of the `pi-roam plugin` commands (`src/plugin-kit/commands.ts`): `check` prints one line per finding and
// exits 1 on an error, 0 on warnings alone or none; `--json` prints the findings; a folder that isn't there exits 1.
// `new` against a stand-in Pi: no Pi, made here; a Pi running, `plugin-new` asked with the checked request and its
// lines printed; a reply lost after the request is "may have been made", never written here as well; `--release` writes a
// local release's tarballs; a folder as typed that names no new folder, a parent missing, a folder in a plugin root of
// the selected Pi (made or not, no Pi data at all) refused before anything is asked or written. The real socket and
// control plugin: `command.test.ts`.

import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { inOneDirectory } from "../src/files.ts";
import { ROOT, version } from "../src/install.ts";
import type { Reply, ServerAnswer, ServerRequest } from "../src/local-socket.ts";
import { type NewCommandPi, pluginCheckCommand, pluginNewCommand } from "../src/plugin-kit/commands.ts";
import { NO_PLUGIN_POLICY } from "../src/plugin-policy.ts";

/** The example plugin, the scaffold's output: a repository with no finding. */
const HELLO = fileURLToPath(new URL("../examples/hello", import.meta.url));

describe("pi-roam plugin check", () => {
	it("exits 0 with no findings on the example, 1 with each error's line, 0 on a warning alone; --json", async (t) => {
		assert.deepEqual(await pluginCheckCommand(HELLO, { json: false, published: false }, version(), context), {
			output: `${HELLO}: no findings\n`,
			code: 0,
		});
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-commands-")));
		t.after(() => rm(dir, { recursive: true, force: true }));
		await cp(HELLO, dir, { recursive: true });
		await writeFile(join(dir, "README.md"), "# Other\n\nA starter plugin.\n");
		assert.deepEqual(await pluginCheckCommand(dir, { json: false, published: false }, version(), context), {
			output: 'warning README.md: its heading "Other" is not plugin.json\'s title "Hello"\n',
			code: 0,
		});
		await writeFile(join(dir, "README.md"), "no heading\n");
		const failed = await pluginCheckCommand(dir, { json: true, published: false }, version(), context);
		assert.equal(failed.code, 1);
		assert.deepEqual(JSON.parse(failed.output), [
			{
				level: "error",
				path: "README.md",
				text: 'start it with "# Hello" and a paragraph saying what the plugin does',
			},
		]);
		assert.deepEqual(
			await pluginCheckCommand(join(dir, "gone"), { json: false, published: false }, version(), context),
			{
				output: `pi-roam: ${join(dir, "gone")} is no folder\n`,
				code: 1,
			},
		);
		assert.deepEqual(
			JSON.parse(
				(await pluginCheckCommand(join(dir, "gone"), { json: true, published: false }, version(), context)).output,
			),
			[{ level: "error", path: join(dir, "gone"), text: `${join(dir, "gone")} is no folder` }],
		);
	});
});

/** A scratch folder (a real path), removed after the test. */
async function scratch(t: { after: (fn: () => Promise<void>) => void }): Promise<string> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-new-")));
	t.after(() => rm(dir, { recursive: true, force: true }));
	return dir;
}

/** A stand-in of the selected Pi in `dir` (its own directory: `--dir`), answering `answers` in turn, the asks recorded. */
function standInPi(
	dir: string,
	answers: readonly Reply<ServerAnswer>[] | undefined,
): { readonly pi: NewCommandPi; readonly asked: ServerRequest[] } {
	const asked: ServerRequest[] = [];
	const queue = [...(answers ?? [])];
	const pi: NewCommandPi = {
		dirs: inOneDirectory(join(dir, "pi")),
		dataDir: answers === undefined ? undefined : join(dir, "pi"),
		home: dir,
		cwd: dir,
		root: ROOT,
		version: "1.12.0",
		ask: async (_dataDir, request) => {
			asked.push(request);
			return queue.shift() ?? { kind: "none" };
		},
		policy: async () => NO_PLUGIN_POLICY,
	};
	return { pi, asked };
}

/** A running Pi's status. */
const RUNNING: Reply<ServerAnswer> = {
	kind: "answered",
	answer: {
		kind: "running",
		pid: 1,
		workers: [],
		port: 1,
		host: "127.0.0.1",
		publicHosts: [],
		version: "1.12.0",
		build: null,
		startedAt: 0 as never,
		applying: null,
		failedStarts: [],
		failing: [],
	},
};

describe("pi-roam plugin new", () => {
	it("makes the repository here with no Pi, saying how to install it; a dashed name warns", async (t) => {
		const dir = await scratch(t);
		const { pi, asked } = standInPi(dir, undefined);
		const run = await pluginNewCommand(
			{ folder: "reading-list", name: "acme.reading-list", description: "D." },
			pi,
			context,
		);
		assert.deepEqual(run, {
			output: [
				`made ${join(dir, "reading-list")}`,
				"warning: reading-list reads reading_list in a kind's tool names: acme__reading_list__counter__increment",
				`start the Pi, then: pi-roam plugin install ${join(dir, "reading-list")}`,
				"",
			].join("\n"),
			code: 0,
		});
		assert.deepEqual(asked, []);
		const pkg = JSON.parse(await readFile(join(dir, "reading-list", "package.json"), "utf8"));
		assert.deepEqual(pkg.peerDependencies, { "@earendil-works/pi-roam": "^1.12.0" });
	});

	it("asks the running Pi's plugin-new with the checked request and prints its lines; exit 1 when it failed", async (t) => {
		const dir = await scratch(t);
		const answer = { kind: "made", folder: join(dir, "polls"), lines: ["installed acme.polls"], failed: false };
		const { pi, asked } = standInPi(dir, [RUNNING, { kind: "answered", answer: { kind: "answer", value: answer } }]);
		const run = await pluginNewCommand(
			{ folder: "~/polls", name: "acme.polls", description: "Polls.", title: "Votes" },
			pi,
			context,
		);
		assert.deepEqual(run, { output: `made ${join(dir, "polls")}\ninstalled acme.polls\n`, code: 0 });
		assert.deepEqual(asked, [
			{ kind: "status" },
			{
				kind: "command",
				name: "plugin-new",
				args: { folder: join(dir, "polls"), name: "acme.polls", description: "Polls.", title: "Votes" },
			},
		]);
		const failing = standInPi(dir, [
			RUNNING,
			{ kind: "answered", answer: { kind: "answer", value: { ...answer, failed: true } } },
		]);
		assert.equal(
			(await pluginNewCommand({ folder: "~/polls", name: "acme.polls", description: "P." }, failing.pi, context))
				.code,
			1,
		);
		assert.deepEqual(await readdir(dir), [], "the Pi makes it, never the command");
	});

	it("a reply lost after the request says the folder may have been made, asks nothing again and writes nothing", async (t) => {
		const dir = await scratch(t);
		const { pi, asked } = standInPi(dir, [RUNNING, { kind: "none" }]);
		const run = await pluginNewCommand({ folder: "polls", name: "acme.polls", description: "P." }, pi, context);
		assert.deepEqual(run, {
			output: `pi-roam: no answer from the Pi: the folder may have been made: ${join(dir, "polls")}\n`,
			code: 1,
		});
		assert.equal(asked.length, 2);
		assert.deepEqual(await readdir(dir), []);
	});

	it("refuses before anything is asked or written: a folder naming no new one, a parent missing, a plugin root", async (t) => {
		const dir = await scratch(t);
		const { pi, asked } = standInPi(dir, [RUNNING]);
		const refused = async (folder: string) =>
			(await pluginNewCommand({ folder, name: "acme.polls", description: "P." }, pi, context)).output;
		assert.match(await refused("polls/."), /name the new folder last/);
		assert.match(await refused("gone/polls"), /does not exist/);
		// The selected Pi's own root and sources root, not made: a folder in them is still refused once their parent is.
		await mkdir(join(dir, "pi"), { recursive: true });
		assert.match(await refused(join(dir, "pi", "plugins")), /is in or holds the plugin root/);
		assert.match(await refused(join(dir, "pi", "plugin-sources")), /is in or holds the plugin root/);
		assert.match(
			(await pluginNewCommand({ folder: "polls", name: "pi.polls", description: "P." }, pi, context)).output,
			/reserved for Pi Roam's shipped plugins/,
		);
		assert.deepEqual(asked, []);
		assert.deepEqual(await readdir(dir), ["pi"]);
		assert.deepEqual(await readdir(join(dir, "pi")), []);
	});

	it("--release writes a local release's tarball and its workspace packages' as they are, in this process", async (t) => {
		const dir = await scratch(t);
		const release = join(dir, "release");
		const overrides = { "@earendil-works/chord": `file:${release}/tarballs/earendil-works-chord-1.12.0.tgz` };
		const roamSpec = `file:${release}/tarballs/earendil-works-pi-roam-1.12.0.tgz`;
		await mkdir(join(release, "install"), { recursive: true });
		await writeFile(
			join(release, "install", "package.json"),
			JSON.stringify({ private: true, dependencies: { "@earendil-works/pi-roam": roamSpec }, overrides }),
		);
		const { pi, asked } = standInPi(dir, [RUNNING]);
		const run = await pluginNewCommand(
			{ folder: "polls", name: "acme.polls", description: "P.", release },
			pi,
			context,
		);
		assert.equal(run.code, 0, run.output);
		assert.deepEqual(asked, [], "a release's scaffold never asks the Pi");
		const pkg = JSON.parse(await readFile(join(dir, "polls", "package.json"), "utf8"));
		assert.equal(pkg.devDependencies["@earendil-works/pi-roam"], roamSpec);
		assert.deepEqual(pkg.overrides, overrides);
		await writeFile(join(release, "install", "package.json"), "{}");
		assert.match(
			(
				await pluginNewCommand(
					{ folder: "other", name: "acme.other", description: "P.", release },
					pi,
					context,
				).catch((error: Error) => ({ output: error.message }))
			).output,
			/is no local release's install/,
		);
	});
});
