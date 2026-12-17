// Test support for the image tests of `read`: the tool run on image bytes written into a temporary directory (one per
// test file, removed after its tests), and what its result carries.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import type { Model } from "@earendil-works/pi-ai";
import type { ToolDiagnostic, ToolExecutionApi, ToolExecutionResult } from "@earendil-works/pi-durable";
import { expect } from "vitest";
import { afterEachFile, beforeEachFile } from "../../../vitest.support-hooks.ts";
import { NodeExecutionEnv } from "../src/env/node.ts";
import type { ImageProcessor } from "../src/tools/image-processor.ts";
import { createReadTool } from "../src/tools/read.ts";

/** The directory `read` writes its files into: made again for each test file sharing the worker. */
export const directory = mkdtempSync(join(tmpdir(), "pi-durable-images-"));

beforeEachFile(() => mkdirSync(directory, { recursive: true }));

afterEachFile(() => rmSync(directory, { recursive: true, force: true }));

/** Run `read` on `bytes` written to `name`, for a conversation whose model takes `input`. */
export async function read(
	name: string,
	bytes: Uint8Array,
	options: {
		readonly images?: ImageProcessor;
		readonly input?: readonly string[];
		readonly resize?: { readonly maxWidth?: number; readonly maxHeight?: number; readonly maxBytes?: number };
		readonly env?: NodeExecutionEnv;
		readonly tool?: ReturnType<typeof createReadTool>;
	} = {},
): Promise<ToolExecutionResult> {
	writeFileSync(join(directory, name), bytes);
	const model = {
		id: "test",
		input: options.input ?? ["text", "image"],
		...(options.resize === undefined ? {} : { inputLimits: { images: { resize: options.resize } } }),
	} as unknown as Model<never>;
	const api = {
		env: options.env ?? new NodeExecutionEnv({ cwd: directory }),
		output: () => {},
		diagnostic: () => {},
		details: async () => {},
		agent: async () => ({ model: { provider: "test", modelId: "test" } }),
		models: { getModel: () => model },
	} as unknown as ToolExecutionApi;
	const tool = options.tool ?? createReadTool(options);
	// `read` never parks.
	return (await tool.execute({ path: name }, api, context)) as ToolExecutionResult;
}

/** The messages of a result's diagnostics. */
export function messages(result: ToolExecutionResult): string[] {
	return (result.diagnostics ?? []).map((diagnostic: ToolDiagnostic) => diagnostic.message);
}

/** The one image block a result carries as its whole output. */
export function onlyImage(result: ToolExecutionResult): { data: string; mimeType: string } {
	expect(result.output).toHaveLength(1);
	return (result.output as { data: string; mimeType: string }[])[0]!;
}
