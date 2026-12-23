// A temporary folder whose sockets have paths too long for macOS, for the tests of where a plugin's sockets go then
// (`packages/env/docs/paths.md`, "Short paths for sockets"): there they move to the per-user temporary folder, elsewhere
// they stay and must still bind.

import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** A socket path's bytes past what macOS binds (103) and within what Linux does (107). */
const BETWEEN = 105;

/**
 * Makes a folder in the temporary folder in which a socket at `below` (`/pi-ssh-0123abcd/askpass.sock`) has a path macOS
 * can't bind: by far on macOS; elsewhere by two bytes, so that Linux binds it. The caller removes it.
 */
export function longTemp(below: string): Promise<string> {
	const base = join(tmpdir(), "pi-roam-");
	// `mkdtemp` adds six characters.
	const fits = BETWEEN - Buffer.byteLength(`${base}${below}`) - 6;
	return mkdtemp(`${base}${"x".repeat(process.platform === "darwin" ? 80 : Math.max(0, fits))}`);
}
