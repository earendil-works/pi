// A mention's chip, wherever one shows (target §18): the composer's prompt and a sent message's words.
// A mention whose type this page doesn't have, or whose subject its type's schema refuses (a type changed since it was
// sent), shows as its words, `@<label>`, and opens nothing. The chips of one list share one registry read, one tooltip
// and one read of the Pi's public base (`ChipsProvider`): a long transcript mounts no tooltip or hold per chip. A
// dragged chip's address is at that origin once the page knows it (`usePublicHref`), the page's own meanwhile. A sent
// chip whose type has a quick look for it (`MentionTypePage.look`: a picture's file) shows that on a press instead of
// opening it; the look is mounted beside the rows by the list's `ChipsProvider`, so a row the list lets go meanwhile
// takes no look with it. In an answer's text (`inAnswer`), where a type's chip is an icon and words, the transcript draws
// it itself, as one box (`SentWords`): an hour's answers hold hundreds, and Elanor's chip in its wrapper is eight elements,
// six of which WebKit gives a layer. Everywhere else the type's chip stands in its wrapper: published plugins look for a
// file in a person's message by what is in there. A chip with a `check` (a path's, placed from its form alone) asks what it names when pressed
// and opens that. A sent chip keeps what a copy of it gives (`data-mention-copy`, `keepChip`).

import { Button, Chip, Text, Tooltip, type TooltipHandle } from "@earendil-works/elanor-react";
import { checkValue, type JsonValue, type TableItem } from "@earendil-works/pi-roam/v1";
import { type MentionTypeName, type MentionWhere, mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import {
	Popover,
	useLinks,
	useMessages,
	useMessageText,
	usePopup,
	usePublicHref,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import {
	type ChipProps,
	dragMentions,
	type LookProps,
	type MentionOutcome,
	type MentionTypeEntry,
	MentionTypes,
	type OpenAt,
	type SentChip,
} from "@earendil-works/pi-roam/v1/web/mentions";
import {
	type ComponentProps,
	type ComponentType,
	cloneElement,
	createContext,
	type DragEvent,
	type MouseEvent,
	memo,
	type ReactElement,
	type ReactNode,
	use,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { type MessageMentionProps, useSessionSide } from "./contract.web.ts";
import styles from "./mention-chip.module.css";
import { keepChip } from "./mention-copy.ts";
import { messages } from "./messages.ts";
import { TranscriptContext } from "./transcript-context.ts";

/** What `MentionChipView` draws: a mention (its type, subject and label), where, and how its expansion went. */
export type MentionChipViewProps = {
	readonly type: MentionTypeName;
	readonly subject: unknown;
	readonly label: string;
	readonly where: MentionWhere;
	readonly place: "composer" | "transcript";
	/** One of the many an answer's text holds: drawn as one box where its type says what it shows. */
	readonly inAnswer?: true | undefined;
	readonly outcome?: MentionOutcome | undefined;
	/**
	 * Asked when the chip is pressed, before it opens: what it names now (a path's chip, placed from its form alone),
	 * opened instead of `subject`; several to choose from, or none, said in a popover at the chip.
	 */
	readonly check?: (() => Promise<ChipCheck>) | undefined;
};

/**
 * What a press on a checked chip found: one to open; several to choose from (each `shown` as its path, `partial`: the
 * search was cut short); or none (`written` as the chip says it, `searched`: where it was looked for).
 */
export type ChipCheck =
	| { readonly kind: "open"; readonly subject: JsonValue; readonly label: string }
	| {
			readonly kind: "pick";
			readonly choices: readonly { readonly subject: JsonValue; readonly label: string; readonly shown: string }[];
			readonly partial: boolean;
	  }
	| {
			readonly kind: "none";
			readonly written: string;
			readonly searched: string | undefined;
			readonly partial: boolean;
	  };

/**
 * What the chips of one list share: the mention types, read once, the one tooltip every chip opens, where a chip
 * shows its quick look (`showLook`), and a link's `href` as the full address a dragged chip carries (`address`: at the
 * Pi's public base once known, the page's own meanwhile, so a drag is never held back).
 */
type ChipsShared = {
	readonly types: ReadonlyMap<string, TableItem<MentionTypeEntry>> | undefined;
	readonly tooltip: TooltipHandle<string>;
	readonly showLook: (look: ChipLook) => void;
	readonly address: (href: string) => string;
};

/** A quick look a chip asked for: its type's component and what it is drawn with, but its end (the list's). */
type ChipLook = {
	readonly Look: ComponentType<LookProps<JsonValue>>;
	readonly props: Omit<LookProps<JsonValue>, "ended">;
};

const ChipsContext = createContext<ChipsShared | undefined>(undefined);

/** Gives the chips below one read of the mention types and one tooltip (around a transcript, a composer). */
export function ChipsProvider({ children }: { readonly children: ReactNode }) {
	const types = useRegistry(MentionTypes);
	const [tooltip] = useState(() => Tooltip.createHandle<string>());
	// The look showing, numbered: a press while one shows mounts the new one afresh, and only its own end removes it.
	const [shown, setShown] = useState<{
		readonly seq: number;
		readonly Look: ChipLook["Look"];
		readonly props: LookProps<JsonValue>;
	}>();
	const counted = useRef(0);
	const showLook = useCallback((look: ChipLook) => {
		counted.current += 1;
		const seq = counted.current;
		const ended = (how: "closed" | "failed") => {
			setShown((before) => (before?.seq === seq ? undefined : before));
			if (how === "failed") look.props.open?.();
		};
		setShown({ seq, Look: look.Look, props: { ...look.props, ended } });
	}, []);
	const publicHref = usePublicHref();
	const address = useCallback((href: string) => publicHref?.(href) ?? new URL(href, location.href).href, [publicHref]);
	const shared = useMemo(() => ({ types, tooltip, showLook, address }), [types, tooltip, showLook, address]);
	return (
		<ChipsContext value={shared}>
			{children}
			<ChipsTooltip handle={tooltip} />
			{shown === undefined ? null : <shown.Look {...shown.props} key={shown.seq} />}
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
	const shared = use(ChipsContext);
	const showLook = shared?.showLook;
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { entry, subject, label, where, place, inAnswer, outcome, check } = props;
	const Own = entry.page.chip;
	// One or the other for a type's whole life on the page: its hooks stay in order.
	const useSent = entry.page.useSentChip ?? (Own === undefined ? useGenericChip : useNoSentChip);
	const shows = useSent({ subject, label, where, outcome, entry });
	const sent = inAnswer === undefined || notRead(outcome, place) !== undefined ? undefined : shows;
	const chip: ChipProps<JsonValue> = { subject, label, where, place, outcome, WithTooltip };
	const own = Own === undefined ? <GenericChip {...chip} entry={entry} /> : <Own {...chip} />;
	// The composer's chips are Elanor's to drag and open nothing.
	if (place === "composer") return own;
	const at = entry.page.open?.(subject, label, where);
	const typed = entry.page.dragText?.(subject, label);
	const part = mentionPart(entry.type, subject, label);
	// What a copy of the chip gives (`mention-copy.ts`), kept by its element: the type's text for other targets, else
	// the said text; and its mention, which a composer pastes as the chip again.
	const copied = { copy: typed ?? `@${label}`, mention: part };
	const kept = (element: Element | null) => keepChip(element, copied);
	const drag = (event: DragEvent) => {
		// `Known` draws only inside a `ChipsProvider` (`MentionChipView`), which gives `address`.
		const href = at?.kind === "target" ? links.href(at.target, at.to) : undefined;
		const address = href === undefined ? undefined : shared?.address(href);
		const words = typed ?? address ?? `@${label}`;
		dragMentions(event.dataTransfer, { from: where.workspace, mentions: [part] }, words);
	};
	// A side entry opens only where the session shows with a side pane.
	const openAt = (to: OpenAt | undefined) =>
		to === undefined
			? undefined
			: to.kind === "target"
				? () => links.open(to.target, to.to)
				: side === undefined
					? undefined
					: () => to.show(side);
	const lookOf = (of: JsonValue, ofLabel: string) =>
		entry.page.look?.shows(of, ofLabel) === true ? entry.page.look.component : undefined;
	const open = openAt(at);
	const look = lookOf(subject, label);
	const named = Own !== undefined || open !== undefined || look !== undefined;
	const drawn = sent === undefined ? own : <SentWords chip={sent} at={!named} type={entry.type.name} />;
	// What a press or a drag takes: around a type's own chip a box without a look, else the chip itself.
	const box = (own: string) =>
		sent === undefined
			? { "data-mention-copy": "", className: own }
			: {
					"data-mention-copy": "",
					className: `${own} ${styles.sent}`,
					"data-chip-kind": "mention",
					"data-mention-type": entry.type.name,
				};
	const tipped = (element: ReactElement) =>
		sent === undefined ? element : <WithTooltip render={element} tooltip={sent.tooltip} />;
	if (open === undefined && look === undefined)
		return tipped(
			// biome-ignore lint/a11y/noStaticElementInteractions: a drag source for the pointer; `@` is the keyboard's way to mention.
			<span {...box(styles.drag)} data-mention-drag="" draggable onDragStart={drag} ref={kept}>
				{drawn}
			</span>,
		);
	// What a checked chip opens: what its check found, as a press on that mention's chip would.
	const opened = (found: JsonValue, foundLabel: string, origin: Element) => {
		const show = openAt(entry.page.open?.(found, foundLabel, where));
		const shows = lookOf(found, foundLabel);
		if (shows === undefined) show?.();
		else showLook?.({ Look: shows, props: { subject: found, label: foundLabel, where, origin, open: show } });
	};
	const what = text(entry.page.describe?.(subject) ?? entry.page.title);
	const notice = notRead(outcome, place);
	const warning = notice === undefined ? undefined : t(notice);
	// Named by what shows, first (WCAG 2.5.3, "Label in Name"): the generic chip shows its label, so its name is set
	// whole; a type's own chip shows words of its own (a file's place and name), which name it with what it adds to be
	// heard (a file's path), what it is said after them: generated text (`data-mention-after`), so the type's word is
	// no part of the message's text.
	const name =
		sent !== undefined
			? `${Own === undefined ? "@" : ""}${sent.label}${t("mentionOpensAfter", what)}`
			: Own !== undefined
				? undefined
				: warning === undefined
					? t("mentionOpens", label, what)
					: t("mentionOpensWarned", label, what, warning);
	const after =
		Own === undefined || sent !== undefined
			? undefined
			: warning === undefined
				? t("mentionOpensAfter", what)
				: t("mentionOpensAfterWarned", what, warning);
	if (check !== undefined)
		return (
			<CheckedChip
				check={check}
				kept={kept}
				opened={opened}
				tipped={tipped}
				box={{
					...box(styles.open),
					"aria-label": name,
					"data-mention-after": after,
					"data-mention-open": entry.type.name,
					draggable: true,
					onDragStart: drag,
				}}
			>
				{drawn}
			</CheckedChip>
		);
	if (look === undefined && at?.kind === "target")
		return tipped(
			<a
				{...box(styles.open)}
				aria-label={name}
				data-mention-after={after}
				data-mention-open={entry.type.name}
				href={links.href(at.target, at.to)}
				onDragStart={drag}
				ref={kept}
			>
				{drawn}
			</a>,
		);
	const press = (event: MouseEvent<HTMLButtonElement>) =>
		look === undefined
			? open?.()
			: showLook?.({ Look: look, props: { subject, label, where, origin: event.currentTarget, open } });
	return tipped(
		<button
			{...box(styles.open)}
			aria-label={name}
			data-mention-after={after}
			data-mention-look={look === undefined ? undefined : ""}
			data-mention-open={entry.type.name}
			draggable
			onClick={press}
			onDragStart={drag}
			ref={kept}
			type="button"
		>
			{drawn}
		</button>,
	);
}

/**
 * An hour's answers hold hundreds of chips: an icon and words, no box of their own but one that cuts long words. `at`:
 * an unseen `@` before them, for a screen reader, where the chip has no name of its own (it opens nothing).
 */
function SentWords(props: { readonly chip: SentChip; readonly at: boolean; readonly type: MentionTypeName }) {
	const { chip, at, type } = props;
	const { icon: Icon, label } = chip;
	return (
		<>
			<Icon />
			<span
				className={SHORT.test(label) ? styles.words : `${styles.words} ${styles.long}`}
				data-file-chip={type === FILE_MENTION ? "name" : undefined}
			>
				{at ? <span className={styles.sentAt}>@</span> : null}
				{label}
			</span>
		</>
	);
}

/** The files plugin's mention type: a published plugin finds a file's words in an answer as its own chip marks them. */
const FILE_MENTION = "pi.files.file";

/** Words no chip ever cuts, on a phone neither: cutting them takes the browser a layer of its own. */
const SHORT = /^[ -~]{1,24}$/;

const useNoSentChip = () => undefined;

/** What a sent chip of a type without one of its own shows: as `GenericChip`. */
function useGenericChip(props: SentProps): SentChip {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { icon, title, describe } = props.entry.page;
	const what = describe?.(props.subject) ?? title;
	return { icon, label: props.label, tooltip: t("mentioned", props.label, text(what)) };
}

type SentProps = Omit<ChipProps<JsonValue>, "place" | "WithTooltip"> & { readonly entry: MentionTypeEntry };

/**
 * A checked chip's button (a path's): a press checks it, then opens what it names, or says in a popover at the chip
 * what to choose from (each a button opening it) or that nothing was found; the chip itself stays as it is.
 */
function CheckedChip(props: {
	readonly check: () => Promise<ChipCheck>;
	readonly kept: (element: Element | null) => void;
	readonly opened: (subject: JsonValue, label: string, origin: Element) => void;
	readonly tipped: (element: ReactElement) => ReactElement;
	readonly box: ComponentProps<"button"> & { readonly [data: `data-${string}`]: string | undefined };
	readonly children: ReactNode;
}) {
	const { check, kept, opened, tipped, box, children } = props;
	const chip = useRef<HTMLButtonElement>(null);
	const [found, setFound] = useState<Exclude<ChipCheck, { kind: "open" }> | undefined>(undefined);
	const press = (event: MouseEvent<HTMLButtonElement>) => {
		const origin = event.currentTarget;
		// The chip can stay mounted after Back. A late answer belongs only on the entry that asked.
		const entry = window.navigation.currentEntry?.key;
		void check().then(
			(answer) => {
				if (window.navigation.currentEntry?.key !== entry) return;
				if (answer.kind === "open") opened(answer.subject, answer.label, origin);
				else setFound(answer);
			},
			// It can't be asked now: the next press asks again.
			() => {},
		);
	};
	return (
		<>
			{tipped(
				<button
					{...box}
					onClick={press}
					ref={(element) => {
						chip.current = element;
						kept(element);
					}}
					type="button"
				>
					{children}
				</button>,
			)}
			{/* Most chips are never pressed: nothing of a popover until there is something to say. */}
			{found === undefined ? null : <Found chip={chip} found={found} opened={opened} />}
		</>
	);
}

/** What a checked chip's press found when it opens nothing, in a popover at the chip, open again with each `found`. */
function Found(props: {
	readonly chip: { readonly current: HTMLButtonElement | null };
	readonly found: Exclude<ChipCheck, { kind: "open" }>;
	readonly opened: (subject: JsonValue, label: string, origin: Element) => void;
}) {
	const { chip, found, opened } = props;
	const { t } = useMessages(messages);
	const popup = usePopup();
	const { onOpenChange } = popup;
	// biome-ignore lint/correctness/useExhaustiveDependencies: each press that found something opens it again.
	useEffect(() => onOpenChange(true), [found, onOpenChange]);
	return (
		<Popover.Root popup={popup}>
			<Popover.Portal>
				<Popover.Positioner align="start" anchor={chip} side="bottom" sideOffset={4}>
					<Popover.Popup className={styles.found} data-path-found={found.kind}>
						{found.kind === "pick" ? (
							<>
								<Popover.Title className={styles.foundTitle}>{t("pathChoose")}</Popover.Title>
								<div className={styles.foundList}>
									{found.choices.map((choice) => (
										<Button
											className={styles.foundChoice}
											data-path-choice={choice.shown}
											density="compact"
											hierarchy="tertiary"
											key={choice.shown}
											onClick={() => {
												onOpenChange(false);
												if (chip.current !== null) opened(choice.subject, choice.label, chip.current);
											}}
										>
											{choice.shown}
										</Button>
									))}
								</div>
								{found.partial ? <Text className={styles.foundNote}>{t("pathPartial")}</Text> : null}
							</>
						) : (
							<Text className={styles.foundNote} data-path-none="">
								{found.searched === undefined
									? t("pathNotThere", found.written)
									: t("pathNotFound", found.written, found.searched)}
								{found.partial ? ` ${t("pathPartial")}` : ""}
							</Text>
						)}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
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
