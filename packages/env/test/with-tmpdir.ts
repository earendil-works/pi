// Runs a daemon with its temporary folder set (TMPDIR, TEMP and TMP), for the kept terminals' tests on Windows, which
// has no `env` command: `node with-tmpdir.ts <folder> <daemon> [args...]`. The daemon shares this process's stdio, so
// the connection talks to it directly, and this process exits with it.
import { spawn } from "node:child_process";

const [folder, daemon, ...args] = process.argv.slice(2);
if (folder === undefined || daemon === undefined) throw new Error("usage: with-tmpdir.ts <folder> <daemon> [args...]");
const child = spawn(daemon, args, {
	stdio: "inherit",
	env: { ...process.env, TMPDIR: folder, TEMP: folder, TMP: folder },
});
child.on("exit", (code) => process.exit(code ?? 1));
