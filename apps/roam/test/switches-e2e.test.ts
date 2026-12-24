// Turning plugins off and on end to end (Pi Roam's real server, its routed workers and its page; target §21, "On and
// off"): a plugin with server, worker and web facets switched off leaves every host (its server code gone, no kind
// running its folder: the server, a running session's worker, the page) and comes back when switched on; off, then a
// restart: its facets are never evaluated; SSH off and on: its connector leaves the machines' registry and returns; the
// Pi's pi.json locking a plugin off: its row locked, the owner's switch refused `locked`, an edit of the file applied
// live with its `pi.plugin-state` report, a file that became unreadable keeping its last switches; a page step that
// fails while a plugin is switched off: off but not removed everywhere, Apply counting it; Backup always on: refused
// `locked` by the base from the owner's switch and `pi-roam plugin off`; and, in a browser, Preferences off: neither
// the server nor the page reports what other plugins contribute to its registries. Each case a server of its own: each
// switches or restarts.
// roam-test: heavy (launches workers and applies with builds: a few at once, scripts/test-plan.ts)
// roam-test: service worker (loading a page after switching off a plugin)

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, type JsonValue, until } from "@earendil-works/pi-roam/v1";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { ServerCommands, ServerRuntime, type SwitchAnswer } from "@earendil-works/pi-roam/v1/server";
import { MachineHosts } from "@earendil-works/pi-roam/v1/server/environments";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	openPage,
	owner,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { INSTALLED_BASES } from "../src/base-code.ts";
import { Probe } from "./plugins/probe/contract.ts";
import { AGENTS_PROBE, letIn, onlyBuiltIns, PROBE, pageHtml } from "./support.ts";
import { warmWorkers } from "./worker-cache.ts";

/** The fixture plugin: a server facet serving `fixture-ping` and counting its evaluations, a worker and a web facet. */
const FIXTURE = "acme.fixture";

/** A facet that builds and does nothing. */
const QUIET = 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';

/** The fixture's server facet: each evaluation counted on `globalThis` (one process holds the test and its server). */
const FIXTURE_SERVER = `import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";

const counted = globalThis as { piRoamFixtureEvaluations?: number };
counted.piRoamFixtureEvaluations = (counted.piRoamFixtureEvaluations ?? 0) + 1;

export default defineFacet((host) => {
	contribute(host, plugin("${FIXTURE}").id("ping"), (self) => {
		self.contribute(ServerCommands, { name: "fixture-ping", run: async () => "pong" });
	});
});
`;

/** How many times the fixture's server facet was evaluated in this process. */
const evaluations = () => (globalThis as { piRoamFixtureEvaluations?: number }).piRoamFixtureEvaluations ?? 0;

/** Writes the fixture (folder `fixture`) into `root`, on or off by default. */
async function fixture(root: string, initial: "on" | "off" = "on"): Promise<void> {
	const dir = join(root, "fixture");
	await mkdir(dir, { recursive: true });
	await writeFile(
		join(dir, "plugin.json"),
		JSON.stringify({
			name: FIXTURE,
			version: "1.0.0",
			title: "Fixture",
			description: "A fixture.",
			default: initial,
		}),
	);
	await writeFile(join(dir, "server.ts"), FIXTURE_SERVER);
	await writeFile(join(dir, "worker.ts"), QUIET);
	await writeFile(join(dir, "web.tsx"), QUIET);
}

/**
 * A server whose user root holds the fixture from its start (with `keep` beside the control plugin and the runner), its
 * runtime and the switch of `name` through the queue.
 */
async function started(t: TestContext, keep: readonly string[] = [], plugins: readonly string[] = []) {
	let server = await testServer(
		{ plugins: [...plugins], leaveOut: onlyBuiltIns("control", "runner", ...keep), bases: "installed" },
		context,
	);
	t.after(() => server.close(context));
	await fixture(server.userRoot);
	server = await server.restart(context);
	const runtime = (await server.host.registry(ServerRuntime, context)).value;
	const change = (name: string, on: boolean) =>
		runtime.plugins.change({ kind: "switch", request: { plugins: [name], on } }, context);
	return { server, runtime, change };
}

/** The host kinds that run the fixture's folder now, by the base's record (sorted). */
async function fixtureKinds(runtime: ServerRuntime): Promise<string[]> {
	const attached = (await runtime.plugins.applied({ advance: () => {}, end: () => {} }, context))!;
	attached.detach();
	return Object.entries(attached.value.kinds)
		.filter(([, folders]) => folders.some(({ plugin }) => plugin === "fixture"))
		.map(([kind]) => kind)
		.sort();
}

/** Runs the server's command `name` with `args`, as the socket does. */
async function command<T>(server: TestServer, name: string, args: JsonValue): Promise<T> {
	const found = (await server.host.registry(ServerCommands, context)).value.get(name);
	assert.ok(found !== undefined, `the command ${name}`);
	// The control plugin's answer to its own command.
	return (await found.run(context, args)) as T;
}

describe("a plugin switched off and on", () => {
	it("leaves every host, the server, a running session's worker and the page, and comes back", async (t) => {
		const { server, runtime, change } = await started(t, ["harness"], [PROBE, AGENTS_PROBE]);
		await warmWorkers(runtime.cacheDir);
		const machineOwner = await owner(server, context);
		await letIn(server.host, ids.session("s1"), machineOwner, context);
		await (await server.client(machineOwner, context)).get(Probe, { session: ids.session("s1") }, context);
		// The page's first set: the web kind runs it from here.
		await pageHtml(server.port);
		const commands = await server.host.registry(ServerCommands, context);
		assert.deepEqual(await fixtureKinds(runtime), ["server", "web", "worker"], "every host runs it");
		assert.equal((await change(FIXTURE, false)).kind, "delivered");
		assert.deepEqual(await fixtureKinds(runtime), [], "no host runs it");
		assert.equal(commands.value.has("fixture-ping"), false, "its server code gone");
		assert.equal((await change(FIXTURE, true)).kind, "delivered");
		assert.deepEqual(await fixtureKinds(runtime), ["server", "web", "worker"], "every host runs it again");
		assert.equal(commands.value.has("fixture-ping"), true);
	});

	it("is never evaluated after a restart while it is off", async (t) => {
		const { server, change } = await started(t);
		assert.equal((await change(FIXTURE, false)).kind, "delivered");
		const before = evaluations();
		const next = await server.restart(context);
		t.after(() => next.close(context));
		assert.equal((await next.host.registry(ServerCommands, context)).value.has("fixture-ping"), false);
		assert.equal(evaluations(), before, "its server facet never evaluated at the start");
	});
});

describe("SSH switched off and on", () => {
	it("takes its connector out of the machines' registry and brings it back", async (t) => {
		// SSH requires secrets.
		const { server, change } = await started(t, ["environments", "secrets", "ssh"]);
		const hosts = await server.host.registry(MachineHosts, context);
		const kinds = () => [...hosts.value.keys()].sort();
		const SSH_HOST = ids.kind("pi.ssh.host");
		const before = kinds();
		assert.ok(before.includes(SSH_HOST), `SSH's connector among the machines' hosts: ${before.join(", ")}`);
		assert.equal((await change("pi.ssh", false)).kind, "delivered");
		await until(hosts, (value) => !value.has(SSH_HOST), within("SSH's connector gone", context));
		assert.deepEqual(
			kinds(),
			before.filter((kind) => kind !== SSH_HOST),
			"only SSH's connector gone",
		);
		assert.equal((await change("pi.ssh", true)).kind, "delivered");
		await until(hosts, (value) => value.has(SSH_HOST), within("SSH's connector back", context));
		assert.deepEqual(kinds(), before);
	});
});

describe("the Pi's pi.json locking a plugin", () => {
	it("locks its row and refuses the owner's switch; an edit applies live and is reported; an unreadable file keeps it", async (t) => {
		const { server, runtime } = await started(t);
		const commands = await server.host.registry(ServerCommands, context);
		const plugins = await (await server.client(await owner(server, context), context)).get(
			ControlPlugins,
			{},
			context,
		);
		const piJson = join(server.dataDir, "pi.json");
		const reported = async (what: string) =>
			(await runtime.config.check(within(what, context))).files
				.find(({ name }) => name === "pi.json")
				?.entries.filter(({ reporter }) => reporter === "pi.plugin-state")
				.map(({ at, status }) => [at, status]);
		await writeFile(piJson, JSON.stringify({ plugins: { off: [FIXTURE] } }));
		assert.deepEqual(await reported("the lock's report"), [["/plugins/off/0", "applied"]], "applied live, reported");
		await until(commands, (served) => !served.has("fixture-ping"), within("off by the file", context));
		const refused = await plugins.switch({ plugins: [FIXTURE], on: true }, context);
		assert.deepEqual(
			refused.kind === "refused" ? refused.refusals.map(({ kind }) => kind) : refused.kind,
			["locked"],
			"the owner's switch refused: the file locks it",
		);
		// Unreadable now: the last good value is held, the plugin stays off.
		await writeFile(piJson, "{ not json");
		await runtime.config.check(within("the unreadable file read", context));
		assert.equal(commands.value.has("fixture-ping"), false, "still off: the held switches");
		await writeFile(piJson, "{}");
		await runtime.config.check(within("the lock removed", context));
		await until(commands, (served) => served.has("fixture-ping"), within("on again", context));
	});
});

describe("a page step failing while a plugin is switched off", () => {
	it("shows it off but not removed everywhere, Apply counting it", async (t) => {
		const { server, change } = await started(t);
		await pageHtml(server.port);
		const plugins = await (await server.client(await owner(server, context), context)).get(
			ControlPlugins,
			{},
			context,
		);
		// The page step refuses to publish while a file of the page's base changed: the web hosts keep the old set.
		t.mock.method(INSTALLED_BASES, "pageRead", () => ["base.ts"], { times: 1 });
		const off = await change(FIXTURE, false);
		assert.equal(off.kind, "owed", JSON.stringify(off));
		const rows = await until(
			plugins.plugins,
			(list) => list.rows.some(({ plugin }) => plugin === "fixture"),
			within("the fixture's row", context),
		);
		assert.equal(rows.rows.find(({ plugin }) => plugin === "fixture")?.state.kind, "off_pending");
		await until(plugins.toApply, (count) => count >= 1, within("Apply counting it", context));
	});
});

describe("Backup always on", () => {
	it("refuses turning it off, locked by the base, from the owner's switch and pi-roam plugin off", async (t) => {
		const { server } = await started(t, ["backup"]);
		const plugins = await (await server.client(await owner(server, context), context)).get(
			ControlPlugins,
			{},
			context,
		);
		const answer = await plugins.switch({ plugins: ["pi.backup"], on: false }, context);
		assert.deepEqual(
			answer.kind === "refused" ? answer.refusals : answer.kind,
			[{ kind: "locked", plugin: "pi.backup", by: { kind: "base", reason: "backups need it" } }],
			"the owner's switch refused",
		);
		const said = await command<SwitchAnswer>(server, "plugin-switch", { plugins: ["pi.backup"], on: false });
		assert.equal(said.ok, false);
		assert.match(said.lines[0] ?? "", /pi\.backup is locked/, "pi-roam plugin off refused");
	});
});

describe("Preferences switched off", { skip: BROWSER_SKIP }, () => {
	it("leaves the server and the page quiet about what others contribute to its registries", async () => {
		const page = await openPage({ plugins: [], as: owner, viewport: DESKTOP }, context);
		try {
			const runtime = (await page.server.host.registry(ServerRuntime, context)).value;
			const off = await runtime.plugins.change(
				{ kind: "switch", request: { plugins: ["pi.preferences"], on: false, others: "leave" } },
				context,
			);
			assert.equal(off.kind, "delivered", JSON.stringify(off));
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-title-bar] [data-account]") !== null`);
			assert.deepEqual(page.server.errors, [], "the server reports nothing about it");
			assert.deepEqual(page.browser.errors, [], "nor does the page");
		} finally {
			await page.close(context);
		}
	});
});
