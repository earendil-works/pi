/**
 * The `submit_report` tool a worker calls to end an attempt.
 *
 * A run that ends without this call is treated as failed. The sink validates
 * the report against orchestrator state; a rejection keeps the run going so
 * the worker can fix the report or the work.
 */

import { Type } from "typebox";
import type { ToolDefinition } from "../extensions/types.ts";
import type { AttemptId, Report, TaskId } from "./types.ts";

const questionSchema = Type.Object({
	text: Type.String(),
	options: Type.Optional(Type.Array(Type.String())),
});

const failureReasonSchema = Type.Union([
	Type.Object({ kind: Type.Literal("product"), detail: Type.String() }),
	Type.Object({ kind: Type.Literal("contract"), detail: Type.String() }),
	Type.Object({ kind: Type.Literal("environment"), detail: Type.String() }),
	Type.Object({ kind: Type.Literal("budget"), detail: Type.String() }),
]);

const reportSchema = Type.Union([
	Type.Object({ kind: Type.Literal("progress"), note: Type.String() }),
	Type.Object({
		kind: Type.Literal("ready"),
		summary: Type.String(),
		commit: Type.String(),
		evidence: Type.Array(Type.String()),
		artifacts: Type.Array(Type.String()),
	}),
	Type.Object({ kind: Type.Literal("blocked"), question: questionSchema }),
	Type.Object({ kind: Type.Literal("failed"), reason: failureReasonSchema, evidence: Type.Array(Type.String()) }),
	Type.Object({ kind: Type.Literal("dropped"), reason: Type.String() }),
]);

/** Where a submitted report goes; the orchestrator store implements this. */
export interface ReportSink {
	submit(input: {
		taskId: TaskId;
		attemptId: AttemptId;
		report: Report;
	}): { kind: "accepted" } | { kind: "rejected"; reason: string };
}

/** Build the `submit_report` tool for one attempt. */
export function createSubmitReportTool(options: {
	taskId: TaskId;
	attemptId: AttemptId;
	sink: ReportSink;
}): ToolDefinition<typeof reportSchema, { accepted: boolean }> {
	return {
		name: "submit_report",
		label: "Submit report",
		description:
			"End this attempt with a structured report. Call it exactly once when the work is ready, blocked, failed, or needs no action. A ready report needs a commit and at least one evidence id.",
		parameters: reportSchema,
		async execute(_toolCallId, params, _signal, _onUpdate) {
			const result = options.sink.submit({
				taskId: options.taskId,
				attemptId: options.attemptId,
				report: params,
			});
			if (result.kind === "rejected") {
				return {
					content: [{ type: "text", text: `report rejected: ${result.reason}` }],
					details: { accepted: false },
					isError: true,
				};
			}
			return {
				content: [{ type: "text", text: "report accepted" }],
				details: { accepted: true },
			};
		},
	};
}
