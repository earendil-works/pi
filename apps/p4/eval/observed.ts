// What a run of the eval did, read from the session's transcript (Durable's entries) and the server after it: the last
// answer, every tool call (the model's own and the ones its scripts made, from code mode's result details), the
// lookups its scripts made with `api()`, the tokens and cost, and the transcript as Markdown for a person to read.

import type { EntryRecord } from "@earendil-works/p4/v1/web";

/** One tool call: its name, its status (`ok`, `error`, ...), and whether a script made it. */
export type Call = { readonly name: string; readonly status: string; readonly fromScript: boolean };

/** Tokens and cost, summed over the run's answers. */
export type Usage = {
	readonly input: number;
	readonly output: number;
	readonly cacheRead: number;
	readonly cacheWrite: number;
	readonly cost: number;
};

/** What a run did (see the file's head), with what the server says of the owner's plugins and the kinds added. */
export type Observed = {
	readonly answer: string;
	readonly calls: readonly Call[];
	readonly lookups: readonly string[];
	readonly answers: number;
	readonly usage: Usage;
	readonly ownPlugins: readonly { readonly plugin: string; readonly state: string }[];
	readonly newKinds: readonly string[];
};

/** A message as the transcript carries it: pi-ai's, read loosely (the feed sends entries as unknown JSON). */
type Message = {
	readonly role: string;
	readonly content?: string | readonly Part[];
	readonly toolName?: string;
	readonly isError?: boolean;
	readonly details?: { readonly calls?: readonly { readonly name: string; readonly status: string }[] };
	readonly usage?: Partial<Omit<Usage, "cost">> & { readonly cost?: { readonly total?: number } | number };
	readonly stopReason?: string;
};

/** One part of a message's content. */
type Part = {
	readonly type: string;
	readonly text?: string;
	readonly thinking?: string;
	readonly name?: string;
	readonly arguments?: Readonly<Record<string, unknown>>;
};

/** The messages of `entries`, in order. */
function messagesOf(entries: readonly EntryRecord[]): Message[] {
	return entries.flatMap((entry) => (entry.model ?? []) as unknown as Message[]);
}

/** What the run in `entries` did; the server's side (`ownPlugins`, `newKinds`) is the caller's. */
export function observe(entries: readonly EntryRecord[], server: Pick<Observed, "ownPlugins" | "newKinds">): Observed {
	const messages = messagesOf(entries);
	const calls: Call[] = [];
	const lookups: string[] = [];
	let answers = 0;
	let answer = "";
	const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
	for (const message of messages) {
		if (message.role === "assistant") {
			answers++;
			const text = textOf(message);
			if (text.trim() !== "") answer = text;
			for (const part of partsOf(message))
				if (part.type === "toolCall" && part.name === "codemode")
					for (const match of String(part.arguments?.code ?? "").matchAll(/\bapi\(\s*([^)]*)\)/g))
						lookups.push(match[1]!.trim());
			const used = message.usage;
			if (used !== undefined) {
				usage.input += used.input ?? 0;
				usage.output += used.output ?? 0;
				usage.cacheRead += used.cacheRead ?? 0;
				usage.cacheWrite += used.cacheWrite ?? 0;
				usage.cost += typeof used.cost === "number" ? used.cost : (used.cost?.total ?? 0);
			}
		}
		if (message.role === "toolResult") {
			calls.push({
				name: message.toolName ?? "?",
				status: message.isError === true ? "error" : "ok",
				fromScript: false,
			});
			for (const nested of message.details?.calls ?? [])
				calls.push({ name: nested.name, status: nested.status, fromScript: true });
		}
	}
	return { answer, calls, lookups, answers, usage, ...server };
}

/** The transcript as Markdown: inputs, answers, thinking cut short, scripts and tool calls, results cut short. */
export function transcriptMarkdown(entries: readonly EntryRecord[]): string {
	const out: string[] = [];
	for (const message of messagesOf(entries)) {
		if (message.role === "user") out.push(`## Input\n\n${textOf(message)}\n`);
		else if (message.role === "assistant") {
			for (const part of partsOf(message)) {
				if (part.type === "thinking")
					out.push(`> thinking: ${cut(part.thinking ?? "", 600).replaceAll("\n", "\n> ")}\n`);
				else if (part.type === "text" && (part.text ?? "").trim() !== "") out.push(`## Answer\n\n${part.text}\n`);
				else if (part.type === "toolCall" && part.name === "codemode")
					out.push(`### codemode\n\n\`\`\`js\n${String(part.arguments?.code ?? "")}\n\`\`\`\n`);
				else if (part.type === "toolCall")
					out.push(
						`### ${part.name}\n\n\`\`\`json\n${cut(JSON.stringify(part.arguments, null, 2), 3000)}\n\`\`\`\n`,
					);
			}
		} else if (message.role === "toolResult") {
			const nested = (message.details?.calls ?? []).map(({ name, status }) => `${name} (${status})`).join(", ");
			out.push(
				`#### result of ${message.toolName}${message.isError === true ? " (error)" : ""}` +
					`${nested === "" ? "" : `: ${nested}`}\n\n\`\`\`\n${cut(textOf(message), 3000)}\n\`\`\`\n`,
			);
		}
	}
	return out.join("\n");
}

/** A message's parts: its content as a list. */
function partsOf(message: Message): readonly Part[] {
	return typeof message.content === "string" ? [{ type: "text", text: message.content }] : (message.content ?? []);
}

/** A message's text parts, joined. */
function textOf(message: Message): string {
	return partsOf(message)
		.flatMap((part) => (part.type === "text" ? [part.text ?? ""] : []))
		.join("");
}

/** `text` at most `max` characters, with how much was left out. */
function cut(text: string, max: number): string {
	return text.length <= max ? text : `${text.slice(0, max)}\n… (${text.length - max} more characters)`;
}
