/** Project remote messages into Pi content. Remote tool activity is not a request to run a local tool. */
import { ContentBlock, IdleStateUpdate, SessionUpdate } from "@agentclientprotocol/sdk/experimental/v2";
import {
	type Api,
	type AssistantMessage,
	createAssistantMessageEventStream,
	type Model,
	type TextContent,
	type ThinkingContent,
} from "@earendil-works/pi-ai";

type Block = TextContent | ThinkingContent;

export class AcpResponse {
	readonly stream = createAssistantMessageEventStream();
	private readonly message: AssistantMessage;
	private readonly blocks = new Map<string, { block: Block; index: number }>();

	constructor(model: Model<Api>) {
		this.message = {
			role: "assistant",
			api: model.api,
			provider: model.provider,
			model: model.id,
			timestamp: Date.now(),
			content: [],
			stopReason: "pending",
			usage: {
				input: 0,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				totalTokens: 0,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			},
		};
		this.stream.push({ type: "start", partial: this.message });
	}

	update(event: SessionUpdate): void {
		if (SessionUpdate.isAgentMessageChunk(event) || SessionUpdate.isAgentThoughtChunk(event)) {
			if (!ContentBlock.isText(event.content)) return;
			const kind = event.sessionUpdate === "agent_message_chunk" ? "text" : "thinking";
			this.write(event.messageId, kind, event.content.text, "append");
		} else if (SessionUpdate.isAgentMessage(event) || SessionUpdate.isAgentThought(event)) {
			if (event.content === undefined) return;
			const kind = event.sessionUpdate === "agent_message" ? "text" : "thinking";
			const value =
				event.content
					?.filter(ContentBlock.isText)
					.map((c) => c.text)
					.join("") ?? "";
			this.write(event.messageId, kind, value, "replace");
		}
	}

	private write(id: string, kind: Block["type"], text: string, mode: "append" | "replace"): void {
		const partial = this.message;
		let entry = this.blocks.get(id);
		if (!entry) {
			if (!text) return;
			const block: Block = kind === "thinking" ? { type: kind, thinking: "" } : { type: kind, text: "" };
			entry = { block, index: partial.content.length };
			this.blocks.set(id, entry);
			partial.content.push(block);
			this.stream.push({ type: `${kind}_start`, contentIndex: entry.index, partial });
		}
		const { block, index } = entry;
		if (kind !== block.type) throw new Error("ACP message changed kind");
		const before = block.type === "text" ? block.text : block.thinking;
		const after = mode === "append" ? before + text : text;
		if (after === before) return;
		if (block.type === "text") block.text = after;
		else block.thinking = after;
		// Full updates replace, not append. Pi renders the corrected partial on non-prefix edits.
		const delta = mode === "append" ? text : after.startsWith(before) ? after.slice(before.length) : "";
		this.stream.push({ type: `${kind}_delta`, contentIndex: index, delta, partial });
	}

	// A later snapshot can still replace a thought after the answer has started.
	private finishBlocks(): void {
		for (const { block, index } of this.blocks.values()) {
			const content = block.type === "text" ? block.text : block.thinking;
			this.stream.push({ type: `${block.type}_end`, contentIndex: index, content, partial: this.message });
		}
	}

	finish(idle: IdleStateUpdate): void {
		if (IdleStateUpdate.isError(idle)) throw new Error(idle.error?.message ?? "ACP agent failed");
		if (idle.stopReason === "cancelled") {
			this.fail("Cancelled", true);
			return;
		}
		if (idle.stopReason && !["end_turn", "max_tokens", "max_turn_requests"].includes(idle.stopReason)) {
			throw new Error(`ACP agent stopped: ${idle.stopReason}`);
		}
		this.finishBlocks();
		const reason = idle.stopReason?.startsWith("max_") ? "length" : "stop";
		this.message.stopReason = reason;
		this.stream.push({ type: "done", reason, message: this.message });
		this.stream.end();
	}

	fail(error: unknown, aborted: boolean): void {
		this.finishBlocks();
		const reason = aborted ? "aborted" : "error";
		this.message.stopReason = reason;
		this.message.retryable = false;
		this.message.errorMessage = error instanceof Error ? error.message : String(error);
		this.stream.push({ type: "error", reason, error: this.message });
		this.stream.end();
	}
}
