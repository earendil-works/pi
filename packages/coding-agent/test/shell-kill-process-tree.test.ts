import type * as ChildProcess from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	killProcessTree,
	killTrackedProcessTrees,
	type ProcessTree,
	spawnProcessTree,
	trackProcessTree,
} from "../src/utils/shell.ts";

const { spawnMock, spawnSyncMock } = vi.hoisted(() => ({
	spawnMock: vi.fn(),
	spawnSyncMock: vi.fn(),
}));

vi.mock("child_process", async (importOriginal) => ({
	...(await importOriginal<typeof ChildProcess>()),
	spawn: spawnMock,
	spawnSync: spawnSyncMock,
}));

const platformDescriptor = Object.getOwnPropertyDescriptor(process, "platform");

function fakeChild(pid: number, exitCode: number | null = null): ChildProcess.ChildProcess {
	return { pid, exitCode, signalCode: null, once: vi.fn() } as unknown as ChildProcess.ChildProcess;
}

function fakeTree(pid: number, exitCode: number | null = null): ProcessTree {
	return { child: fakeChild(pid, exitCode), kill: vi.fn() };
}

// Regression coverage for #11252: stop-before-kill is macOS-only and best-effort.
describe("killProcessTree", () => {
	beforeEach(() => {
		Object.defineProperty(process, "platform", { configurable: true, value: "darwin" });
		vi.spyOn(process, "kill").mockReturnValue(true);
	});

	afterEach(() => {
		vi.restoreAllMocks();
		if (platformDescriptor) Object.defineProperty(process, "platform", platformDescriptor);
	});

	it("stops the macOS process group before killing it without resuming it", () => {
		killProcessTree(1234);

		expect(vi.mocked(process.kill).mock.calls).toEqual([
			[-1234, "SIGSTOP"],
			[-1234, "SIGKILL"],
		]);
	});

	it("still kills the group when stopping fails", () => {
		vi.mocked(process.kill).mockImplementationOnce(() => {
			throw new Error("stop failed");
		});

		killProcessTree(1234);

		expect(vi.mocked(process.kill).mock.calls).toEqual([
			[-1234, "SIGSTOP"],
			[-1234, "SIGKILL"],
		]);
	});

	it("falls back to killing the shell when the group kill fails", () => {
		vi.mocked(process.kill).mockImplementation((pid, signal) => {
			if (pid < 0 && signal === "SIGKILL") throw new Error("group kill failed");
			return true;
		});

		killProcessTree(1234);

		expect(vi.mocked(process.kill).mock.calls).toEqual([
			[-1234, "SIGSTOP"],
			[-1234, "SIGKILL"],
			[1234, "SIGKILL"],
		]);
	});

	it("tolerates failure of both group signals and the fallback", () => {
		vi.mocked(process.kill).mockImplementation(() => {
			throw new Error("process no longer exists");
		});

		expect(() => killProcessTree(1234)).not.toThrow();
		expect(vi.mocked(process.kill).mock.calls).toEqual([
			[-1234, "SIGSTOP"],
			[-1234, "SIGKILL"],
			[1234, "SIGKILL"],
		]);
	});

	it("keeps Linux group termination unchanged", () => {
		Object.defineProperty(process, "platform", { configurable: true, value: "linux" });

		killProcessTree(1234);

		expect(vi.mocked(process.kill).mock.calls).toEqual([[-1234, "SIGKILL"]]);
	});
});

// Shutdown paths exit right after killing the tracked shells. On Windows an asynchronous taskkill lost
// that race: libuv's job object killed the shell first, and taskkill /T then missed its descendants.
describe("killTrackedProcessTrees", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		spawnMock.mockReset();
		spawnSyncMock.mockReset();
		if (platformDescriptor) Object.defineProperty(process, "platform", platformDescriptor);
	});

	it("waits for one taskkill of all running trees without a job on Windows", () => {
		Object.defineProperty(process, "platform", { configurable: true, value: "win32" });
		const trees = [fakeTree(1234), fakeTree(5678), fakeTree(9012, 0)];
		for (const tree of trees) trackProcessTree(tree);

		killTrackedProcessTrees();

		expect(spawnMock).not.toHaveBeenCalled();
		for (const tree of trees) expect(tree.kill).not.toHaveBeenCalled();
		expect(spawnSyncMock).toHaveBeenCalledTimes(1);
		expect(spawnSyncMock).toHaveBeenCalledWith(
			expect.stringMatching(/taskkill.exe$/),
			["/F", "/T", "/PID", "1234", "/PID", "5678"],
			expect.objectContaining({ timeout: 2000, windowsHide: true }),
		);

		killTrackedProcessTrees();
		expect(spawnSyncMock).toHaveBeenCalledTimes(1);
	});

	// Processes started by a Store app the command launched leave the job; taskkill /T reaches them through their
	// parents, so it runs to its end before the jobs are terminated. A kill() still waiting for its own taskkill when pi
	// exits never gets to start `terminate`, so the shutdown ends that job as well.
	it("waits for taskkill on Windows, then ends the jobs, also of a tree whose kill() was still waiting", () => {
		Object.defineProperty(process, "platform", { configurable: true, value: "win32" });
		const order: string[] = [];
		spawnSyncMock.mockImplementation((command: string, args: string[]) => {
			if (args[1]?.startsWith("pi-probe-")) return { status: 1 };
			order.push(command.endsWith("taskkill.exe") ? `taskkill ${args.slice(2).join(" ")}` : args.join(" "));
			return { status: 0 };
		});
		spawnMock.mockImplementation(() => fakeChild(4000 + spawnMock.mock.calls.length));
		const tracked = spawnProcessTree(process.execPath, ["-e", ""], { stdio: "ignore" });
		const aborted = spawnProcessTree(process.execPath, ["-e", ""], { stdio: "ignore" });
		trackProcessTree(tracked);
		// An abort whose taskkill has not finished when pi exits: its exit event never comes.
		aborted.kill();

		killTrackedProcessTrees();

		const jobs = spawnMock.mock.calls.filter(([, args]) => args[0] === "run").map(([, args]) => args[1]);
		expect(jobs).toHaveLength(2);
		expect(order[0]).toBe(`taskkill /PID ${tracked.child.pid}`);
		expect(order.slice(1).sort()).toEqual(jobs.map((job) => `terminate ${job}`).sort());
	});

	it("kills process groups through their own kill without waiting", () => {
		Object.defineProperty(process, "platform", { configurable: true, value: "linux" });
		const tree = fakeTree(5678);
		trackProcessTree(tree);

		killTrackedProcessTrees();

		expect(spawnSyncMock).not.toHaveBeenCalled();
		expect(tree.kill).toHaveBeenCalledTimes(1);
	});
});
