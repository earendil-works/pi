// Where the SSH plugin's sockets go in the temporary folder (`packages/env/docs/paths.md`, "Short paths for sockets"):
// the rule the base's short links and pi-env's kept terminals follow; the Radius relay keeps a copy of its own.

import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

/** The longest socket path macOS binds, in bytes; elsewhere the folder never moves. */
const MAX_DARWIN_SOCKET_PATH_BYTES = 103;

/**
 * The folder `name` for sockets whose paths below it take at most `longest` more bytes (the separator, the longest
 * socket name and any suffix a program adds while it binds): `<tmpdir()>/<name>` when such a path fits; on macOS, where
 * `TMPDIR` may name a long folder (a Nix shell's), else `<DARWIN_USER_TEMP_DIR>/<name>`, short and private to the user
 * whatever the environment says. Elsewhere the first, also when too long: the bind then fails naming the path.
 */
export async function socketFolder(name: string, longest: number): Promise<string> {
	const usual = join(tmpdir(), name);
	if (process.platform !== "darwin" || Buffer.byteLength(usual) + longest <= MAX_DARWIN_SOCKET_PATH_BYTES)
		return usual;
	const { stdout } = await promisify(execFile)("/usr/bin/getconf", ["DARWIN_USER_TEMP_DIR"], { encoding: "utf8" });
	const said = stdout.trim();
	// A trust boundary: another program's output.
	if (!said.startsWith("/")) throw new Error(`ssh: getconf DARWIN_USER_TEMP_DIR said "${said}"`);
	return join(said, name);
}
