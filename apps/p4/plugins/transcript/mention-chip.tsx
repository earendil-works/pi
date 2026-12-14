// A mention's chip, wherever one shows (target §18): the composer's prompt and a sent message's words. Its type's own
// `Chip`, else the generic one (the type's icon and the label, the type's title in the tooltip). A mention whose type
// this page doesn't have, or whose subject its type's schema refuses (a type changed since it was sent), shows as its
// words, `@<label>`, and opens nothing. In a sent message a chip with somewhere to go opens it, named by the said
// words, what it is and the warning: a target is a link to it (`useLinks().href`: copied, opened in a new tab, read
// nothing until followed), an entry of the session view's side pane (where the session shows with one) a button. A
// mention the agent couldn't read (or, composing, can't) shows the warning look and says so. A sent chip drags as its
// mention (`dragMentions`: dropped on a conversation's view, its chip goes into the composer), carrying its type's
// `dragText` for other targets, else the address it opens, else `@<label>`; the composer's chips are Elanor's to drag.
// The chips of one list (a transcript, a composer) share one registry read and one tooltip (`ChipsProvider`): a long
// transcript mounts no tooltip per chip. A chip's text, as copied and read aloud, is the said text's `@<label>`.

import { Chip, Tooltip, type TooltipHandle } from "@earendil-works/elanor-react";
import { checkValue, type JsonValue, type TableItem } from "@earendil-works/p4/v1";
import { type MentionTypeName, type MentionWhere, mentionPart } from "@earendil-works/p4/v1/mentions";
import { useLinks, useMessages, useMessageText, useRegistry } from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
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
import { useSessionSide } from "./contract.web.ts";
import styles from "./mention-chip.module.css";
import { messages } from "./messages.ts";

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

/** A mention's chip (see the file's head); inside a `ChipsProvider`, else its words. */
export function MentionChipView(props: MentionChipViewProps) {
	const entry = use(ChipsContext)?.types?.get(props.type)?.value;
	// A trust boundary: a stored mention, or a draft's, from before its type changed.
	if (entry === undefined || checkValue(entry.type.subject, props.subject) !== undefined)
		return <span data-mention-words="">{`@${props.label}`}</span>;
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
	const warning = notRead(outcome, place);
	const name =
		warning === undefined ? t("mentionOpens", label, what) : t("mentionOpensWarned", label, what, t(warning));
	if (at.kind === "target")
		return (
			<a
				aria-label={name}
				className={styles.open}
				data-mention-open={entry.type.name}
				href={links.href(at.target, at.to)}
				onDragStart={drag}
			>
				{drawn}
			</a>
		);
	return (
		<button
			{...PANE_OPENS}
			aria-label={name}
			className={styles.open}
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
