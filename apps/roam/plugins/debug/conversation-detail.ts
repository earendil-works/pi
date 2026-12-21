// One conversation as the debug view shows it (`SessionDebug.conversation`): its record, its agent as Durable resolves
// it now, the system prompt and tools the model has (replayed from the context's system messages, so what was sent,
// never a fresh render), the context's messages by size, and its Durable documents.

import type { Context } from "@earendil-works/pi-roam/v1";
import {
	type Agent,
	AgentDoc,
	type ContextView,
	type Conversation,
	type Harness,
	InboxDoc,
	LiveDoc,
	type Message,
	ProviderDoc,
	UsageDoc,
} from "@earendil-works/pi-roam/v1/worker";
import type {
	AgentDetail,
	ContextDetail,
	ContextMessage,
	ConversationDetail,
	ExtensionDetail,
	PromptInEffect,
} from "./own.ts";
import { rawJson } from "./raw-json.ts";

/** Conversation `conversation` of `durable` as the debug view shows it (see the file's head). */
export async function conversationDetail(
	durable: Harness,
	conversation: Conversation,
	context: Context,
): Promise<ConversationDetail> {
	const id = conversation.id;
	// A commit that only reads writes nothing and never reaches storage (the harness's `topLevel` reads so too).
	const record = await durable.commit((tx) => tx.conversation(id), context);
	const [agent, view] = [await conversation.agent(context), await conversation.context(context)];
	const docs: Record<string, unknown> = {
		[AgentDoc.definition.kind]: await durable.snapshot(AgentDoc, id, context),
		[ProviderDoc.definition.kind]: await durable.snapshot(ProviderDoc, id, context),
		[LiveDoc.definition.kind]: await durable.snapshot(LiveDoc, id, context),
		[InboxDoc.definition.kind]: await durable.snapshot(InboxDoc, id, context),
		[UsageDoc.definition.kind]: await durable.snapshot(UsageDoc, id, context),
	};
	return {
		record: rawJson(record ?? null),
		agent: agentDetail(agent),
		prompt: promptInEffect(view),
		context: contextDetail(view),
		docs: Object.fromEntries(Object.entries(docs).map(([kind, value]) => [kind, rawJson(value ?? null)])),
	};
}

/** The resolved agent's names and settings (its tools and sections by name; their declarations are the prompt's). */
function agentDetail(agent: Agent): AgentDetail {
	return {
		model: agent.model === undefined ? null : { provider: agent.model.provider, modelId: agent.model.modelId },
		thinkingLevel: agent.thinkingLevel,
		cwd: agent.cwd ?? null,
		maxTurns: agent.maxTurns ?? null,
		instructions: agent.instructions ?? null,
		compaction: rawJson(agent.compaction ?? null),
		extensions: agent.extensions.map(
			(extension): ExtensionDetail => ({
				name: extension.name,
				namespace: extension.namespace?.name ?? null,
				tools: (extension.tools ?? []).map((tool) => tool.name),
				sections: (extension.sections ?? []).map((section) => section.key),
				hooks: (extension.hooks ?? []).map((hook) => ({ task: hook.task, handlers: Object.keys(hook.handlers) })),
				tasks: (extension.tasks ?? []).map((task) => task.definition.name),
			}),
		),
		tools: agent.tools.map((tool) => tool.name),
		callable: agent.callable.map((tool) => tool.name),
		sections: agent.sections.map((section) => section.key),
	};
}

/**
 * The prompt and tools the model has: the context's system messages replayed in order, as pi-ai's
 * `getCurrentSystemMessage` does (a section set in place, `null` removes it, one set again appends; tools removed, then
 * added).
 */
export function promptInEffect(view: Pick<ContextView, "entries" | "contributions">): PromptInEffect {
	const content: string[] = [];
	const sections = new Map<string, string>();
	const tools = new Map<string, PromptInEffect["tools"][number]>();
	const systemEntries: number[] = [];
	view.entries.forEach((entry, at) => {
		const system = (view.contributions[at] ?? []).filter((message) => message.role === "system");
		if (system.length > 0) systemEntries.push(entry.id);
		for (const message of system) {
			const text =
				typeof message.content === "string" ? message.content : message.content.map((part) => part.text).join("");
			if (text !== "") content.push(text);
			// A changed section keeps its place; a removed one set again appends (a Map keeps insertion order).
			for (const [key, value] of Object.entries(message.sections ?? {})) {
				if (value === null) sections.delete(key);
				else sections.set(key, value);
			}
			for (const tool of message.toolsRemoved ?? []) tools.delete(tool.name);
			for (const tool of message.toolsAdded ?? [])
				tools.set(tool.name, {
					name: tool.name,
					description: tool.description,
					parameters: rawJson(tool.parameters),
				});
		}
	});
	return {
		content: content.join("\n\n"),
		sections: [...sections].map(([key, text]) => ({ key, text })),
		tools: [...tools.values()],
		systemEntries,
	};
}

/** The context's entries and its model messages by size (see `ContextDetail`). */
function contextDetail(view: ContextView): ContextDetail {
	const last = view.messages.findLast((message) => message.role === "assistant");
	return {
		head: view.head?.id ?? null,
		entries: view.entries.map((entry) => entry.id),
		messages: view.messages.map(messageSize),
		lastRequest:
			last === undefined
				? null
				: {
						at: last.timestamp,
						model: last.model,
						input: last.usage.input,
						cacheRead: last.usage.cacheRead,
						cacheWrite: last.usage.cacheWrite,
						output: last.usage.output,
					},
	};
}

/** A model message's role, size and tool. */
function messageSize(message: Message): ContextMessage {
	switch (message.role) {
		case "system": {
			const content = typeof message.content === "string" ? message.content.length : 0;
			const sections = Object.values(message.sections ?? {}).reduce((sum, text) => sum + (text?.length ?? 0), 0);
			const tools = (message.toolsAdded ?? []).reduce(
				(sum, tool) => sum + tool.description.length + JSON.stringify(tool.parameters).length,
				0,
			);
			return { role: "system", chars: content + sections + tools, images: 0 };
		}
		case "user": {
			const parts =
				typeof message.content === "string" ? [{ type: "text" as const, text: message.content }] : message.content;
			return {
				role: "user",
				chars: parts.reduce((sum, part) => sum + (part.type === "text" ? part.text.length : 0), 0),
				images: parts.filter((part) => part.type === "image").length,
			};
		}
		case "assistant": {
			let chars = 0;
			for (const part of message.content) {
				if (part.type === "text") chars += part.text.length;
				else if (part.type === "thinking") chars += part.thinking.length;
				else chars += JSON.stringify(part.arguments).length;
			}
			const call = message.content.find((part) => part.type === "toolCall");
			return { role: "assistant", chars, images: 0, ...(call === undefined ? {} : { tool: call.name }) };
		}
		case "toolResult":
			return {
				role: "toolResult",
				chars: message.content.reduce((sum, part) => sum + (part.type === "text" ? part.text.length : 0), 0),
				images: message.content.filter((part) => part.type === "image").length,
				tool: message.toolName,
			};
	}
}
