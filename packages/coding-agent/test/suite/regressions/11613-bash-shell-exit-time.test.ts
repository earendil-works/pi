import { tmpdir } from "node:os";
import { describe, expect, it, vi } from "vitest";
import { createBashTool } from "../../../src/core/tools/bash.ts";

// Work between spawn() and the start of the shell's clock, as a loaded machine or a fork's extra setup takes it.
vi.mock("../../../src/utils/shell.ts", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../../../src/utils/shell.ts")>();
	return {
		...actual,
		trackDetachedChildPid: (pid: number) => {
			const until = performance.now() + 400;
			while (performance.now() < until) {}
			actual.trackDetachedChildPid(pid);
		},
	};
});

/**
 * Regression test for https://github.com/earendil-works/pi/issues/11613#issuecomment-7865033556
 *
 * When a timeout hits after the shell exited, the tool reports how long the shell ran. That clock started after
 * spawn() and the setup that follows it, while the shell already runs from spawn(). Slow setup made a shell that ran
 * `sleep 0.2` report "after 0 seconds". The clock now starts before spawn().
 */
describe.skipIf(process.platform === "win32")("issue #11613 shell run time with slow setup after spawn", () => {
	it("counts the shell's run time from spawn()", async () => {
		const bashTool = createBashTool(tmpdir());
		const ticker = `"${process.execPath}" -e "setInterval(() => console.log('tick'), 20)"`;
		const error = await bashTool
			.execute("test-11613-clock", { command: `${ticker} & sleep 0.2; echo boom >&2; exit 3`, timeout: 1 })
			.then(
				() => undefined,
				(err: unknown) => err,
			);
		expect(error).toBeInstanceOf(Error);
		const afterSeconds = Number(
			(error as Error).message.match(/The shell exited with code 3 after ([\d.]+) seconds/)?.[1],
		);
		expect(afterSeconds).toBeGreaterThanOrEqual(0.2);
	});
});
