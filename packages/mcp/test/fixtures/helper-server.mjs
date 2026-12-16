// Starts a helper with pipes of its own, then keeps running. On Windows the helper is detached so it leaves libuv's job
// object, which would otherwise end it with the server: only a tree kill started while the server runs reaches it.
import { spawn } from "node:child_process";

const helper = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
	stdio: "ignore",
	detached: process.platform === "win32",
});
console.error(`helper ${helper.pid}`);
helper.unref();
setInterval(() => {}, 1000);
