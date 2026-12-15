// A mention's chip, wherever one shows (target §18): the composer's prompt and a sent message's words.
// A mention whose type this page doesn't have, or whose subject its type's schema refuses (a type changed since it was
// sent), shows as its words, `@<label>`, and opens nothing. The chips of one list share one registry read and one
// tooltip (`ChipsProvider`): a long transcript mounts no tooltip per chip.

import { Chip, Tooltip, type TooltipHandle } from "@earendil-works/elanor-react";
import { checkValue, type JsonValue, type TableItem } from "@earendil-works/p4/v1";
import { type MentionTypeName, type MentionWhere, mentionPart } from "@earendil-works/p4/v1/mentions";
import { useLinks, useMessages, useMessageText, useRegistry } from "@earendil-works/p4/v1/web";
import {
	type ChipProps,
	dragMentions,
	type MentionOutcome,
	type MentionTypeEntry,
	MentionTypes,
} from "@earendil-works/p4/v1/web/mentions";
import {
	cloneElement,
	createContext,
	type DragEvent,
	memo,
	type ReactElement,
	type ReactNode,
	use,
	useMemo,
	useState,
} from "react";
import { type MessageMentionProps, useSessionSide } from "./contract.web.ts";
import styles from "./mention-chip.module.css";
import { messages } from "./messages.ts";
import { TranscriptContext } from "./transcript-context.ts";

/** What `MentionChipView` draws: a mention (its type, subject and label), where, and how its expansion went. */
export type MentionChipViewProps = {
	readonly type: MentionTypeName;
	readonly subject: unknown;
	readonly label: string;
	readonly where: MentionWhere;
	readonly place: "composer" | "transcript";
	readonly outcome?: MentionOutcome | undefined;
};

/** What the chips of one list share: the mention types, read once, and the one tooltip every chip opens. */
type ChipsShared = {
	readonly types: ReadonlyMap<string, TableItem<MentionTypeEntry>> | undefined;
	readonly tooltip: TooltipHandle<string>;
};

const ChipsContext = createContext<ChipsShared | undefined>(undefined);

/** Gives the chips below one read of the mention types and one tooltip (around a transcript, a composer). */
export function ChipsProvider({ children }: { readonly children: ReactNode }) {
	const types = useRegistry(MentionTypes);
	const [tooltip] = useState(() => Tooltip.createHandle<string>());
	const shared = useMemo(() => ({ types, tooltip }), [types, tooltip]);
	return (
		<ChipsContext value={shared}>
			{children}
			<ChipsTooltip handle={tooltip} />
		</ChipsContext>
	);
}

/**
 * The list's one tooltip. A memo: the provider renders again with its children (each keystroke in a composer), the
 * tooltip only when its handle changes, which is never.
 */
const ChipsTooltip = memo(function ChipsTooltip({ handle }: { readonly handle: TooltipHandle<string> }) {
	return (
		<Tooltip.Root handle={handle}>
			{({ payload }) => (
				<Tooltip.Portal>
					<Tooltip.Positioner>
						<Tooltip.Popup className={styles.tooltip}>{payload}</Tooltip.Popup>
					</Tooltip.Positioner>
				</Tooltip.Portal>
			)}
		</Tooltip.Root>
	);
});

/** The mention types the chips of this list read (`ChipsProvider`'s one read); none outside one, or while loading. */
export function useMentionTypes(): ChipsShared["types"] {
	return use(ChipsContext)?.types;
}

/** `MessageMention`: a mention's chip in the transcript around it (its place: `where`), else its words. */
export function MessageMentionPart({ type, subject, label }: MessageMentionProps) {
	const shared = use(TranscriptContext);
	const where = useMemo<MentionWhere | undefined>(
		() =>
			shared === undefined
				? undefined
				: { workspace: shared.session, session: shared.session, conversation: shared.conversation },
		[shared],
	);
	if (where === undefined) return <span data-mention-words="">{`@${label}`}</span>;
	return <MentionChipView label={label} place="transcript" subject={subject} type={type} where={where} />;
}

/** A mention's chip (see the file's head); inside a `ChipsProvider`, else its words. */
export function MentionChipView(props: MentionChipViewProps) {
	const entry = use(ChipsContext)?.types?.get(props.type)?.value;
	// A trust boundary: a stored mention, or a draft's, from before its type changed.
	if (entry === undefined || checkValue(entry.type.subject, props.subject) !== undefined)
		return <span data-mention-words="">{`@${props.label}`}</span>;
	// Checked just above against its type's schema, whose values are JSON.
	return <Known {...props} entry={entry} subject={props.subject as JsonValue} />;
}

/** A mention of a type this page has, its subject checked. */
function Known(
	props: Omit<MentionChipViewProps, "subject"> & { readonly entry: MentionTypeEntry; readonly subject: JsonValue },
) {
	const links = useLinks();
	const side = useSessionSide();
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { entry, subject, label, where, place, outcome } = props;
	const Own = entry.page.chip;
	const chip: ChipProps<JsonValue> = { subject, label, where, place, outcome, WithTooltip };
	const drawn = Own === undefined ? <GenericChip {...chip} entry={entry} /> : <Own {...chip} />;
	// The composer's chips are Elanor's to drag and open nothing.
	if (place === "composer") return drawn;
	const at = entry.page.open?.(subject, label, where);
	const drag = (event: DragEvent) => {
		const address = at?.kind === "target" ? new URL(links.href(at.target, at.to), location.href).href : undefined;
		const words = entry.page.dragText?.(subject, label) ?? address ?? `@${label}`;
		const mentions = [mentionPart(entry.type, subject, label)];
		dragMentions(event.dataTransfer, { from: where.workspace, mentions }, words);
	};
	// A side entry opens only where the session shows with a side pane.
	if (at === undefined || (at.kind === "side" && side === undefined))
		return (
			// biome-ignore lint/a11y/noStaticElementInteractions: a drag source for the pointer; `@` is the keyboard's way to mention.
			<span className={styles.drag} data-mention-drag="" draggable onDragStart={drag}>
				{drawn}
			</span>
		);
	const what = text(entry.page.describe?.(subject) ?? entry.page.title);
	const notice = notRead(outcome, place);
	const warning = notice === undefined ? undefined : t(notice);
	// Named by what shows, first (WCAG 2.5.3, "Label in Name"): the generic chip shows its label, so its name is set
	// whole; a type's own chip shows words of its own (a file's place and name), which name it with what it adds to be
	// heard (a file's path), what it is said after them: generated text (`data-mention-after`), so the type's word is
	// no part of the message's text.
	const name =
		Own !== undefined
			? undefined
			: warning === undefined
				? t("mentionOpens", label, what)
				: t("mentionOpensWarned", label, what, warning);
	const after =
		Own === undefined
			? undefined
			: warning === undefined
				? t("mentionOpensAfter", what)
				: t("mentionOpensAfterWarned", what, warning);
	if (at.kind === "target")
		return (
			<a
				aria-label={name}
				className={styles.open}
				data-mention-after={after}
				data-mention-open={entry.type.name}
				href={links.href(at.target, at.to)}
				onDragStart={drag}
			>
				{drawn}
			</a>
		);
	return (
		<button
			aria-label={name}
			className={styles.open}
			data-mention-after={after}
			data-mention-open={entry.type.name}
			draggable
			onClick={() => side !== undefined && at.show(side)}
			onDragStart={drag}
			type="button"
		>
			{drawn}
		</button>
	);
}

/**
 * The generic chip: the type's icon and the label (its `@` there for copying and reading aloud, not to see), what it is
 * (`describe`, else the type's title) or why the agent can't read it as its tooltip.
 */
function GenericChip(props: ChipProps<JsonValue> & { readonly entry: MentionTypeEntry }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { icon: Icon, title, describe } = props.entry.page;
	const warning = notRead(props.outcome, props.place);
	const what = describe?.(props.subject) ?? title;
	return (
		<WithTooltip
			render={
				<Chip.Root
					data-chip-kind="mention"
					data-mention-type={props.entry.type.name}
					data-mention-unavailable={warning === undefined ? undefined : ""}
					density="compact"
					semantic={warning === undefined ? undefined : "warning"}
					variant="soft"
				/>
			}
			tooltip={warning === undefined ? t("mentioned", props.label, text(what)) : t(warning)}
		>
			<Chip.Icon>
				<Icon />
			</Chip.Icon>
			<Chip.Label>
				<span className={styles.at}>@</span>
				{props.label}
			</Chip.Label>
		</WithTooltip>
	);
}

/** Which mark a mention with `outcome` carries in `place`: none, or why the agent can't (or couldn't) read it. */
export function notRead(
	outcome: MentionOutcome | undefined,
	place: "composer" | "transcript",
): "unavailable" | "notRead" | undefined {
	if (outcome === "unavailable") return place === "composer" ? "unavailable" : "notRead";
	return outcome === "failed" ? "notRead" : undefined;
}

/**
 * `render` with `tooltip`, the list's one tooltip (`ChipsProvider`); outside one, without. A touch opens no tooltip;
 * the composer describes the chip to a screen reader.
 */
export function WithTooltip(props: {
	readonly render: ReactElement;
	readonly tooltip: string;
	readonly children?: ReactNode;
}) {
	const shared = use(ChipsContext);
	if (shared === undefined) return cloneElement(props.render, undefined, props.children);
	return (
		<Tooltip.Trigger handle={shared.tooltip} payload={props.tooltip} render={props.render}>
			{props.children}
		</Tooltip.Trigger>
	);
}
