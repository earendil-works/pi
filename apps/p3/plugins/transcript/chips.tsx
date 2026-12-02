// The chips in the composer's text: a mention of a person or an agent, sent as `@name`, and a pasted text of more than
// ten lines, sent as that text. Backspace turns a mention back into its text (the suggestions open on it) and selects
// a paste first, as a paste is costly to lose. The callbacks are module-level: the prompt renders every chip again
// when one changes identity.

import { Chip, Composer, type ComposerValue, Mention, Tooltip } from "@earendil-works/elanor-react";
import { arr, lit, obj, oneOf, type Static, str, union } from "@earendil-works/p3/v1";
import { DescriptionIcon, useMessages } from "@earendil-works/p3/v1/web";
import type { ReactElement, ReactNode } from "react";
import styles from "./composer.module.css";
import { messages } from "./messages.ts";

/** A mention of a person or an agent; `label` is the name it is sent as. */
const MentionChip = obj({ kind: lit("mention"), id: str(), label: str(), party: oneOf("person", "agent") });

/** A long pasted text, sent as `text`; `label` gives its line count. */
const PasteChip = obj({ kind: lit("paste"), id: str(), label: str(), text: str() });

const Segment = union([str(), MentionChip, PasteChip]);

/** The schema of a message, words and chips in order; checks a stored draft (draft.ts). */
export const Message = arr(Segment);

/** A chip in a message: a mention or a long paste. */
export type MessageChip = Static<typeof MentionChip> | Static<typeof PasteChip>;

/** A message as the composer holds it (Elanor's `ComposerValue`). */
export type Message = ComposerValue<MessageChip>;

/** The message as text: what is sent, copied, and what a reverted mention becomes. */
export const toText = (value: Message): string => Composer.valueToText(value, chipText);

/** Backspace on a chip: a mention turns back into its text, a paste is selected first. */
export const chipDeletion = (chip: MessageChip) => (chip.kind === "mention" ? "revert" : "select");

/** The arrow keys move past a mention in one press instead of selecting it: it is quick to type again. */
export const chipSelectable = (chip: MessageChip) => chip.kind !== "mention";

/** A chip's content in the prompt, with its text in a tooltip. */
export const renderChip = (chip: MessageChip): ReactNode => <ChipView chip={chip} />;

/** More lines than this (more than the field shows) go in as a chip when pasted. */
const MAX_PASTED_LINES = 10;

/**
 * A pasted `text` as it goes in: itself, or a chip past `MAX_PASTED_LINES`. Elanor does not call it for
 * Cmd/Ctrl+Shift+V, which pastes the text as text, and Undo after a chip gives the text as text (spec row).
 */
export function pastedValue(text: string, label: (lines: number) => string): Message {
	const lines = text.split("\n").length;
	if (lines <= MAX_PASTED_LINES) return [text];
	return [{ kind: "paste", id: crypto.randomUUID(), label: label(lines), text }];
}

function chipText(chip: MessageChip): string {
	switch (chip.kind) {
		case "mention":
			return `@${chip.label}`;
		case "paste":
			return chip.text;
	}
}

const TOOLTIP_LINES = 4;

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

/** `render` with a tooltip. A touch opens no tooltip; `getChipDescription` (composer.tsx) describes the chip there. */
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
