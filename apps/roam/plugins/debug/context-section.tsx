// The Session Info pane's context of one conversation: what the next request sends, estimated by part (the system
// prompt, the tools, each role's messages) as one bar, beside the provider's count of the last request, and every
// message of it with its size.

import { Text } from "@earendil-works/elanor-react";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import styles from "./info.module.css";
import { type Debug, useConversationDetail } from "./loads.ts";
import { type DebugWords, messages } from "./messages.ts";
import type { ContextMessage, ConversationDetail } from "./own.ts";
import { Block, Figures, Fold, Pairs, tokensOf } from "./parts.tsx";
import { contextTokens } from "./trace.ts";

/** The context of conversation `conversation`. */
export function ContextSection({
	conversation,
	debug,
	tick,
}: {
	readonly conversation: ConversationKey;
	readonly debug: Debug;
	readonly tick: number;
}) {
	const { t } = useMessages(messages);
	const { value, error } = useConversationDetail(debug, conversation, tick);
	if (value === undefined)
		return error === undefined ? <Text className={styles.faded}>{t("loading")}</Text> : <ErrorLine text={error} />;
	return <ContextView detail={value} />;
}

/** One part of the context's estimate: its name, colour class and characters. */
type Part = {
	readonly key: string;
	readonly label: string;
	readonly className: string | undefined;
	readonly chars: number;
};

/** The parts of `detail`'s context with their sizes, in the order the request sends them. */
function partsOf(detail: ConversationDetail, t: DebugWords): Part[] {
	const { prompt, context } = detail;
	const sum = (role: ContextMessage["role"]) =>
		context.messages.filter((message) => message.role === role).reduce((total, message) => total + message.chars, 0);
	const tools = prompt.tools.reduce(
		(total, tool) => total + tool.description.length + JSON.stringify(tool.parameters).length,
		0,
	);
	const system = prompt.content.length + prompt.sections.reduce((total, section) => total + section.text.length, 0);
	return [
		{ key: "system", label: t("roleSystem"), className: styles.partSystem, chars: system },
		{ key: "tools", label: t("toolsInEffect"), className: styles.partTools, chars: tools },
		{ key: "user", label: t("roleUser"), className: styles.partUser, chars: sum("user") },
		{ key: "assistant", label: t("roleAssistant"), className: styles.partAssistant, chars: sum("assistant") },
		{ key: "toolResult", label: t("roleToolResult"), className: styles.partToolResult, chars: sum("toolResult") },
	];
}

/** The context's estimate, the last request and its messages. */
function ContextView({ detail }: { readonly detail: ConversationDetail }) {
	const { t } = useMessages(messages);
	const { context } = detail;
	const parts = partsOf(detail, t);
	const total = Math.max(
		1,
		parts.reduce((sum, part) => sum + part.chars, 0),
	);
	const last = context.lastRequest;
	return (
		<>
			<Block note={t("contextNote")} title={t("nextRequest")}>
				<div className={styles.stack} data-debug-context="">
					{parts.map((part) => (
						<div
							className={part.className}
							key={part.key}
							style={{ width: `${(part.chars / total) * 100}%` }}
							title={`${part.label}: ${t("estimatedTokens", tokensOf(part.chars))}`}
						/>
					))}
				</div>
				<Figures
					figures={parts.map((part) => [
						part.label,
						<span key={part.key}>
							<span className={`${styles.swatch} ${part.className}`} />
							{t("estimatedTokens", tokensOf(part.chars))}
						</span>,
					])}
				/>
				<Pairs
					pairs={[
						[t("startsAt"), context.head === null ? t("start") : t("entry", context.head)],
						[t("entries"), t("count", context.entries.length)],
						[t("messages"), t("count", context.messages.length)],
					]}
				/>
			</Block>
			{last === null ? null : (
				<Block title={t("lastRequest")}>
					<Figures
						figures={[
							[t("started"), t("moment", last.at)],
							[t("model"), last.model],
							[t("input"), t("count", contextTokens(last))],
							[t("cacheRead"), t("count", last.cacheRead)],
							[t("cacheWrite"), t("count", last.cacheWrite)],
							[t("output"), t("count", last.output)],
						]}
					/>
				</Block>
			)}
			<Fold title={`${t("messages")} · ${t("count", context.messages.length)}`}>
				{() => <MessagesTable messages={context.messages} />}
			</Fold>
		</>
	);
}

/** Every message of the context: its place, role, tool and size. */
function MessagesTable({ messages: rows }: { readonly messages: readonly ContextMessage[] }) {
	const { t } = useMessages(messages);
	return (
		<table className={styles.table}>
			<thead>
				<tr>
					<th className={styles.number}>#</th>
					<th>{t("role")}</th>
					<th>{t("tool")}</th>
					<th className={styles.number}>{t("size")}</th>
				</tr>
			</thead>
			<tbody>
				{rows.map((row, index) => (
					// The context's messages have no ids of their own: a place in it is the row's identity.
					// biome-ignore lint/suspicious/noArrayIndexKey: see above
					<tr key={index}>
						<td className={styles.number}>{index + 1}</td>
						<td>{ROLES[row.role](t)}</td>
						<td className={styles.mono}>{row.tool ?? ""}</td>
						<td className={styles.number}>
							{t("estimatedTokens", tokensOf(row.chars))}
							{row.images > 0 ? ` · ${t("count", row.images)} ${t("images")}` : ""}
						</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

/** Each role's name. */
const ROLES: Record<ContextMessage["role"], (t: DebugWords) => string> = {
	system: (t) => t("roleSystem"),
	user: (t) => t("roleUser"),
	assistant: (t) => t("roleAssistant"),
	toolResult: (t) => t("roleToolResult"),
};
