// Tests of the worker's side as its own entry point (`@earendil-works/chord/workers/child`): importing it loads no
// esbuild, so a forked worker does not pay for the server's worker base build; the crossing of reports and errors it
// exports, for an app's own runner, crosses them as the workers component does.

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { deserialize, serialize } from "node:v8";
import { describe, expect, it } from "vitest";
import { ChordError, isChordError } from "../../../src/data/index.ts";
import type { ReloadReport } from "../../../src/host/index.ts";
import { crossed, crossedReport, uncrossed, uncrossedReport } from "../../../src/node/workers/child.ts";

describe("the child entry's imports", () => {
	it("loads no esbuild: a worker importing workerMain and processLock never imports it", () => {
		const child = fileURLToPath(new URL("../../../src/node/workers/child.ts", import.meta.url));
		// A hook refusing esbuild, then the child entry imported.
		const script = [
			'import { registerHooks } from "node:module";',
			"registerHooks({ resolve(specifier, context, next) {",
			'  if (specifier === "esbuild") throw new Error("esbuild imported");',
			"  return next(specifier, context);",
			"} });",
			`const { processLock, workerMain, crossedReport, uncrossedReport } = await import(${JSON.stringify(child)});`,
			"console.log(typeof processLock, typeof workerMain, typeof crossedReport, typeof uncrossedReport);",
		].join("\n");
		const output = execFileSync(
			process.execPath,
			["--experimental-strip-types", "--no-warnings", "--input-type=module", "--eval", script],
			{ encoding: "utf8" },
		);
		expect(output.trim()).toBe("function function function function");
	});
});

// ERNDL-1296: Pi Roam's runner crosses its workers' reports and errors as Chord's workers do, through these exports.
describe("crossing reports and errors over a worker's control channel", () => {
	it("a report's failed plugins and parked causes cross the IPC channel's serialization with their codes, reasons and messages, never a stack or a cause", () => {
		const plain = new Error("plain failure", { cause: new Error("inner") });
		const report: ReloadReport = {
			plugins: { added: ["@test/a"], changed: ["@test/b"], removed: [] },
			failed: [
				{ plugin: "@test/a", error: new ChordError({ code: "invalid", reason: "args", message: "bad args" }) },
				{ plugin: "@test/b", error: plain },
			],
			objects: [
				{ object: "test.one", kind: "restarted" },
				{
					object: "test.two",
					kind: "parked",
					cause: { kind: "waiting", error: new ChordError({ code: "unavailable", message: "not served" }) },
				},
			],
		};
		// What the IPC channel's advanced serialization does to a control message.
		const back = uncrossedReport(deserialize(serialize(crossedReport(report))));
		expect(back.plugins).toEqual(report.plugins);
		const [chord, other] = back.failed;
		expect([
			chord?.plugin,
			isChordError(chord?.error) && chord.error.code,
			(chord?.error as ChordError).reason,
		]).toEqual(["@test/a", "invalid", "args"]);
		expect([other?.plugin, (other?.error as Error).message, (other?.error as Error).cause]).toEqual([
			"@test/b",
			"plain failure",
			undefined,
		]);
		expect(back.objects[0]).toEqual({ object: "test.one", kind: "restarted" });
		const parked = back.objects[1];
		expect(parked?.kind === "parked" && isChordError(parked.cause.error) && parked.cause.error.code).toBe(
			"unavailable",
		);
		expect(JSON.stringify(crossedReport(report))).not.toContain("stack");
	});

	it("one error crosses as its message and a ChordError's code and reason", () => {
		const error = new ChordError({ code: "released", reason: "closed", message: "workers: closed" });
		expect(crossed(error)).toEqual({ message: "workers: closed", code: "released", reason: "closed" });
		const back = uncrossed(deserialize(serialize(crossed(error))));
		expect([isChordError(back) && back.code, (back as ChordError).reason, back.message]).toEqual([
			"released",
			"closed",
			"workers: closed",
		]);
		expect(crossed(new Error("x", { cause: "y" }))).toEqual({ message: "x" });
	});
});
