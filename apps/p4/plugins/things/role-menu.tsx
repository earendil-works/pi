// A Share row's role menu (target §18): the four rungs (a check on the row's), the plugin roles under "More roles"
// (a check on those its row adds), "Use inherited (Editor from P)" where the row is here and something comes from
// above, and "Remove from here". On a wide viewport an Elanor `Menu` (closed by Back with `usePopup`); on a phone a
// sheet of 48 px choices (`useSheet`, so Back closes it, page.md). The trigger names the row's role; a choice goes to
// `onChoose`, which writes it (a row from above is changed by writing one here).

import { Button, Menu, Stack, Text } from "@earendil-works/elanor-react";
import type { RoleValue, Rung, ShareRow } from "@earendil-works/p4/v1";
import {
	CheckIcon,
	KeyboardArrowDownIcon,
	SheetFrame,
	useMessages,
	useMessageText,
	useNarrowViewport,
	usePopup,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { useFromText } from "./from-label.tsx";
import { page, RUNG_WORD } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { RUNGS } from "./rungs.ts";
import { inheritedChoice } from "./share-order.ts";

/** A role menu's choice: a rung, a plugin role toggled, Use inherited, or Remove from here. */
export type RoleChoice =
	| { readonly kind: "rung"; readonly role: Rung }
	| { readonly kind: "extra"; readonly role: string }
	| { readonly kind: "inherit" }
	| { readonly kind: "remove" };

/** The props of a row's role menu: the row, its name as shown, the plugin roles offered, what a choice does. */
type RoleMenuProps = {
	readonly row: ShareRow;
	readonly name: string;
	readonly roles: readonly RoleValue[];
	/** The list is a thing's: Remove from here removes from this thing. */
	readonly onThing: boolean;
	readonly disabled: boolean;
	readonly onChoose: (choice: RoleChoice) => void;
};

/** `row`'s role menu (see the file's head). */
export function RoleMenu(props: RoleMenuProps) {
	return useNarrowViewport() ? <RoleSheet {...props} /> : <RolePopup {...props} />;
}

/** The menu's choices as a page lists them (the same for the popup and the sheet). */
function useChoices({ row, roles, onThing }: Pick<RoleMenuProps, "row" | "roles" | "onThing">) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const inherit = inheritedChoice(row);
	const fromText = useFromText(inherit?.from ?? null);
	return {
		label: roleText(row, roles, t(RUNG_WORD[row.role]), text),
		rungs: RUNGS.map((rung) => ({
			choice: { kind: "rung", role: rung } as const,
			text: t(RUNG_WORD[rung]),
			on: row.role === rung,
		})),
		extras: roles.map((role) => ({
			choice: { kind: "extra", role: role.name } as const,
			text: text(role.label),
			on: row.extras.includes(role.name),
		})),
		inherit:
			inherit === null
				? undefined
				: { choice: { kind: "inherit" } as const, text: t("useInherited", t(RUNG_WORD[inherit.role]), fromText) },
		remove: { choice: { kind: "remove" } as const, text: onThing ? t("removeFromThing") : t("remove") },
	};
}

/** A row's role in words: its rung (`rung`, worded), then the plugin roles its row adds, by their labels. */
export function roleText(
	row: Pick<ShareRow, "extras">,
	roles: readonly RoleValue[],
	rung: string,
	text: ReturnType<typeof useMessageText>,
): string {
	const extras = row.extras.map((name) => {
		const role = roles.find((each) => each.name === name);
		return role === undefined ? name : text(role.label);
	});
	return [rung, ...extras].join(", ");
}

/** The desktop's menu: a popover closed by Back. */
function RolePopup({ row, name, roles, onThing, disabled, onChoose }: RoleMenuProps) {
	const { t } = useMessages(page);
	const popup = usePopup();
	const choices = useChoices({ row, roles, onThing });
	const item = ({
		choice,
		text,
		on,
	}: {
		readonly choice: RoleChoice;
		readonly text: string;
		readonly on?: boolean;
	}) => (
		<Menu.Item
			data-things-role-choice={choiceKey(choice)}
			endAdornment={on === true ? <CheckIcon /> : undefined}
			key={choiceKey(choice)}
			onClick={() => onChoose(choice)}
		>
			{text}
		</Menu.Item>
	);
	return (
		<Menu.Root {...popup}>
			<Menu.Trigger
				aria-label={t("roleOf", name)}
				data-things-role-menu={row.partyKey}
				disabled={disabled}
				render={<Button density="compact" hierarchy="tertiary" iconEnd={<KeyboardArrowDownIcon />} />}
			>
				{choices.label}
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="start" sideOffset={4}>
					<Menu.Popup data-things-role-popup={row.partyKey}>
						<Menu.Group>{choices.rungs.map(item)}</Menu.Group>
						{choices.extras.length === 0 ? null : (
							<Menu.Group>
								<Menu.GroupLabel>{t("moreRoles")}</Menu.GroupLabel>
								{choices.extras.map(item)}
							</Menu.Group>
						)}
						<Menu.Separator />
						{choices.inherit === undefined ? null : item(choices.inherit)}
						{item(choices.remove)}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** The phone's menu: a sheet of 48 px choices, its own history entry with the sheets open (Back closes it). */
function RoleSheet({ row, name, roles, onThing, disabled, onChoose }: RoleMenuProps) {
	const { t } = useMessages(page);
	const sheet = useSheet();
	const choices = useChoices({ row, roles, onThing });
	const item = ({
		choice,
		text,
		on,
	}: {
		readonly choice: RoleChoice;
		readonly text: string;
		readonly on?: boolean;
	}) => (
		<Button
			className={styles.touch}
			data-things-role-choice={choiceKey(choice)}
			hierarchy={on === true ? "secondary" : "tertiary"}
			iconEnd={on === true ? <CheckIcon /> : undefined}
			key={choiceKey(choice)}
			onClick={() => {
				onChoose(choice);
				sheet.close();
			}}
		>
			{text}
		</Button>
	);
	return (
		<>
			<Button
				aria-label={t("roleOf", name)}
				className={styles.touch}
				data-things-role-menu={row.partyKey}
				disabled={disabled}
				hierarchy="tertiary"
				iconEnd={<KeyboardArrowDownIcon />}
				onClick={() => sheet.open(SHEET)}
			>
				{choices.label}
			</Button>
			{sheet.isOpen(SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("roleOf", name)}>
					<Stack data-things-role-popup={row.partyKey} gap="xSmall">
						{choices.rungs.map(item)}
						{choices.extras.length === 0 ? null : <Text className={styles.hint}>{t("moreRoles")}</Text>}
						{choices.extras.map(item)}
						{choices.inherit === undefined ? null : item(choices.inherit)}
						{item(choices.remove)}
					</Stack>
				</SheetFrame>
			) : null}
		</>
	);
}

/** The role sheet's id (this hook's own). */
const SHEET = "role";

/** A choice's test hook and key: `viewer` … `admin`, `extra:<role>`, `inherit`, `remove`. */
function choiceKey(choice: RoleChoice): string {
	switch (choice.kind) {
		case "rung":
			return choice.role;
		case "extra":
			return `extra:${choice.role}`;
		case "inherit":
		case "remove":
			return choice.kind;
	}
}
