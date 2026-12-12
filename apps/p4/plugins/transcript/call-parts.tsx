// A call's opened step on the steps view's timeline (target §18, "Tool cards"), for a call of the run and a script's
// call alike: its input, then its card's detail in place of its output, else its images and its output or error, else
// what it says without any; what stays at the end of its line (how it failed or ended, how long it took); and a card's
// description in words.

import { Text } from "@earendil-works/elanor-react";
import type { MessageData } from "@earendil-works/p4/v1";
import { useMessages, useMessageText } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import { timelineStatus } from "./call-step.ts";
import type { CallStatus, StepCode, ToolCall } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { Images } from "./rows/images.tsx";
import rowStyles from "./rows/rows.module.css";
import * as Timeline from "./stand-ins/timeline.tsx";
import { CodeSection } from "./step-code.tsx";
import styles from "./steps-view.module.css";

/**
 * A call's opened parts: `input`, then `detail` (its card's own part) in place of its output, else its images and
 * `output` (its error when it failed; none for a result that is an image), else "Running…" while it runs, "Waiting"
 * while it waits, and `noOutput` once over (none: nothing). `noOutput` follows a `detail` too once the call is over
 * without output: a script's call whose output went with its end.
 */
export function CallParts(props: {
	readonly tool: ToolCall;
	readonly input: StepCode | null;
	readonly output: StepCode | null;
	readonly detail: ReactNode;
	readonly noOutput: string | undefined;
}) {
	const { tool, input, output, detail, noOutput } = props;
	const { t } = useMessages(messages);
	const failed = timelineStatus(tool.status) === "failed";
	const under = underWay(tool.status);
	return (
		<>
			{input === null ? null : <CodeSection label={t("input")} code={input} />}
			{detail !== undefined ? (
				<>
					{detail}
					{under !== undefined || tool.output !== "" || noOutput === undefined ? null : (
						<Text className={styles.muted}>{noOutput}</Text>
					)}
				</>
			) : (
				<>
					<CallImages images={tool.images} />
					{/* A result that is an image is the image: its text only says so. */}
					{tool.images.length > 0 && !failed ? null : output !== null ? (
						<CodeSection label={failed ? t("error") : t("output")} code={output} error={failed} />
					) : under !== undefined ? (
						<Text className={styles.muted}>{t(under)}</Text>
					) : noOutput === undefined ? null : (
						<Text className={styles.muted}>{noOutput}</Text>
					)}
				</>
			)}
		</>
	);
}

/** What a call under way says without output: "Running…" while it waits to run or runs, "Waiting" while it waits. */
function underWay(status: CallStatus): "runningNow" | "statusParked" | undefined {
	switch (status) {
		case "pending":
		case "running":
			return "runningNow";
		case "parked":
			return "statusParked";
		case "done":
		case "error":
		case "interrupted":
		case "cancelled":
			return undefined;
	}
}

/** A call's images under their label ("Image", "Images"); nothing without any. */
export function CallImages({ images }: { readonly images: ToolCall["images"] }) {
	const { t } = useMessages(messages);
	return images.length === 0 ? null : (
		<Timeline.Section label={t("images", images.length)}>
			<Images images={images} />
		</Timeline.Section>
	);
}

/** The word's attributes: how a call ended, or how it failed, in the negative colour. */
const ENDED = { "data-step-ended": "" };
const FAILED = { className: styles.failure, "data-step-failure": "" };

/**
 * What stays at the end of a call's title line: `word` (how it failed, in the negative colour with `negative`: "exit
 * 1"; or how it ended: "Cancelled") and, once it ran, how long it took, quietly.
 */
export function StepEnd(props: {
	readonly word: string | undefined;
	readonly negative: boolean;
	readonly durationMs: number | undefined;
}) {
	const { t } = useMessages(messages);
	const { word, negative, durationMs } = props;
	return (
		<>
			{word === undefined ? null : (
				<span {...(negative ? FAILED : ENDED)}>
					<Comma />
					{word}
				</span>
			)}
			{durationMs === undefined ? null : (
				<span data-step-time="">
					<Comma />
					{word === undefined ? null : <span aria-hidden="true"> · </span>}
					{t("stepTime", durationMs)}
				</span>
			)}
		</>
	);
}

/** A comma screen readers say before a part of a line that shows none. */
function Comma() {
	return <span className={rowStyles.hidden}>, </span>;
}

/** A card's description in words: a string as it is, a message in the reader's language. */
export function DescriptionWords({ description }: { readonly description: MessageData | string }) {
	const text = useMessageText();
	return typeof description === "string" ? description : text(description);
}
