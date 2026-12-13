// The page's connection to its server in the title bar: Elanor has no status indicator, so a soft chip in its semantic
// colour with an icon (connected, connecting, offline) says it, its word its accessible name (a status takes its name
// from its label, not from its text); on a phone and among an app's own items (`ChromeMenu`) nothing while connected, the
// chip with its word otherwise.

import { Chip } from "@earendil-works/elanor-react";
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

/**
 * The connection's chip, with its word; `narrow` (a phone's bar, an app's own items) only while not connected. Nothing
 * until the registry answers (a chip mounted again, a bar coming back, would else say "Connecting…" for a frame).
 */
export function ConnectionStatus({ narrow }: { readonly narrow: boolean }) {
	const { t } = useMessages(messages);
	const state: ConnectionState | undefined = useRegistry(PageConnection);
	if (state === undefined || (narrow && state === "connected")) return null;
	const { word, semantic, Icon } = SHOWN[state];
	return (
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
			<Chip.Label>{t(word)}</Chip.Label>
		</Chip.Root>
	);
}
