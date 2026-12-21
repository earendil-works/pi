// A stand-in for this computer's pi-env daemon, for This device's agent (`agent-cli.ts`, `device-agent.ts`): a Node
// script in a folder laid out as pi-env's `bin/` (`PI_ROAM_PI_ENV_DAEMONS`), answering `status`, `install`, `uninstall`
// and `--version` as pi-env does (`packages/env/docs/agent.md`), from a state file the case writes and changes freely:
// the status it reports, the version it has, the notes an install answers, whether an uninstall fails (exit 1, words on
// stderr, as an unregister that can't reach the gateway). Each command it ran is kept with its arguments and stdin.
// POSIX only (a script the system runs by its `#!` line).

import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** What `pi-env status` reports (the fields Pi reads, and what the real one adds). */
export type StandInStatus = {
	enrolled: boolean;
	serverId: string | null;
	organizationId: string | null;
	principalId: string | null;
	gateway: string | null;
	name: string | null;
	service: { kind: string; name: string; state: string } | null;
	relay: { relay: string; pid: number; serverId: string; updatedAt: string } | null;
	managedBy: string | null;
	version: string | null;
};

/** The stand-in's state: what it reports and how its commands answer. */
export type StandInState = {
	status: StandInStatus;
	/** The daemon's own version (`--version`). */
	version: string;
	/** What an install answers in `notes`. */
	notes: string[];
	/** Whether `uninstall` without `--force` fails, as when the gateway can't be reached. */
	unregisterFails: boolean;
	/** What an enrolling install makes the status: the enrolled agent's server id (organization and principal given). */
	enrollAs: { serverId: string; organizationId: string; principalId: string } | null;
};

/** One command the stand-in ran: its arguments and what it read on stdin. */
export type StandInCall = { args: string[]; stdin: string };

/** The stand-in: its `bin/` folder, its state (read and written), the commands it ran, and its removal. */
export type PiEnvStandIn = {
	readonly bin: string;
	state(): Promise<StandInState>;
	set(state: StandInState): Promise<void>;
	calls(): Promise<StandInCall[]>;
	close(): Promise<void>;
};

/** An agent not enrolled, as a fresh user's pi-env reports it. */
export const NOT_ENROLLED: StandInStatus = {
	enrolled: false,
	serverId: null,
	organizationId: null,
	principalId: null,
	gateway: null,
	name: null,
	service: null,
	relay: null,
	managedBy: null,
	version: null,
};

/** The script: pi-env's agent commands over the state file beside it. */
const SCRIPT = `#!/usr/bin/env node
const { readFileSync, writeFileSync, appendFileSync } = require("node:fs");
const { join } = require("node:path");
const dir = __dirname;
const file = join(dir, "state.json");
const state = JSON.parse(readFileSync(file, "utf8"));
const args = process.argv.slice(2);
let stdin = "";
try { stdin = args.includes("--code-stdin") ? readFileSync(0, "utf8") : ""; } catch {}
appendFileSync(join(dir, "calls.jsonl"), JSON.stringify({ args, stdin }) + "\\n");
const value = (flag) => { const at = args.indexOf(flag); return at < 0 ? null : args[at + 1]; };
const save = () => writeFileSync(file, JSON.stringify(state));
switch (args[0]) {
	case "--version":
		console.log("pi-env " + state.version);
		break;
	case "status":
		console.log(JSON.stringify(state.status));
		break;
	case "install": {
		if (args.includes("--code-stdin")) {
			const as = state.enrollAs;
			state.status = {
				...state.status, enrolled: true, serverId: as.serverId, organizationId: as.organizationId,
				principalId: as.principalId, gateway: value("--gateway"), name: value("--name"),
				managedBy: value("--managed-by"), version: state.version,
				service: { kind: "launchd", name: "dev.pi.env", state: "running" },
				relay: { relay: "connected", pid: 1, serverId: as.serverId, updatedAt: "2026-12-18T10:00:00Z" },
			};
		} else {
			state.status = { ...state.status, version: state.version };
		}
		save();
		console.error(state.notes.join("\\n"));
		console.log(JSON.stringify({ server_id: state.status.serverId, notes: state.notes, linger: null, changed: true, binary: "replaced" }));
		break;
	}
	case "uninstall": {
		if (state.unregisterFails && !args.includes("--force") && !args.includes("--keep-registration")) {
			console.error("pi-env uninstall: could not unregister this machine (gateway unreachable). Nothing was removed; pass --force");
			process.exit(1);
		}
		state.status = { enrolled: false, serverId: null, organizationId: null, principalId: null, gateway: null, name: null, service: null, relay: null, managedBy: null, version: null };
		save();
		console.log(JSON.stringify({ uninstalled: true, stateRemoved: true, unregistered: !args.includes("--keep-registration") }));
		break;
	}
	default:
		console.error("usage: pi-env <command>");
		process.exit(2);
}
`;

/** Starts a stand-in daemon for this computer in a new folder, its state `state`. */
export async function piEnvStandIn(state: StandInState): Promise<PiEnvStandIn> {
	const bin = await mkdtemp(join(tmpdir(), "pi-env-stand-in-"));
	const platform = process.platform === "win32" ? "windows" : process.platform;
	const dir = join(bin, `pi-env-${platform}-${process.arch}`);
	await mkdir(dir);
	const daemon = join(dir, "pi-env");
	await writeFile(daemon, SCRIPT);
	await chmod(daemon, 0o755);
	const file = join(dir, "state.json");
	const set = (next: StandInState) => writeFile(file, JSON.stringify(next));
	await set(state);
	await writeFile(join(dir, "calls.jsonl"), "");
	return {
		bin,
		state: async () => JSON.parse(await readFile(file, "utf8")) as StandInState,
		set,
		calls: async () =>
			(await readFile(join(dir, "calls.jsonl"), "utf8"))
				.split("\n")
				.filter((line) => line !== "")
				.map((line) => JSON.parse(line) as StandInCall),
		close: () => rm(bin, { recursive: true, force: true }),
	};
}

/** The daemon file of stand-in `standIn` (for `agentCli`). */
export function daemonOf(standIn: PiEnvStandIn): string {
	const platform = process.platform === "win32" ? "windows" : process.platform;
	return join(standIn.bin, `pi-env-${platform}-${process.arch}`, "pi-env");
}
