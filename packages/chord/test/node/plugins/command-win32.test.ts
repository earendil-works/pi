// Tests of Windows' tree kill in the commands installs run (`command.ts`), on any platform: `node:child_process`'s
// `spawn` is a stand-in in this file (each spawned process an event emitter the test drives), so a file of its own.
// An abort runs the system's `taskkill`; the call settles only once both the command and its killer are done, and a
// killer that fails while the command lives kills the command alone.

import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context, withCancel } from "../../../src/context/index.ts";
import { runCommand } from "../../../src/node/plugins/command.ts";

/** A spawned process stand-in: its pipes, its pid, its exit state and its kill calls. */
class FakeProcess extends EventEmitter {
	readonly stdout = new PassThrough();
	readonly stderr = new PassThrough();
	readonly pid = 4242;
	exitCode: number | null = null;
	signalCode: NodeJS.Signals | null = null;
	readonly kill = vi.fn(() => true);
	readonly command: string;

	constructor(command: string) {
		super();
		this.command = command;
	}

	/** Ends with `code`, as a process's `close` comes. */
	end(code: number): void {
		this.exitCode = code;
		this.emit("exit", code);
		this.emit("close", code);
	}
}

const spawned: FakeProcess[] = [];

vi.mock("node:child_process", () => ({
	spawn: (command: string) => {
		const child = new FakeProcess(command);
		spawned.push(child);
		return child;
	},
}));

/** Whether `promise` has settled after the pending events ran. */
async function settled(promise: Promise<unknown>): Promise<boolean> {
	let done = false;
	const mark = () => {
		done = true;
	};
	promise.then(mark, mark);
	await new Promise((resolve) => setImmediate(resolve));
	return done;
}

describe("runCommand on Windows: the tree kill", () => {
	const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
	beforeEach(() => {
		Object.defineProperty(process, "platform", { value: "win32" });
		spawned.length = 0;
	});
	afterEach(() => {
		Object.defineProperty(process, "platform", platform);
	});

	it("kills the command alone when taskkill fails while it lives, and settles once both are done", async () => {
		const { context: aborted, cancel } = withCancel(context);
		const running = runCommand("npm", ["pack"], "C:\\work", "npm pack", aborted);
		cancel(new Error("stop"));
		const [command, killer] = spawned;
		expect(killer?.command).toMatch(/System32[\\/]taskkill\.exe$/);
		killer!.end(1);
		expect(command!.kill).toHaveBeenCalledWith("SIGKILL");
		expect(await settled(running)).toBe(false);
		command!.end(1);
		await expect(running).rejects.toMatchObject({ message: "stop" });
	});

	it("waits for taskkill after the command closed", async () => {
		const { context: aborted, cancel } = withCancel(context);
		const running = runCommand("npm", ["pack"], "C:\\work", "npm pack", aborted);
		cancel(new Error("stop"));
		const [command, killer] = spawned;
		command!.end(1);
		expect(await settled(running)).toBe(false);
		killer!.end(0);
		await expect(running).rejects.toMatchObject({ message: "stop" });
		expect(command!.kill).not.toHaveBeenCalled();
	});

	it("kills the command alone when taskkill can't start", async () => {
		const { context: aborted, cancel } = withCancel(context);
		const running = runCommand("npm", ["pack"], "C:\\work", "npm pack", aborted);
		cancel(new Error("stop"));
		const [command, killer] = spawned;
		killer!.emit("error", new Error("ENOENT"));
		expect(command!.kill).toHaveBeenCalledWith("SIGKILL");
		command!.end(1);
		await expect(running).rejects.toMatchObject({ message: "stop" });
	});
});
