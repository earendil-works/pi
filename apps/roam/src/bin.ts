// The `pi-roam` command (its usage below), asking the server and its supervisor over their sockets in the data
// directory. One that holds its socket but does not answer is hung, never taken for gone. `restore` starts a new Pi and
// restores it through the backup plugin's commands, as a new Pi's first start does from its page.

// First: a Node too old for Pi Roam ends here, before any other module runs.
import "./minimum-node.ts";
import { spawn } from "node:child_process";
import { closeSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { type Context, BACKGROUND_CONTEXT as context, withAbortSignal } from "@earendil-works/chord/context";
import { discoverPlugins } from "@earendil-works/chord/plugins";
import { processLock } from "@earendil-works/chord/workers";
import {
	type ConfigFileReport,
	configReportLines,
	type JsonValue,
	reportError,
	reportWarning,
} from "@earendil-works/pi-roam/v1";
import type {
	ApplyAnswer,
	ConfigCheck,
	LayerRead,
	PluginListAnswer,
	SwitchAnswer,
} from "@earendil-works/pi-roam/v1/server";
import { configSourceText } from "./api/v1/shared/config-layer.ts";
import { hostNameOf } from "./api/v1/shared/host-name.ts";
import { pluginNameProblem } from "./api/v1/shared/plugin.ts";
import { modelCatalogOrigin } from "./api/v1/shared/providers.ts";
import { KINDS } from "./app.ts";
import { ConfigReader, ConfigRefused, offlineReports, openConfig } from "./config/config-reader.ts";
import { type PiConfig, shownPiPointer } from "./config/pi-config.ts";
import { configPlaces, NO_ADMIN } from "./config/places.ts";
import { NODE_IO } from "./config/walk.ts";
import {
	DEFAULT_PI,
	DEFAULT_PORT,
	dirsOf,
	existingDataDir,
	FAILED_STARTS,
	type FailedStart,
	type FileKind,
	isFailedStarts,
	isPiName,
	keepPickedPort,
	openPiDirs,
	openServerLog,
	PICKED_PORT_FILE,
	type PiDirs,
	pis,
	RESTART_EXIT,
	serverLog,
	sourceDirs,
	UntrustedFolder,
	undeclaredPort,
} from "./files.ts";
import { type HandOver, startHelper } from "./hand-over.ts";
import { build, CHECKOUT, COMMAND, INSTALLED, PLUGINS, ROOT, SUPERVISOR, version, WORKER } from "./install.ts";
import { isListenHost, type ListenHost } from "./listen-hosts.ts";
import {
	ASK_MS,
	applyNotDone,
	askServer,
	askSupervisor,
	channelName,
	type NoAnswer,
	type Reply,
	type ServerAnswer,
	type ServerStatus,
	type SupervisorAnswer,
	serverSocket,
	supervisorSocket,
} from "./local-socket.ts";
import { type LoginPi, loginCommand, logoutCommand, radiusOf, radiusSignIn, throughProxy } from "./login-command.ts";
import { migrateDataDir } from "./migrate/migrate.ts";
import { PRE_RESET_REASON, PreResetData } from "./migrate/pre-reset-check.ts";
import { type CommandRun, type NewCommandPi, pluginCheckCommand, pluginNewCommand } from "./plugin-kit/commands.ts";
import { type PluginPolicy, PolicyRefused, pluginPolicyOf } from "./plugin-policy.ts";
import { contractPackagesIn } from "./plugin-sources/contract-package.ts";
import { SourcesRefused } from "./plugin-sources/plugin-sources.ts";
import { preRenameHeld, stopPreRename } from "./pre-rename.ts";
import { renamedEnvWarnings } from "./renamed-env.ts";
import { RequiredFailed, RequiredRefused } from "./required-plugins.ts";
import { type LinkedSources, rootSetOf } from "./root-set.ts";
import { ListenFailed, type RunningServer, type ServerEnd, startServer } from "./server.ts";
import {
	installCommand,
	removeCommand,
	retryCommand,
	rowsCommand,
	type SourcePi,
	updateCommand,
} from "./source-command.ts";
import { watchStalls } from "./stall-watch.ts";
import { commandStartCheck } from "./start-check.ts";
import { lastStartFailure, START_FILE, type StartFailure, startFailureLines } from "./start-result.ts";
import { terminalMenu } from "./terminal-menu.ts";

const USAGE = `Usage: pi-roam [command] [--pi <name> | --dir <path>] [--port <n>] [--host <address>] [--public-host <name>] [--wait <s>] [--replacing <pid>] [--json]
               [--radius | --link | --from <folder>] [--device <id>]

A Pi (--pi <name>; without it the Pi named "default") keeps its files where this system puts each kind: its config
(pi.json, plugins/), its data, its log and its cache. On macOS its config is in ~/.config/pi/server/<name>, the rest
in ~/Library (Application Support/Pi/pis/<name>, Logs/Pi/pis/<name>, Caches/Pi/pis/<name>); on Linux its config in
pi/server/<name> of XDG_CONFIG_HOME, the rest in pi/pis/<name> of XDG_DATA_HOME, XDG_STATE_HOME and XDG_CACHE_HOME
(by default ~/.config, ~/.local/share, ~/.local/state, ~/.cache). Every Pi also loads the plugins of plugins/ in the
config's family folder (~/.config/pi on macOS, pi of XDG_CONFIG_HOME on Linux); of two with one name, its own.
pi-roam paths says where. --dir keeps all of a Pi in one directory, its plugins too.

Commands:
  (none)     Start the Pi's server in the background unless it runs; print its port and, with a sign-in plugin, an
             owner link (also: start)
  login      Get into the Pi, as often as you like; starts it unless it runs. Asks how, unless told. --radius: sign it in
             to Radius and turn on remote access, so it opens from any browser: shows a code to approve, as a QR code
             too, and a new one when it runs out. Signed in already, it asks whether to keep that account, which shows
             the Pi's address, or to sign in again. --link: a fresh owner link, which opens on this machine, once, for
             10 minutes
  logout     Sign the running Pi out of Radius: its Radius models, tools, machines and remote access stop until the next
             login. Browsers signed in to the Pi itself stay signed in
  server     Run the Pi's server in the foreground
  status     Say whether the Pi's server runs: its port, pid, supervisor, data directory, version, build and start time
  stop       Stop the Pi's server; returns once it is gone
  restart    Stop, then start this build in the background, listening as before unless --port, --host or --public-host
             is given: then only as they say. Works from inside the Pi too, such as from its agent's shell
  apply      Build the plugins changed since the server started or last applied, and roll them out to it and its workers
  list       The Pis on this machine and their state
  paths      Where the Pi keeps its files: config, its plugin roots (its own first), data, state (its log), cache
  config [check] [--json]
             The Pi's config files: each layer's sources (the device policy's and the Pi's own) and the parts they may
             show, their problems, and what each file's owner did with each entry. check reads everything again and
             waits for the owners' reports; exit 1 on a problem, an entry not applied or held, or an owner not heard.
             Without a running server: pi.json in full, the other files' sources and syntax
  plugin new <folder> --name <name> --description <text> [--title <text>] [--release <release folder>]
             Make a plugin repository in a new folder (outside every plugin root): a starter counter kind with a view
             and its tests, plugin.json, README, CHANGELOG, the tsconfig and Biome config. With the Pi running it is
             added as a plugin source and rolled out; else start the Pi, then pi-roam plugin install <folder>.
             --release: depend on a local release (npm run release:roam:local) instead of @earendil-works/pi-roam from
             npm; exit 1 when it wasn't made, or its install failed
  plugin check [<folder>] [--published] [--json]
             Check a plugin's repository (the working folder by default) as Pi Roam would load it: one line per
             finding, or the findings as JSON; exit 1 on an error. --published: compare what other plugins use of it
             with its last version on npm, else with the newest version tag: what breaks the plugins built with that
             one. It runs the folder's npm settings, git and TypeScript, so for your own plugins; without it nothing of
             the folder runs
  plugin off|on <names…> [--only]
             Turn plugins off or on in the running Pi (only its server writes its switches; a stopped Pi takes
             pi.json's plugins.off and plugins.on): refused with why when another plugin needs one turned off or one
             turned on needs another (name them too, or --only to switch the named ones alone); exit 1 when refused
             or not done on every host yet
  plugin list [--json]
             The running Pi's plugins: where each comes from, its name, whether it is on, what locks it, how it stands
  plugin install <source> [--yes]
             Install a plugin source on the running Pi: npm:<package>[@<version|range|tag>], git:<host>/<path>[@<ref>],
             a git URL, or a folder, with the plugins it requires that say where they come from. It shows all it found
             and asks once (--yes: doesn't, taking all of it; without a terminal --yes is needed); all of it or
             nothing; exit 1 when it didn't install and roll out
  plugin remove <source> | update [<source>] [--yes] | retry <source>
             Remove an added source (its plugins stop, their data stays); update one source, or every source with an
             update (one that brings, updates or takes away other plugins shows them and asks once; --yes: doesn't);
             try a source's install or link again. Exit 1 when it didn't go through
  plugin check-updates | sources [--json]
             Every plugin source with its version and state; check-updates asks each source's registry or remote
             first (reads only)
  restore    Make a new Pi from a backup and start it, as plain pi-roam does (its port and the restored owner's sign-in
             link). Without --from it starts the new Pi and asks: a folder on this computer, your Radius account
             (--radius: without asking; signs this Pi in to Radius, printing a code to approve, when it isn't), or a
             folder on a machine (your Radius machines once the Pi signs in to Radius; another one is connected in
             the new Pi's page, its link printed); then whose backup (--device: that one). --from <folder>: a folder
             on this computer, without asking, into a Pi not made yet
  migrate [--dry-run]
             Convert a stopped Pi's data from before Pi Roam's first release (its stores' versions reset to 1): a
             converted copy is checked, then takes the data directory's place, the old one kept beside it as
             <data>.pre-reset-<time>. Refused, changing nothing, for data it does not know. --dry-run converts and
             checks the copy, prints what would change, and removes it

Options:
  --pi <name>   The Pi of that name (lower case letters, digits, - and _); "default" is the default Pi
  --dir <path>  A Pi in any directory
  --port <n>    The port for this start and its restarts, until pi-roam stop or a restart with other flags (also
                restore's; 0: a free one). Without it a Pi listens on its own port: ${DEFAULT_PORT} for the
                default Pi, else a free one taken at its first start and kept
  --host <address>
                For this start and its restarts, until pi-roam stop or a restart with other flags (also restore's):
                127.0.0.1 (the default) or 0.0.0.0, every IPv4 interface, for a reverse proxy on another machine or
                outside a container (pi.json's "host" keeps it). On another address Pi
                admits only its host names (Public address, --public-host) and treats them as https, unable to tell
                whether TLS was used: the hop from the proxy is clear text (tokens included), so keep it on a private
                network or a tunnel, and firewall the port to the proxy (anyone reaching it skips what the proxy checks)
  --public-host <name>
                For this start and its restarts, until pi-roam stop or a restart with other flags: one more host name Pi
                admits (pi.example.com, a port if the proxy's isn't 443), so the first sign-in works through the proxy;
                the start prints the owner link there too. Add it under Public address to keep it
  --wait <s>    For stop and restart: how long the server gets to stop before it is killed (at least 1; default 10)
  --replacing <pid>
                For restart: only while this process runs the Pi (its pid as pi-roam status says it), and never starting
                a stopped one
  --json        For paths, list, plugin check, plugin list, plugin check-updates and plugin sources: print JSON
  --only        For plugin off|on: switch the named plugins alone, none that needs them or that they need
  --yes         For plugin install and plugin update: do it without asking
  --name <name>, --description <text>, --title <text>, --release <folder>
                For plugin new: the plugin's name (acme.reading-list), what it does, its title (default from the name),
                a local release to depend on
  --from <path> For restore: a backup folder on this computer
  --radius      For login: through Radius. For restore: your Radius account
  --link        For login: a link that opens on this machine
  --device <id> For restore: whose backup, when the folder holds several Pis'
  --dry-run     For migrate: convert and check a copy, change nothing
  --version     Print Pi Roam's version
  --help        Print this help`;

/**
 * How long a background start may go without a status answer (no server socket answers while its supervisor runs:
 * a config refusal comes before the server takes its socket, the supervisor may be between tries). A start that
 * answers `starting` is waited for as long as it does: a long start (an install) says its steps.
 */
const START_MS = 30_000;

/**
 * How long `pi-roam config` asks a running server: its `check` answers within its own 30 s (`CHECK_MS`: reading every
 * file again, the OS stores, the settle, every owner's report), the rest is the socket's margin.
 */
const CONFIG_ASK_MS = 60_000;

/** A restore's carry-over file in the data folder (the backup plugin's, `plugins/backup/own.server.ts`): no config. */
const CARRY_OVER = "restore-carry-over.json";

/**
 * How long a stop waits by default before the server, its supervisor and its workers are killed, and then for the kill.
 */
const STOP_MS = 10_000;

/** How long an apply may take: it builds every changed plugin and reloads every running worker. */
const APPLY_MS = 5 * 60_000;

/** How long a backup command may take: a listing reads the target, a restore pulls every session. */
const RESTORE_MS = 10 * 60_000;

/** How long a login's or logout's command may take: at most a request or two to Radius. */
const LOGIN_MS = 60_000;

/** Where a backup is, as the backup's commands take it (`plugins/backup/commands.ts`). */
type From = { kind: "radius" } | { kind: "folder"; path: string; machine?: string };

/** The owner's Radius account, as the backup's commands name it. */
const RADIUS: From = { kind: "radius" };

/**
 * How long the command waits for the owner's Radius machines to come to a Pi that just signed in (an owner with none
 * waits it out once; "connect another…" lists them again later).
 */
const MACHINES_MS = 30_000;

/** No holder of a socket (also for a data directory that does not exist). */
const NONE = { kind: "none" } as const;

/** What the text says for each state of a listed Pi (`ListedPi`), free to change; the JSON gives the codes. */
const STATE_LABELS = {
	running: "running",
	starting: "starting",
	stopped: "stopped",
	notAnswering: "not answering",
	supervisorNotAnswering: "supervisor not answering",
	unproven: "held by a process that could not prove it is this Pi's server",
	supervisorUnproven: "supervisor's pipe held by a process that could not prove it is this Pi's",
	unknown: "unknown",
} as const satisfies Readonly<Record<ListedPi["state"], string>>;

/**
 * The variable a background start hands its supervisor the Pi's opened directories in (JSON, `PiDirs`): each start of
 * its server, also after a crash, opens the directories this command resolved, whatever a link or a variable says by
 * then. The server reads and removes it, so its workers and their tools never see it.
 */
const PINNED_DIRS = "PI_ROAM_PI_DIRS";

/**
 * The variable `pi-roam restart` tells its helper what to restart in (JSON, `Restart`; `hand-over.ts`). The helper
 * reads and removes it, so the server it starts never sees it.
 */
const HAND_OVER = "PI_ROAM_HAND_OVER";

/** How long a restart waits at most for the Pi Roam packages its plugins were written for. */
const CONTRACTS_MS = 60_000;

/** How long a restart's helper waits for the one before it: a stop and a start. */
const RESTART_TURN_MS = 60_000;

/**
 * What every command says on Windows first. Its words "Pi Roam on Windows is in progress" are in every refusal
 * of what Windows does not have yet (the ssh plugin's SSH hosts), so a search for them finds all of it. The built-in
 * key vault works there, its key protected only by the profile's access list (`WINDOWS_KEY_FILES` in the secrets
 * plugin's `file-vault.ts`), which this warning says.
 */
const WINDOWS_IN_PROGRESS =
	"pi-roam: Pi Roam on Windows is in progress (ERNDL-1059): a stop that has to kill ends each process at once, with no clean close, SSH hosts aren't available yet, and the built-in key vault keeps its key unencrypted beside the data directory, protected only by your profile's access list";

/** The command line's flags. */
type Flags = {
	readonly pi?: string;
	readonly dir?: string;
	readonly port?: string;
	readonly host?: string;
	readonly "public-host"?: string;
	readonly wait?: string;
	readonly replacing?: string;
	readonly json?: boolean;
	readonly from?: string;
	readonly radius?: boolean;
	readonly link?: boolean;
	readonly device?: string;
	readonly only?: boolean;
	readonly yes?: boolean;
	readonly name?: string;
	readonly title?: string;
	readonly description?: string;
	readonly release?: string;
	readonly published?: boolean;
	readonly "dry-run"?: boolean;
};

/** Where a start listens, as its flags say: `--port`, `--host`, `--public-host`, each only when given. */
type StartListen = { readonly port?: number; readonly host?: ListenHost; readonly publicHost?: string };

const { values, positionals } = commandLine();
if (values.help === true) console.log(USAGE);
else if (values.version === true) console.log(version());
else await run(positionals, values);

/** The command line, parsed; one that names an unknown option is refused. */
function commandLine() {
	try {
		return parseArgs({
			options: {
				pi: { type: "string" },
				dir: { type: "string" },
				port: { type: "string" },
				host: { type: "string" },
				"public-host": { type: "string" },
				wait: { type: "string" },
				replacing: { type: "string" },
				json: { type: "boolean" },
				only: { type: "boolean" },
				from: { type: "string" },
				radius: { type: "boolean" },
				link: { type: "boolean" },
				device: { type: "string" },
				yes: { type: "boolean" },
				name: { type: "string" },
				title: { type: "string" },
				description: { type: "string" },
				release: { type: "string" },
				published: { type: "boolean" },
				version: { type: "boolean" },
				"dry-run": { type: "boolean" },
				help: { type: "boolean" },
			},
			allowPositionals: true,
		});
	} catch {
		return usage();
	}
}

/**
 * `text` (`--public-host`) as a browser sends it in `Host`, by the public address's rule (`hostNameOf`:
 * `Pi.Example.com:08443` is `pi.example.com:8443`); `undefined` when it names no host name, or names loopback or no
 * address in any spelling (`localhost`, `127.1`, `0`): judged on that form, so every spelling the parser makes one is
 * caught.
 */
function publicHostOf(text: string): string | undefined {
	const host = hostNameOf(text);
	if (host === undefined) return undefined;
	const name = host.replace(/:\d+$/, "");
	// Loopback is the local admission's own: a host name for it would admit requests no longer local.
	const loopback = name === "localhost" || name.endsWith(".localhost") || /^127\.\d+\.\d+\.\d+$/.test(name);
	return loopback || name === "0.0.0.0" ? undefined : host;
}

/** Runs `command` (plain `pi-roam` is `start`) on the Pi `flags` names; a failure is one line and exit 1. */
async function run([command = "start", ...rest]: readonly string[], flags: Flags): Promise<void> {
	if (process.platform === "win32") console.error(WINDOWS_IN_PROGRESS);
	// A trust boundary: the command line.
	const starts = ["start", "server", "restart", "restore", "login"].includes(command);
	// Only `plugin` takes words after the command (its verb and the verb's own), and `config` its `check`.
	const configCheck = command === "config" && rest.length === 1 && rest[0] === "check";
	if ((rest.length > 0 && command !== "plugin" && !configCheck) || (flags.pi !== undefined && flags.dir !== undefined))
		usage();
	if (flags.pi !== undefined && !isPiName(flags.pi)) usage();
	if (flags.port !== undefined && !(starts && /^\d{1,5}$/.test(flags.port) && Number(flags.port) <= 65535)) usage();
	if (flags.host !== undefined && !(starts && isListenHost(flags.host))) usage();
	if (flags["public-host"] !== undefined && !starts) usage();
	const publicHost = flags["public-host"] === undefined ? undefined : publicHostOf(flags["public-host"]);
	if (flags["public-host"] !== undefined && publicHost === undefined) {
		console.error(
			`pi-roam: --public-host ${flags["public-host"]}: no host name a proxy forwards (pi.example.com[:port])`,
		);
		process.exit(2);
	}
	const stops = command === "stop" || command === "restart";
	// At least 1 s: a shorter wait would give a healthy server's first answer no time, and kill it unasked.
	if (flags.wait !== undefined && !(stops && /^\d{1,4}(\.\d+)?$/.test(flags.wait) && Number(flags.wait) >= 1)) usage();
	if (command === "list" && (flags.pi !== undefined || flags.dir !== undefined)) usage();
	// `plugin`'s verbs say whether they take it.
	if (flags.json === true && !["paths", "list", "plugin", "config"].includes(command)) usage();
	if (flags.only === true && command !== "plugin") usage();
	if (flags.yes === true && command !== "plugin") usage();
	if (flags["dry-run"] === true && command !== "migrate") usage();
	const newFlags = [flags.name, flags.title, flags.description, flags.release].some((flag) => flag !== undefined);
	if (newFlags && command !== "plugin") usage();
	const restores = command === "restore";
	const logsIn = command === "login";
	if ((flags.from !== undefined || flags.device !== undefined) && !restores) usage();
	if (flags.radius === true && !restores && !logsIn) usage();
	if (flags.link === true && !logsIn) usage();
	if (flags.radius === true && (flags.from !== undefined || flags.link === true)) usage();
	const pinned = command === "server" ? pinnedDirs() : undefined;
	// A supervisor's server is started on its pinned directories alone.
	if (pinned !== undefined && (flags.pi !== undefined || flags.dir !== undefined)) usage();
	const dirs = pinned ?? dirsOf(flags);
	const listen: StartListen = {
		...(flags.port === undefined ? {} : { port: Number(flags.port) }),
		...(flags.host === undefined ? {} : { host: flags.host }),
		...(publicHost === undefined ? {} : { publicHost }),
	};
	const waitMs = flags.wait === undefined ? STOP_MS : Number(flags.wait) * 1000;
	if (flags.replacing !== undefined && !(command === "restart" && /^[1-9]\d{0,9}$/.test(flags.replacing))) usage();
	const replacing = flags.replacing === undefined ? undefined : Number(flags.replacing);
	try {
		if (command === "server") await serve(dirs, listen);
		else if (command === "start") await start(dirs, listen, flags);
		else if (command === "login") await login(dirs, listen, flags);
		else if (command === "logout") await logout(dirs, flags);
		else if (command === "restart") {
			const handed = handedRestart();
			if (handed === undefined) await restart(dirs, listen, waitMs, replacing, flags);
			else await restartHere(handed);
		} else if (command === "stop") console.log(await stop(dirs.data, waitMs));
		else if (command === "status") await status(dirs);
		else if (command === "apply") await apply(dirs.data);
		else if (command === "list") await list(flags.json === true);
		else if (command === "paths") paths(dirs, flags.json === true);
		else if (command === "plugin") await pluginCommand(rest, flags);
		else if (command === "config") await config(dirs, configCheck, flags.json === true);
		else if (command === "migrate") await migrate(dirs.data, flags["dry-run"] === true);
		else if (command === "restore") {
			if (flags.from !== undefined) await requireMissingOrEmpty(dirs.data);
			await restore(dirs, listen, flags);
		} else usage();
	} catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		process.exit(1);
	}
}

/**
 * Converts the stopped Pi's data directory `dataDir` from before Pi Roam's first release (`migrate/migrate.ts`),
 * printing what each store's conversion did; a refusal prints its reasons, nothing changed.
 */
async function migrate(dataDir: string, dryRun: boolean): Promise<void> {
	const report = await migrateDataDir(dataDir, { dryRun });
	for (const { store, lines } of report.stores) {
		if (lines.length === 0) continue;
		console.log(store);
		for (const line of lines) console.log(`  ${line}`);
	}
	const converted = `${report.stores.length} stores converted and checked`;
	if (dryRun) console.log(`${converted} in a copy (dry run): nothing changed in ${dataDir}`);
	else if (report.backup === undefined) console.log(`finished the migration of ${dataDir} a previous run began`);
	else console.log(`${converted}; ${dataDir} is converted, the data as it was kept in ${report.backup}`);
}

/**
 * Refuses a restart that would not start (`start-check.ts`): this command's own checkout, which the start runs, not
 * installed, built or loading; or the Pi's config as it is now, which the start would refuse (the device policy's file:
 * unreadable, or its plugins section with a problem). The server keeps running.
 */
async function startable(dirs: PiDirs): Promise<PluginPolicy> {
	const check = await commandStartCheck(CHECKOUT, context);
	if (check.kind === "unbuilt") {
		throw new Error(
			["pi-roam: not restarted: the server would not start on the checkout as it is", ...check.problems].join(
				"\n  ",
			),
		);
	}
	const read = await policyNow(dirs);
	if (read.kind === "policy") return read.policy;
	throw new Error(
		[
			"pi-roam: not restarted: the start would refuse its config; the server keeps running",
			...startFailureLines(read.why),
		].join("\n  "),
	);
}

/** The device policy over plugins of the Pi with `dirs`, as `serve` reads and compiles it, or why a start would refuse its config. */
async function policyNow(
	dirs: PiDirs,
): Promise<
	{ readonly kind: "policy"; readonly policy: PluginPolicy } | { readonly kind: "refused"; readonly why: StartFailure }
> {
	let config: Awaited<ReturnType<typeof openConfig>>;
	try {
		config = await openConfig(await configPlaces(dirs.config), context);
	} catch (error) {
		if (error instanceof ConfigRefused) return { kind: "refused", why: startFailureOf(error) };
		throw error;
	}
	try {
		const policy = await pluginPolicyOf(config.boot, config.reader.adminPlaces, homedir(), context);
		return { kind: "policy", policy };
	} catch (error) {
		if (error instanceof PolicyRefused) return { kind: "refused", why: startFailureOf(error) };
		throw error;
	} finally {
		config.reader.close();
	}
}

/**
 * The starts that died before serving which the supervisor handed this one (`FAILED_STARTS`), removed from the
 * environment; none without it.
 */
function failedStarts(): readonly FailedStart[] {
	const text = process.env[FAILED_STARTS];
	delete process.env[FAILED_STARTS];
	if (text === undefined) return [];
	// A trust boundary: the environment (set by this Pi's supervisor).
	const starts = JSON.parse(text) as unknown;
	if (isFailedStarts(starts)) return starts;
	throw new Error(`pi-roam: ${FAILED_STARTS} names no failed starts`);
}

/** The directories a supervisor pinned for its server (`PINNED_DIRS`), removed from the environment; none: `undefined`. */
function pinnedDirs(): PiDirs | undefined {
	const text = process.env[PINNED_DIRS];
	delete process.env[PINNED_DIRS];
	if (text === undefined) return undefined;
	// A trust boundary: the environment (set by this command's background start).
	const dirs = JSON.parse(text) as unknown;
	if (isPiDirs(dirs)) return dirs;
	throw new Error(`pi-roam: ${PINNED_DIRS} names no directories of a Pi`);
}

/** Whether `value`, read from the environment, is the directories of a Pi, each an absolute path. */
function isPiDirs(value: unknown): value is PiDirs {
	const dirs = (typeof value === "object" && value !== null ? value : {}) as {
		readonly [kind in keyof PiDirs]?: unknown;
	};
	const kinds: readonly FileKind[] = ["config", "data", "state", "cache"];
	const absolute = (path: unknown): boolean => typeof path === "string" && isAbsolute(path);
	return kinds.every((kind) => absolute(dirs[kind])) && Array.isArray(dirs.plugins) && dirs.plugins.every(absolute);
}

/**
 * Runs the server in the foreground until a signal or the owner's stop closes it (exit 0), or its store fails (exit
 * 1: a supervisor starts it again).
 */
async function serve(resolved: PiDirs, listen: StartListen): Promise<void> {
	const started = Promise.withResolvers<RunningServer>();
	const end = (code: number): void =>
		void started.promise
			.then((server) => server.close(context))
			.then(
				() => process.exit(code),
				(error: unknown) => {
					reportError("pi-roam: the close failed", error, context);
					process.exit(1);
				},
			);
	for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => end(0));
	// A supervisor runs its server with an IPC channel (it hears that the server listens, or why its start failed): only
	// then does a restart start it again.
	const supervised = process.send !== undefined;
	let server: RunningServer;
	try {
		server = await startedServer(resolved, listen, supervised, end);
	} catch (error) {
		return refused(error);
	}
	started.resolve(server);
	watchStalls((ms) => reportError("pi-roam", `the event loop was blocked for ${(ms / 1000).toFixed(1)} s`, context));
	// A supervisor hears that the server listens; its log gets no owner link (`pi-roam` prints a fresh one).
	const link = supervised ? "" : await opening(server.dataDir, listen.publicHost);
	console.log(`Pi Roam on ${server.dataDir}, port ${server.port}${everyInterface(server.host)}${link}`);
	process.send?.({ kind: "listening", port: server.port });
}

/**
 * The server of the Pi with the directories `resolved`, started: its directories opened, its config read before
 * anything starts (a device policy that can't be read, or a config others may change, refuses), its port chosen.
 */
async function startedServer(
	resolved: PiDirs,
	listen: StartListen,
	supervised: boolean,
	end: (code: number) => void,
): Promise<RunningServer> {
	for (const line of renamedEnvWarnings(process.env)) reportWarning(line, context);
	// Its plugin roots aren't checked here: the start checks those its device policy loads (`startServer`).
	const dirs = await openPiDirs(resolved, []);
	const config = await openConfig(await configPlaces(dirs.config), context);
	let listenOn: { readonly port: number; readonly keep: boolean };
	let policy: PluginPolicy;
	try {
		listenOn = await portOf(listen.port, config.boot.layers.pi, dirs.data);
		// The device policy over plugins, compiled once from the state the start read: it holds for the server's life.
		policy = await pluginPolicyOf(config.boot, config.reader.adminPlaces, homedir(), context);
	} catch (error) {
		config.reader.close();
		throw error;
	}
	return startServer(
		{
			dirs,
			config,
			policy,
			// Pi Roam's own plugins; a release's change only by an upgrade, which restarts: installed. The rest of the
			// roots (the device policy's, the sources', the owner's two, `PiDirs.plugins`) come from the policy and the
			// dirs.
			shipped: [{ path: PLUGINS }],
			...(INSTALLED ? { installed: true } : {}),
			// A checkout's bases are recorded for an apply's answer (this script is the server's own code); a release's not.
			bases: INSTALLED ? { kind: "installed" } : { kind: "recorded", bootstrap: import.meta.filename },
			port: listenOn.port,
			host: listen.host ?? (config.boot.layers.pi.kind === "read" ? config.boot.layers.pi.value.host : undefined),
			...(listen.publicHost === undefined ? {} : { publicHosts: [listen.publicHost] }),
			...(listenOn.keep ? { keepPort: (picked: number) => keepPickedPort(dirs.data, picked) } : {}),
			version: version(),
			build: build(),
			worker: WORKER,
			onStop: (why) => end(exitCodeOf(why)),
			supervised,
			failedStarts: failedStarts(),
			modelCatalogOrigin: configuredCatalog(),
			onError: (error) =>
				error.kind === "plugin_failed"
					? reportError(
							`pi-roam: plugin_failed: ${error.plugin ?? error.path} on the ${error.host === "web" ? "page" : "server"}`,
							error.lines.join("\n"),
							context,
						)
					: reportError(`pi-roam: ${error.kind}`, error.error, context),
		},
		context,
	);
}

/**
 * Ends a start that failed with `error`: its problems on stderr (another error whole to the log alone), and to a
 * supervisor, which keeps them for `pi-roam start` and `pi-roam status` (`start-result.ts`); exits 1 only once that is
 * sent.
 */
async function refused(error: unknown): Promise<never> {
	const failure = startFailureOf(error);
	// What a required plugin threw is the log's alone: its problems name it without.
	if (failure.code === "other" || error instanceof RequiredFailed)
		reportError("pi-roam: the server failed to start", error, context);
	for (const line of startFailureLines(failure)) console.error(`pi-roam: ${line}`);
	const send = process.send?.bind(process);
	if (send !== undefined)
		await new Promise<void>((resolve) => send({ kind: "start-failed", failure }, () => resolve()));
	process.exit(1);
}

/**
 * The start failure `error` is: the config's, the device policy's, the port's or the required plugins' refusal, or
 * another (its error to the log).
 */
function startFailureOf(error: unknown): StartFailure {
	if (error instanceof ConfigRefused) {
		return {
			code: "config",
			problems: error.problems.map((problem) => ({
				path: configSourceText(problem.source),
				...(problem.line !== undefined
					? { at: `line ${problem.line}, column ${problem.column}` }
					: problem.at === undefined
						? {}
						: { at: problem.at }),
				text: problem.text,
			})),
		};
	}
	if (error instanceof PolicyRefused) {
		return {
			code: "policy",
			problems: error.problems.map(({ source, at, text }) => ({
				...(source === undefined ? {} : { path: configSourceText(source) }),
				// Cut back as `pi-roam config` shows a place in pi.json.
				...(at === "" ? {} : { at: shownPiPointer(at) }),
				text,
			})),
		};
	}
	if (error instanceof UntrustedFolder)
		return { code: "config", problems: [{ path: error.path, text: error.reason }] };
	if (error instanceof ListenFailed) return { code: "port", problems: [{ text: error.message }] };
	// A device policy source the start couldn't install, with no earlier copy of the device policy's to serve.
	if (error instanceof SourcesRefused) return { code: "sources", problems: error.problems.map((text) => ({ text })) };
	// A required plugin missing, refused or denied, or one that failed to start: by name, what it threw in the log.
	if (error instanceof RequiredRefused || error instanceof RequiredFailed)
		return { code: "plugins", problems: error.problems.map((text) => ({ text })) };
	if (error instanceof PreResetData)
		return { code: "other", problems: [{ path: error.dataDir, text: PRE_RESET_REASON }] };
	return { code: "other", problems: [{ text: "the server failed to start; see the log" }] };
}

/**
 * The port a start listens on, the first that applies: `--port` (this start only, nothing kept), the Pi's `pi.json`
 * (`pi`, its layer at the start), the port the Pi picked before (`<data>/port.json`), else 8799 for the default Pi and
 * a free one for others, then kept (`keep`).
 */
async function portOf(
	flag: number | undefined,
	pi: LayerRead<PiConfig>,
	dataDir: string,
): Promise<{ readonly port: number; readonly keep: boolean }> {
	if (flag !== undefined) return { port: flag, keep: false };
	const declared = pi.kind === "read" ? pi.value.port : undefined;
	if (declared !== undefined) return { port: declared, keep: false };
	const undeclared = await undeclaredPort(dataDir);
	return { port: undeclared.port, keep: !undeclared.picked };
}

/**
 * Where the server fetches live model catalogs: a bad `PI_ROAM_MODEL_CATALOG` turns them off, never stops the server.
 */
function configuredCatalog(): string | null {
	try {
		return modelCatalogOrigin();
	} catch (error) {
		reportError("pi-roam: no live model catalogs", error, context);
		return null;
	}
}

/**
 * The exit code of a server ending as `end`: 0 when stopped, `RESTART_EXIT` when it asked to be started again (its
 * supervisor does so at once; a foreground server only stops), 1 when its store failed.
 */
function exitCodeOf(end: ServerEnd): number {
	switch (end.kind) {
		case "stopped":
			return 0;
		case "restart":
			return RESTART_EXIT;
		case "failed":
			return 1;
	}
}

/**
 * Starts the server of the Pi with the directories `resolved` in the background under its supervisor unless it runs,
 * and prints its port, an owner link and, on a terminal, the command that makes the next one.
 */
async function start(resolved: PiDirs, listen: StartListen, flags: Flags): Promise<void> {
	const { dataDir, running } = await startedOn(resolved, listen);
	await sayRunning(dataDir, running, resolved.state, listen.publicHost, flags);
}

/**
 * Prints where the server on `dataDir` listens, an owner link (with `publicHost` there too), what fails on it, and, on
 * a terminal, the command that makes the next link.
 */
async function sayRunning(
	dataDir: string,
	running: Running,
	stateDir: string,
	publicHost: string | undefined,
	flags: Flags,
): Promise<void> {
	const link = await opening(dataDir, publicHost);
	console.log(`Pi Roam on ${dataDir}, port ${running.port}${everyInterface(running.host)}${link}`);
	failingLine(running, stateDir);
	// For a person alone: a program reads the line above.
	if (process.stdout.isTTY) console.log(`A new link, or a way in from any browser: pi-roam login${whichPi(flags)}`);
}

/** What a restart's helper restarts. */
type Restart = {
	readonly dirs: PiDirs;
	readonly listen: StartListen;
	/** How long the old server gets to stop. */
	readonly waitMs: number;
	/** The processes that ran the Pi as the restart was asked (`holdersOf`): the only ones it replaces. */
	readonly target: readonly number[];
};

/**
 * `pi-roam restart`: replaces the running server, of whatever build, by this one's, through a helper of its own
 * (`hand-over.ts`), and prints what a start prints. With no listen flag it listens as it did (`listenBefore`). A Pi that
 * does not run is started, unless `replacing` names the server to replace. Refused, the server running on, where the
 * start would not start (`startable`), where nothing says who runs the Pi, or where `replacing` runs it no more.
 *
 * It follows the Pi, not the helper alone: the steps of a long start are said, and a helper no one reaps (a container
 * without an init) is not waited for forever. Another restart may have come first: its server is as good when it is this
 * build's and listens as asked, else that is the error.
 */
async function restart(
	resolved: PiDirs,
	listen: StartListen,
	waitMs: number,
	replacing: number | undefined,
	flags: Flags,
): Promise<void> {
	const policy = await startable(resolved);
	const dataDir = await existingDataDir(resolved.data);
	const holders = dataDir === undefined ? [] : await holdersOf(dataDir);
	if (holders === null) throw new Error(`pi-roam: not restarted: what runs the Pi on ${dataDir} does not answer`);
	if (replacing !== undefined && !holders.includes(replacing))
		throw new Error(`pi-roam: not restarted: process ${replacing} does not run the Pi any more`);
	if (dataDir === undefined || holders.length === 0) {
		// A pre-rename build's server (Windows) can't take a hand-over: this build's helper is unknown to it. Stopped
		// here, as its own build's restart would.
		const preRename = dataDir === undefined ? "not running" : await stopPreRename(dataDir, Date.now() + waitMs);
		console.log(
			preRename === "not running" ? "not running" : `the old server (a build from before 2026-12-21): ${preRename}`,
		);
		return start(resolved, listen, flags);
	}
	// This build may be newer than the one that runs: what its plugins need is here before that one stops.
	await fetchContracts({ ...resolved, data: dataDir }, policy);
	const asked = Object.keys(listen).length > 0 ? listen : listenBefore(await supervisorOn(dataDir));
	const target = replacing === undefined ? holders : [replacing];
	const helper = await handOver(dataDir, { dirs: resolved, listen: asked, waitMs, target });
	// The helper's stop, the wait for its kill, and the time its own process takes to start.
	const deadline = Date.now() + waitMs + STOP_MS + START_MS;
	for (;;) {
		const now = await holdersOf(dataDir);
		if (now !== null && !sharesOne(now, target)) break;
		if (!alive(helper) || Date.now() > deadline)
			throw new Error(`pi-roam: not restarted: the old server did not stop; see ${serverLog(resolved.state)}`);
		await sleep(50);
	}
	const running = await untilRunning({ ...resolved, data: dataDir }, () => alive(helper));
	const other = (what: string): Error => new Error(`pi-roam: another start came first: the Pi runs ${what}`);
	if (running.build !== build()) throw other(`build ${running.build ?? running.version}, not ${build() ?? version()}`);
	const differs = listenDiffers(asked, running);
	if (differs !== undefined) throw other(differs);
	// A start says the port it found; a restart was asked to listen there (0: on any).
	if (asked.port !== undefined && asked.port !== 0 && asked.port !== running.port)
		throw other(`on port ${running.port}, not ${asked.port}`);
	await sayRunning(dataDir, running, resolved.state, asked.publicHost, flags);
}

/**
 * Has the Pi Roam packages the plugins of the Pi with `dirs` and the device policy `policy` were written for here (`contract-package.ts`), within
 * `CONTRACTS_MS`; says each it fetches, and each it can't have: that plugin waits for it after the restart.
 */
async function fetchContracts(dirs: PiDirs, policy: PluginPolicy): Promise<void> {
	const contracts = contractPackagesIn(dirs.data);
	const sourcesRoot = sourceDirs(dirs.data).sources;
	const links = (): LinkedSources => ({ sources: [], byLink: () => undefined });
	const set = rootSetOf({
		policy,
		shipped: [],
		installed: false,
		tested: [],
		ownRoots: dirs.plugins,
		sourcesRoot,
		links,
	});
	const roots = set.roots.map(({ path }) => path);
	const { plugins, shadowed } = await discoverPlugins(roots, { kinds: Object.keys(KINDS) }, context);
	const needed = await contracts.neededBy([...plugins, ...shadowed.map(({ plugin }) => plugin)]);
	const deadline = withAbortSignal(AbortSignal.timeout(CONTRACTS_MS), context);
	for (const version of needed) {
		if (contracts.has(version)) continue;
		console.log(`fetching Pi Roam ${version}, which a plugin was written for`);
		await contracts.fetch(version, deadline, 0).catch((error: unknown) => {
			console.error(`pi-roam: ${error instanceof Error ? error.message : String(error)}`);
		});
	}
}

/**
 * The processes that run the Pi on `dataDir`: its supervisor and its server (a hung one as its supervisor names it),
 * either alone when the other is gone; none, or `null` when what holds its sockets does not say who it is.
 */
async function holdersOf(dataDir: string): Promise<readonly number[] | null> {
	const supervisor = await supervisorOn(dataDir);
	const server = await serverOn(dataDir);
	const pids = [
		...(supervisor.kind === "supervising" ? [supervisor.pid] : []),
		...(supervisor.kind === "supervising" && supervisor.server !== null ? [supervisor.server] : []),
		...(server.kind === "running" || server.kind === "starting" ? [server.pid] : []),
	];
	return pids.length === 0 && (supervisor.kind !== "none" || server.kind !== "none") ? null : pids;
}

/** Whether one process is in both: the same run of the Pi, also once its server crashed or lost its supervisor. */
function sharesOne(now: readonly number[], target: readonly number[]): boolean {
	return now.some((pid) => target.includes(pid));
}

/**
 * How the server `supervisor` runs was told to listen, by the flags of its start; nothing where no supervisor runs or an
 * earlier build's doesn't say.
 */
function listenBefore(supervisor: Supervising | NoAnswer): StartListen {
	if (supervisor.kind !== "supervising" || supervisor.command === undefined) return {};
	// `COMMAND` holds paths and Node's flags, never this word alone (`startedOn` puts the start's flags after it).
	const args = supervisor.command.slice(supervisor.command.indexOf("server") + 1);
	// Not strict: a flag a later build added is no reason to refuse a restart onto this one.
	const {
		port,
		host,
		"public-host": publicHost,
	} = parseArgs({
		args,
		options: { port: { type: "string" }, host: { type: "string" }, "public-host": { type: "string" } },
		strict: false,
	}).values;
	return {
		...(typeof port === "string" ? { port: Number(port) } : {}),
		...(isListenHost(host) ? { host } : {}),
		...(typeof publicHost === "string" ? { publicHost } : {}),
	};
}

/**
 * Starts the helper that does `restart`, this build's `pi-roam restart`: through the supervisor on `dataDir`, so nothing
 * the command runs in ends it, else by itself: an earlier build's supervisor doesn't know the request, one that goes away
 * or hangs doesn't answer. A second helper of one restart does no harm: the first replaces its target. Its pid.
 */
async function handOver(dataDir: string, restart: Restart): Promise<number> {
	const helper: HandOver = {
		command: [process.execPath, ...COMMAND, "restart"],
		env: { ...process.env, [HAND_OVER]: JSON.stringify(restart) },
		cwd: process.cwd(),
	};
	const reply = await askSupervisor(dataDir, { kind: "hand-over", helper }, ASK_MS);
	if (reply.kind === "answered" && reply.answer.kind === "handed-over") return reply.answer.pid;
	const out = await openServerLog(restart.dirs.state);
	try {
		return await startHelper(helper, out);
	} finally {
		closeSync(out);
	}
}

/** What this process is the helper of (`HAND_OVER`), removed from the environment; `undefined` when it is none. */
function handedRestart(): Restart | undefined {
	const text = process.env[HAND_OVER];
	delete process.env[HAND_OVER];
	if (text === undefined) return undefined;
	// A trust boundary: the environment. `pi-roam restart` sets it whole; the paths, which are opened, are checked.
	const restart = JSON.parse(text) as { readonly dirs?: unknown };
	if (isPiDirs(restart.dirs)) return restart as Restart;
	throw new Error(`pi-roam: ${HAND_OVER} names no restart`);
}

/**
 * The helper's work: stops its target and starts this build; what it prints goes to the server's log. One helper of a Pi
 * at a time, and only its own target: of two restarts asked at once the second finds the first's server and leaves it,
 * and a Pi stopped meanwhile stays stopped.
 */
async function restartHere({ dirs, listen, waitMs, target }: Restart): Promise<void> {
	const dataDir = (await existingDataDir(dirs.data)) ?? dirs.data;
	const turn = withAbortSignal(AbortSignal.timeout(RESTART_TURN_MS), context);
	const lock = await processLock(`pi-roam-restart:${dataDir}`, turn);
	try {
		const now = await holdersOf(dataDir);
		if (now === null || !sharesOne(now, target)) {
			console.log("pi-roam: restart: nothing done: its server is gone or does not answer");
			return;
		}
		console.log(`pi-roam: restart: the old server: ${await stop(dataDir, waitMs)}`);
		await startedOn(dirs, listen);
	} finally {
		await lock.release();
	}
}

/** Whether the process `pid` runs. */
function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** The flags naming the Pi `flags` name, as a person types them after a command; empty for the default Pi. */
function whichPi({ pi, dir }: Flags): string {
	return pi !== undefined ? ` --pi ${pi}` : dir !== undefined ? ` --dir ${JSON.stringify(dir)}` : "";
}

/**
 * `pi-roam login`: starts the Pi with the directories `resolved` unless it runs, then gets the person into it as
 * `flags` say (`login-command.ts`).
 */
async function login(resolved: PiDirs, listen: StartListen, flags: Flags): Promise<void> {
	const { dataDir } = await startedOn(resolved, listen);
	const way = flags.radius === true ? "radius" : flags.link === true ? "link" : undefined;
	await loginCommand(way, { ...loginPi(dataDir, flags), publicHost: listen.publicHost });
}

/** `pi-roam logout`: signs the running Pi with the directories `dirs` out of Radius; a stopped one is not started for it. */
async function logout(dirs: PiDirs, flags: Flags): Promise<void> {
	const dataDir = await existingDataDir(dirs.data);
	const server = dataDir === undefined ? NONE : await serverOn(dataDir);
	if (dataDir === undefined || server.kind === "none")
		throw new Error("pi-roam: not running: start it to sign it out of Radius");
	if (server.kind === "silent") throw new Error(`pi-roam: the server on ${dataDir} does not answer`);
	await logoutCommand(loginPi(dataDir, flags));
}

/** `pi-roam login`'s question on this terminal; leaving it ends the command as Ctrl-C would. */
async function pick(question: string, options: readonly string[]): Promise<number> {
	return (await terminalMenu(question, options, process.stdin, process.stdout)) ?? process.exit(130);
}

/** How a sign-in reaches the server on `dataDir`, the Pi `flags` name, and the person at this terminal. */
function loginPi(dataDir: string, flags: Flags): LoginPi {
	return {
		which: whichPi(flags),
		publicHost: undefined,
		run: (name, args) => commandIfThere(dataDir, name, args, LOGIN_MS),
		choose: process.stdin.isTTY && process.stdout.isTTY ? pick : undefined,
		say: (line) => console.log(line),
		columns: process.stdout.isTTY && process.env.TERM !== "dumb" ? process.stdout.columns : undefined,
		sleep: (ms) => sleep(ms),
	};
}

/** What the start line says after the port of a server listening on `host`: nothing on loopback. */
function everyInterface(host: ListenHost): string {
	return host === "0.0.0.0" ? " on every IPv4 interface (0.0.0.0)" : "";
}

/** Prints which plugins fail now on `running`'s server or page, and where to see why; nothing while none does. */
function failingLine(running: Running, stateDir: string): void {
	if (running.failing.length === 0) return;
	console.log(`failing: ${running.failing.join(", ")} (the Plugins page, or ${serverLog(stateDir)})`);
}

/** The server of the Pi with the directories `resolved`, started in the background under its supervisor unless it runs. */
async function startedOn(
	resolved: PiDirs,
	listen: StartListen,
): Promise<{ readonly dataDir: string; readonly running: Running }> {
	// Its plugin roots aren't checked here: the server's start checks those its device policy loads.
	const dirs = await openPiDirs(resolved, []);
	const dataDir = dirs.data;
	let supervised = false;
	const server = await serverOn(dataDir);
	if (server.kind === "silent") throw new Error(`pi-roam: the server on ${dataDir} does not answer`);
	if (server.kind === "unproven") throw new Error(unprovenHolder(serverSocket(dataDir)));
	if (await preRenameHeld(dataDir)) throw new Error(preRenameRunning(dataDir));
	if (server.kind === "none" && (await supervisorOn(dataDir)).kind === "none") {
		const command = [
			...COMMAND,
			"server",
			...(listen.port === undefined ? [] : ["--port", String(listen.port)]),
			...(listen.host === undefined ? [] : ["--host", listen.host]),
			...(listen.publicHost === undefined ? [] : ["--public-host", listen.publicHost]),
		];
		const supervisor = spawn(process.execPath, [...SUPERVISOR, dataDir, dirs.state, ...command], {
			env: { ...process.env, [PINNED_DIRS]: JSON.stringify(dirs) },
			detached: true,
			stdio: "ignore",
			windowsHide: true,
		});
		supervised = true;
		supervisor.once("exit", () => {
			supervised = false;
		});
		supervisor.unref();
	}
	const running = await untilRunning(dirs, () => supervised);
	const differs = listenDiffers(listen, running);
	if (differs !== undefined) throw new Error(`pi-roam: the Pi on ${dataDir} runs already ${differs}`);
	return { dataDir, running };
}

/**
 * How the server `running` (perhaps started before, by another command or with other flags) differs from what this
 * start's `--host` and `--public-host` ask, said with the way to get it; `undefined` when it does as asked. A `--port`
 * the running server doesn't have is no difference: the start line says the port it has.
 */
function listenDiffers(listen: StartListen, running: Running): string | undefined {
	const restart = "pi-roam restart with them to change it";
	if (listen.host !== undefined && listen.host !== running.host)
		return `on ${running.host}, not --host ${listen.host}: ${restart}`;
	if (listen.publicHost !== undefined && !running.publicHosts.includes(listen.publicHost))
		return `without --public-host ${listen.publicHost}: ${restart}`;
	return undefined;
}

/**
 * The server of the Pi with the directories `dirs` once it runs, each new step of its start printed. Fails at once when
 * nothing holds the data directory's sockets while nothing of this command's can still take them (`starting`: the
 * supervisor it spawned, or a restart's helper, still runs), saying why from the failure the supervisor kept
 * (`start.json`: each problem's file, place and reason), else that it exited. A supervisor of another `pi-roam` started
 * at the same moment may hold them instead of ours: that one is waited for. A server answering `starting` is waited for;
 * 30 s without an answer (`START_MS`) ends the wait saying it is still starting, never that it failed. Each error names
 * the log.
 */
async function untilRunning(dirs: PiDirs, starting: () => boolean): Promise<Running> {
	const dataDir = dirs.data;
	const log = serverLog(dirs.state);
	let answered = Date.now();
	let step: string | undefined;
	for (;;) {
		// Read before the ask: what ended after it may have left a server the ask missed.
		const exited = !starting();
		const server = await serverOn(dataDir);
		if (server.kind === "running") return server;
		if (server.kind === "starting") {
			answered = Date.now();
			if (server.step !== undefined && server.step !== step) console.error(`starting: ${server.step}`);
			step = server.step;
		}
		if (exited && server.kind === "unproven") throw new Error(unprovenHolder(serverSocket(dataDir)));
		if (exited && server.kind === "none" && (await supervisorOn(dataDir)).kind === "none") {
			throw new Error(await whyNotStarted(dirs.state, log));
		}
		if (Date.now() - answered > START_MS) throw new Error(stillStarting(log));
		await sleep(50);
	}
}

/** Why the start of the Pi with the state folder `stateDir` failed: its kept failure's problems, else that it exited. */
async function whyNotStarted(stateDir: string, log: string): Promise<string> {
	const kept = await lastStartFailure(stateDir);
	if (kept === undefined) return `pi-roam: the server did not start: it exited; see ${log}`;
	return [
		"pi-roam: the server did not start:",
		...startFailureLines(kept.failure).map((line) => `  ${line}`),
		`see ${log}`,
	].join("\n");
}

/** What a start that answered nothing for `START_MS` says: still starting, not failed. */
function stillStarting(log: string): string {
	return `pi-roam: still starting after ${START_MS / 1000} s; \`pi-roam status\` says when it runs; see ${log}`;
}

/**
 * Stops the server and its supervisor: the supervisor is asked (it stops its server and starts none again), a server
 * without one is asked itself; whatever is still there after `waitMs` is killed, by the pids its holders answer then.
 * Every ask before the kill shares that one deadline. A server that does not answer and has no supervisor is not
 * stopped: nothing names its process. Returns once both are gone: what it did, as `pi-roam stop` prints it.
 *
 * On Windows a running server is asked itself under a supervisor too: the supervisor could only end it at once (every
 * signal is `TerminateProcess` there), and a server that stopped by itself (exit 0) ends its supervisor.
 */
async function stop(path: string, waitMs: number): Promise<"not running" | "stopped" | "killed"> {
	const dataDir = await existingDataDir(path);
	const deadline = Date.now() + waitMs;
	// A server of a build from before the rename answers on pipes of its own (Windows): stopped first, as an upgrade's
	// restart and `pi-roam migrate` need it gone.
	const preRename = dataDir === undefined ? "not running" : await stopPreRename(dataDir, deadline);
	const server = dataDir === undefined ? NONE : await serverOn(dataDir, untilDeadline(deadline));
	const supervisor = dataDir === undefined ? NONE : await supervisorOn(dataDir, untilDeadline(deadline));
	if (dataDir === undefined || (server.kind === "none" && supervisor.kind === "none")) {
		return preRename;
	}
	const itself = process.platform === "win32" && server.kind === "running";
	if (supervisor.kind === "supervising" && !itself)
		await askSupervisor(dataDir, { kind: "stop" }, untilDeadline(deadline));
	else if (server.kind !== "silent") await askStop(dataDir, deadline);
	if (await gone(dataDir, deadline)) return "stopped";
	await kill(dataDir);
	if (!(await gone(dataDir, Date.now() + STOP_MS))) throw new Error(`pi-roam: the server on ${dataDir} did not stop`);
	return "killed";
}

/**
 * Asks the server on `dataDir` (one without a supervisor) to stop; while it starts it answers its status instead (its
 * commands are not there yet), and is asked again until `deadline`.
 */
async function askStop(dataDir: string, deadline: number): Promise<void> {
	for (;;) {
		const reply = await askServer(dataDir, { kind: "command", name: "stop" }, untilDeadline(deadline));
		if (reply.kind !== "answered" || reply.answer.kind !== "starting" || Date.now() >= deadline) return;
		await sleep(50);
	}
}

/**
 * Kills the holders of `dataDir`'s sockets by the pids they answer now (asked again: a pid from before the wait may be
 * another process's by now), each signalled right after its own answer, never after a wait for the other's: the server
 * and each of its session workers with its process group (each leads one of its own), then the supervisor with its
 * process group (its server is in it: killed first, the server could not name its workers any more). A server that does
 * not answer names no workers: they end on their link's disconnect once the server is gone, unless they are stuck. A
 * holder that does not answer and that no answer names is left, with an error.
 */
async function kill(dataDir: string): Promise<void> {
	const server = await serverOn(dataDir);
	if (server.kind === "running" || server.kind === "starting") {
		signal(server.pid, "SIGKILL");
		for (const worker of server.workers) signal(-worker, "SIGKILL");
	}
	const supervisor = await supervisorOn(dataDir);
	if (supervisor.kind === "supervising") signal(-supervisor.pid, "SIGKILL");
	if (supervisor.kind === "unproven") throw new Error(unprovenHolder(supervisorSocket(dataDir)));
	if (server.kind === "unproven" && supervisor.kind !== "supervising")
		throw new Error(unprovenHolder(serverSocket(dataDir)));
	if (supervisor.kind === "silent" || (server.kind === "silent" && supervisor.kind !== "supervising")) {
		const who = supervisor.kind === "silent" ? "supervisor" : "server";
		throw new Error(
			`pi-roam: the ${who} on ${dataDir} does not answer, and nothing names its process; it was not stopped`,
		);
	}
}

/**
 * Whether neither a server nor a supervisor holds its socket on `dataDir` by `deadline`; a hung one counts as there.
 */
async function gone(dataDir: string, deadline: number): Promise<boolean> {
	for (;;) {
		const server = await serverOn(dataDir, untilDeadline(deadline));
		if (server.kind === "none" && (await supervisorOn(dataDir, untilDeadline(deadline))).kind === "none") return true;
		if (Date.now() >= deadline) return false;
		await sleep(50);
	}
}

/** How long an ask may take to end by `deadline`: at most `ASK_MS`. */
function untilDeadline(deadline: number): number {
	return Math.min(ASK_MS, deadline - Date.now());
}

/** Says whether the server runs, and what it is. */
async function status(dirs: PiDirs): Promise<void> {
	const dataDir = (await existingDataDir(dirs.data)) ?? dirs.data;
	const server = await serverOn(dataDir);
	if (server.kind !== "running" && (await preRenameHeld(dataDir))) {
		const version = "a build from before 2026-12-21 (pi-roam restart moves it to this one)";
		console.log(`running\n  data directory  ${dataDir}\n  version         ${version}`);
		return;
	}
	if (server.kind !== "running") {
		const state = await stateOf(dataDir, server);
		const lines = [`${state === "stopped" ? "not running" : STATE_LABELS[state]}`, `  data directory  ${dataDir}`];
		// A start that failed since the last that listened: why (the supervisor kept it).
		const kept = state === "stopped" ? await lastStartFailure(dirs.state) : undefined;
		if (kept !== undefined) {
			lines.push(`  last start      failed ${new Date(kept.at).toISOString()}`);
			for (const line of startFailureLines(kept.failure)) lines.push(`    ${line}`);
		}
		console.log(lines.join("\n"));
		process.exitCode = 1;
		return;
	}
	const supervisor = await supervisorOn(dataDir);
	const rows = [
		["data directory", dataDir],
		["port", server.port],
		["listens on", server.host === "0.0.0.0" ? "0.0.0.0 (every IPv4 interface)" : server.host],
		...(server.publicHosts.length === 0 ? [] : [["start's hosts", server.publicHosts.join(" ")]]),
		["pid", server.pid],
		...(supervisor.kind === "supervising" ? [["supervisor", supervisor.pid]] : []),
		["workers", server.workers.length === 0 ? "none" : server.workers.join(" ")],
		["version", server.version],
		...(server.build === null ? [] : [["build", server.build]]),
		["started", new Date(server.startedAt).toISOString()],
		...(server.failedStarts.length === 0 ? [] : [["failed starts", failedText(server.failedStarts)]]),
		...(server.failing.length === 0
			? []
			: [["failing", `${server.failing.join(", ")} (the Plugins page, or ${serverLog(dirs.state)})`]]),
	];
	console.log(["running", ...rows.map(([name, value]) => `  ${String(name).padEnd(16)}${value}`)].join("\n"));
}

/** The starts that died before this one served, for `status`: "2 before this one: exit 1 at …, exit 1 at …". */
function failedText(starts: readonly FailedStart[]): string {
	const each = starts.map(({ at, exit }) => `${exit} at ${new Date(at).toISOString()}`);
	return `${starts.length} before this one: ${each.join(", ")} (the log says why)`;
}

/** Builds the changed plugins and rolls them out (the control plugin's command `apply`); exit 1 when a step stopped. */
async function apply(path: string): Promise<void> {
	const dataDir = await existingDataDir(path);
	const reply = dataDir === undefined ? NONE : await askServer(dataDir, { kind: "command", name: "apply" }, APPLY_MS);
	if (dataDir !== undefined && reply.kind === "silent") {
		// The server holds the apply: its status says what that apply waits on.
		throw new Error(applyNotDone(dataDir, APPLY_MS, await serverOn(dataDir).catch(() => undefined)));
	}
	if (reply.kind !== "answered" || reply.answer.kind !== "answer") {
		throw new Error(`pi-roam: no apply on ${dataDir ?? path}: ${described(reply)}`);
	}
	// The control plugin's answer (`ApplyAnswer`), from the server of this install on the owner's own socket.
	const applied = reply.answer.value as ApplyAnswer;
	for (const line of applied.lines) console.log(line);
	if (applied.stopped !== null) throw new Error(`pi-roam: the apply stopped at its ${applied.stopped.step} step`);
	console.log("applied");
}

/** One verb of `pi-roam plugin`: the words it takes after it, the flags it takes, and its body. */
type PluginVerb = {
	readonly args: { readonly min: number; readonly max: number };
	/** The flags it takes besides none (`--pi` and `--dir` only where it asks a Pi). */
	readonly flags: readonly (keyof Flags)[];
	run(args: readonly string[], flags: Flags): Promise<CommandRun>;
};

/**
 * `pi-roam plugin`'s verb `name`, or `undefined` for none Pi Roam has. A function, not a table: the command runs at
 * this module's top, before a constant below it is made.
 */
function pluginVerb(name: string | undefined): PluginVerb | undefined {
	switch (name) {
		case "check":
			return {
				args: { min: 0, max: 1 },
				flags: ["json", "published"],
				run: ([folder = "."], { json = false, published = false }) =>
					pluginCheckCommand(folder, { json, published }, version(), context),
			};
		case "new":
			return {
				args: { min: 1, max: 1 },
				flags: ["name", "title", "description", "release", "pi", "dir"],
				run: async ([folder = ""], flags) => {
					const { name, title, description, release } = flags;
					if (name === undefined || description === undefined) usage();
					const args = {
						folder,
						name,
						description,
						...(title === undefined ? {} : { title }),
						...(release === undefined ? {} : { release }),
					};
					return pluginNewCommand(args, await newPi(flags), context);
				},
			};
		case "on":
		case "off":
			return {
				args: { min: 1, max: Number.POSITIVE_INFINITY },
				flags: ["only", "pi", "dir"],
				run: (names, flags) => pluginSwitch(names, name === "on", flags),
			};
		case "list":
			return { args: { min: 0, max: 0 }, flags: ["json", "pi", "dir"], run: (_args, flags) => pluginList(flags) };
		case "install":
			return {
				args: { min: 1, max: 1 },
				flags: ["pi", "dir", "yes"],
				run: async ([source = ""], flags) => installCommand(source, flags.yes === true, await sourcePi(flags)),
			};
		case "remove":
			return {
				args: { min: 1, max: 1 },
				flags: ["pi", "dir"],
				run: async ([source = ""], flags) => removeCommand(source, await sourcePi(flags)),
			};
		case "retry":
			return {
				args: { min: 1, max: 1 },
				flags: ["pi", "dir"],
				run: async ([source = ""], flags) => retryCommand(source, await sourcePi(flags)),
			};
		case "update":
			return {
				args: { min: 0, max: 1 },
				flags: ["pi", "dir", "yes"],
				run: async ([source], flags) => updateCommand(source, flags.yes === true, await sourcePi(flags)),
			};
		case "check-updates":
		case "sources":
			return {
				args: { min: 0, max: 0 },
				flags: ["pi", "dir", "json"],
				run: async (_args, flags) =>
					rowsCommand(name === "check-updates", flags.json === true, await sourcePi(flags)),
			};
		default:
			return undefined;
	}
}

/**
 * `pi-roam plugin on|off <names…> [--only]`: the switch through the Pi's server (only the server writes its store),
 * what it answered printed; exit 1 when refused, not delivered everywhere, or no server runs. A name that is no plugin
 * name is refused before anything is asked.
 */
async function pluginSwitch(names: readonly string[], on: boolean, flags: Flags): Promise<CommandRun> {
	for (const name of names) {
		const problem = pluginNameProblem(name);
		if (problem !== undefined) return { output: `pi-roam: ${name}: ${problem}\n`, code: 1 };
	}
	const args = { plugins: [...names], on, ...(flags.only === true ? { others: "leave" } : {}) };
	// As long as an apply: its rollout builds what turns on and reloads every running worker.
	const reply = await askPlugins(flags, "plugin-switch", args, APPLY_MS);
	if (reply.kind === "none")
		return {
			output: `pi-roam: not running: start it, or set it in pi.json's plugins.${on ? "on" : "off"}\n`,
			code: 1,
		};
	// The control plugin's answer (`SwitchAnswer`), from the server of this install on the owner's own socket.
	const answer = reply.value as SwitchAnswer;
	return { output: lines(answer.lines), code: answer.ok ? 0 : 1 };
}

/**
 * `pi-roam plugin list [--json]`: the Pi's plugins as its server lists them; `--json` one object for programs, version
 * 1.
 */
async function pluginList(flags: Flags): Promise<CommandRun> {
	const reply = await askPlugins(flags, "plugin-list", null, ASK_MS);
	if (reply.kind === "none") return { output: "pi-roam: not running: start it to list its plugins\n", code: 1 };
	// The control plugin's answer (`PluginListAnswer`), from the server of this install on the owner's own socket.
	const answer = reply.value as PluginListAnswer;
	return {
		output: flags.json === true ? `${JSON.stringify({ v: 1, plugins: answer.plugins })}\n` : lines(answer.lines),
		code: 0,
	};
}

/**
 * Asks the server of the Pi `flags` names to run the control plugin's command `name` with `args`: its answer, or
 * `none` when no server runs there; any other reply fails the command saying why.
 */
async function askPlugins(
	flags: Flags,
	name: string,
	args: JsonValue,
	waitMs: number,
): Promise<{ readonly kind: "answer"; readonly value: unknown } | { readonly kind: "none" }> {
	const dataDir = await existingDataDir(dirsOf(flags).data);
	const reply = dataDir === undefined ? NONE : await askServer(dataDir, { kind: "command", name, args }, waitMs);
	if (reply.kind === "none") return NONE;
	if (reply.kind !== "answered" || reply.answer.kind !== "answer") {
		throw new Error(`pi-roam: no answer to ${name} on ${dataDir}: ${described(reply)}`);
	}
	return { kind: "answer", value: reply.answer.value };
}

/** `texts`, a line each. */
function lines(texts: readonly string[]): string {
	return texts.map((text) => `${text}\n`).join("");
}

/**
 * `pi-roam plugin <verb> [words…]`: the verb's body with its words, its output printed and its exit code taken. A verb
 * Pi Roam doesn't have, a word count or a flag it doesn't take is refused with the usage.
 */
async function pluginCommand([verb, ...args]: readonly string[], flags: Flags): Promise<void> {
	const known = pluginVerb(verb);
	if (known === undefined || args.length < known.args.min || args.length > known.args.max) usage();
	const given = (Object.keys(flags) as (keyof Flags)[]).filter((flag) => flags[flag] !== undefined);
	if (given.some((flag) => !known.flags.includes(flag))) usage();
	const { output, code } = await known.run(args, flags);
	process.stdout.write(output);
	process.exitCode = code;
}

/** How `pi-roam plugin new` reaches the Pi `flags` names and this machine. */
async function newPi(flags: Flags): Promise<NewCommandPi> {
	const dirs = dirsOf(flags);
	return {
		dirs,
		dataDir: await existingDataDir(dirs.data),
		home: homedir(),
		cwd: process.cwd(),
		root: ROOT,
		version: version(),
		ask: askServer,
		policy: (ctx) => policyOf(dirs, ctx),
	};
}

/** The device policy over plugins of the Pi with `dirs`, as its start compiles it; throws as a start would refuse. */
async function policyOf(dirs: PiDirs, ctx: Context): Promise<PluginPolicy> {
	const config = await openConfig(await configPlaces(dirs.config), ctx);
	try {
		return await pluginPolicyOf(config.boot, config.reader.adminPlaces, homedir(), ctx);
	} finally {
		config.reader.close();
	}
}

/** How the source verbs reach the Pi `flags` names and the person at this terminal. */
async function sourcePi(flags: Flags): Promise<SourcePi> {
	return {
		dataDir: await existingDataDir(dirsOf(flags).data),
		ask: askServer,
		interactive: process.stdin.isTTY === true,
		confirm: async (question) => {
			const prompts = answers();
			try {
				return /^y(es)?$/i.test(await prompts.ask(question));
			} finally {
				prompts.close();
			}
		},
		cwd: process.cwd(),
	};
}

/** What `pi-roam config` prints with `--json`, version 1, stable. */
type ConfigOutput = {
	readonly v: 1;
	readonly files: readonly ConfigFileReport[];
	readonly checked: boolean;
	readonly pending: readonly string[];
};

/**
 * `pi-roam config` (`check`: read everything again and wait for the owners' reports): the running server's answer (the
 * control plugin's command `config` or `config-check`), else, with no server, what the command reads itself
 * (`offlineReports`). Exit 1 for a check that found a problem, an entry not applied or held, or an owner not heard.
 */
async function config(dirs: PiDirs, check: boolean, json: boolean): Promise<void> {
	const dataDir = await existingDataDir(dirs.data);
	const online = dataDir === undefined ? undefined : await configOnline(dataDir, check);
	const answer = online ?? { files: await configOffline(dirs), checked: true };
	const pending = answer.files.flatMap(({ name, pending }) => pending.map((reporter) => `${name}: ${reporter}`));
	const output: ConfigOutput = { v: 1, files: answer.files, checked: answer.checked, pending };
	if (json) console.log(JSON.stringify(output));
	else {
		for (const line of configReportLines(answer.files)) console.log(line);
		// Said also when nobody is pending: a file that never settled within the check's time.
		if (check && !answer.checked) console.log("not checked: the check ran out of time; `pi-roam config check` again");
	}
	if (check && !clean(output)) process.exitCode = 1;
}

/** Whether a check found nothing wrong: every file settled, no problem, no entry not applied or held, nobody pending. */
function clean(output: ConfigOutput): boolean {
	return (
		output.checked &&
		output.pending.length === 0 &&
		output.files.every(
			({ problems, entries }) =>
				problems.length === 0 && entries.every(({ status }) => status !== "not-applied" && status !== "held"),
		)
	);
}

/**
 * The running server's config report (`check`: its check), asked again while it starts, until `CONFIG_ASK_MS`;
 * `undefined` when no server holds the socket. A server that does not answer, or answers no report, fails.
 */
async function configOnline(dataDir: string, check: boolean): Promise<ConfigCheck | undefined> {
	const name = check ? "config-check" : "config";
	const deadline = Date.now() + CONFIG_ASK_MS;
	for (;;) {
		const reply = await askServer(dataDir, { kind: "command", name }, Math.max(deadline - Date.now(), 1));
		if (reply.kind === "none") return undefined;
		if (reply.kind !== "answered") throw new Error(`pi-roam: no config from ${dataDir}: ${described(reply)}`);
		const { answer } = reply;
		if (answer.kind === "answer") {
			// A trust boundary of a kind: the control plugin's answer from this install's server, a report (`ConfigCheck`) or
			// a failure's text.
			const failed = answer.value as { readonly kind?: string; readonly text?: string };
			if (failed.kind === "failed") throw new Error(`pi-roam: ${failed.text}`);
			return answer.value as ConfigCheck;
		}
		if (answer.kind !== "starting" || Date.now() >= deadline) {
			throw new Error(`pi-roam: no config from ${dataDir}: ${described(reply)}`);
		}
		await sleep(200);
	}
}

/** What `pi-roam config` reads itself with no server: the Pi's config at this machine's places (`offlineReports`). */
async function configOffline(dirs: PiDirs): Promise<readonly ConfigFileReport[]> {
	// With `--dir` the config is the data folder: Pi Roam's own files there are no config.
	const skip = dirs.config === dirs.data ? new Set([PICKED_PORT_FILE, START_FILE, CARRY_OVER]) : new Set<string>();
	return offlineReports(await configPlaces(dirs.config), skip, context);
}

/**
 * Prints where the Pi with the directories `dirs` keeps its files, by kind, its plugin roots and its log file: one per
 * line (a line per plugin root), or one JSON object (`json`). Makes and checks nothing: a Pi that never started has its
 * paths too.
 */
function paths(dirs: PiDirs, json: boolean): void {
	const all = { ...dirs, log: serverLog(dirs.state), ...sourceDirs(dirs.data) };
	if (json) console.log(JSON.stringify(all));
	else
		for (const [kind, path] of Object.entries(all))
			for (const one of [path].flat()) console.log(`${kind.padEnd(7)}  ${one}`);
}

/**
 * Fails unless the data directory `dataDir` is missing or empty: `restore --from` makes a new Pi, never one over a Pi
 * that holds anything (a Pi with no session yet may hold projects, notes, people and settings). The other restores
 * ask on the new Pi, whose page tells a new Pi by its sessions.
 */
async function requireMissingOrEmpty(dataDir: string): Promise<void> {
	const there = await readdir(dataDir).catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return [];
		throw error;
	});
	if (there.length > 0) throw new Error(`pi-roam: ${dataDir} is not empty: restore --from makes a new Pi only`);
}

/** Where `--from` or `--radius` says the backup is; `undefined`: neither, so `restore` asks. */
function fromFlags(flags: Flags): From | undefined {
	if (flags.radius === true) return RADIUS;
	return flags.from === undefined ? undefined : { kind: "folder", path: resolve(flags.from) };
}

/**
 * `pi-roam restore`: starts the new Pi (or uses the one running) and restores it through its backup plugin's commands,
 * as its page's restore card does: where the backup is (`from`, else asked: a folder on this computer, the owner's
 * Radius account, this Pi signed in to Radius first when it isn't, or a folder on a machine), then whose (`device`,
 * else the only one, else asked). The server restarts into the restored Pi; its port and owner link are printed.
 */
async function restore(resolved: PiDirs, listen: StartListen, flags: Flags): Promise<void> {
	const { device } = flags;
	const { dataDir, running } = await startedOn(resolved, listen);
	console.log(`pi-roam: a new Pi on port ${running.port}`);
	const prompts = answers();
	try {
		const pi = loginPi(dataDir, flags);
		const from = fromFlags(flags) ?? (await whereFrom(dataDir, pi, prompts));
		if (from.kind === "radius") await radiusFor(pi);
		const listed = await commandOn(dataDir, "backup-list", { from });
		const backups = backupsOf(listed);
		if (backups.length === 0) throw new Error("pi-roam: there is no Pi's backup there");
		const whose =
			device ??
			(backups.length === 1
				? backups[0]!.device
				: backups[await choose(prompts, "Restore which", backups.map(backupLine))]!.device);
		refusedIn(await commandOn(dataDir, "backup-restore", { from, device: whose }));
		console.log("pi-roam: restoring… the Pi restarts as the restored one");
	} finally {
		prompts.close();
	}
	const restarted = await untilRestarted({ ...resolved, data: dataDir }, running.startedAt);
	const link = await opening(dataDir, listen.publicHost);
	console.log(`Pi Roam on ${dataDir}, port ${restarted.port}${everyInterface(restarted.host)}${link}`);
	failingLine(restarted, resolved.state);
}

/** Where the backup is, as the person answers: a folder on this computer, the owner's Radius account, or a machine. */
async function whereFrom(dataDir: string, pi: LoginPi, prompts: Answers): Promise<From> {
	const where = await choose(prompts, "Restore from", [
		"a folder on this computer",
		"your Radius account",
		"a folder on a machine",
	]);
	if (where === 0) return { kind: "folder", path: resolve(await prompts.ask("Folder: ")) };
	if (where === 1) return RADIUS;
	const machine = await machineOf(dataDir, pi, prompts);
	// A path on that machine: taken as written (this computer's working directory means nothing there).
	return { kind: "folder", machine, path: await prompts.ask("Folder on it (its full path): ") };
}

/**
 * A machine the owner may use in this Pi, as the person picks it. The Pi is offered a Radius sign-in first when it has
 * none (the owner's Radius machines come to it then). Connecting another one is the new Pi's page's (an SSH host's
 * make form tests and installs it): the command prints the owner link, waits for Enter and lists them again.
 */
async function machineOf(dataDir: string, pi: LoginPi, prompts: Answers): Promise<string> {
	if ((await radiusOf(pi)).signedIn === null) {
		const yes = await prompts.ask("Sign this Pi in to Radius, to use your Radius machines? [Y/n] ");
		if (yes.toLowerCase() !== "n") {
			const before = machinesOf(await commandOn(dataDir, "backup-machines")).length;
			await radiusFor(pi);
			await radiusMachines(dataDir, before);
		}
	}
	for (;;) {
		const machines = machinesOf(await commandOn(dataDir, "backup-machines"));
		const picked = await choose(prompts, "Which machine", [...machines.map(({ name }) => name), "connect another…"]);
		const machine = machines[picked];
		if (machine !== undefined) return machine.machine;
		console.log(`Connect it in the new Pi: open ${await ownerLink(dataDir)}, then + New, SSH host`);
		await prompts.ask("Press Enter once it is connected… ");
	}
}

/** Waits until the owner's Radius machines came to the Pi on `dataDir` (more than `before`) or `MACHINES_MS` passed. */
async function radiusMachines(dataDir: string, before: number): Promise<void> {
	const deadline = Date.now() + MACHINES_MS;
	while (Date.now() < deadline) {
		if (machinesOf(await commandOn(dataDir, "backup-machines")).length > before) return;
		await sleep(1000);
	}
}

/** The machines a `backup-machines` answer names; a refusal fails with its text. */
function machinesOf(answer: unknown): readonly { readonly machine: string; readonly name: string }[] {
	refusedIn(answer);
	// The backup plugin's answer (`commands.ts`), from this install's server on the owner's own socket.
	return (answer as { readonly machines: readonly { readonly machine: string; readonly name: string }[] }).machines;
}

/** Command `name` of the server on `dataDir` with `args`: its answer; fails when it has none. */
async function commandOn(dataDir: string, name: string, args?: JsonValue): Promise<unknown> {
	const answer = await commandIfThere(dataDir, name, args, RESTORE_MS);
	if (answer === undefined) throw new Error(`pi-roam: the Pi has no ${name} command`);
	return answer;
}

/** As `commandOn`, answered within `ms`, but `undefined` while no plugin offers the command. */
async function commandIfThere(
	dataDir: string,
	name: string,
	args: JsonValue | undefined,
	ms: number,
): Promise<unknown> {
	const reply = await askServer(dataDir, { kind: "command", name, ...(args === undefined ? {} : { args }) }, ms);
	if (reply.kind === "answered" && reply.answer.kind === "answer") return reply.answer.value;
	if (reply.kind === "answered" && reply.answer.kind === "unknown") return undefined;
	// The command's own refusal, as text (`local-socket.ts` answers the error's `String`).
	if (reply.kind === "answered" && reply.answer.kind === "failed")
		throw new Error(`pi-roam: ${reply.answer.error.replace(/^\w*Error: (pi-roam: )?/, "")}`);
	throw new Error(`pi-roam: ${name} on ${dataDir}: ${described(reply)}`);
}

/** A Pi's backup as a `backup-list` answer names it (the backup plugin's `PiBackup`). */
type ListedBackup = {
	readonly device: string;
	readonly name: string | null;
	readonly backedUpAt: number | null;
	readonly sessions: number;
};

/** The backups a `backup-list` answer names, newest first; a refusal fails with its text. */
function backupsOf(answer: unknown): readonly ListedBackup[] {
	refusedIn(answer);
	// The backup plugin's answer (`commands.ts`), from this install's server on the owner's own socket.
	return (answer as { readonly backups: readonly ListedBackup[] }).backups;
}

/**
 * A backup's line in the choice: its machine, when it last backed up and its sessions, then its device, the id
 * `--device` takes.
 */
function backupLine({ device, name, backedUpAt, sessions }: ListedBackup): string {
	const when =
		backedUpAt === null
			? "last backup not known"
			: `last backed up ${new Date(backedUpAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`;
	return `${name ?? "A Pi"} · ${when} · ${sessions === 1 ? "1 session" : `${sessions} sessions`} · ${device}`;
}

/** Fails with a backup command's refusal text, if `answer` is one. */
function refusedIn(answer: unknown): void {
	// The backup plugin's answer (`commands.ts`), from this install's server on the owner's own socket.
	const refused = answer as { readonly kind?: string; readonly text?: string };
	if (refused.kind === "refused") throw new Error(`pi-roam: ${refused.text}`);
}

/** Signs the Pi `pi` reaches in to Radius for a restore, unless it is: no remote access asked for, none turned on. */
async function radiusFor(pi: LoginPi): Promise<void> {
	if ((await radiusOf(pi)).signedIn !== null) return;
	await radiusSignIn(false, pi);
	console.log("pi-roam: signed in to Radius");
}

/** The person's answers on stdin, a line each: `ask` prints a question, takes the next line (kept if it came early). */
type Answers = { ask(question: string): Promise<string>; close(): void };

/** Reads answers from stdin; one asked for after stdin ended fails the command. */
function answers(): Answers {
	const lines = createInterface({ input: process.stdin, terminal: false });
	const next = lines[Symbol.asyncIterator]();
	return {
		ask: async (question) => {
			process.stdout.write(question);
			const line = await next.next();
			if (line.done === true) throw new Error("pi-roam: no answer: the input ended");
			return line.value.trim();
		},
		close: () => lines.close(),
	};
}

/** The index of the option the person picks among `options`, asked as `question` until one is picked. */
async function choose(prompts: Answers, question: string, options: readonly string[]): Promise<number> {
	const lines = options.map((option, at) => `  ${at + 1}) ${option}`).join("\n");
	for (;;) {
		const answer = Number(await prompts.ask(`${question}:\n${lines}\n> `));
		if (Number.isInteger(answer) && answer >= 1 && answer <= options.length) return answer - 1;
	}
}

/**
 * The server on `dirs.data` once it runs again after a start at `before`: a restart into the restored Pi. Waited for
 * as `untilRunning` waits: while a server answers, as long as it takes; 30 s without an answer is still starting; its
 * supervisor gone, the failure it kept.
 */
async function untilRestarted(dirs: PiDirs, before: number): Promise<Running> {
	const log = serverLog(dirs.state);
	let answered = Date.now();
	for (;;) {
		const server = await serverOn(dirs.data);
		if (server.kind === "running" && server.startedAt !== before) return server;
		if (server.kind === "running" || server.kind === "starting") answered = Date.now();
		if (server.kind === "none" && (await supervisorOn(dirs.data)).kind === "none") {
			throw new Error(await whyNotStarted(dirs.state, log));
		}
		if (Date.now() - answered > START_MS) throw new Error(stillStarting(log));
		await sleep(200);
	}
}

/**
 * A Pi's server as `status` and `list` find it (`stateOf`): a code, stable in `list --json` (programs match it), and
 * its label (`STATE_LABELS`) for people, free to change.
 */
type PiState =
	| "running"
	| "starting"
	| "stopped"
	| "notAnswering"
	| "supervisorNotAnswering"
	| "unproven"
	| "supervisorUnproven";

/**
 * A Pi as `list` lists it. One value prints as text and as `list --json`, so the two never disagree. Tagged by
 * `state` because a Pi the command could not ask has nothing to report but why. `port` may be missing: a stopped Pi's
 * port is its config's, and a start with `--port` keeps none, or the config is another shell's. `dataDir` is the real
 * path once `existingDataDir` accepted it, the directory the Pi's server and channels use, so a program that keys a Pi
 * by it gets one key whatever links lead there; a refused one has none, so it is the path as built, its error naming
 * the real one.
 */
type ListedPi =
	| { readonly name: string; readonly state: PiState; readonly port?: number; readonly dataDir: string }
	| { readonly name: string; readonly state: "unknown"; readonly dataDir: string; readonly error: string };

/**
 * Lists the Pis of this machine (`pis`) that started once, each with its state, port and data directory: as aligned
 * text, or as one JSON object (`json`) for programs.
 */
async function list(json: boolean): Promise<void> {
	const listed: ListedPi[] = [];
	for (const { name, dirs } of await pis()) {
		const pi = await listedOf(name, dirs);
		if (pi !== undefined) listed.push(pi);
	}
	if (json) console.log(JSON.stringify({ v: 1, pis: listed }));
	else printListed(listed);
}

/** The Pi `name` as listed; `undefined` before its first start. */
async function listedOf(name: string, dirs: PiDirs): Promise<ListedPi | undefined> {
	let found: string | undefined;
	try {
		found = await existingDataDir(dirs.data);
	} catch (error) {
		return notAsked(name, dirs.data, error);
	}
	if (found === undefined) return undefined;
	return asked(name, dirs.config, found).catch((error: unknown) => notAsked(name, found, error));
}

/**
 * The Pi `name` whose data directory `dataDir` exists, as its server and supervisor say; `undefined` before its first
 * start.
 */
async function asked(name: string, configDir: string, dataDir: string): Promise<ListedPi | undefined> {
	const server = await serverOn(dataDir);
	const state = await stateOf(dataDir, server);
	// A Pi is there once it started (its data folder holds `server/` then), and while anything holds its sockets.
	const started = await stat(join(dataDir, "server")).then(
		(stats) => stats.isDirectory(),
		() => false,
	);
	if (!started && state === "stopped") return undefined;
	const port =
		server.kind === "running"
			? server.port
			: ((await declaredPort(configDir)) ?? (await undeclaredPort(dataDir)).port);
	return { name, state, port: port === 0 ? undefined : port, dataDir };
}

/**
 * The port the Pi's `pi.json` in `configDir` declares, as its next start would take it: read by the config reader once
 * (its walk, ownership, schema and rules: a file it refuses whole declares none), for `pi-roam list` alone.
 */
async function declaredPort(configDir: string): Promise<number | undefined> {
	const reader = new ConfigReader(await configPlaces(configDir, NO_ADMIN), NODE_IO, process.env, { kind: "once" });
	try {
		const pi = (await reader.boot(context)).layers.pi;
		return pi.kind === "read" ? pi.value.port : undefined;
	} finally {
		reader.close();
	}
}

/**
 * The Pi `name` that the command could not ask, failing with `error`. The error is made well formed: a socket's answer
 * quoted in it is cut at a length (`local-socket.ts`), which can split a character, and JSON with a lone surrogate is
 * not valid I-JSON (RFC 7493; RFC 8259 leaves its reading unpredictable). The other strings come whole: a name
 * `isPiName` checked, a state of ours, a path decoded from the file system.
 */
function notAsked(name: string, dataDir: string, error: unknown): ListedPi {
	const why = error instanceof Error ? error.message : String(error);
	return { name, state: "unknown", dataDir, error: why.toWellFormed() };
}

/** Prints the Pis as aligned columns (an error where the data directory goes), or that there is none. */
function printListed(listed: readonly ListedPi[]): void {
	if (listed.length === 0) console.log(`no Pi yet: \`pi-roam\` starts the default one (${DEFAULT_PI})`);
	const rows = listed.map((pi) =>
		pi.state === "unknown"
			? [pi.name, STATE_LABELS[pi.state], "-", pi.error]
			: [pi.name, STATE_LABELS[pi.state], String(pi.port ?? "-"), pi.dataDir],
	);
	const width = (column: number): number => Math.max(...rows.map((row) => row[column]!.length));
	for (const [name, state, port, dir] of rows) {
		console.log(`${name!.padEnd(width(0))}  ${state!.padEnd(width(1))}  ${port!.padEnd(width(2))}  ${dir}`);
	}
}

/**
 * What `status` and `list` say of the server on `dataDir`: hung, as it says, or, with no server, starting while its
 * supervisor says it supervises (between two starts), not answering when the supervisor is hung, else stopped.
 */
async function stateOf(dataDir: string, server: ServerStatus | NoAnswer): Promise<PiState> {
	if (server.kind === "silent") return "notAnswering";
	if (server.kind === "unproven") return "unproven";
	if (server.kind !== "none") return server.kind;
	const supervisor = await supervisorOn(dataDir);
	if (supervisor.kind === "silent") return "supervisorNotAnswering";
	if (supervisor.kind === "unproven") return "supervisorUnproven";
	return supervisor.kind === "supervising" ? "starting" : "stopped";
}

/** A running server's answer to `status`. */
type Running = Extract<ServerStatus, { readonly kind: "running" }>;

/** The supervisor's answer to `status`. */
type Supervising = Extract<SupervisorAnswer, { readonly kind: "supervising" }>;

/** The server on `dataDir` as it says (starting or running), none, or hung (no answer within `ms`). */
async function serverOn(dataDir: string, ms = ASK_MS): Promise<ServerStatus | NoAnswer> {
	const reply = await askServer(dataDir, { kind: "status" }, ms);
	if (reply.kind !== "answered") return reply;
	if (reply.answer.kind === "starting" || reply.answer.kind === "running") return reply.answer;
	throw new Error(`pi-roam: the server on ${dataDir} answered its status with ${described(reply)}`);
}

/** The supervisor on `dataDir` (its pid, its server's), none, or hung (no answer within `ms`). */
async function supervisorOn(dataDir: string, ms = ASK_MS): Promise<Supervising | NoAnswer> {
	const reply = await askSupervisor(dataDir, { kind: "status" }, ms);
	if (reply.kind !== "answered") return reply;
	if (reply.answer.kind === "supervising") return reply.answer;
	throw new Error(`pi-roam: the supervisor on ${dataDir} answered its status with ${described(reply)}`);
}

/**
 * What the start line adds after the port: ". Open <link>" with a fresh owner link from the server on `dataDir` (a
 * sign-in plugin's command `owner-link`), or nothing while no plugin offers that command: the base runs without one.
 * With `publicHost` the same link at `https://<publicHost>` too, on a line of its own: its one-time token signs in at
 * either, once.
 */
async function opening(dataDir: string, publicHost?: string): Promise<string> {
	const link = await ownerLink(dataDir);
	if (link === undefined) return "";
	if (publicHost === undefined) return `. Open ${link}`;
	return `. Open ${link}\n${throughProxy(link, publicHost)}`;
}

/** A fresh owner link from the server on `dataDir` (`owner-link`), or `undefined` while no plugin offers it. */
async function ownerLink(dataDir: string): Promise<string | undefined> {
	const reply = await askServer(dataDir, { kind: "command", name: "owner-link" }, ASK_MS);
	if (reply.kind === "answered" && reply.answer.kind === "unknown") return undefined;
	if (reply.kind === "answered" && reply.answer.kind === "answer" && typeof reply.answer.value === "string") {
		return reply.answer.value;
	}
	throw new Error(`pi-roam: the server on ${dataDir} gave no owner link (${described(reply)})`);
}

/** A reply for an error message: the answer, or that nobody or a hung holder answered. */
function described(reply: Reply<ServerAnswer | SupervisorAnswer>): string {
	switch (reply.kind) {
		case "none":
			return "nobody holds its socket";
		case "silent":
			return "it does not answer";
		case "unproven":
			return "its pipe's holder could not prove it is this Pi's";
		case "answered":
			return JSON.stringify(reply.answer).slice(0, 200);
	}
}

/** Why a start refuses while a pre-rename build's server runs the Pi with the data directory `dataDir`. */
function preRenameRunning(dataDir: string): string {
	return `pi-roam: a server of a Pi Roam build from before 2026-12-21 runs ${dataDir}: pi-roam restart moves it to this build, pi-roam stop stops it`;
}

/**
 * The error for a channel at socket path `path` whose holder could not prove it is this Pi's (Windows, `local-pipe.ts`):
 * nothing it says is believed, and no process of its is signalled. It says what is known, not more: most likely another
 * process holds the pipe's name, but this Pi's own server whose key can't be read fails the proof too.
 */
function unprovenHolder(path: string): string {
	return `pi-roam: ${channelName(path)} is held by a process that could not prove it is this Pi's; if this Pi isn't running, stop that process, then start the Pi again`;
}

/**
 * Sends `name` to `pid` (a process group for a negative one); one that left meanwhile is fine. Windows has no process
 * groups: a negative pid there ends its leader alone, and any signal ends a process at once.
 */
function signal(pid: number, name: NodeJS.Signals): void {
	try {
		process.kill(process.platform === "win32" ? Math.abs(pid) : pid, name);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
	}
}

/** A command line Pi Roam does not understand: the usage, exit code 2. */
function usage(): never {
	console.error(USAGE);
	process.exit(2);
}
