// Loaded by vitest for every test file sharing a worker: closes, after the file, each host it set up and left open. A
// file in a process of its own left them to the process's exit; in a shared worker such a host runs on into the files
// after it: its heartbeat closes its silent links 30 s later, rejecting their calls during another file, and its
// routes keep resolving.

import { afterAll } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../src/context/index.ts";
import { fileHosts } from "./file-hosts.ts";

afterAll(async () => {
	for (const ref of fileHosts.splice(0)) {
		const host = ref.deref();
		// A host its test closed already gives back that close's outcome, which the test saw. A left host's close may
		// throw as its fixtures do (a throwing teardown): the exit this stands for ran no close at all.
		if (host !== undefined && !host.closing) await host.close(context).catch(() => {});
	}
});
