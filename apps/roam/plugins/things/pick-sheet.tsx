// A choice in a sheet of its own (the invite sheet's To and Also into a group, a party's role).
// Its search matches by the server's word rule (`matchesWords`). Its owner opens it with `useSheet` and renders it
// while that sheet is open, so Back closes it.

import { Stack, Text } from "@earendil-works/elanor-react";
import { matchesWords } from "@earendil-works/pi-roam/v1";
import { CheckIcon, ChoiceRow, RowList, SearchField, SheetFrame, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, useState } from "react";
import { page } from "./page-messages.ts";

/** One choice: its key, label, icon, and whether it is the chosen one. */
export type PickChoice<K extends string> = {
	readonly key: K;
	readonly label: string;
	readonly Icon?: ComponentType;
	readonly current: boolean;
};

/** Past how many choices the sheet searches. */
const SEARCHED = 8;

/** The sheet (see the file's head); `data` names its list for tests and probes. */
export function PickSheet<K extends string>({
	title,
	choices,
	onPick,
	onClose,
	data,
}: {
	readonly title: string;
	readonly choices: readonly PickChoice<K>[];
	readonly onPick: (key: K) => void;
	readonly onClose: () => void;
	readonly data: string;
}) {
	const { t } = useMessages(page);
	const [query, setQuery] = useState("");
	const found = choices.filter((choice) => matchesWords(choice.label, query));
	return (
		<SheetFrame onClose={onClose} title={title}>
			<Stack data-things-pick-sheet={data} gap="small">
				{choices.length > SEARCHED ? (
					<SearchField
						data={{ "data-things-pick-search": "" }}
						onChange={setQuery}
						placeholder={t("search")}
						value={query}
					/>
				) : null}
				{found.length === 0 ? <Text>{t("noneFoundHere")}</Text> : null}
				<RowList>
					{found.map((choice) => (
						<ChoiceRow
							current={choice.current}
							data={{ "data-things-pick": choice.key }}
							end={choice.current ? <CheckIcon /> : undefined}
							Icon={choice.Icon}
							key={choice.key}
							name={choice.label}
							onChoose={() => onPick(choice.key)}
						/>
					))}
				</RowList>
			</Stack>
		</SheetFrame>
	);
}
