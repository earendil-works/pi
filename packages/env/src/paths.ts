// Where Pi's tools keep their files on each platform (docs/paths.md, the one statement of the layout): the family
// folders of each kind (`piFoldersOn`, which p4 builds its Pis' folders on), and the folders found through pi-env below
// them: its data (enrollment, credentials, the installed binary), its state (`agent.log`, `status.json`), the Tools
// folder a deployment over SSH puts the binary in, and the Uploads folder of the sessions working on the machine. The
// daemon computes pi-env's the same way (`daemon/src/paths.rs`); both are checked against the shared fixture
// `docs/platform-paths.json`.

import { posix, win32 } from "node:path";
import type { RemoteInfo } from "./connection.ts";
import type { RemotePlatform } from "./ssh.ts";

/** The family folder of Pi's tools for each kind of file, in the platform's own spelling. */
export type PiFolders = {
	/** What a person writes and may share between machines. */
	readonly config: string;
	/** The machine's own data. */
	readonly data: string;
	/** Logs and other state worth keeping but not backing up. */
	readonly state: string;
	/** What can be made again. */
	readonly cache: string;
};

/** pi-env's folders, and the other folders found through it, in the platform's own spelling. */
export type EnvPaths = {
	/** The enrollment, the credentials, the port forwards and the installed binary. */
	readonly data: string;
	/** The agent's log and the status it reports. */
	readonly state: string;
	/** The pi-env binaries a deployment over SSH puts there. */
	readonly tools: string;
	/**
	 * p4's uploads: the files people attach and the agents make, one folder per session (or workspace) working on the
	 * machine, whichever Pi it belongs to.
	 */
	readonly uploads: string;
};

/**
 * The family folders on `platform` (Node's names) for the user whose home is `home`, the environment being `env`:
 * Apple's folders on macOS, which reads no variable, and its config in `~/.config/pi`; on Windows the config in
 * `<home>\.config\pi` too and the rest in `%LOCALAPPDATA%`; the XDG base directories elsewhere. A variable counts only
 * when it is an absolute path; paths are joined with the platform's separator, whatever the host's.
 */
export function piFoldersOn(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, home: string): PiFolders {
	if (platform === "darwin") {
		const library = posix.join(home, "Library");
		return {
			config: posix.join(home, ".config", "pi"),
			data: posix.join(library, "Application Support", "Pi"),
			state: posix.join(library, "Logs", "Pi"),
			cache: posix.join(library, "Caches", "Pi"),
		};
	}
	if (platform === "win32") {
		const local = win32.join(absoluteOr(win32, env.LOCALAPPDATA, win32.join(home, "AppData", "Local")), "Pi");
		return {
			config: win32.join(home, ".config", "pi"),
			data: local,
			state: win32.join(local, "Logs"),
			cache: win32.join(local, "Cache"),
		};
	}
	const base = (variable: string | undefined, fallback: string): string =>
		posix.join(absoluteOr(posix, variable, posix.join(home, fallback)), "pi");
	return {
		config: base(env.XDG_CONFIG_HOME, ".config"),
		data: base(env.XDG_DATA_HOME, ".local/share"),
		state: base(env.XDG_STATE_HOME, ".local/state"),
		cache: base(env.XDG_CACHE_HOME, ".cache"),
	};
}

/**
 * pi-env's folders on `platform` (`piFoldersOn`): `Env`, `Tools` and `Uploads` on macOS and Windows, lower case
 * elsewhere.
 * On Linux and Android no `XDG_*` variable counts: pi-env's files are found from every shell, service manager and `ssh`
 * command, whose variables differ, so they are where the defaults put them (docs/paths.md).
 */
export function envPathsOn(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, home: string): EnvPaths {
	const folders = piFoldersOn(platform, platform === "win32" ? env : {}, home);
	const titled = platform === "darwin" || platform === "win32";
	const { join } = platform === "win32" ? win32 : posix;
	return {
		data: join(folders.data, titled ? "Env" : "env"),
		state: join(folders.state, titled ? "Env" : "env"),
		tools: join(folders.data, titled ? "Tools" : "tools"),
		uploads: join(folders.data, titled ? "Uploads" : "uploads"),
	};
}

/**
 * The Tools folder on the remote system `remote` (`detectPlatform`), where `deployDaemon` puts `pi-env-<hash>`: from
 * its home and, on Windows, the `LOCALAPPDATA` its probe reported.
 */
export function remoteToolsDir(remote: Pick<RemotePlatform, "platform" | "home" | "dataHome">): string {
	const platform = remote.platform === "windows" ? "win32" : remote.platform;
	const env = remote.dataHome === undefined ? {} : { LOCALAPPDATA: remote.dataHome };
	return envPathsOn(platform, env, remote.home).tools;
}

/**
 * The Uploads folder on the machine whose daemon answered `info` (`hello`): from its system, its home and, on
 * Windows, the `LOCALAPPDATA` it reported.
 */
export function remoteUploadsDir(info: Pick<RemoteInfo, "os" | "home" | "dataHome">): string {
	const platform = info.os === "macos" ? "darwin" : info.os === "windows" ? "win32" : "linux";
	const env = info.dataHome === undefined ? {} : { LOCALAPPDATA: info.dataHome };
	return envPathsOn(platform, env, info.home).uploads;
}

/** `value` when it is an absolute path, else `fallback`: a trust boundary, the environment (the spec ignores others). */
function absoluteOr(paths: typeof posix, value: string | undefined, fallback: string): string {
	return value !== undefined && paths.isAbsolute(value) ? value : fallback;
}
