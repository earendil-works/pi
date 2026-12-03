// A transcript's entries as people read them: their messages, the agent's answers with their tool calls (each with
// its output: the result once there, the running output from `pi.live` while it runs), markers where the context
// was summarized or started over, the answer being streamed (`pi.live`'s partial message), and the messages queued
// for the run (`pi.inbox`), marked queued.

import { INPUT_ENTRY } from "@earendil-works/p3/v1";
import type {
	AssistantMessage,
	EntryRecord,
	InboxItem,
	LiveState,
	ToolCall,
	ToolResultMessage,
	UserMessage,
} from "@earendil-works/p3/v1/web";
import { useMessages } from "@earendil-works/p3/v1/web";
import { memo, useMemo } from "react";
import styles from "./entries.module.css";
import { messages } from "./messages.ts";

/** A tool call's output: its result once it has one, else what it printed so far while it runs. */
type CallOutput = { readonly result: ToolResultMessage | undefined; readonly running: string | undefined };

/** The outputs of an answer's tool calls, by call id. */
type Outputs = ReadonlyMap<string, CallOutput>;

/** The entries, oldest first, then what `live` shows of the running run, then the `queued` inputs in their order. */
export function Entries(props: {
	readonly entries: readonly EntryRecord[];
	readonly live: LiveState;
	readonly queued: readonly Extract<InboxItem, { mode: "steer" | "followUp" }>[];
}) {
	const { t } = useMessages(messages);
	// Durable replaces only what changed: while an answer streams, `props.entries` and `live.tools` keep their identity,
	// so a streamed piece of the answer recomputes neither map and re-renders no entry row.
	const tools = props.live.tools;
	const results = useMemo(() => resultsOf(props.entries), [props.entries]);
	const running = useMemo(
		() => new Map((tools ?? []).map((slot) => [slot.callId, slot.output ?? ""] as const)),
		[tools],
	);
	// Cast: `pi.live` holds the partial message as JSON, which has the message's shape.
	const partial = props.live.generation?.message as AssistantMessage | undefined;
	return (
		<ol className={styles.entries} data-entries="">
			<EntryRows entries={props.entries} results={results} running={running} />
			{partial === undefined ? null : (
				<li className={styles.assistant} data-entry="partial">
					<Answer message={partial} outputs={outputsOf(partial, results, running)} />
				</li>
			)}
			{props.live.runFailure === undefined ? null : (
				<li className={styles.failure} data-entry="failure">
					The run ended without an answer ({props.live.runFailure.reason}
					{props.live.runFailure.detail === undefined ? "" : `: ${props.live.runFailure.detail}`}).
				</li>
			)}
			{props.queued.map((item) => (
				<li className={styles.user} data-entry="queued" key={item.id}>
					<p className={styles.text}>{inputText(item.content)}</p>
					<span className={styles.queued}>{t("queued")}</span>
				</li>
			))}
		</ol>
	);
}

/** The outputs of every entry without tool calls: one shared map, none allocated per row and render. */
const NO_OUTPUTS: Outputs = new Map();

/** The entry rows. Memoized: re-renders only on new entries or tool output, and then only rows whose props changed. */
const EntryRows = memo(function EntryRows(props: {
	readonly entries: readonly EntryRecord[];
	readonly results: ReadonlyMap<string, ToolResultMessage>;
	readonly running: ReadonlyMap<string, string>;
}) {
	const { entries, results, running } = props;
	const outputs = outputsByEntry(entries, results, running);
	const alone = useMemo(() => resultsAlone(entries), [entries]);
	return entries.map((entry) => (
		<EntryItem
			alone={alone.has(entry.id)}
			entry={entry}
			key={entry.id}
			outputs={outputs.get(entry.id) ?? NO_OUTPUTS}
		/>
	));
});

type EntryItemProps = {
	readonly entry: EntryRecord;
	/** Its tool calls' outputs; empty unless it is an answer with tool calls. */
	readonly outputs: Outputs;
	/** Whether it is a tool result shown alone: its call lies before what is loaded. */
	readonly alone: boolean;
};

/**
 * One entry: a message, an answer, a tool result whose call is not shown, or a marker; others show nothing.
 * Memoized with `sameRow`: another entry's tool output does not re-render it.
 */
const EntryItem = memo(function EntryItem(props: EntryItemProps) {
	const message = props.entry.model?.[0];
	const { t } = useMessages(messages);
	switch (props.entry.kind) {
		// Who sent an input (`INPUT_ENTRY`'s author) is not shown here yet.
		case INPUT_ENTRY:
		case "pi.user":
			return message?.role === "user" ? (
				<li className={styles.user} data-entry="user">
					<p className={styles.text}>{inputText(message.content)}</p>
				</li>
			) : null;
		case "pi.assistant":
			return message?.role === "assistant" ? (
				<li className={styles.assistant} data-entry="assistant">
					<Answer message={message} outputs={props.outputs} />
				</li>
			) : null;
		case "pi.tool-result":
			// Shown with its call; alone only while its call lies before what is loaded.
			return message?.role === "toolResult" && props.alone ? (
				<li className={styles.assistant} data-entry="tool-result">
					<ToolCallView name={message.toolName} result={message} running={undefined} />
				</li>
			) : null;
		case "pi.compaction":
			return <Marker text={t("summarized")} />;
		case "pi.reset":
			return <Marker text={t("newContext")} />;
		default:
			return null;
	}
}, sameRow);

/** Whether a row's props are unchanged; outputs compared call by call: `outputsByEntry` builds new maps per render. */
function sameRow(previous: EntryItemProps, next: EntryItemProps): boolean {
	return previous.entry === next.entry && previous.alone === next.alone && sameOutputs(previous.outputs, next.outputs);
}

/** Whether two outputs hold the same calls, each with the same result and running output. */
function sameOutputs(previous: Outputs, next: Outputs): boolean {
	if (previous === next) return true;
	if (previous.size !== next.size) return false;
	for (const [id, output] of previous) {
		const other = next.get(id);
		if (other === undefined || other.result !== output.result || other.running !== output.running) return false;
	}
	return true;
}

/** A marker between entries. */
function Marker(props: { readonly text: string }) {
	return (
		<li className={styles.marker} data-entry="marker">
			{props.text}
		</li>
	);
}

/** An answer: its text, its thinking (folded), its tool calls with their output, and its error. */
function Answer(props: { readonly message: AssistantMessage; readonly outputs: Outputs }) {
	const { message } = props;
	const { t } = useMessages(messages);
	return (
		<>
			{message.content.map((part, index) => (
				// Parts never move within a message: the index is their identity.
				<Part key={`${part.type}:${index}`} outputs={props.outputs} part={part} />
			))}
			{message.stopReason === "error" || message.stopReason === "aborted" ? (
				<p className={styles.error}>
					{message.errorMessage ?? (message.stopReason === "aborted" ? t("stopped") : t("failed"))}
				</p>
			) : null}
		</>
	);
}

/** One part of an answer: text, thinking (folded), or a tool call with its output. */
function Part(props: { readonly part: AssistantMessage["content"][number]; readonly outputs: Outputs }) {
	const { part } = props;
	const { t } = useMessages(messages);
	switch (part.type) {
		case "text":
			return part.text === "" ? null : <p className={styles.text}>{part.text}</p>;
		case "thinking":
			return part.thinking === "" ? null : (
				<details className={styles.thinking}>
					<summary>{t("thinking")}</summary>
					<p className={styles.text}>{part.thinking}</p>
				</details>
			);
		case "toolCall": {
			const output = props.outputs.get(part.id);
			return <ToolCallView call={part} name={part.name} result={output?.result} running={output?.running} />;
		}
	}
}

/** A tool call: its name and arguments, folded with its output (the result, or what it printed so far). */
function ToolCallView(props: {
	readonly name: string;
	readonly call?: ToolCall;
	readonly result: ToolResultMessage | undefined;
	readonly running: string | undefined;
}) {
	const args = props.call === undefined ? "" : JSON.stringify(props.call.arguments);
	const shown = props.call === undefined || Object.keys(props.call.arguments).length === 0 ? undefined : props.call;
	const output = props.result === undefined ? props.running : resultText(props.result);
	const state = props.result === undefined ? "running" : props.result.isError ? "error" : "done";
	return (
		<details className={styles.tool} data-state={state} data-tool={props.name}>
			<summary className={styles.toolSummary}>
				<span className={styles.toolName}>{props.name}</span>
				<span className={styles.toolArgs}>{args}</span>
			</summary>
			{shown === undefined ? null : <pre className={styles.code}>{JSON.stringify(shown.arguments, null, 2)}</pre>}
			{output === undefined || output === "" ? null : <pre className={styles.code}>{output}</pre>}
		</details>
	);
}

/** The tool results among `entries`, by the id of the call they answer. */
function resultsOf(entries: readonly EntryRecord[]): ReadonlyMap<string, ToolResultMessage> {
	const results = new Map<string, ToolResultMessage>();
	for (const entry of entries) {
		const message = entry.model?.[0];
		if (entry.kind === "pi.tool-result" && message?.role === "toolResult") results.set(message.toolCallId, message);
	}
	return results;
}

/** The outputs of each answer's tool calls, by the answer's entry id; answers without tool calls are left out. */
function outputsByEntry(
	entries: readonly EntryRecord[],
	results: ReadonlyMap<string, ToolResultMessage>,
	running: ReadonlyMap<string, string>,
): ReadonlyMap<EntryRecord["id"], Outputs> {
	const outputs = new Map<EntryRecord["id"], Outputs>();
	for (const entry of entries) {
		const message = entry.model?.[0];
		if (entry.kind !== "pi.assistant" || message?.role !== "assistant") continue;
		const own = outputsOf(message, results, running);
		if (own.size > 0) outputs.set(entry.id, own);
	}
	return outputs;
}

/** The outputs of `message`'s tool calls, by call id. */
function outputsOf(
	message: AssistantMessage,
	results: ReadonlyMap<string, ToolResultMessage>,
	running: ReadonlyMap<string, string>,
): Outputs {
	const outputs = new Map<string, CallOutput>();
	for (const part of message.content) {
		if (part.type !== "toolCall") continue;
		const result = results.get(part.id);
		// Done, a call's slot stays in pi.live.tools until the round ends: its output is no longer the row's.
		outputs.set(part.id, { result, running: result === undefined ? running.get(part.id) : undefined });
	}
	return outputs;
}

/** The ids of the tool result entries shown alone: those whose call lies before what is loaded. */
function resultsAlone(entries: readonly EntryRecord[]): ReadonlySet<EntryRecord["id"]> {
	const calls = new Set(entries.flatMap((entry) => callsOf(entry).map((call) => call.id)));
	const alone = new Set<EntryRecord["id"]>();
	for (const entry of entries) {
		const message = entry.model?.[0];
		if (entry.kind === "pi.tool-result" && message?.role === "toolResult" && !calls.has(message.toolCallId)) {
			alone.add(entry.id);
		}
	}
	return alone;
}

/** The tool calls of an answer entry (none for other entries). */
function callsOf(entry: EntryRecord): readonly ToolCall[] {
	const message = entry.model?.[0];
	if (entry.kind !== "pi.assistant" || message?.role !== "assistant") return [];
	return message.content.filter((part): part is ToolCall => part.type === "toolCall");
}

/** A person's message's text, sent or queued (its images aside). */
function inputText(content: UserMessage["content"]): string {
	if (typeof content === "string") return content;
	return content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

/** A tool result's text (its images aside). */
function resultText(result: ToolResultMessage): string {
	return result.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}
