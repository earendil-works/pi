/** Only the user's environment supplies ACP launch commands, not project settings. */
import { isAbsolute } from "node:path";
import { SessionUpdate } from "@agentclientprotocol/sdk/experimental/v2";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { contentText, registerSessionResourceCleanup } from "@earendil-works/pi-ai";
import * as z from "zod/v4";
import type { ExtensionAPI } from "../../core/extensions/types.ts";
import { AcpConnection, type Launch } from "./connection.ts";
import { AcpResponse } from "./response.ts";

export default function acp(pi: ExtensionAPI): void {
	const config = process.env.PI_ACP_AGENTS;
	if (!config) return;

	const path = z.string().refine(isAbsolute, "Expected an absolute path");
	const roger = z
		.strictObject({
			cwd: path,
			peer: z.string().regex(/^[a-f0-9]{64}$/),
			dataDir: path.optional(),
			socket: path.optional(),
		})
		.transform(({ cwd, peer, dataDir, socket }): Launch => {
			const args = ["connect", "--peer", peer];
			if (dataDir) args.push("--data-dir", dataDir);
			if (socket) args.push("--socket", socket);
			return { command: "roger-acp", args, cwd };
		});
	const stdio = z
		.strictObject({
			cwd: path,
			command: z.tuple([z.string().min(1)], z.string()),
		})
		.transform(({ cwd, command: [command, ...args] }): Launch => ({ cwd, command, args }));
	const agents = z.record(z.string().regex(/^[\w.-]+$/), z.union([roger, stdio]));
	const parsed = agents.safeParse(JSON.parse(config));
	if (!parsed.success) throw new Error(`Invalid PI_ACP_AGENTS: ${z.prettifyError(parsed.error)}`);
	for (const [id, launch] of Object.entries(parsed.data)) registerAgent(pi, id, launch);
}

function registerAgent(pi: ExtensionAPI, id: string, launch: Launch): void {
	let connection: AcpConnection | undefined;
	let unregister: (() => void) | undefined;
	const close = () => {
		unregister?.();
		unregister = undefined;
		connection?.close();
		connection = undefined;
	};
	pi.on("session_shutdown", close);
	pi.on("session_tree", close);
	pi.on("model_select", ({ model }) => {
		if (model.provider !== "acp" || model.id !== id) close();
	});

	pi.registerVirtualModel({
		provider: "acp",
		id,
		name: `ACP · ${id}`,
		input: ["text"],
		route({ model, reason }, ctx) {
			if (reason !== "user") throw new Error(`ACP agents cannot handle a Pi ${reason} request`);
			const { ui } = ctx;
			const sessionId = ctx.sessionManager.getSessionId();

			async function run(response: AcpResponse, messages: readonly AgentMessage[], signal?: AbortSignal) {
				const pending = messages.slice(messages.findLastIndex((m) => m.role === "assistant") + 1);
				const text = pending
					.filter((m) => m.role === "user")
					.map((m) => contentText(m.content))
					.join("\n");
				if (!text.trim()) throw new Error("ACP agents require a text prompt");
				signal?.throwIfAborted();
				if (!connection) {
					connection = new AcpConnection(launch);
					// SDK hosts can dispose the session without emitting session_shutdown.
					unregister = registerSessionResourceCleanup((disposed) => {
						if (disposed === undefined || disposed === sessionId) close();
					});
				}
				const idle = await connection.prompt(
					text,
					(event) => {
						if (SessionUpdate.isToolCallUpdate(event)) ui.setStatus("acp", "ACP · remote tool");
						response.update(event);
					},
					signal,
				);
				signal?.throwIfAborted();
				response.finish(idle);
			}
			return {
				model,
				thinkingLevel: "off",
				stream(messages, signal) {
					const response = new AcpResponse(model);
					void run(response, messages, signal)
						.catch((error) => {
							close();
							response.fail(error, signal?.aborted ?? false);
						})
						.finally(() => ui.setStatus("acp", undefined));
					return response.stream;
				},
			};
		},
	});
}
