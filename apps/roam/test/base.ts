// The base's process pieces a built-in plugin's test stands in for or drives (its own tier, not `/v1/testing`'s): the
// server's core facet over a runtime the test sets, the signed-in route's facet, the runner the base uses, the route's
// admission and a worker's start, the worker entry, a worker's runtime and its forced exit's bound.

export { WORKER } from "../src/install.ts";
export { admitRoute, SIGNED_IN, serverCoreFacet, startWorker, usedRunner } from "../src/server.ts";
export { FORCED_EXIT_MS, workerRuntime } from "../src/worker.ts";
