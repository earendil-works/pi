// Run as its own process by worker-lifetime.test.ts: stops a script inside a long built-in (abort, timeout, or
// close()) and prints when the result came and when the process exited.
import { CodemodeSandbox } from "../../src/runtime/worker-host.ts";

const how = process.argv[2];
if (how !== "abort" && how !== "timeout" && how !== "close") throw new Error(`Unknown stop mode: ${how}`);
const started = performance.now();
process.on("exit", () => {
	console.log(JSON.stringify({ type: "exit", elapsedMs: performance.now() - started }));
});
const controller = new AbortController();
let timer: ReturnType<typeof setTimeout> | undefined;
const sandbox = new CodemodeSandbox({
	memoryLimitBytes: 256 * 1024 * 1024,
	tools: [
		{
			name: "ready",
			execute: () => {
				if (how !== "timeout") {
					timer = setTimeout(() => {
						if (how === "abort") controller.abort();
						else void sandbox.close();
					}, 300);
				}
			},
		},
	],
});
try {
	// One sort of 3e6 numbers by their strings: a single built-in call that runs for many seconds.
	const result = await sandbox.execute(
		"const a = Array.from({ length: 3e6 }, (_, i) => (i * 7919) % 1000003); await tools.ready(); a.sort(); return a[0];",
		{ signal: controller.signal, timeoutMs: how === "timeout" ? 1000 : Number.POSITIVE_INFINITY },
	);
	if (result.ok) throw new Error("The script completed instead of being cancelled");
	await sandbox.close();
	console.log(JSON.stringify({ type: "result", kind: result.error.kind, elapsedMs: performance.now() - started }));
} finally {
	clearTimeout(timer);
	await sandbox.close();
}
