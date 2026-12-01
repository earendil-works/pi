import type * as ChildProcess from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { killProcessTree, killTrackedProcessTrees, type ProcessTree, trackProcessTree } from "../src/utils/shell.ts";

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

function fakeTree(kind: ProcessTree["kind"], pid: number, exitCode: number | null = null): ProcessTree {
	const child = { pid, exitCode, signalCode: null } as ChildProcess.ChildProcess;
	return kind === "job" ? { kind, child, kill: vi.fn(), terminateJob: vi.fn() } : { kind, child, kill: vi.fn() };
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
		const trees = [fakeTree("taskkill", 1234), fakeTree("taskkill", 5678), fakeTree("taskkill", 9012, 0)];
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

	// Processes started by Store apps (Store pwsh) leave the job; taskkill /T reaches them through their parents, so it
	// must run to its end before the job is terminated.
	it("waits for taskkill of job trees on Windows, then terminates their jobs", () => {
		Object.defineProperty(process, "platform", { configurable: true, value: "win32" });
		const order: string[] = [];
		spawnSyncMock.mockImplementation(() => order.push("taskkill"));
		const trees = [fakeTree("job", 1234), fakeTree("taskkill", 5678)];
		const job = trees[0];
		if (job.kind !== "job") throw new Error("expected a job tree");
		vi.mocked(job.terminateJob).mockImplementation(() => order.push("terminate"));
		for (const tree of trees) trackProcessTree(tree);

		killTrackedProcessTrees();

		expect(spawnSyncMock).toHaveBeenCalledWith(
			expect.stringMatching(/taskkill.exe$/),
			["/F", "/T", "/PID", "1234", "/PID", "5678"],
			expect.anything(),
		);
		expect(order).toEqual(["taskkill", "terminate"]);
		for (const tree of trees) expect(tree.kill).not.toHaveBeenCalled();
	});

	it("kills process groups through their own kill without waiting", () => {
		const tree = fakeTree("group", 5678);
		trackProcessTree(tree);

		killTrackedProcessTrees();

		expect(spawnSyncMock).not.toHaveBeenCalled();
		expect(tree.kill).toHaveBeenCalledTimes(1);
	});
});
