import { existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * The daemon the tests run: `PI_ENV_DAEMON` (CI points it at release builds), else the one `cargo build` built in
 * ../daemon.
 */
export const daemon =
	process.env.PI_ENV_DAEMON ??
	resolve(import.meta.dirname, `../daemon/target/debug/pi-env${process.platform === "win32" ? ".exe" : ""}`);
if (!existsSync(daemon)) {
	throw new Error(`Build the daemon first: npm run build:daemon in packages/env (missing ${daemon})`);
}

/**
 * What tests of bash semantics pass as `profile`: on Windows Git Bash, whose profile id is its path (string commands
 * without a profile run in the machine's shell for commands there, a PowerShell); elsewhere nothing, the default being
 * bash already.
 */
export const bashShell: { profile?: string } =
	process.platform === "win32"
		? { profile: `${process.env.ProgramFiles ?? "C:\\Program Files"}\\Git\\bin\\bash.exe` }
		: {};
