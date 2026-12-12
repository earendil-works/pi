// The rail's foot (target §20, "The rail"; on a phone the drawer's foot): the person at the start (the chrome's
// `Account`, the app placing the account itself: their account menu on a desktop, the account sheet with its status
// lines on a phone) and at the end ⚙, Pi's Settings face in the app (`~settings` at Pi, an app's link with the app's
// piece, so it stays in the app drawing the page: `useAppLinks`; a history entry) for anyone
// present at Pi, shown pressed while it is open. In the collapsed sidebar compact: the person's initial over ⚙, each
// named in a tooltip.

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	navigate,
	SettingsIcon,
	useAppLinks,
	useMessages,
	useNames,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { Account, type ChromeVariant } from "@earendil-works/p4/v1/web/chrome";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { SETTINGS_PIECE } from "./rail-model.ts";

/** The foot; `settingsOf` the place whose Settings face shows now, `variant` the account's form. */
export function RailFoot({
	settingsOf,
	variant,
}: {
	readonly settingsOf: WorkspaceId | undefined;
	readonly variant: ChromeVariant;
}) {
	const { t } = useMessages(messages);
	const names = useNames();
	const linkTo = useAppLinks();
	// Pi: the page's one hold (the chrome holds it for the page's life).
	const pi = useWorkspace(PI_WORKSPACE);
	const info = useWatch(pi.kind === "ready" ? pi.ref.info : undefined);
	const piSettings = info !== undefined && settingsOf === info.workspace;
	return (
		<div className={styles.railFoot} data-coding-rail-foot="">
			<Account variant={variant} />
			{info?.present === true ? (
				<Gear
					label={t("settingsOf", names.place(info.kind, info.name))}
					named={variant === "compact"}
					onOpen={() => {
						const pi = { kind: "workspace", workspace: info.workspace } as const;
						const to = linkTo({
							target: pi,
							path: [info.workspace],
							opensWith: info.opensWith,
							piece: SETTINGS_PIECE,
						});
						// A link with a piece is always known: it stays in the app drawing the page.
						if (to !== undefined) navigate(to);
					}}
					open={piSettings}
				/>
			) : null}
		</div>
	);
}

/**
 * Pi's ⚙: pressed while its Settings face shows, else opening it; `named`, its name in a tooltip at its inline end (the
 * collapsed rail's), the tooltip drawn disabled otherwise so the button stays one element across both forms.
 */
function Gear({
	label,
	open,
	named,
	onOpen,
}: {
	readonly label: string;
	readonly open: boolean;
	readonly named: boolean;
	readonly onOpen: () => void;
}) {
	return (
		<Tooltip.Root disabled={!named}>
			<Tooltip.Trigger
				render={
					<IconButton
						aria-label={label}
						aria-pressed={open}
						className={styles.gear}
						data-coding-pi-settings={open ? "on" : "off"}
						hierarchy="tertiary"
						onClick={open ? undefined : onOpen}
					/>
				}
			>
				<SettingsIcon />
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner side="inline-end">
					<Tooltip.Popup data-coding-tip="">{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
