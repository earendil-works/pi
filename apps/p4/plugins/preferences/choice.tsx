// `PreferenceChoice`'s implementation (`contract.web.ts`): a preference's choice among values, Elanor's dropdown named
// by the row it stands in, a pick saved at once and a refusal under it.

import { Dropdown } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, usePopup } from "@earendil-works/p4/v1/web";
import type { PreferenceChoiceProps } from "./contract.web.ts";

/**
 * The choice (see `PreferenceChoice`): its open state the page's popup's (Back closes it), each pick of another value
 * sent through an action of its own that lets picks overlap, so the latest pick wins.
 */
export function PreferenceChoicePart({
	value,
	placeholder,
	options,
	onPick,
	labelledBy,
	describedBy,
	data,
}: PreferenceChoiceProps<string | number>) {
	const popup = usePopup();
	const action = useAction();
	return (
		<>
			<Dropdown.Root<string | number>
				items={options}
				onOpenChange={popup.onOpenChange}
				onValueChange={(next) => {
					if (next !== null && next !== value) action.overlap((ctx) => onPick(next, ctx));
				}}
				open={popup.open}
				value={value}
			>
				<Dropdown.Trigger aria-describedby={describedBy} aria-labelledby={labelledBy} {...data}>
					<Dropdown.Value placeholder={placeholder} />
					<Dropdown.Icon />
				</Dropdown.Trigger>
				<Dropdown.Portal>
					<Dropdown.Positioner>
						<Dropdown.Popup data-preference-options="">
							<Dropdown.List>
								{options.map((option) => (
									<Dropdown.Item data-preference-option={option.value} key={option.value} value={option.value}>
										<Dropdown.ItemText>{option.label}</Dropdown.ItemText>
										<Dropdown.ItemIndicator />
									</Dropdown.Item>
								))}
							</Dropdown.List>
						</Dropdown.Popup>
					</Dropdown.Positioner>
				</Dropdown.Portal>
			</Dropdown.Root>
			<ErrorLine text={action.error} />
		</>
	);
}
