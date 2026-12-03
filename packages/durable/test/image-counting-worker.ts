// A worker file for images-pi-images.test.ts: pi-images' own thread (`src/images/pi-images/node-worker.ts`), with every
// answer's data replaced by how many instances the thread made so far.
import { parentPort } from "node:worker_threads";
import type { PrepareReply } from "../src/images/thread.ts";

let instances = 0;
const instantiate = WebAssembly.instantiate.bind(WebAssembly) as (...args: unknown[]) => Promise<unknown>;
WebAssembly.instantiate = ((...args: unknown[]) => {
	instances++;
	return instantiate(...args);
}) as typeof WebAssembly.instantiate;
const port = parentPort!;
const post = port.postMessage.bind(port);
port.postMessage = (reply: PrepareReply) =>
	post(
		reply.kind === "prepared" && reply.result !== undefined
			? { ...reply, result: { ...reply.result, data: String(instances) } }
			: reply,
	);
await import("../src/images/pi-images/node-worker.ts");
