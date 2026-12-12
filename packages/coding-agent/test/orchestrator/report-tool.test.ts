import { describe, expect, it } from "vitest";
import type { ExtensionToolContext } from "../../src/core/extensions/types.ts";
import { createSubmitReportTool, type ReportSink } from "../../src/core/orchestrator/report-tool.ts";
import type { Report } from "../../src/core/orchestrator/types.ts";

// submit_report never reads the extension context.
const context = {} as ExtensionToolContext;

function makeSink(result: { kind: "accepted" } | { kind: "rejected"; reason: string }) {
	const reports: Report[] = [];
	const sink: ReportSink = {
		submit(input) {
			reports.push(input.report);
			return result;
		},
	};
	return { sink, reports };
}

describe("submit_report tool", () => {
	it("accepts a ready report and passes it to the sink", async () => {
		const { sink, reports } = makeSink({ kind: "accepted" });
		const tool = createSubmitReportTool({ taskId: "t1", attemptId: "a1", sink });
		const result = await tool.execute(
			"call-1",
			{ kind: "ready", summary: "done", commit: "abc", evidence: ["e1"], artifacts: [] },
			undefined,
			undefined,
			context,
		);
		expect(result.isError).toBeUndefined();
		expect(result.details).toEqual({ accepted: true });
		expect(reports).toHaveLength(1);
		expect(reports[0]?.kind).toBe("ready");
	});

	it("returns a tool error when the sink rejects the report", async () => {
		const { sink } = makeSink({ kind: "rejected", reason: "ready requires evidence" });
		const tool = createSubmitReportTool({ taskId: "t1", attemptId: "a1", sink });
		const result = await tool.execute(
			"call-1",
			{ kind: "ready", summary: "done", commit: "abc", evidence: [], artifacts: [] },
			undefined,
			undefined,
			context,
		);
		expect(result.isError).toBe(true);
		expect(result.details).toEqual({ accepted: false });
	});

	it("passes blocked questions through", async () => {
		const { sink, reports } = makeSink({ kind: "accepted" });
		const tool = createSubmitReportTool({ taskId: "t1", attemptId: "a1", sink });
		await tool.execute(
			"call-1",
			{ kind: "blocked", question: { text: "which API version?", options: ["v1", "v2"] } },
			undefined,
			undefined,
			context,
		);
		expect(reports[0]).toEqual({ kind: "blocked", question: { text: "which API version?", options: ["v1", "v2"] } });
	});
});
