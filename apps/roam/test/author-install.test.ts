// A plugin's own tests as its author runs them: Pi Roam as npm installs it (the packed release, a folder of files) in
// the `node_modules` inside the plugin's folder, its `testServer` and its `componentPage`, on a plugin that imports
// built-in plugins' contracts (docs/writing-plugins.md, the steps before publishing). With this Pi Roam there the plugin
// gets its contracts; with 1.12.0 in the plugin's own `node_modules`, below the one that runs the tests, 1.12.0's, on the
// server and on the page, as a Pi gives them.
// roam-test: heavy (copies a release and starts two processes a case)

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { promisify } from "node:util";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { REPOSITORY, ROAM } from "../scripts/build-release.ts";
import { packed } from "./packed.ts";
import { haveReleased, RELEASED } from "./released-package.ts";

/** The plugin's files: a contract of its own over two built-ins', and a page part that draws one's component. */
const PLUGIN: Readonly<Record<string, string>> = {
	"plugin.json": JSON.stringify({ name: "acme.peek", version: "0.1.0", title: "Peek", description: "Peeks." }),
	"package.json": JSON.stringify({ name: "acme-peek", version: "0.1.0", type: "module" }),
	"contract.ts": `import { int, method, obj, plugin, Server } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
export const Peek = plugin("acme.peek").remote("peek", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: {},
	methods: { defaults: method(obj({ machine: MachineId }), int({})) },
});
/** Version 2 since 1.13.0. */
export const DEFAULTS = SessionDefaultsKind.contract.version;
`,
	"server.ts": `import { defineFacet } from "@earendil-works/pi-roam/v1";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { DEFAULTS, Peek } from "./contract.ts";
export default defineFacet((host) => {
	host.serve(Peek, (_params, _principal, self) => {
		self.registry(MachineConnections);
		return { defaults: async () => DEFAULTS };
	});
});
`,
	"age.tsx": `import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
export const Age = () => <TimeAgo at={Date.now() as EpochMs} data-age="" />;
`,
	"web.tsx": `import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Age } from "./age.tsx";
export default defineFacet(() => void Age);
`,
};

/** Its tests: the plugin in folder `plugin` from theirs, given session defaults `version`, drawn beside `builtIns`. */
const tests = (plugin: string, version: number, builtIns: readonly string[]): Readonly<Record<string, string>> => ({
	"server.test.ts": `import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids, owner, testServer } from "@earendil-works/pi-roam/v1/testing";
import { Peek } from "${plugin}/contract.ts";
it("answers", async () => {
	const t = await testServer({ plugins: [fileURLToPath(new URL("${plugin}/", import.meta.url))] }, context);
	try {
		const peek = await (await t.client(await owner(t, context), context)).get(Peek, {}, context);
		assert.equal(await peek.defaults({ machine: ids.thing("m") as never }, context), ${version});
	} finally {
		await t.close(context);
	}
});
`,
	"view.test.tsx": `import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { Age } from "${plugin}/age.tsx";
it("draws", async () => {
	const page = await componentPage({ builtIns: ${JSON.stringify(builtIns)} });
	page.render(<Age />);
	await waitFor(() => {
		if (document.querySelector("[data-age]") === null) throw new Error("no age");
	});
});
`,
});

let dir: string;

before(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-author-")));
});

after(async () => {
	await rm(dir, { recursive: true, force: true });
});

describe("a plugin's own tests, with Pi Roam installed in its folder", () => {
	it("run on this Pi Roam's contracts", async () => {
		const plugin = join(dir, "peek");
		await written(plugin, PLUGIN);
		await written(join(plugin, "test"), tests("..", 2, ["sessions", "transcript", "mentions", "preferences"]));
		await installed(plugin);
		await pass(plugin);
	});

	it("run on 1.12.0's contracts where the plugin has that version", async () => {
		const top = join(dir, "pinned");
		const plugin = join(top, "peek");
		await written(plugin, PLUGIN);
		// 1.12.0's own code draws the age: no plugin of this Pi Roam's has to.
		await written(join(top, "test"), tests("../peek", 1, []));
		await installed(top);
		await haveReleased("1.12.0");
		const modules = join(plugin, "node_modules", "@earendil-works");
		await mkdir(modules, { recursive: true });
		await symlink(join(RELEASED, "1.12.0"), join(modules, "pi-roam"), "junction");
		await pass(top);
	});
});

/** Runs the tests in `folder` as its author does. */
async function pass(folder: string): Promise<void> {
	const run = (...args: string[]) =>
		promisify(execFile)(
			process.execPath,
			[
				"--disable-warning=ExperimentalWarning",
				"--import",
				"@earendil-works/pi-roam/v1/testing/register",
				"--test",
				"--test-timeout=100000",
				...args,
			],
			{ cwd: folder, env: authorsEnv(), timeout: 180_000 },
		);
	assert.match((await run("test/server.test.ts")).stdout, /pass 1\n/);
	if (BROWSER_SKIP === false) assert.match((await run("--test-force-exit", "test/view.test.tsx")).stdout, /pass 1\n/);
}

/** The process's environment without what makes it a test run of this checkout. */
function authorsEnv(): NodeJS.ProcessEnv {
	const { NODE_OPTIONS: _options, NODE_TEST_CONTEXT: _context, ...env } = process.env;
	for (const name of Object.keys(env)) if (/^PI_ROAM_(TEST|COMPONENT)/.test(name)) delete env[name];
	return env;
}

/** Writes `files` into `folder`. */
async function written(folder: string, files: Readonly<Record<string, string>>): Promise<void> {
	await mkdir(folder, { recursive: true });
	for (const [name, text] of Object.entries(files)) await writeFile(join(folder, name), text);
}

/** Installs this Pi Roam in `folder`, as npm does: its package's files, and what it needs beside it. */
async function installed(folder: string): Promise<void> {
	const modules = join(folder, "node_modules");
	const own = join(modules, "@earendil-works", "pi-roam");
	// The packages of the checkout, all but this one: a link to each (one npm puts inside this package, there).
	const link = async (from: string, to: string) => {
		for (const name of await readdir(from)) {
			if (name.startsWith(".") || name === "pi-roam") continue;
			if (name.startsWith("@")) await link(join(from, name), join(to, name));
			else await linked(await realpath(join(from, name)), join(to, name));
		}
	};
	await link(join(REPOSITORY, "node_modules"), modules);
	const release = await packed();
	await cp(release, own, {
		recursive: true,
		mode: constants.COPYFILE_FICLONE,
		filter: (path) => path !== join(release, "node_modules"),
	});
	await link(join(ROAM, "node_modules"), join(own, "node_modules"));
}

/** A link at `at` to folder `target`. */
async function linked(target: string, at: string): Promise<void> {
	await mkdir(dirname(at), { recursive: true });
	await symlink(target, at, "junction");
}
