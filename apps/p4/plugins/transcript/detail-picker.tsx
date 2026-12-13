// The person's detail level editor on /me: how much of a turn the transcript shows.

import { Dropdown, Stack } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useMessages, usePopup } from "@earendil-works/p4/v1/web";
import { usePreference } from "@earendil-works/p4/v1/web/preferences";
import { type Detail, DetailLevel } from "./detail.ts";
import { messages } from "./messages.ts";

const LEVELS: readonly Detail[] = [1, 2, 3, 4];

/** Edits the detail level for all of this person's pages. */
export function DetailPicker() {
	const [detail, set] = usePreference(DetailLevel);
	const { t } = useMessages(messages);
	const action = useAction();
	const popup = usePopup();
	const items = LEVELS.map((value) => ({ value, label: t("detailLevel", value) }));
	return (
		<Stack align="start" gap="xSmall">
			<Dropdown.Root
				items={items}
				value={detail}
				disabled={action.pending}
				{...popup}
				onValueChange={(next: Detail | null) => {
					if (next !== null) void action.run((ctx) => set(next, ctx));
				}}
			>
				<Dropdown.Trigger aria-label={t("detail")} data-preference-choice={DetailLevel.name}>
					<Dropdown.Value />
					<Dropdown.Icon />
				</Dropdown.Trigger>
				<Dropdown.Portal>
					<Dropdown.Positioner>
						<Dropdown.Popup data-preference-popup={DetailLevel.name}>
							<Dropdown.List>
								{items.map((item) => (
									<Dropdown.Item data-preference-option={item.value} key={item.value} value={item.value}>
										<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
									</Dropdown.Item>
								))}
							</Dropdown.List>
						</Dropdown.Popup>
					</Dropdown.Positioner>
				</Dropdown.Portal>
			</Dropdown.Root>
			<ErrorLine text={action.error} />
		</Stack>
	);
}
