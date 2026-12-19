// The phone's "+": the side entries and Things here in one content-sized sheet. Its two pages share a single
// history entry, so Back dismisses either and a pick leaves no sheet behind.

import { IconButton } from "@earendil-works/elanor-react";
import {
	AddIcon,
	ArrowBackIcon,
	ChevronRightIcon,
	ChoiceRow,
	ErrorLine,
	LayersIcon,
	RowList,
	RowSheet,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { useCallback, useState } from "react";
import { type Inventory, useThingChoices } from "./add-view.tsx";
import type { AddPick } from "./area-moves.ts";
import { messages } from "./messages.ts";
import type { SessionTabEntry } from "./session-tabs.ts";
import styles from "./strip-picker.module.css";

/** The strip's action owns the sheet so it closes on widening or when the last choice disappears. */
export function StripPicker({
	entries,
	things,
	onAdd,
}: {
	readonly entries: readonly SessionTabEntry[];
	readonly things: Inventory | undefined;
	readonly onAdd: (pick: AddPick) => void;
}) {
	const { t } = useMessages(messages);
	const [page, setPage] = useState<"add" | "things">();
	const list = page === "things" ? things : undefined;
	const back = t("backToAddView");
	// Use the same header slot for Add and Back. The button stays mounted as the live list changes.
	const Back = useCallback(
		() => (
			<IconButton aria-label={back} onClick={() => setPage("add")}>
				<ArrowBackIcon />
			</IconButton>
		),
		[back],
	);
	return (
		<>
			<IconButton aria-haspopup="dialog" aria-label={t("addView")} data-coding-add="" onClick={() => setPage("add")}>
				<AddIcon />
			</IconButton>
			{page && (
				<RowSheet
					Icon={list ? Back : AddIcon}
					line={null}
					onClose={() => setPage(undefined)}
					title={list ? t("thingsHere") : t("add")}
				>
					{({ close }) => (
						<Choices
							entries={entries}
							list={list}
							onList={things ? () => setPage("things") : undefined}
							choose={(pick) => {
								// Between views the area replaces the entry under the sheet, so close it first.
								close();
								onAdd(pick);
							}}
						/>
					)}
				</RowSheet>
			)}
		</>
	);
}

/** The two pages share the sheet. A fresh list starts at the top when changing pages. */
function Choices({
	entries,
	list,
	onList,
	choose,
}: {
	readonly entries: readonly SessionTabEntry[];
	readonly list: Inventory | undefined;
	readonly onList: (() => void) | undefined;
	readonly choose: (pick: AddPick) => void;
}) {
	const { t } = useMessages(messages);
	const choices = useThingChoices(list);
	return (
		<div className={styles.choices} data-coding-add-menu="" key={list ? "things" : "add"}>
			{list?.kind === "failed" ? (
				<ErrorLine text={`${t("thingsFailed")} ${list.error}`} />
			) : (
				<RowList>
					{!list &&
						entries.map(({ part, title, icon }) => (
							<ChoiceRow
								data={{ "data-coding-add-item": part }}
								Icon={icon}
								key={part}
								name={title}
								onChoose={() => choose({ kind: "part", part })}
							/>
						))}
					{!list && onList && (
						<ChoiceRow
							data={{ "data-coding-things-here": "" }}
							end={<ChevronRightIcon />}
							Icon={LayersIcon}
							name={t("thingsHere")}
							onChoose={onList}
						/>
					)}
					{choices.map(({ thing, name, Icon, check }) => (
						<ChoiceRow
							data={{ "data-coding-add-thing": thing }}
							end={check}
							Icon={Icon}
							key={thing}
							name={name}
							onChoose={() => choose({ kind: "thing", thing })}
						/>
					))}
				</RowList>
			)}
		</div>
	);
}
