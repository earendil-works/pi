// The account menu (target §21 "The chrome"): who is signed in, their own page (`/me`) and Sign out. Signing out ends
// the page's sign-in on the server and loads the page signed out (`signOut`, `/v1/web`); a failure (the server down
// or refusing) shows beside the menu and the page stays signed in. On a phone its trigger is an icon.

import { Button, Chip, IconButton, Menu } from "@earendil-works/elanor-react";
import {
	KeyboardArrowDownIcon,
	LogoutIcon,
	navigate,
	PersonIcon,
	signOut,
	useAction,
	useMe,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

/** The account menu: a name on a wide viewport, an icon on a phone. */
export function AccountMenu({ narrow }: { readonly narrow: boolean }) {
	const { t } = useMessages(messages);
	const me = useMe();
	const action = useAction();
	if (me?.kind !== "person") return null;
	return (
		<>
			{action.error === undefined ? null : (
				<Chip.Root data-sign-out-error="" density="compact" role="alert" semantic="negative" variant="soft">
					<Chip.Label>{action.error}</Chip.Label>
				</Chip.Root>
			)}
			<Menu.Root>
				<Menu.Trigger
					data-account-menu=""
					render={
						narrow ? (
							<IconButton aria-label={t("account")} />
						) : (
							<Button density="compact" hierarchy="tertiary" iconEnd={<KeyboardArrowDownIcon />} />
						)
					}
				>
					{narrow ? <PersonIcon /> : me.name}
				</Menu.Trigger>
				<Menu.Portal>
					<Menu.Positioner align="end" sideOffset={4}>
						<Menu.Popup data-account-popup="">
							<Menu.Group>
								<Menu.GroupLabel>{t("signedInAs", me.name)}</Menu.GroupLabel>
							</Menu.Group>
							<Menu.Item data-account-me="" icon={<PersonIcon />} onClick={() => navigate("/me")}>
								{t("me")}
							</Menu.Item>
							<Menu.Item
								data-account-sign-out=""
								disabled={action.pending}
								icon={<LogoutIcon />}
								onClick={() => action.run((ctx) => signOut(ctx))}
							>
								{t("signOut")}
							</Menu.Item>
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
		</>
	);
}
