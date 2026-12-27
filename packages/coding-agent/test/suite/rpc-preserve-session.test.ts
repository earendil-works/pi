import { afterEach, describe, expect, test, vi } from "vitest";
import type { AgentSessionRuntime } from "../../src/core/agent-session-runtime.ts";
import { runRpcMode } from "../../src/modes/rpc/rpc-mode.ts";
import { createHarness, type Harness } from "./harness.ts";

// `preserve_session` lets the RPC client ask the agent to exit on its own before the host
// hibernates the session: the agent answers with a success response, emits session_shutdown
// with reason "reload" (so extensions keep their state), and exits with code 0.

const rpcIo = vi.hoisted(() => ({
	outputLines: [] as string[],
	lineHandler: undefined as ((line: string) => void) | undefined,
}));

vi.mock("../../src/core/output-guard.js", () => ({
	flushRawStdout: vi.fn(async () => {}),
	takeOverStdout: vi.fn(),
	waitForRawStdoutBackpressure: vi.fn(async () => {}),
	writeRawStdout: (line: string) => {
		rpcIo.outputLines.push(line);
	},
}));

vi.mock("../../src/modes/interactive/theme/theme.js", () => ({ theme: {} }));

vi.mock("../../src/modes/rpc/jsonl.js", () => ({
	attachJsonlLineReader: vi.fn((_stream: NodeJS.ReadableStream, onLine: (line: string) => void) => {
		rpcIo.lineHandler = onLine;
		return () => {
			rpcIo.lineHandler = undefined;
		};
	}),
	serializeJsonLine: (value: unknown) => `${JSON.stringify(value)}\n`,
}));

function parseOutputLines(): Array<Record<string, unknown>> {
	return rpcIo.outputLines
		.flatMap((line) => line.split("\n"))
		.filter((line) => line.trim().length > 0)
		.map((line) => JSON.parse(line) as Record<string, unknown>);
}

function parseResponses(command: string): Array<Record<string, unknown>> {
	return parseOutputLines().filter((line) => line.type === "response" && line.command === command);
}

function createFakeRuntimeHost(harness: Harness, disposeReasons: string[]): AgentSessionRuntime {
	return {
		session: harness.session,
		newSession: vi.fn(async () => ({ cancelled: true })),
		switchSession: vi.fn(async () => ({ cancelled: true })),
		fork: vi.fn(async () => ({ cancelled: true, selectedText: "" })),
		dispose: vi.fn(async (reason: string) => {
			disposeReasons.push(reason);
		}),
		setRebindSession: vi.fn(),
	} as unknown as AgentSessionRuntime;
}

type NodeListener = Parameters<typeof process.on>[1];

type ListenerSnapshot = {
	stdinEnd: NodeListener[];
	signals: Map<NodeJS.Signals, NodeListener[]>;
};

function takeListenerSnapshot(): ListenerSnapshot {
	const signals: NodeJS.Signals[] = process.platform === "win32" ? ["SIGTERM"] : ["SIGTERM", "SIGHUP"];
	return {
		stdinEnd: process.stdin.listeners("end") as NodeListener[],
		signals: new Map(signals.map((signal) => [signal, process.listeners(signal) as NodeListener[]])),
	};
}

function restoreListeners(snapshot: ListenerSnapshot): void {
	for (const listener of process.stdin.listeners("end") as NodeListener[]) {
		if (!snapshot.stdinEnd.includes(listener)) {
			process.stdin.off("end", listener);
		}
	}

	for (const [signal, previousListeners] of snapshot.signals) {
		for (const listener of process.listeners(signal) as NodeListener[]) {
			if (!previousListeners.includes(listener)) {
				process.off(signal, listener);
			}
		}
	}
}

describe("RPC preserve_session command", () => {
	afterEach(() => {
		rpcIo.outputLines = [];
		rpcIo.lineHandler = undefined;
		vi.restoreAllMocks();
	});

	test("answers, disposes with reason reload and exits 0", async () => {
		const listenerSnapshot = takeListenerSnapshot();
		const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
		const harness = await createHarness();
		const disposeReasons: string[] = [];
		const runtimeHost = createFakeRuntimeHost(harness, disposeReasons);

		try {
			void runRpcMode(runtimeHost);
			await vi.waitFor(() => expect(rpcIo.lineHandler).toBeDefined());

			rpcIo.lineHandler?.(JSON.stringify({ id: "preserve-1", type: "preserve_session" }));

			await vi.waitFor(() => {
				expect(parseResponses("preserve_session")).toEqual([
					{
						id: "preserve-1",
						type: "response",
						command: "preserve_session",
						success: true,
					},
				]);
			});
			expect(disposeReasons).toEqual(["reload"]);
			await vi.waitFor(() => expect(exitSpy).toHaveBeenCalledWith(0));
		} finally {
			harness.cleanup();
			restoreListeners(listenerSnapshot);
		}
	});

	test("stdin EOF after preserve_session still disposes with reload and exits 0", async () => {
		const listenerSnapshot = takeListenerSnapshot();
		const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
		const harness = await createHarness();
		const disposeReasons: string[] = [];
		const runtimeHost = createFakeRuntimeHost(harness, disposeReasons);

		try {
			void runRpcMode(runtimeHost);
			await vi.waitFor(() => expect(rpcIo.lineHandler).toBeDefined());

			// A host that relays the command and closes stdin right away must not turn the
			// shutdown reason into the EOF's default "quit".
			rpcIo.lineHandler?.(JSON.stringify({ id: "eof-1", type: "preserve_session" }));
			process.stdin.emit("end");

			await vi.waitFor(() => expect(exitSpy).toHaveBeenCalledWith(0));
			expect(disposeReasons).toEqual(["reload"]);
			expect(parseResponses("preserve_session")).toEqual([
				{
					id: "eof-1",
					type: "response",
					command: "preserve_session",
					success: true,
				},
			]);
		} finally {
			harness.cleanup();
			restoreListeners(listenerSnapshot);
		}
	});
});
