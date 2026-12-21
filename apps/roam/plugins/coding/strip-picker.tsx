// The phone's "+": side entries and the session's things in one scrollable sheet, then New… where the reader may make a
// thing in the session.

import { IconButton } from "@earendil-works/elanor-react";
import {
	AddIcon,
	ChoiceRow,
	ErrorLine,
	RowList,
	RowSheet,
	useKindIcon,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useRef, useState } from "react";
import { type AddChoices, hasUnopened, UnopenedDot } from "./add-view.tsx";
import type { AddPick } from "./area-moves.ts";
import { messages } from "./messages.ts";
import styles from "./strip-picker.module.css";

/** The strip's action owns the sheet so it closes on widening or when the last choice disappears. */
export function StripPicker({
	entries,
	things,
	make,
	onAdd,
}: AddChoices & {
	readonly onAdd: (pick: AddPick) => void;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	// New… asked: the add sheet opens once this sheet ended, so it takes the history entry this one leaves.
	const making = useRef(false);
	const ended = () => {
		setOpen(false);
		if (!making.current || make === undefined) return;
		making.current = false;
		make();
	};
	return (
		<>
			<IconButton
				aria-haspopup="dialog"
				aria-label={t(hasUnopened(things) ? "addViewUnopened" : "addView")}
				data-coding-add=""
				onClick={() => setOpen(true)}
			>
				<AddIcon />
				<UnopenedDot things={things} />
			</IconButton>
			{open && (
				<RowSheet Icon={AddIcon} line={null} onClose={ended} title={t("add")}>
					{({ close }) => (
						<Choices
							entries={entries}
							things={things}
							choose={(pick) => {
								// Between views the area replaces the entry under the sheet, so close it first.
								close();
								onAdd(pick);
							}}
							make={
								make === undefined
									? undefined
									: () => {
											making.current = true;
											close();
										}
							}
						/>
					)}
				</RowSheet>
			)}
		</>
	);
}

/** Build the list only while the sheet is open. */
function Choices({
	entries,
	things,
	make,
	choose,
}: AddChoices & {
	readonly choose: (pick: AddPick) => void;
}) {
	const { t } = useMessages(messages);
	const iconOf = useKindIcon();
	const choices = things.kind === "ready" ? things.rows : [];
	return (
		<div className={styles.choices} data-coding-add-menu="">
			{(entries.length > 0 || choices.length > 0 || make !== undefined) && (
				<RowList>
					{entries.map(({ part, title, icon }) => (
						<ChoiceRow
							data={{ "data-coding-add-item": part }}
							Icon={icon}
							key={part}
							name={title}
							onChoose={() => choose({ kind: "part", part })}
						/>
					))}
					{choices.map(({ thing, name, kind }) => (
						<ChoiceRow
							data={{ "data-coding-add-thing": thing }}
							Icon={iconOf(kind)}
							key={thing}
							name={name}
							onChoose={() => choose({ kind: "thing", thing })}
						/>
					))}
					{make === undefined ? null : (
						<ChoiceRow data={{ "data-coding-add-new": "" }} Icon={AddIcon} name={t("newThing")} onChoose={make} />
					)}
				</RowList>
			)}
			{things.kind === "failed" && <ErrorLine text={`${t("thingsFailed")} ${things.error}`} />}
		</div>
	);
}
