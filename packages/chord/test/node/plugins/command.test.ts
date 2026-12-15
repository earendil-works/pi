// Tests of the commands installs run (`command.ts`): a failure names the end of the output, at most `OUTPUT_TAIL`
// bytes, characters split across chunks kept whole; output is never kept whole; an abort kills the process group and
// rejects with the context's reason. Windows' tree kill is `command-win32.test.ts`.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context, withCancel } from "../../../src/context/index.ts";
import { OUTPUT_TAIL, runCommand } from "../../../src/node/plugins/command.ts";
import { rejection } from "../../support.ts";
import { tempRoot, writeFiles } from "./support.ts";

/** Runs a Node script as the command. */
function node(script: string, ctx = context): Promise<void> {
	return runCommand(process.execPath, ["-e", script], process.cwd(), "the step", ctx);
}

describe("runCommand", () => {
	it("names the end of a failure's output, at most OUTPUT_TAIL bytes of whole characters", async () => {
		const error = (await rejection(
			node("process.stderr.write('界'.repeat(50000) + 'end'); process.exitCode = 1"),
		)) as Error;
		const shown = error.message.split("failed (exit 1): ")[1] ?? "";
		expect(Buffer.byteLength(shown)).toBeLessThanOrEqual(OUTPUT_TAIL);
		expect(shown.endsWith("界界end")).toBe(true);
		expect(shown).not.toContain("\ufffd");
	});

	it("keeps a character split across chunks whole", async () => {
		const script =
			"const b = Buffer.from('界'); process.stdout.write(b.subarray(0, 1)); setTimeout(() => { process.stdout.write(b.subarray(1)); process.exitCode = 2; }, 50);";
		expect(await rejection(node(script))).toMatchObject({ message: "the step failed (exit 2): 界" });
	});

	it("succeeds after printing more than its tail on both outputs", async () => {
		await node("process.stdout.write('o'.repeat(3e6)); process.stderr.write('e'.repeat(3e6))");
	});

	it("rejects with the context's reason when aborted before or while it runs", async () => {
		const { context: before, cancel: cancelBefore } = withCancel(context);
		cancelBefore(new Error("early"));
		expect(await rejection(node("", before))).toMatchObject({ message: "early" });
		const tools = await tempRoot();
		await writeFiles(tools, {
			"started.mjs": `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(join(tools, "started"))}, ""); setTimeout(() => {}, 60_000);`,
		});
		const { context: running, cancel } = withCancel(context);
		const command = runCommand(process.execPath, [join(tools, "started.mjs")], tools, "the step", running);
		await vi.waitFor(() => expect(existsSync(join(tools, "started"))).toBe(true), { timeout: 10_000 });
		cancel(new Error("stop"));
		expect(await rejection(command)).toMatchObject({ message: "stop" });
	});

	it("rejects a command that can't start with its spawn error, or with the context's reason when cancelled", async () => {
		const missing = () => runCommand("no-such-command-chord-test", [], process.cwd(), "the step", context);
		expect(await rejection(missing())).toMatchObject({ code: "ENOENT" });
		const { context: cancelled, cancel } = withCancel(context);
		const running = runCommand("no-such-command-chord-test", [], process.cwd(), "the step", cancelled);
		cancel(new Error("stop"));
		expect(await rejection(running)).toMatchObject({ message: "stop" });
	});
});
