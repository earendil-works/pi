// A make form's Private choice (`PrivateChoice`'s component, target §8 "A private make", §18): one checkbox, "Private",
// with what it means. A private make is one commit (no row from above ever sees what it made), so the choice is made
// at the make, never switched after; the session's, a project's and a plain workspace's make forms draw it.

import { Checkbox, SelectionControlAndLabel, Stack, Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/p4/v1/web";
import { page } from "./page-messages.ts";

/** The Private checkbox, `checked`, reporting each change to `onChange`. */
export function PrivateChoice({
	checked,
	onChange,
}: {
	readonly checked: boolean;
	readonly onChange: (checked: boolean) => void;
}) {
	const { t } = useMessages(page);
	return (
		<Stack gap="xSmall">
			<SelectionControlAndLabel
				control={
					<Checkbox.Root checked={checked} data-things-private-choice="" onCheckedChange={onChange}>
						<Checkbox.Indicator />
					</Checkbox.Root>
				}
			>
				{t("privateChoice")}
			</SelectionControlAndLabel>
			<Text>{t("privateChoiceHint")}</Text>
		</Stack>
	);
}
