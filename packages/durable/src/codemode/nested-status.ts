/**
 * Follows the status of a code mode call's nested calls, so the call learns when the last call its script waits for
 * parks (and the call may park too) without reading every call's task on every commit.
 *
 * Problem: a script that waits on a call a gate parks is idle long before the call parks: the VM issues the call,
 * reports idle, and the gate runs afterwards in the nested call's own task. Something must tell the code mode call
 * when that task's status changes, and it must cost nothing per running output chunk: a script with 200 parallel
 * reads streams their output into the same document.
 *
 * Solution: one watch of the conversation's `pi.live`, armed only once the call first has a script that waits on
 * nothing but nested calls, and stopped when the call's attempt ends. A commit that parks no nested call (output,
 * details, diagnostics, a call that starts or ends, other parts of the document) is dropped after a look at its
 * operations; one that may have parked one calls `changed`, which reads the calls it cares about by task ID.
 */
import type { Context } from "@earendil-works/chord/context";
import type { Op } from "@earendil-works/chord/delta";
import type { JsonValue } from "@earendil-works/chord/json";
import { LiveDoc, type LiveState } from "../harness/live.ts";
import type { ToolExecutionApi } from "../harness/types.ts";
import type { DocumentWatch } from "../types.ts";

/** Calls `changed` after every commit that may have changed a nested call's status in the call's conversation. */
export class NestedStatusWatch {
	private readonly api: ToolExecutionApi;
	private readonly changed: () => void;
	private armed: Promise<DocumentWatch<LiveState> | undefined> | undefined;
	private stopped = false;

	constructor(api: ToolExecutionApi, changed: () => void) {
		this.api = api;
		this.changed = changed;
	}

	/**
	 * Arm the watch once; resolves once every later commit is sure to reach `changed`, so a status read after it misses
	 * no change. `context` is the call's invocation context: the watch ends with it.
	 */
	async arm(context: Context): Promise<void> {
		this.armed ??= this.api.watchDoc(LiveDoc, this.api.conversationId, context).then((watch) => {
			if (watch === undefined) return undefined;
			// Stopped while it was acquired: nothing may call back any more.
			if (this.stopped) {
				void watch.stop();
				return undefined;
			}
			watch.start(async (call) => {
				if (call.kind === "value" && call.ops.some(mayHaveParked)) this.changed();
			});
			return watch;
		});
		await this.armed;
	}

	/** Stop the watch, if armed; no `changed` call starts after this. */
	async stop(): Promise<void> {
		this.stopped = true;
		const watch = await this.armed?.catch(() => undefined);
		await watch?.stop();
	}
}

/**
 * Whether `op` may have parked a nested call: it sets a slot's `status` to `sleeping` or `waiting`, writes slots that
 * hold such a status, or replaces the document. A call that starts running, ends, or is added `pending` cannot make
 * the script parkable (an ended call's result reaches the code mode call by its own wait).
 */
function mayHaveParked(op: Op): boolean {
	if (op[0] === "r") return true;
	const path = op[1];
	if (path[0] !== "nestedTools") return false;
	if (op[0] === "s" && path.length === 3 && path[2] === "status") return parked(op[2]);
	if (op[0] === "s" && path.length <= 2) return holdsParked(op[2]);
	if (op[0] === "p" && path.length === 1) return op[4].some(parkedSlot);
	return false;
}

const parked = (status: JsonValue): boolean => status === "sleeping" || status === "waiting";

/** Whether a written slot, or a written array of slots, holds a parked one. */
function holdsParked(value: JsonValue): boolean {
	return Array.isArray(value) ? value.some(parkedSlot) : parkedSlot(value);
}

function parkedSlot(value: JsonValue): boolean {
	return typeof value === "object" && value !== null && !Array.isArray(value) && parked(value.status ?? null);
}
