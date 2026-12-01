// The page's connection to its server in the top bar: Elanor has no status indicator, so a soft chip in its semantic
// colour with an icon (connected, connecting, offline) says it, its word its accessible name (a status takes its name
// from its label, not from its text); on a phone the chip is its icon alone and its word a tooltip.

import { Chip, Tooltip } from "@earendil-works/elanor-react";
import type { ConnectionState } from "@earendil-works/p4/v1";
import {
	CheckIcon,
	PageConnection,
	RefreshIcon,
	useMessages,
	useRegistry,
	WarningIcon,
} from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

/** Each state's word, semantic colour and icon. */
const SHOWN = {
	connected: { word: "connected", semantic: "positive", Icon: CheckIcon },
	connecting: { word: "connecting", semantic: "warning", Icon: RefreshIcon },
	waiting: { word: "offline", semantic: "negative", Icon: WarningIcon },
} as const;

/** The connection's chip: with its word on a wide viewport, the colour with a tooltip on a phone. */
export function ConnectionStatus({ narrow }: { readonly narrow: boolean }) {
	const { t } = useMessages(messages);
	const state: ConnectionState = useRegistry(PageConnection) ?? "connecting";
	const { word, semantic, Icon } = SHOWN[state];
	const chip = (
		<Chip.Root
			aria-label={t(word)}
			aria-live="polite"
			data-connection={state}
			density="compact"
			role="status"
			semantic={semantic}
			variant="soft"
		>
			<Chip.Icon>
				<Icon />
			</Chip.Icon>
			{narrow ? null : <Chip.Label>{t(word)}</Chip.Label>}
		</Chip.Root>
	);
	if (!narrow) return chip;
	return (
		<Tooltip.Root>
			<Tooltip.Trigger render={chip} />
			<Tooltip.Portal>
				<Tooltip.Positioner sideOffset={4}>
					<Tooltip.Popup>{t(word)}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
