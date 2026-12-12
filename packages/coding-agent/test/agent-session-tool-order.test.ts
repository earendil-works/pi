/**
 * #12547: a reload or resume that registers the transcript's tools in another order
 * must render the prompt's tool sections in the transcript's declared order, so the
 * request prefix stays cache-identical.
 */
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Type } from "typebox";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DefaultResourceLoader } from "../src/core/resource-loader.ts";
import { createAgentSession, type InlineExtension } from "../src/core/sdk.ts";
import { SessionManager } from "../src/core/session-manager.ts";
import { SettingsManager } from "../src/core/settings-manager.ts";

describe("tool loadout order across late registration (#12547)", () => {
	let tempDir: string;
	let agentDir: string;

	beforeEach(() => {
		tempDir = join(tmpdir(), `pi-tool-order-${Date.now()}-${Math.random().toString(36).slice(2)}`);
		agentDir = join(tempDir, "agent");
		mkdirSync(agentDir, { recursive: true });
	});

	afterEach(() => {
		if (existsSync(tempDir)) {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	const toolReference = (name: string) => ({
		name,
		description: `${name} description`,
		parameters: Type.Object({}),
	});

	const defineTool = (name: string) => ({
		name,
		label: name,
		description: `${name} description`,
		promptSnippet: `${name} prompt snippet`,
		promptGuidelines: [`Use ${name} carefully.`],
		parameters: Type.Object({}),
		execute: async () => ({ content: [{ type: "text" as const, text: name }], details: {} }),
	});

	// The transcript declares early_tool before late_tool, but late_tool is registered
	// at load time and early_tool only in session_start after an await.
	const lateRegistrationExtensions: InlineExtension[] = [
		(pi) => {
			pi.registerTool(defineTool("late_tool"));
		},
		(pi) => {
			pi.on("session_start", async () => {
				await new Promise((resolve) => setTimeout(resolve, 10));
				pi.registerTool(defineTool("early_tool"));
			});
		},
	];

	async function createSession() {
		const settingsManager = SettingsManager.inMemory();
		const sessionManager = SessionManager.inMemory(tempDir);
		// #12547
		sessionManager.appendMessage({
			role: "system",
			content: "",
			toolsAdded: [toolReference("early_tool"), toolReference("late_tool")],
			timestamp: Date.now(),
		});
		const resourceLoader = new DefaultResourceLoader({
			cwd: tempDir,
			agentDir,
			settingsManager,
			extensionFactories: lateRegistrationExtensions,
		});
		await resourceLoader.reload();
		const { session } = await createAgentSession({
			cwd: tempDir,
			agentDir,
			settingsManager,
			sessionManager,
			resourceLoader,
		});
		await session.bindExtensions({});
		return { session };
	}

	it("keeps the transcript's tool order in the prompt sections when a tool registers late", async () => {
		const { session } = await createSession();
		try {
			const snippets = [...session.systemPrompt.matchAll(/^- .*: .* prompt snippet$/gm)].map((match) => match[0]);
			expect(snippets).toEqual(["- early_tool: early_tool prompt snippet", "- late_tool: late_tool prompt snippet"]);
		} finally {
			session.dispose();
		}
	});

	it("keeps the transcript's tool order after a reload of unchanged code", async () => {
		const { session } = await createSession();
		try {
			await session.reload();
			const snippets = [...session.systemPrompt.matchAll(/^- .*: .* prompt snippet$/gm)].map((match) => match[0]);
			expect(snippets).toEqual(["- early_tool: early_tool prompt snippet", "- late_tool: late_tool prompt snippet"]);
		} finally {
			session.dispose();
		}
	});

	it("keeps the transcript's tool order on resume", async () => {
		await createSession();
		const settingsManager = SettingsManager.inMemory();
		const sessionManager = SessionManager.inMemory(tempDir);
		sessionManager.appendMessage({
			role: "system",
			content: "",
			toolsAdded: [toolReference("early_tool"), toolReference("late_tool")],
			timestamp: Date.now(),
		});
		const resourceLoader = new DefaultResourceLoader({
			cwd: tempDir,
			agentDir,
			settingsManager,
			extensionFactories: lateRegistrationExtensions,
		});
		await resourceLoader.reload();
		const { session } = await createAgentSession({
			cwd: tempDir,
			agentDir,
			settingsManager,
			sessionManager,
			resourceLoader,
		});
		await session.bindExtensions({});
		try {
			const snippets = [...session.systemPrompt.matchAll(/^- .*: .* prompt snippet$/gm)].map((match) => match[0]);
			expect(snippets).toEqual(["- early_tool: early_tool prompt snippet", "- late_tool: late_tool prompt snippet"]);
		} finally {
			session.dispose();
		}
	});
});
