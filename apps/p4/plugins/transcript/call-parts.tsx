// A call's opened step on the steps view's timeline (target §18, "Tool cards"), for the run's and a script's calls.

import { Text } from "@earendil-works/elanor-react";
import type { MessageData } from "@earendil-works/p4/v1";
import { useMessages, useMessageText } from "@earendil-works/p4/v1/web";
import { type ReactNode, use } from "react";
import { KnownMentionsContext } from "./answer-chips.tsx";
import { outputShown, type StepPart, type StepPlace, stepLines, timelineStatus } from "./call-step.ts";
import type { StepCode, ToolCall } from "./contract.web.ts";
import { MentionChipView } from "./mention-chip.tsx";
import { messages } from "./messages.ts";
import { checked, usePathShown } from "./path-mentions.ts";
import { Images } from "./rows/images.tsx";
import rowStyles from "./rows/rows.module.css";
import * as Timeline from "./stand-ins/timeline.tsx";
import { CodeSection } from "./step-code.tsx";
import styles from "./steps-view.module.css";

/** What draws in place of a call's output (`StepPart`): the output part, or a card's part, `node`. */
export type CallPart =
	| { readonly kind: "none" }
	| { readonly kind: Exclude<StepPart, "none">; readonly node: ReactNode };

/** No card's part: the output part draws. */
export const OUTPUT_PART: CallPart = { kind: "none" };

/**
 * A call's opened parts, where it shows (`place`): the chip of its `file` (`ToolCard.file`), `input`, then `part` in
 * place of its output, else its images (`file`'s) and `output` (`stepOutput`'s: its error when it failed; none for a
 * result that is an image); then its status line and its note as `stepLines`' table says.
 */
export function CallParts(props: {
	readonly place: StepPlace;
	readonly tool: ToolCall;
	readonly file: string | undefined;
	readonly input: StepCode | null;
	readonly output: StepCode | null;
	readonly part: CallPart;
}) {
	const { place, tool, file, input, output, part } = props;
	const { t } = useMessages(messages);
	const failed = timelineStatus(tool.status) === "failed";
	const lines = stepLines(place, tool.status, part.kind, outputShown(tool, output));
	return (
		<>
			{file === undefined ? null : <StepFile path={file} />}
			{input === null ? null : <CodeSection label={t("input")} code={input} />}
			{part.kind !== "none" ? (
				part.node
			) : (
				<>
					<CallImages images={tool.images} file={file} />
					{/* A result that is an image is the image: its text only says so. */}
					{output === null || (tool.images.length > 0 && !failed) ? null : (
						<CodeSection label={failed ? t("error") : t("output")} code={output} error={failed} />
					)}
				</>
			)}
			{lines.status === undefined ? null : <Text className={styles.muted}>{t(lines.status)}</Text>}
			{lines.note === undefined ? null : <Text className={styles.muted}>{t(lines.note)}</Text>}
		</>
	);
}

/**
 * The file a call acted on (`path`, as the tool was given it) as its chip, opening it as an answer's path does
 * (`PathChip`: placed from its form, asked of its machine when pressed); nothing where no reader places it, once a
 * press found it names nothing, and outside a transcript (its step's description says the path).
 */
function StepFile({ path }: { readonly path: string }) {
	const mentions = use(KnownMentionsContext);
	const chip = usePathShown(path);
	if (mentions === undefined || chip === undefined || chip.shown.kind === "missing") return null;
	const { found } = chip.shown;
	return (
		<div className={styles.file} data-step-file="">
			<MentionChipView
				check={chip.shown.kind === "placed" ? checked(chip.check, path) : undefined}
				label={found.label(path)}
				place="transcript"
				subject={found.subject}
				type={found.type}
				where={mentions.where}
			/>
		</div>
	);
}

/** A call's images under their label ("Image", "Images"); nothing without any. `file`: the file they are. */
export function CallImages({ images, file }: { readonly images: ToolCall["images"]; readonly file?: string }) {
	const { t } = useMessages(messages);
	return images.length === 0 ? null : (
		<Timeline.Section label={t("images", images.length)}>
			<Images images={images} file={file} />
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
