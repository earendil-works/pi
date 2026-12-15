// The person's detail level in their own modal route: how much of a turn the transcript shows, a pick among the levels.

import { ErrorLine, PickRow, RowList, useAction, useMessages } from "@earendil-works/p4/v1/web";
import { type PreferenceRowProps, usePreference } from "@earendil-works/p4/v1/web/preferences";
import { type Detail, DetailLevel } from "./detail.ts";
import { messages } from "./messages.ts";

const LEVELS: readonly Detail[] = [1, 2, 3, 4];

/** The detail level's row, for all of this person's pages; a level picked is saved at once, a refusal under it. */
export function DetailPicker({ label, description }: PreferenceRowProps) {
	const [detail, set] = usePreference(DetailLevel);
	const { t } = useMessages(messages);
	const action = useAction();
	// A pick's values are text: each level by its digit.
	const options = LEVELS.map((level) => ({ value: String(level), label: t("detailLevel", level) }));
	return (
		<>
			<RowList>
				<PickRow
					data={{ "data-preference-choice": DetailLevel.name }}
					description={description}
					label={label}
					onPick={(picked) => {
						const level = LEVELS.find((each) => String(each) === picked);
						if (level !== undefined) action.overlap((ctx) => set(level, ctx));
					}}
					options={options}
					value={String(detail)}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}
