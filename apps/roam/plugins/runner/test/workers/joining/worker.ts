// A worker plugin of the runner's tests (`runner.test.ts`, built by `workerScripts`, run with the things and harness
// plugins): once the harness is open it stores a task in the session's Durable whose phase says `active` on the rig's
// gate (`gate.sock` in the runner's data directory), runs until its invocation is stopped, says `cleanup` and holds its
// cleanup until the test's word `go`. So a test sees a Durable close that joins a task still cleaning up.

import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { contribute, defineFacet, plugin, until, untilAborted } from "@earendil-works/pi-roam/v1";
import { defineExtension, defineTask, ROOT_CONVERSATION_ID, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";

/** The maker of the fixture's names. */
const runnerTestJoiningPlugin = plugin("roam-runner-test-joining");

/** The task: its input is the gate's path. */
const Joining = defineTask<string, { phase: "run" }, null>({
	name: runnerTestJoiningPlugin.id("joining"),
	version: 1,
	initial: () => ({ phase: "run" }),
	phases: {
		run: async (task, runtime, ctx) => {
			const gate = await opened(task.input);
			say(gate, "active");
			await untilAborted(ctx);
			say(gate, "cleanup");
			await word(gate, "go");
			gate.destroy();
			return runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), ctx);
		},
	},
	abort: (_task, runtime, ctx) => runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), ctx),
});

export default defineFacet((host, self) => {
	self.contribute(HarnessPlugins, [
		defineExtension({ name: runnerTestJoiningPlugin.id("joining"), tasks: [Joining] }),
	]);
	contribute(host, runnerTestJoiningPlugin.id("joining"), (object) => {
		const runtime = object.registry(WorkerRuntime);
		object.onLive(async (ctx) => {
			const harnesses = await runtime.value.host.registry(SessionHarness, ctx);
			const harness = await until(harnesses, (value) => value !== undefined, ctx);
			const gate = join(runtime.value.dir, "..", "..", "gate.sock");
			await harness!.durable.commit(
				(tx) =>
					tx.createTask(Joining, gate, {
						ownership: { kind: "conversation" },
						conversationId: ROOT_CONVERSATION_ID,
					}),
				ctx,
			);
		});
	});
});

/** The gate at `path`, connected. */
function opened(path: string): Promise<Socket> {
	return new Promise((resolve) => {
		const gate = connect(path, () => resolve(gate));
		gate.setEncoding("utf8");
	});
}

/** Says `event` on `gate`, as a stand-in reports. */
function say(gate: Socket, event: string): void {
	gate.write(`${JSON.stringify({ event, scripts: "" })}\n`);
}

/** Resolves once the test says `expected` on `gate`. */
function word(gate: Socket, expected: string): Promise<void> {
	return new Promise((resolve) => {
		const listen = (data: string) => {
			if (data.trim() !== expected) return;
			gate.off("data", listen);
			resolve();
		};
		gate.on("data", listen);
	});
}
