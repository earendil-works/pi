// The chips a message holds in the composer's text, beside its words: a mention of a person or an agent, sent as
// `@name`, and a long pasted text (more than ten lines), sent as that text in its place. What each is sent as, what
// Backspace does to it (a mention turns back into its text and the suggestions open on it; a paste is selected first,
// it is costly to lose) and how it renders (Elanor's Mention and Chip, each with a tooltip). Kept at module scope:
// the prompt renders every chip again when these change.

import { Chip, Composer, type ComposerValue, Mention, Tooltip } from "@earendil-works/elanor-react";
import { arr, lit, obj, oneOf, type Static, str, union } from "@earendil-works/p3/v1";
import { DescriptionIcon, useMessages } from "@earendil-works/p3/v1/web";
import type { ReactElement, ReactNode } from "react";
import styles from "./composer.module.css";
import { messages } from "./messages.ts";

/** A mention: whom it names (a person or an agent) and the name it is sent as. */
const MentionChip = obj({ kind: lit("mention"), id: str(), label: str(), party: oneOf("person", "agent") });

/** A long pasted text: the text sent in its place and how many lines it has, as its label says. */
const PasteChip = obj({ kind: lit("paste"), id: str(), label: str(), text: str() });

/** One segment of a message: words, or a chip. */
const Segment = union([str(), MentionChip, PasteChip]);

/** A message as the composer holds it: words and chips in order (Elanor's `ComposerValue`). */
export const Message = arr(Segment);

/** A chip of a message (see `MentionChip`, `PasteChip`). */
export type MessageChip = Static<typeof MentionChip> | Static<typeof PasteChip>;

/** A message as the composer holds it (see `Message`). */
export type Message = ComposerValue<MessageChip>;

/** The message as text: what is sent, copied, and what a reverted mention becomes. */
export const toText = (value: Message): string => Composer.valueToText(value, chipText);

/** A mention turns back into its text, a paste is selected before it goes. */
export const chipDeletion = (chip: MessageChip) => (chip.kind === "mention" ? "revert" : "select");

/** A mention is quick to type again: the arrows move past it in one press, never selecting it. */
export const chipSelectable = (chip: MessageChip) => chip.kind !== "mention";

/** A chip's content in the prompt, with its text in a tooltip. */
export const renderChip = (chip: MessageChip): ReactNode => <ChipView chip={chip} />;

/** More lines than this (more than the field shows) go in as a chip when pasted. */
const MAX_PASTED_LINES = 10;

/** A pasted `text` as it goes in: itself, or a chip once it has more lines than the field shows. */
export function pastedValue(text: string, label: (lines: number) => string): Message {
	const lines = text.split("\n").length;
	if (lines <= MAX_PASTED_LINES) return [text];
	return [{ kind: "paste", id: crypto.randomUUID(), label: label(lines), text }];
}

/** What a chip is sent as. */
function chipText(chip: MessageChip): string {
	switch (chip.kind) {
		case "mention":
			return `@${chip.label}`;
		case "paste":
			return chip.text;
	}
}

/** How many of a pasted text's lines its tooltip shows. */
const TOOLTIP_LINES = 4;

/** One chip: a mention (whom it names in its tooltip) or a paste (its first lines in its tooltip). */
function ChipView(props: { readonly chip: MessageChip }) {
	const { chip } = props;
	const { t } = useMessages(messages);
	switch (chip.kind) {
		case "mention":
			return (
				<WithTooltip
					render={<Mention data-chip-kind="mention" />}
					tooltip={chip.party === "agent" ? t("mentionedAgent", chip.label) : t("mentionedPerson", chip.label)}
				>
					{`@${chip.label}`}
				</WithTooltip>
			);
		case "paste":
			return (
				<WithTooltip
					render={<Chip.Root data-chip-kind="paste" density="compact" variant="soft" />}
					tooltip={chip.text.split("\n").slice(0, TOOLTIP_LINES).join("\n")}
				>
					<Chip.Icon>
						<DescriptionIcon />
					</Chip.Icon>
					<Chip.Label className={styles.chipPlace}>{t("pasted")}</Chip.Label>
					<Chip.Separator />
					<Chip.Label>{chip.label}</Chip.Label>
				</WithTooltip>
			);
	}
}

/** `render` with `tooltip` shown under a pointer (a finger opens none: `getChipDescription` says it for those). */
function WithTooltip(props: { readonly render: ReactElement; readonly tooltip: string; readonly children: ReactNode }) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger render={props.render}>{props.children}</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner>
					<Tooltip.Popup className={styles.tooltip}>{props.tooltip}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
