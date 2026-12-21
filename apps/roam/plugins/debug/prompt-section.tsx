// The Session Info pane's prompt of one conversation: the system prompt the model has, section by section in its order
// with each one's size, the tools declared to it, and the agent Durable resolves now (model, extensions with their
// tools, sections and hooks), with the sections the agent renders that show nothing.

import { CopyButton, Text } from "@earendil-works/elanor-react";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import styles from "./info.module.css";
import { type Debug, useConversationDetail } from "./loads.ts";
import { messages } from "./messages.ts";
import type { AgentDetail, PromptInEffect } from "./own.ts";
import { Block, Fold, Json, Pairs, Raw, tokensOf } from "./parts.tsx";

/** The prompt of conversation `conversation`. */
export function PromptSection({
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
	return (
		<>
			<PromptBlock prompt={value.prompt} />
			<ToolsBlock prompt={value.prompt} />
			<AgentBlock agent={value.agent} prompt={value.prompt} />
		</>
	);
}

/** The prompt in effect, whole as the model reads it: the base text, then each section. */
export function promptText(prompt: PromptInEffect): string {
	return [prompt.content, ...prompt.sections.map((section) => section.text)]
		.filter((text) => text !== "")
		.join("\n\n");
}

/** The sections in effect, each a fold with its size. */
function PromptBlock({ prompt }: { readonly prompt: PromptInEffect }) {
	const { t } = useMessages(messages);
	const whole = promptText(prompt);
	return (
		<Block
			end={
				<span className={styles.barEnd}>
					<span className={styles.faded}>
						{t("sectionCount", prompt.sections.length)} · {t("estimatedTokens", tokensOf(whole.length))}
					</span>
					<CopyButton aria-label={t("copyPrompt")} copiedLabel={t("copied")} density="compact" value={whole} />
				</span>
			}
			note={t("promptNote")}
			title={t("promptInEffect")}
		>
			{prompt.content === "" ? null : <Raw text={prompt.content} />}
			{prompt.sections.map((section) => (
				<Fold
					end={<span className={styles.faded}>{t("estimatedTokens", tokensOf(section.text.length))}</span>}
					key={section.key}
					title={<span className={styles.mono}>{section.key}</span>}
				>
					{() => <Raw text={section.text} />}
				</Fold>
			))}
		</Block>
	);
}

/** The tools declared to the model, each a fold to its description and parameters. */
function ToolsBlock({ prompt }: { readonly prompt: PromptInEffect }) {
	const { t } = useMessages(messages);
	const size = (tool: PromptInEffect["tools"][number]) =>
		tool.description.length + JSON.stringify(tool.parameters).length;
	const total = prompt.tools.reduce((sum, tool) => sum + size(tool), 0);
	return (
		<Block
			end={
				<span className={styles.faded}>
					{t("toolCount", prompt.tools.length)} · {t("estimatedTokens", tokensOf(total))}
				</span>
			}
			title={t("toolsInEffect")}
		>
			{prompt.tools.map((tool) => (
				<Fold
					end={<span className={styles.faded}>{t("estimatedTokens", tokensOf(size(tool)))}</span>}
					key={tool.name}
					title={<span className={styles.mono}>{tool.name}</span>}
				>
					{() => (
						<>
							<Raw text={tool.description} />
							<Json value={tool.parameters} />
						</>
					)}
				</Fold>
			))}
		</Block>
	);
}

/** The agent Durable resolves now: its settings and extensions. */
function AgentBlock({ agent, prompt }: { readonly agent: AgentDetail; readonly prompt: PromptInEffect }) {
	const { t } = useMessages(messages);
	const shown = new Set(prompt.sections.map((section) => section.key));
	const silent = agent.sections.filter((key) => !shown.has(key));
	return (
		<Block title={t("agent")}>
			<Pairs
				pairs={[
					[t("model"), agent.model === null ? t("none") : agent.model.modelId],
					[
						t("modelProvider"),
						agent.model === null ? (
							t("none")
						) : (
							<span key="value" className={styles.mono}>
								{agent.model.provider}
							</span>
						),
					],
					[t("thinking"), agent.thinkingLevel],
					[
						t("workingFolder"),
						agent.cwd === null ? (
							t("none")
						) : (
							<span key="value" className={styles.mono}>
								{agent.cwd}
							</span>
						),
					],
					[t("turnLimit"), agent.maxTurns === null ? t("none") : t("count", agent.maxTurns)],
					[t("offered"), <Names key="value" names={agent.tools} />],
					[t("callable"), t("count", agent.callable.length)],
					[t("renderedNothing"), silent.length === 0 ? null : <Names key="value" names={silent} />],
					[t("systemEntries"), prompt.systemEntries.map((entry) => `#${entry}`).join(", ")],
				]}
			/>
			{agent.instructions === null ? null : (
				<Fold title={t("instructions")}>{() => <Raw text={agent.instructions ?? ""} />}</Fold>
			)}
			<Fold title={t("compaction")}>{() => <Json value={agent.compaction} />}</Fold>
			<table className={styles.table}>
				<thead>
					<tr>
						<th>{t("extensions")}</th>
						<th>{t("toolsInEffect")}</th>
						<th>{t("hooks")}</th>
					</tr>
				</thead>
				<tbody>
					{agent.extensions.map((extension) => (
						<tr key={extension.name}>
							<td>
								<span className={styles.mono}>{extension.name}</span>
								{extension.sections.length === 0 ? null : (
									<div className={styles.faded}>{extension.sections.join(", ")}</div>
								)}
							</td>
							<td className={styles.number}>
								{extension.tools.length === 0 ? "" : t("count", extension.tools.length)}
							</td>
							<td className={styles.mono}>
								{extension.hooks.map((hook) => `${hook.task}: ${hook.handlers.join(", ")}`).join("; ")}
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</Block>
	);
}

/** Names as chips. */
function Names({ names }: { readonly names: readonly string[] }) {
	return (
		<span className={styles.chips}>
			{names.map((name) => (
				<span className={`${styles.chip} ${styles.mono}`} key={name}>
					{name}
				</span>
			))}
		</span>
	);
}
