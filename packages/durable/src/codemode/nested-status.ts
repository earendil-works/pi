/**
 * The status of a code mode call's nested calls, as their `pi.live` slots show it, so the call learns when the last
 * call its script waits for parks (and the call may park too) without reading every call's task on every commit.
 *
 * Problem: a script that waits on a call a gate parks is idle long before the call parks: the VM issues the call,
 * reports idle, and the gate runs afterwards in the nested call's own task. Something must tell the code mode call
 * when that call parks, and it must cost nothing per running output chunk: a script with 200 parallel reads streams
 * their output into the same document.
 *
 * Solution: one watch of the conversation's `pi.live`, armed only once the call first has a script that waits on
 * nothing but nested calls, and stopped when the call's attempt ends. Its latest value answers a call's slot status
 * synchronously (`status()`), by the slot's position, remembered per task: slots are appended in creation order, so a
 * position changes only when a removal shifts the slots after it, which the last slot indexed tells. A commit that
 * parks no nested call (output, details, diagnostics, a call that starts or ends, other parts of the document) is
 * dropped after a look at its operations; one that may have parked one calls `changed`.
 */
import type { Context } from "@earendil-works/chord/context";
import type { Op } from "@earendil-works/chord/delta";
import type { JsonValue } from "@earendil-works/chord/json";
import { LiveDoc, type LiveState } from "../harness/live.ts";
import type { ToolExecutionApi } from "../harness/types.ts";
import type { DocumentWatch, TaskId } from "../types.ts";

/** Whether a slot status is a parked call's: `sleeping` or `waiting`. */
export function parkedStatus(status: JsonValue | undefined): boolean {
	return status === "sleeping" || status === "waiting";
}

/** The nested slots of the conversation's `pi.live`, followed once armed. */
export class NestedStatusWatch {
	private readonly api: ToolExecutionApi;
	private readonly changed: () => void;
	private arming: Promise<void> | undefined;
	private watch: DocumentWatch<LiveState> | undefined;
	private stopped = false;
	/** Each indexed slot's position, by its task; `indexed` slots are indexed, the last of them `last`. */
	private readonly positions = new Map<TaskId, number>();
	private indexed = 0;
	private last: TaskId | undefined;

	constructor(api: ToolExecutionApi, changed: () => void) {
		this.api = api;
		this.changed = changed;
	}

	/** Whether the watch is armed: `status()` answers from it. */
	get armed(): boolean {
		return this.watch !== undefined;
	}

	/**
	 * Arm the watch once; resolves once every later commit that may park a nested call is sure to reach `changed`, so a
	 * status read after it misses none. `context` is the call's invocation context: the watch ends with it.
	 */
	arm(context: Context): Promise<void> {
		this.arming ??= this.api.watchDoc(LiveDoc, this.api.conversationId, context).then((watch) => {
			if (watch === undefined) return;
			// Stopped while it was acquired: nothing may call back any more.
			if (this.stopped) {
				void watch.stop();
				return;
			}
			this.watch = watch;
			watch.start(async (call) => {
				if (call.kind === "value" && call.ops.some(mayHaveParked)) this.changed();
			});
		});
		return this.arming;
	}

	/** The status of `task`'s nested slot in the latest value the watch delivered; undefined while it shows none. */
	status(task: TaskId): JsonValue | undefined {
		const slots = this.watch?.value.nestedTools ?? [];
		let at = this.positions.get(task);
		if (at === undefined || slots[at]?.taskId !== task) at = this.locate(slots, task);
		return at === undefined ? undefined : slots[at]!.status;
	}

	/** Stop the watch, if armed; no `changed` call starts after this. */
	async stop(): Promise<void> {
		this.stopped = true;
		await this.arming?.catch(() => {});
		await this.watch?.stop();
	}

	/**
	 * Index the slots appended since the last lookup; all of them again when a removal shifted them (the last slot
	 * indexed moved, or `task`'s remembered position holds another task).
	 */
	private locate(slots: readonly { readonly taskId: TaskId }[], task: TaskId): number | undefined {
		const shifted =
			this.positions.has(task) || (this.last !== undefined && slots[this.indexed - 1]?.taskId !== this.last);
		if (shifted) {
			this.positions.clear();
			this.indexed = 0;
		}
		for (; this.indexed < slots.length; this.indexed++) this.positions.set(slots[this.indexed]!.taskId, this.indexed);
		this.last = slots[this.indexed - 1]?.taskId;
		return this.positions.get(task);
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
	if (op[0] === "s" && path.length === 3 && path[2] === "status") return parkedStatus(op[2]);
	if (op[0] === "s" && path.length <= 2) return holdsParked(op[2]);
	if (op[0] === "p" && path.length === 1) return op[4].some(parkedSlot);
	return false;
}

/** Whether a written slot, or a written array of slots, holds a parked one. */
function holdsParked(value: JsonValue): boolean {
	return Array.isArray(value) ? value.some(parkedSlot) : parkedSlot(value);
}

function parkedSlot(value: JsonValue): boolean {
	return typeof value === "object" && value !== null && !Array.isArray(value) && parkedStatus(value.status);
}
