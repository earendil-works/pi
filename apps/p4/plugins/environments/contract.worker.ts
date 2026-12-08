// The machine interface's registry on session workers (target §7, §19), for worker facets of any plugin through
// `/v1/worker`: each machine kind's execution environment, keyed by kind (`MachineEnvs`). The owner's interface-wide
// harness part (`worker.ts`) asks the entry of a held machine's kind for the environment at a location on it, so the
// part never names a kind; a kind with no entry on this worker gives no environment. The first by plugin name keeps a
// kind contributed twice; the second is reported.

import type { Context, KindName, WorkspaceId } from "@earendil-works/p4/v1";
import type { ExecutionEnv, HarnessLocation } from "@earendil-works/p4/v1/worker";
import type { MachineId } from "./contract.ts";
import { environmentsPlugin } from "./plugin.ts";

/**
 * A machine kind's native side on a session's worker: the execution environment at `location` on its machine `machine`
 * (held by the session's agent with Work in `workspace`, where a kind's own server objects admit the agent).
 */
export type MachineEnvironment = {
	readonly kind: KindName;
	env(machine: MachineId, workspace: WorkspaceId, location: HarnessLocation, context: Context): Promise<ExecutionEnv>;
};

/** The machine kinds' environments on this worker, by kind name. */
export const MachineEnvs = environmentsPlugin.registry<
	readonly MachineEnvironment[],
	ReadonlyMap<KindName, MachineEnvironment>
>("envs", { version: 1 });
