// A worker for worker-lifetime.test.ts that posts what Node's --watch leaks onto the worker channel, then a run that
// returned 42.
import { parentPort } from "node:worker_threads";

parentPort!.postMessage({ "watch:require": ["/worker.js"] });
parentPort!.postMessage({ "watch:import": ["file:///worker.js"] });
parentPort!.postMessage({
	type: "started",
	engine: "djs test",
	refused: false,
	state: {
		kind: "done",
		result: { ok: true, value: 42, output: [], calls: [], storeWrites: { set: {}, delete: [] } },
		dropped: [],
	},
});
