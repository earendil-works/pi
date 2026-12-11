// Starts a helper with pipes of its own (none of the server's), then exits while the helper keeps running.
import { spawn } from "node:child_process";

const helper = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
console.error(`helper ${helper.pid}`);
helper.unref();
setTimeout(() => process.exit(0), 50);
