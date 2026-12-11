// A launcher that hands its stdout and stderr to a helper outside its process group, then exits when stdin closes.
import { spawn } from "node:child_process";

const helper = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
	stdio: ["ignore", "inherit", "inherit"],
	detached: true,
});
console.error(`helper ${helper.pid}`);
helper.unref();
process.stdin.resume();
process.stdin.on("end", () => process.exit(0));
