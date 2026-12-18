import { fauxAssistantMessage } from "@earendil-works/pi-ai";
import type { ExtensionAPI, UserMessageSubmissionStatus } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTestExtensionsResult, createTestResourceLoader } from "../utilities.ts";
import { createHarness, getUserTexts, type Harness, type HarnessOptions } from "./harness.ts";

const harnesses: Harness[] = [];

afterEach(() => {
	while (harnesses.length > 0) harnesses.pop()?.cleanup();
});

async function createExtensionHarness(options: HarnessOptions = {}, configure?: (pi: ExtensionAPI) => void) {
	const apis: ExtensionAPI[] = [];
	const factory = (pi: ExtensionAPI) => {
		apis.push(pi);
		configure?.(pi);
	};
	let extensions = await createTestExtensionsResult([factory]);
	const resourceLoader = createTestResourceLoader({ extensionsResult: extensions });
	resourceLoader.getExtensions = () => extensions;
	resourceLoader.reload = async () => {
		extensions = await createTestExtensionsResult([factory]);
	};
	const harness = await createHarness({ ...options, resourceLoader });
	harnesses.push(harness);
	return { ...harness, pi: apis[0] };
}

function startPausedRun(harness: Harness) {
	const started = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	harness.setResponses([
		async () => {
			started.resolve();
			await release.promise;
			return fauxAssistantMessage("first reply");
		},
	]);
	const run = harness.session.prompt("start");
	return { started: started.promise, release: release.resolve, run };
}

function observeSubmission(pi: ExtensionAPI, text: string) {
	const statuses: UserMessageSubmissionStatus[] = [];
	pi.sendUserMessage(text, {
		deliverAs: "followUp",
		onSubmissionStatus: (status) => {
			statuses.push(status);
		},
	});
	return statuses;
}

describe("pi.sendUserMessage follow-up submission status", () => {
	// Covers the submission-correlation portion of #12333.
	it("correlates identical inputs to their own session entries or queue clear", async () => {
		let userMessagesStarted = 0;
		const harness = await createExtensionHarness({}, (pi) => {
			pi.on("input", (event) => {
				if (event.source === "extension") return { action: "transform", text: "transformed" };
			});
			pi.on("message_start", ({ message }) => {
				if (message.role === "user" && ++userMessagesStarted === 3) harness.session.clearQueue();
			});
		});
		harness.session.setFollowUpMode("one-at-a-time");
		const paused = startPausedRun(harness);
		await paused.started;
		harness.appendResponses([fauxAssistantMessage("second reply"), fauxAssistantMessage("third reply")]);
		const submissions = Array.from({ length: 3 }, () => observeSubmission(harness.pi, "identical"));
		try {
			await vi.waitFor(() => expect(submissions).toEqual(Array.from({ length: 3 }, () => [{ kind: "queued" }])));
		} finally {
			paused.release();
			await paused.run;
		}

		const entries = harness.sessionManager
			.getEntries()
			.filter((entry) => entry.type === "message" && entry.message.role === "user");
		expect(getUserTexts(harness)).toEqual(["start", "transformed", "transformed"]);
		const [first, second, cleared] = submissions;
		for (const [statuses, entry] of [
			[first, entries[1]],
			[second, entries[2]],
		] as const) {
			expect(statuses).toEqual([
				{ kind: "queued" },
				{ kind: "selected" },
				{ kind: "picked_up" },
				{ kind: "appended", entryId: entry.id },
			]);
		}
		expect(entries[1].id).not.toBe(entries[2].id);
		expect(cleared).toEqual([{ kind: "queued" }, { kind: "cleared" }]);
	});

	it("reports selection without pickup when next-turn preparation fails", async () => {
		const harness = await createExtensionHarness();
		harness.session.agent.prepareNextTurnWithContext = () => {
			throw new Error("next turn failed");
		};
		const paused = startPausedRun(harness);
		await paused.started;
		const statuses = observeSubmission(harness.pi, "not picked up");
		try {
			await vi.waitFor(() => expect(statuses).toEqual([{ kind: "queued" }]));
		} finally {
			paused.release();
			await paused.run;
		}
		expect(statuses).toEqual([{ kind: "queued" }, { kind: "selected" }, { kind: "unknown" }]);
		expect(harness.session.agent.hasQueuedMessages()).toBe(false);
		expect(getUserTexts(harness)).toEqual(["start"]);
	});

	it("ends a selected observation when the final transcript flush throws", async () => {
		const harness = await createExtensionHarness();
		const appendMessage = harness.sessionManager.appendMessage.bind(harness.sessionManager);
		vi.spyOn(harness.sessionManager, "appendMessage").mockImplementation((message) => {
			if (message.role === "bashExecution") throw new Error("bash append failed");
			return appendMessage(message);
		});
		harness.session.agent.prepareNextTurnWithContext = () => {
			harness.session.recordBashResult("test command", {
				output: "",
				exitCode: 0,
				cancelled: false,
				truncated: false,
			});
			throw new Error("next turn failed before pickup");
		};
		const paused = startPausedRun(harness);
		const failure = expect(paused.run).rejects.toThrow("bash append failed");
		await paused.started;
		const statuses = observeSubmission(harness.pi, "not picked up");
		try {
			await vi.waitFor(() => expect(statuses).toEqual([{ kind: "queued" }]));
		} finally {
			paused.release();
			await failure;
		}
		expect(statuses).toEqual([{ kind: "queued" }, { kind: "selected" }, { kind: "unknown" }]);
		expect(harness.session.agent.hasQueuedMessages()).toBe(false);
		expect(getUserTexts(harness)).toEqual(["start"]);
		expect(harness.session.isIdle).toBe(true);
	});

	it("isolates observer throws and rejections on an idle prompt without queue events", async () => {
		const harness = await createExtensionHarness();
		harness.setResponses([fauxAssistantMessage("reply")]);
		const statuses: UserMessageSubmissionStatus[] = [];
		harness.pi.sendUserMessage("idle submission", {
			deliverAs: "followUp",
			onSubmissionStatus: (status) => {
				statuses.push(status);
				if (status.kind === "picked_up") throw new Error("observer threw");
				return Promise.reject(new Error("observer rejected"));
			},
		});
		await vi.waitFor(() => expect(statuses).toHaveLength(2));
		await harness.session.waitForIdle();
		const entry = harness.sessionManager
			.getEntries()
			.find((entry) => entry.type === "message" && entry.message.role === "user");
		expect(entry).toBeDefined();
		expect(statuses).toEqual([{ kind: "picked_up" }, { kind: "appended", entryId: entry?.id }]);
		expect(harness.faux.state.callCount).toBe(1);
	});

	it("does not await a pending observer before draining or reporting later statuses", async () => {
		const harness = await createExtensionHarness();
		const paused = startPausedRun(harness);
		await paused.started;
		harness.appendResponses([fauxAssistantMessage("follow-up reply")]);
		const queued = Promise.withResolvers<void>();
		const observer = Promise.withResolvers<void>();
		const statuses: UserMessageSubmissionStatus[] = [];
		harness.pi.sendUserMessage("follow-up", {
			deliverAs: "followUp",
			async onSubmissionStatus(status) {
				statuses.push(status);
				if (status.kind === "queued") {
					queued.resolve();
					await observer.promise;
				}
			},
		});
		try {
			await queued.promise;
			paused.release();
			await paused.run;
			expect(statuses.map((status) => status.kind)).toEqual(["queued", "selected", "picked_up", "appended"]);
		} finally {
			observer.resolve();
			paused.release();
		}
	});

	it.each(["agent_end", "agent_settled"] as const)("observes follow-ups submitted from %s", async (event) => {
		let statuses: UserMessageSubmissionStatus[] | undefined;
		const harness = await createExtensionHarness({}, (pi) => {
			const submitOnce = () => {
				statuses ??= observeSubmission(pi, "after first reply");
			};
			if (event === "agent_end") pi.on("agent_end", submitOnce);
			else pi.on("agent_settled", submitOnce);
		});
		harness.setResponses([fauxAssistantMessage("first reply"), fauxAssistantMessage("second reply")]);
		await harness.session.prompt("start");
		expect(statuses?.map((status) => status.kind)).toEqual(
			event === "agent_end" ? ["queued", "selected", "picked_up", "appended"] : ["picked_up", "appended"],
		);
		expect(getUserTexts(harness)).toEqual(["start", "after first reply"]);
	});

	it("does not dispatch a skipped follow-up on a later run when a settled listener throws", async () => {
		let statuses: UserMessageSubmissionStatus[] | undefined;
		const harness = await createExtensionHarness({}, (pi) => {
			pi.on("agent_settled", () => {
				statuses ??= observeSubmission(pi, "skipped submission");
			});
		});
		const unsubscribe = harness.session.subscribe((event) => {
			if (event.type !== "agent_settled") return;
			unsubscribe();
			throw new Error("settled listener failed");
		});
		harness.setResponses([fauxAssistantMessage("first reply"), fauxAssistantMessage("second reply")]);
		await expect(harness.session.prompt("start")).rejects.toThrow("settled listener failed");
		const statusesAfterFailure = statuses?.slice();
		await harness.session.prompt("later run");
		expect(statusesAfterFailure).toEqual([{ kind: "unknown" }]);
		expect(statuses).toEqual(statusesAfterFailure);
		expect(getUserTexts(harness)).toEqual(["start", "later run"]);
	});

	it("reports rejection before admission, including an unsupported delivery mode", async () => {
		const harness = await createExtensionHarness({ withConfiguredAuth: false });
		const errors: string[] = [];
		await harness.session.bindExtensions({
			onError: ({ event }) => {
				errors.push(event);
			},
		});
		const noAuth = observeSubmission(harness.pi, "no auth");
		const wrongMode: UserMessageSubmissionStatus[] = [];
		harness.pi.sendUserMessage("wrong mode", {
			deliverAs: "steer",
			onSubmissionStatus: (status) => {
				wrongMode.push(status);
			},
		});
		await vi.waitFor(() => expect(errors).toEqual(["send_user_message", "send_user_message"]));
		expect(noAuth).toEqual([{ kind: "rejected" }]);
		expect(wrongMode).toEqual([{ kind: "rejected" }]);
		expect(harness.sessionManager.getEntries()).toEqual([]);
		expect(harness.faux.state.callCount).toBe(0);
	});

	it("reports handled input and extension commands as unknown", async () => {
		const command = vi.fn();
		const harness = await createExtensionHarness({}, (pi) => {
			pi.on("input", () => ({ action: "handled" }));
			pi.registerCommand("test-command", {
				handler: async () => {
					command();
				},
			});
		});
		const handled = observeSubmission(harness.pi, "handled input");
		const dispatched: UserMessageSubmissionStatus[] = [];
		harness.pi.sendUserMessage("/test-command", {
			deliverAs: "followUp",
			expandPromptTemplates: true,
			onSubmissionStatus: (status) => {
				dispatched.push(status);
			},
		});
		await vi.waitFor(() => {
			expect(handled).toEqual([{ kind: "unknown" }]);
			expect(dispatched).toEqual([{ kind: "unknown" }]);
		});
		expect(command).toHaveBeenCalledOnce();
		expect(getUserTexts(harness)).toEqual([]);
	});

	it("does not attribute a message_end substitution to the original submission", async () => {
		const harness = await createExtensionHarness({}, (pi) => {
			pi.on("message_end", ({ message }) => {
				if (message.role === "user") return { message: { ...message, content: "substituted" } };
			});
		});
		harness.setResponses([fauxAssistantMessage("reply")]);
		const statuses = observeSubmission(harness.pi, "original");
		await vi.waitFor(() => expect(statuses).toEqual([{ kind: "picked_up" }, { kind: "unknown" }]));
		await harness.session.waitForIdle();
		expect(getUserTexts(harness)).toEqual(["substituted"]);
	});

	it.each([
		{ first: "clearQueue", second: "dispose", terminal: "cleared" },
		{ first: "dispose", second: "clearQueue", terminal: "unknown" },
	] as const)(
		"reports $terminal when $first precedes $second in the same tick",
		async ({ first, second, terminal }) => {
			const harness = await createExtensionHarness();
			const paused = startPausedRun(harness);
			await paused.started;
			const statuses = observeSubmission(harness.pi, "queued follow-up");
			try {
				await vi.waitFor(() => expect(statuses).toEqual([{ kind: "queued" }]));
				harness.session[first]();
				harness.session[second]();
				expect(statuses).toEqual([{ kind: "queued" }]);
			} finally {
				paused.release();
				await paused.run;
			}
			expect(statuses).toEqual([{ kind: "queued" }, { kind: terminal }]);
			expect(harness.session.agent.hasQueuedMessages()).toBe(false);
		},
	);

	it("retains selection when disposed before its observer can run", async () => {
		const harness = await createExtensionHarness();
		const paused = startPausedRun(harness);
		await paused.started;
		const statuses = observeSubmission(harness.pi, "queued follow-up");
		try {
			await vi.waitFor(() => expect(statuses).toEqual([{ kind: "queued" }]));
		} finally {
			const stopping = harness.session.abort();
			paused.release();
			await Promise.all([paused.run, stopping]);
		}
		harness.appendResponses([fauxAssistantMessage("follow-up reply")]);
		const continuation = harness.session.agent.continue();
		harness.session.dispose();
		expect(statuses).toEqual([{ kind: "queued" }]);
		await continuation;
		expect(statuses).toEqual([{ kind: "queued" }, { kind: "selected" }, { kind: "unknown" }]);
		expect(harness.session.agent.hasQueuedMessages()).toBe(false);
	});

	it.each(["reload", "dispose"] as const)(
		"ends observation on %s without clearing a still-queued message",
		async (end) => {
			const harness = await createExtensionHarness();
			const paused = startPausedRun(harness);
			await paused.started;
			const statuses = observeSubmission(harness.pi, "still pending");
			try {
				await vi.waitFor(() => expect(statuses).toEqual([{ kind: "queued" }]));
			} finally {
				const stopping = harness.session.abort();
				paused.release();
				await Promise.all([paused.run, stopping]);
			}
			expect(statuses).toEqual([{ kind: "queued" }]);
			await harness.session[end]();
			await vi.waitFor(() => expect(statuses).toEqual([{ kind: "queued" }, { kind: "unknown" }]));
			expect(harness.session.agent.hasQueuedMessages()).toBe(true);
			expect(harness.session.clearQueue().followUp).toEqual(["still pending"]);
			await Promise.resolve();
			expect(statuses).toEqual([{ kind: "queued" }, { kind: "unknown" }]);
		},
	);
});
