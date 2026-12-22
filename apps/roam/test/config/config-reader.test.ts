// The config reader (`src/config/config-reader.ts`) on real files: the start's read of `pi.json` and its refusals (a
// device policy that doesn't parse, leads nowhere, isn't trusted or pins Radius; a Pi config a shared group may
// write), live edits through the watcher, a reconciliation that finds what watching can't (a `chmod`), the base's
// report of `pi.json`, its reporters that only a running server reports (offline each answered empty and what it covers
// said unchecked; a running reader's check waits for them), and declarations: the incumbent keeps a name, a newcomer's
// attach is refused, a winner change is a fresh publication, and a declaration the registry moved past is collected
// while the reader lives.

import assert from "node:assert/strict";
import { chmod, chown, mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { awaitWithContext, withAbortSignal } from "@earendil-works/chord/context";
import { FileWatcher } from "@earendil-works/chord/files";
import {
	configReportLines,
	BACKGROUND_CONTEXT as context,
	type FollowObserver,
	map,
	type NativeObserver,
	type RegistryValue,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import type { PluginPath } from "../../src/api/v1/shared/ids.ts";
import {
	ATTACH_DECLARED,
	CONFIG_FILE,
	type ConfigCandidates,
	type ConfigState,
	declaredFile,
} from "../../src/config/config-file.ts";
import { ConfigReader, ConfigRefused, offlineReports, openConfig } from "../../src/config/config-reader.ts";
import {
	type AdminPiConfig,
	PI_CONFIG_REPORTER,
	type PiConfig,
	PiConfigFile,
	PLUGIN_POLICY_REPORTER,
	PLUGIN_STATE_REPORTER,
	POLICY_REPORTER,
	POLICY_VALUES_REPORTER,
	SOURCES_REPORTER,
} from "../../src/config/pi-config.ts";
import { type AdminPlaces, type ConfigPlaces, piOwners } from "../../src/config/places.ts";
import type { Publisher } from "../../src/config/publisher.ts";
import { type ConfigIo, NODE_IO } from "../../src/config/walk.ts";
import { WatchPlan } from "../../src/config/watch-plan.ts";
import { recording } from "../observer.ts";
import { collected } from "../until.ts";

/**
 * A stand-in for `ConfigFiles`' registry value as the reader follows it (`value`, `observe`), moved by `move`. Like
 * Chord's, its observation carries the value it starts at, and its detach keeps nothing of it.
 */
function followed(start: ConfigCandidates): {
	readonly value: RegistryValue<ConfigCandidates>;
	move(next: ConfigCandidates): void;
} {
	let observer: NativeObserver<ConfigCandidates> | undefined;
	const value = {
		value: start,
		observe: (each: NativeObserver<ConfigCandidates>) => {
			observer = each;
			return {
				value: value.value,
				detach: () => {
					observer = undefined;
				},
			};
		},
	};
	return {
		// The reader reads `value` and calls `observe` only: a stand-in for the rest of a registry value.
		value: value as unknown as RegistryValue<ConfigCandidates>,
		move: (next) => {
			value.value = next;
			observer?.advance({ kind: "value", value: next }, context);
		},
	};
}

// Windows has no uid: the module still loads there.
const ME = { kind: "posix", owners: [process.getuid?.() ?? -1, 0], groups: [process.getgid?.() ?? -1, 0] } as const;

/** A case's folders: the Pi's config and a device policy folder of its own, trusted when the test's user owns them. */
async function places(t: TestContext): Promise<{ places: ConfigPlaces; config: string; admin: string }> {
	const root = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-config-")));
	t.after(() => rm(root, { recursive: true, force: true }));
	const config = join(root, "config");
	const admin = join(root, "etc-pi");
	await mkdir(config, { mode: 0o700 });
	await mkdir(admin, { mode: 0o755 });
	const adminPlaces: AdminPlaces = { kind: "system", folder: admin, store: { kind: "none" }, rules: ME };
	return { places: { configDir: config, pi: ME, admin: adminPlaces }, config, admin };
}

/** Opens the config at `at`, closed after the case. */
async function opened(t: TestContext, at: ConfigPlaces, io?: ConfigIo) {
	const config = await openConfig(at, context, io);
	t.after(() => config.reader.close());
	return config;
}

describe("the start's read of pi.json", () => {
	it("gives both layers absent when there are no files", async (t) => {
		const { places: at } = await places(t);
		const { boot } = await opened(t, at);
		assert.equal(boot.layers.admin.kind, "absent");
		assert.equal(boot.layers.pi.kind, "absent");
	});

	it("reads both layers in one state: the device policy validated, the Pi's unknown keys dropped and reported", async (t) => {
		const { places: at, config, admin } = await places(t);
		await writeFile(
			join(admin, "pi.json"),
			'{ "kinds": { "pi.mcp.server": { "allow": [{ "url": "https://mcp.acme/" }] } } }',
		);
		await writeFile(
			join(config, "pi.json"),
			'{\n  // mine\n  "port": 9000, "colour": "red", "plugins": { "deny": ["x"] },\n}',
		);
		const { boot, reader } = await opened(t, at);
		assert.equal(boot.layers.admin.kind, "read");
		assert.deepEqual(boot.layers.pi.kind === "read" && boot.layers.pi.value, { port: 9000, plugins: {} });
		const [report] = await reader.reports(context);
		assert.deepEqual(
			report?.entries.map(({ at, status, text }) => [at, status, text]),
			[
				["/", "not-applied", "unknown key, ignored"],
				["/plugins/deny", "not-applied", "only device policy may restrict"],
				["/port", "applied", "the port"],
			],
		);
		// A reader alone: the reports a running server gives (the plugin sources', the things store's two, the Pi's plugins
		// on and off, the device policy's plugins section's) are pending.
		assert.deepEqual(report?.pending, [
			SOURCES_REPORTER,
			POLICY_REPORTER,
			POLICY_VALUES_REPORTER,
			PLUGIN_STATE_REPORTER,
			PLUGIN_POLICY_REPORTER,
		]);
	});

	it("refuses a device policy that doesn't parse, with its path and place, after a settle", async (t) => {
		const { places: at, admin } = await places(t);
		await writeFile(join(admin, "pi.json"), '{ "kinds": { "apiKey": SECRET } }');
		const refused = await openConfig(at, context).catch((error: unknown) => error);
		assert.ok(refused instanceof ConfigRefused);
		assert.match(refused.message, new RegExp(`${join(admin, "pi.json")} line 1, column \\d+: not valid JSON`));
		assert.doesNotMatch(refused.message, /SECRET/);
	});

	it("refuses a device policy link that leads nowhere", async (t) => {
		const { places: at, admin } = await places(t);
		await symlink(join(admin, "gone.json"), join(admin, "pi.json"));
		await assert.rejects(
			openConfig(at, context),
			/the link leads nowhere/,
			"a dangling device policy link refuses the start",
		);
	});

	it("refuses a device policy folder its owner rules don't trust", async (t) => {
		const { places: at, admin } = await places(t);
		await writeFile(join(admin, "pi.json"), "{}");
		const strict: ConfigPlaces = {
			...at,
			admin: {
				...(at.admin as Extract<AdminPlaces, { kind: "system" }>),
				rules: { kind: "posix", owners: [0], groups: [0] },
			},
		};
		await assert.rejects(openConfig(strict, context), /not owned by root|may write it/);
	});

	it("refuses a Radius pin, and the port, the listen address and plugins in device policy, with hints", async (t) => {
		const { places: at, admin } = await places(t);
		await writeFile(join(admin, "pi.json"), '{ "radius": { "org": "x" } }');
		await assert.rejects(openConfig(at, context), /the Radius pin isn't supported yet: remove `radius` from/);
		await writeFile(join(admin, "pi.json"), '{ "port": 1 }');
		await assert.rejects(openConfig(at, context), /\/port: unknown key: the port is per Pi/);
		await writeFile(join(admin, "pi.json"), '{ "host": "0.0.0.0" }');
		await assert.rejects(openConfig(at, context), /\/host: unknown key: the listen address is per Pi/);
		await writeFile(join(admin, "pi.json"), '{ "plugins": { "off": ["pi.ssh"] } }');
		await assert.rejects(openConfig(at, context), /\/plugins\/off: unknown key: use deny \(never loads\)/);
	});

	it("refuses a matcher that isn't a plain http(s) address, and makes a folder canonical", async (t) => {
		const { places: at, admin } = await places(t);
		await writeFile(join(admin, "pi.json"), '{ "kinds": { "k": { "allow": [{ "url": "https://u:p@host/" }] } } }');
		await assert.rejects(openConfig(at, context), /\/kinds\/k\/allow: not an http\(s\) address/);
		const real = join(admin, "real");
		await mkdir(real);
		await symlink(real, join(admin, "linked"));
		const policy = {
			kinds: {
				k: {
					allow: [
						{ command: "npx", folder: join(admin, "linked") },
						{ command: "x", folder: join(admin, "later", "..", "later") },
					],
				},
			},
		};
		await writeFile(join(admin, "pi.json"), JSON.stringify(policy));
		const { boot } = await opened(t, at);
		const allow = boot.layers.admin.kind === "read" ? boot.layers.admin.value.kinds?.k?.allow : undefined;
		assert.deepEqual(allow, [
			{ command: "npx", folder: real },
			{ command: "x", folder: join(admin, "later") },
		]);
	});

	it(
		"refuses a Pi config folder a shared group may write to",
		{
			skip:
				process.platform === "win32"
					? "no groups on Windows"
					: process.getgroups!().every((group) => group === process.getgid!()) && "the user is in no other group",
		},
		async (t) => {
			const { places: at, config } = await places(t);
			const shared = process.getgroups!().find((group) => group !== process.getgid!())!;
			await writeFile(join(config, "pi.json"), "{}");
			await chown(config, process.getuid!(), shared);
			await chmod(config, 0o775);
			const owners = { kind: "posix", owners: [process.getuid!(), 0], groups: [process.getgid!()] } as const;
			await assert.rejects(openConfig({ ...at, pi: owners }, context), /group \d+ may write it; chmod g-w/);
		},
	);
});

describe("a running reader", () => {
	it("gives a follower each edit of pi.json as it is saved", async (t) => {
		const { places: at, config } = await places(t);
		await writeFile(join(config, "pi.json"), '{ "port": 9001 }');
		const { reader } = await opened(t, at);
		const saved = Promise.withResolvers<void>();
		const observer: FollowObserver<unknown> = {
			advance: (call) => {
				// The reader's calls carry its states.
				const state = (call as { readonly value?: ConfigState<PiConfig, AdminPiConfig> }).value;
				if (state?.layers.pi.kind === "read" && state.layers.pi.value.port === 9002) saved.resolve();
			},
			end: () => {},
		};
		const attachment = await reader.attach(PiConfigFile)(observer, context);
		assert.equal(attachment?.value.layers.pi.kind === "read" && attachment.value.layers.pi.value.port, 9001);
		await writeFile(join(config, "pi.json"), '{ "port": 9002 }');
		await awaitWithContext(saved.promise, within("the edit reaching the follower", context));
	});

	// Astra, code review: a removed pi.json kept its "unknown key" entry, as only a good read changed the dropped keys.
	it("drops a removed pi.json's unknown keys from the base's report once its absence is confirmed", async (t) => {
		const { places: at, config } = await places(t);
		await writeFile(join(config, "pi.json"), '{ "colour": "red" }');
		const { reader } = await opened(t, at);
		assert.deepEqual(
			(await reader.reports(context))[0]?.entries.map(({ at }) => at),
			["/"],
		);
		await rm(join(config, "pi.json"));
		await reader.reconcile(context);
		assert.equal(reader.piConfig.layers.pi.kind, "absent");
		assert.deepEqual((await reader.reports(context))[0]?.entries, [], "nothing of the removed file");
	});

	// Astra, code review: a good main file beside a bad drop-in at the first read listed only the bad one, and a held
	// layer listed yesterday's sources as read beside one unreadable source per problem.
	it("reports each source the state's observation saw, once, the layer unreadable", async (t) => {
		const { places: at, admin } = await places(t);
		await writeFile(join(admin, "pi.json"), "{}");
		await mkdir(join(admin, "pi.d"));
		await writeFile(join(admin, "pi.d", "later.json"), "{");
		const reader = new ConfigReader(at, NODE_IO, {});
		t.after(() => reader.close());
		await reader.boot(context);
		const [report] = await reader.reports(context);
		const layer = report?.layers.find(({ layer }) => layer === "admin");
		assert.equal(layer?.state, "unreadable");
		assert.deepEqual(
			layer?.sources.map(({ source, state }) => [source.kind === "file" && source.path, state]),
			[
				[join(admin, "pi.json"), "read"],
				[join(admin, "pi.d", "later.json"), "unreadable"],
			],
		);
	});

	it("says each entry's layer in text, so two layers' entries at one pointer are told apart", () => {
		const entry = { reporter: "pi.commands.keys", at: "/acme.run", status: "not-applied", text: "skipped" } as const;
		const lines = configReportLines([
			{
				name: "keybindings.json",
				declaredBy: "commands",
				layers: [],
				problems: [],
				entries: [
					{ ...entry, layer: "admin" },
					{ ...entry, layer: "pi" },
				],
				pending: [],
			},
		]);
		assert.equal(lines.filter((line) => /device policy/.test(line)).length, 1);
		assert.equal(lines.filter((line) => /this Pi/.test(line)).length, 1);
	});

	// Astra, code review: the Pi's owners (the user's private group) were judged once, at the reader's start.
	it("judges who may own the Pi's config again at each full reconciliation", async (t) => {
		const { places: at, config } = await places(t);
		await writeFile(join(config, "pi.json"), "{}");
		let asked = 0;
		const { reader } = await opened(t, {
			...at,
			piAgain: async () => {
				asked++;
				return { kind: "posix", owners: [0], groups: [0] };
			},
		});
		await reader.reconcile(context);
		assert.equal(asked, 1);
		assert.equal(reader.piConfig.layers.pi.kind, "unreadable", "the file judged by the owners read again");
	});

	// Astra, code review round 2: `check` read every file again with the owners the reader started with.
	it("judges who may own the Pi's config again at a check, as at an apply", async (t) => {
		const { places: at, config } = await places(t);
		await writeFile(join(config, "pi.json"), '{ "port": 9000 }');
		await chmod(join(config, "pi.json"), 0o660);
		const uid = process.getuid!();
		const gid = process.getgid!();
		// The user's private group at the start; shared by the check (`piAgain` reads it again).
		const { reader } = await opened(t, {
			...at,
			pi: piOwners(uid, gid),
			piAgain: async () => piOwners(uid, undefined),
		});
		assert.equal(reader.piConfig.layers.pi.kind, "read");
		// A running server's reporters, answering each generation: the check needs no deadline.
		const answer = () => {
			for (const { id } of PiConfigFile[CONFIG_FILE].reporters) {
				if (id === PI_CONFIG_REPORTER) continue;
				reader.report("pi.json", { generation: reader.piConfig.generation, reporter: id, entries: [] });
			}
		};
		await reader.attach(PiConfigFile)({ advance: answer, end: () => {} }, context);
		answer();
		const result = await reader.check(within("the check", context));
		assert.equal(
			result.files.find(({ name }) => name === "pi.json")?.problems[0]?.kind,
			"ownership",
			"the check judged the group as it is now",
		);
	});

	// Astra, code review round 2: a link re-pointed to the same bytes kept naming the old file as where it ends.
	it("shows a link re-pointed to the same bytes at its new end, with no new generation", async (t) => {
		const { places: at, config } = await places(t);
		const pi = join(config, "pi.json");
		const [one, two] = [join(config, "1.json"), join(config, "2.json")];
		await writeFile(one, "{}");
		await writeFile(two, "{}");
		await symlink(one, pi);
		const { reader, boot } = await opened(t, at);
		await symlink(two, `${pi}.next`);
		await rename(`${pi}.next`, pi);
		await reader.reconcile(context);
		assert.equal(reader.piConfig.generation, boot.generation, "the same bytes: no new generation");
		const [report] = await reader.reports(context);
		const layer = report?.layers.find(({ layer }) => layer === "pi");
		assert.equal(layer?.sources[0]?.endsAt, two, "where the chain ends now");
	});

	it("finds a chmod watching can't see at a reconciliation", async (t) => {
		const { places: at, config } = await places(t);
		await writeFile(join(config, "pi.json"), "{}");
		const { reader } = await opened(t, at);
		await chmod(join(config, "pi.json"), 0o666);
		await reader.reconcile(context);
		const state = reader.piConfig;
		assert.equal(state.layers.pi.kind, "unreadable");
		assert.equal(state.problems[0]?.kind, "ownership");
	});
});

describe("the reporters only a running server reports", () => {
	it("are answered empty offline, a clean pi.json checking clean, what they cover said unchecked", async (t) => {
		const { places: at, config, admin } = await places(t);
		await writeFile(join(admin, "pi.json"), '{ "kinds": { "acme.k": { "allow": [{ "url": "https://acme/" }] } } }');
		await writeFile(join(config, "pi.json"), '{ "plugins": { "sources": ["npm:@acme/tools"], "off": ["pi.ssh"] } }');
		const [report] = await offlineReports(at, new Set(), context);
		assert.equal(report?.name, "pi.json");
		assert.deepEqual(report?.pending, [], "no reporter pending: the check is complete");
		assert.deepEqual(report?.problems, []);
		assert.deepEqual(
			report?.entries.filter(({ status }) => status === "not-applied" || status === "held"),
			[],
			"nothing not applied: the check exits 0",
		);
		assert.equal(
			report?.unchecked,
			"not checked offline: pi.json's /kinds/acme.k (pi.things.policy-values), /kinds/acme.k/allow (pi.things.policy), /plugins/sources (pi.plugin-sources), /plugins/off (pi.plugin-state): start the Pi",
		);
	});

	it("leave nothing unchecked offline where the file sets nothing of theirs", async (t) => {
		const { places: at, config } = await places(t);
		await writeFile(join(config, "pi.json"), '{ "port": 9000 }');
		const [report] = await offlineReports(at, new Set(), context);
		assert.deepEqual([report?.pending, report?.unchecked], [[], undefined]);
	});

	it("are waited for by a running reader's check", async (t) => {
		const { places: at, config } = await places(t);
		await writeFile(join(config, "pi.json"), "{}");
		const { reader } = await opened(t, at);
		const { generation } = reader.piConfig;
		reader.report("pi.json", { generation, reporter: SOURCES_REPORTER, entries: [] });
		reader.report("pi.json", { generation, reporter: PLUGIN_POLICY_REPORTER, entries: [] });
		reader.report("pi.json", { generation, reporter: PLUGIN_STATE_REPORTER, entries: [] });
		// The things store never reports here: the check ends at its deadline (the case's, short), that reporter pending.
		const short = await reader.check(withAbortSignal(AbortSignal.timeout(500), context));
		assert.equal(short.checked, false, "not checked while the things store is silent");
		assert.deepEqual(short.files.find(({ name }) => name === "pi.json")?.pending, [
			POLICY_REPORTER,
			POLICY_VALUES_REPORTER,
		]);
		reader.report("pi.json", { generation, reporter: POLICY_REPORTER, entries: [] });
		reader.report("pi.json", { generation, reporter: POLICY_VALUES_REPORTER, entries: [] });
		const full = await reader.check(within("the check with every reporter heard", context));
		assert.equal(full.checked, true, "checked once the server's reporters reported");
		assert.deepEqual(full.files.find(({ name }) => name === "pi.json")?.pending, []);
	});
});

describe("the reads", () => {
	// Opus, code review: the first observation armed the folders it looked in, then read everything again.
	it("read pi.json once at the start: the folders it looks in are watched before the read", async (t) => {
		const { places: at, config } = await places(t);
		await writeFile(join(config, "pi.json"), "{}");
		let reads = 0;
		await opened(t, at, {
			...NODE_IO,
			read: async (path) => {
				if (path === join(config, "pi.json")) reads++;
				return NODE_IO.read(path);
			},
		});
		assert.equal(reads, 1, "one read of pi.json");
	});

	// Opus, code review: an offline check watched folders and awaited their listings to answer once.
	it("watch nothing for an offline check", async (t) => {
		const { places: at, config } = await places(t);
		await writeFile(join(config, "pi.json"), "{}");
		const watched = t.mock.method(FileWatcher.prototype, "watchDirectory");
		await offlineReports(at, new Set(), context);
		assert.equal(watched.mock.callCount(), 0);
	});

	// Astra, code review: a config folder that couldn't be listed read as an empty one, a clean check.
	it("say offline a folder that can't be listed, so the check fails", async (t) => {
		const { places: at } = await places(t);
		const refusing: ConfigIo = {
			...NODE_IO,
			readdir: async (path) => {
				if (path === at.configDir) throw Object.assign(new Error("no access"), { code: "EACCES" });
				return NODE_IO.readdir(path);
			},
		};
		const [report] = await offlineReports(at, new Set(), context, refusing);
		assert.deepEqual(
			report?.problems.map(({ source, text }) => [source.kind === "file" && source.path, text]),
			[[at.configDir, "the folder can't be listed: no access"]],
		);
	});

	// Astra, code review: a file name no plugin could declare threw out of the offline check.
	// Astra, code review round 2: the managed preferences' folder wasn't armed first, so its plutil ran twice.
	it("read the managed preferences once at the start", async (t) => {
		const { places: at, config } = await places(t);
		const prefs = join(config, "..", "prefs");
		await mkdir(prefs);
		const plist = join(prefs, "com.earendil.pi.plist");
		await writeFile(plist, "plist");
		const store = { kind: "managed-preferences", plist, domain: "com.earendil.pi" } as const;
		let runs = 0;
		await opened(
			t,
			{ ...at, admin: { ...(at.admin as Extract<AdminPlaces, { kind: "system" }>), store } },
			{
				...NODE_IO,
				run: async () => {
					runs++;
					return {
						code: 0,
						stdout: Buffer.from("<plist><dict><key>Policy</key><string>{}</string></dict></plist>"),
					};
				},
			},
		);
		assert.equal(runs, 1);
	});

	// Astra, code review round 2: offline, the start's read and the reconciliation each read pi.json's sources.
	it("read the registry once for an offline check", async (t) => {
		const { places: at } = await places(t);
		let runs = 0;
		const registry = {
			kind: "system",
			folder: undefined,
			store: { kind: "registry", key: "HKLM\\SOFTWARE\\Policies\\Pi" },
			rules: ME,
		} as const;
		await offlineReports({ ...at, admin: registry }, new Set(), context, {
			...NODE_IO,
			run: async () => {
				runs++;
				return { code: 0, stdout: Buffer.from('{ "key": false }') };
			},
		});
		assert.equal(runs, 1);
	});

	// Astra, code review round 2: a start read cancelled before it began left a read whose rejection nobody heard.
	it("start no read for a context cancelled already, nothing left to escape", async (t) => {
		const { places: at } = await places(t);
		const escaped: unknown[] = [];
		const onUnhandled = (error: unknown) => escaped.push(error);
		process.on("unhandledRejection", onUnhandled);
		t.after(() => process.off("unhandledRejection", onUnhandled));
		const cancelled = withAbortSignal(AbortSignal.abort(new Error("cancelled")), context);
		await assert.rejects(openConfig(at, cancelled), /cancelled/);
		await new Promise<void>((resolve) => setImmediate(resolve));
		assert.deepEqual(escaped, []);
	});

	it("read offline a config file of any name", async (t) => {
		const { places: at, config } = await places(t);
		await writeFile(join(config, "old keys.json"), "{}");
		const reports = await offlineReports(at, new Set(), context);
		assert.equal(
			reports.some(({ name }) => name === "old keys.json"),
			true,
		);
	});
});

describe("declarations", () => {
	const declared = (name: string) =>
		declaredFile<Record<string, unknown>, Record<string, unknown>>({
			name,
			format: "json",
			schema: map(unknown()),
			adminSchema: map(unknown()),
			display: {},
			reporters: [],
		});
	const candidates = (...entries: [ReturnType<typeof declared>, string][]): ConfigCandidates => {
		const map = new Map<string, { token: ReturnType<typeof declared>; plugin: PluginPath }[]>();
		for (const [token, plugin] of entries) {
			const list = map.get(token.name) ?? [];
			list.push({ token, plugin: plugin as PluginPath });
			map.set(token.name, list);
		}
		return map;
	};

	it("keep the incumbent: a newcomer's attach is refused, the incumbent's source unchanged", async (t) => {
		const { places: at } = await places(t);
		const { reader } = await opened(t, at);
		const z = declared("acme.json");
		const a = declared("acme.json");
		const zObserver = recording<unknown>();
		await reader[ATTACH_DECLARED](z, candidates([z, "z"]))(zObserver, context);
		const generation = reader.state(z)!.generation;
		assert.throws(() => reader[ATTACH_DECLARED](a, candidates([a, "a"], [z, "z"])), /acme.json is declared by z/);
		assert.equal(reader.current("acme.json", generation), true, "the incumbent's generation still current");
		assert.equal(zObserver.ended, undefined);
	});

	it("give a name to the next declarer when its holder's plugin goes, as a fresh publication", async (t) => {
		const { places: at } = await places(t);
		const { reader } = await opened(t, at);
		const z = declared("acme.json");
		const a = declared("acme.json");
		const zObserver = recording<unknown>();
		await reader[ATTACH_DECLARED](z, candidates([z, "z"], [a, "a"]))(zObserver, context);
		const before = reader.state(z)!.generation;
		const aObserver = recording<unknown>();
		await reader[ATTACH_DECLARED](a, candidates([a, "a"]))(aObserver, context);
		assert.deepEqual(zObserver.ended, { kind: "ended" }, "the old holder's source ended");
		assert.equal(reader.current("acme.json", before), false);
		assert.ok(reader.state(a)!.generation > before, "a fresh generation");
	});

	// Astra, code review: a withdrawn declaration's observation under way took watches after its publisher closed.
	it("leave a withdrawn declaration's observation under way no watch", async (t) => {
		const { places: at, config } = await places(t);
		const path = join(config, "acme.json");
		await writeFile(path, "{}");
		const gate = Promise.withResolvers<void>();
		const reading = Promise.withResolvers<void>();
		const { reader } = await opened(t, at, {
			...NODE_IO,
			read: async (read) => {
				if (read === path) {
					reading.resolve();
					await gate.promise;
				}
				return NODE_IO.read(read);
			},
		});
		const acme = declared("acme.json");
		const updates = t.mock.method(WatchPlan.prototype, "update");
		const held = reader[ATTACH_DECLARED](acme, candidates([acme, "acme"]))(recording(), context);
		await reading.promise;
		reader[ATTACH_DECLARED](PiConfigFile, new Map());
		await assert.rejects(held, /no longer read here/);
		const withdrawn = updates.mock.callCount();
		gate.resolve();
		await reader.reconcile(context);
		assert.equal(
			updates.mock.calls
				.slice(withdrawn)
				.some(({ arguments: [owner] }) => (owner as Publisher).file.name === "acme.json"),
			false,
			"no watch for the withdrawn declaration",
		);
	});

	// Astra, code review: the close cancelled the first listing, and its rejection escaped the detached observation.
	it("close during the first observation: the start's read rejects, nothing escapes", async (t) => {
		const { places: at } = await places(t);
		const reader = new ConfigReader(at, NODE_IO, {});
		const listed = FileWatcher.prototype.listed;
		t.mock.method(FileWatcher.prototype, "listed", function (this: FileWatcher, ...args: Parameters<typeof listed>) {
			const wait = listed.apply(this, args);
			reader.close();
			return wait;
		});
		const escaped: unknown[] = [];
		const onUnhandled = (error: unknown) => escaped.push(error);
		process.on("unhandledRejection", onUnhandled);
		t.after(() => process.off("unhandledRejection", onUnhandled));
		await assert.rejects(reader.boot(context));
		await new Promise<void>((resolve) => setImmediate(resolve));
		assert.deepEqual(escaped, []);
	});

	it("keep no declaration the registry moved past: a reloaded plugin's old one is collected while the reader lives", async (t) => {
		const { places: at } = await places(t);
		const { reader } = await opened(t, at);
		const registry = followed(candidates([declared("acme.json"), "acme"]));
		reader.declarations(registry.value, context);
		const first = new WeakRef(registry.value.value.get("acme.json")![0]!.token);
		// The plugin applied anew: a declaration of its own takes the name, the first retired.
		registry.move(candidates([declared("acme.json"), "acme"]));
		await new Promise<void>((resolve) => queueMicrotask(resolve));
		assert.ok(await collected([first]), "the retired declaration collected");
	});

	it("refuse pi.json to a plugin: the base holds it", async (t) => {
		const { places: at } = await places(t);
		const { reader } = await opened(t, at);
		const mine = declared("pi.json");
		assert.throws(() => reader[ATTACH_DECLARED](mine, candidates([mine, "acme"])), /pi.json is declared by base/);
	});
});
