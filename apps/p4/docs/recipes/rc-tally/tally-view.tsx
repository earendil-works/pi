// The tally's view: the count for a reader, +1 for a counter, a mark when the goal is reached; `data-tally` hooks for
// tests. Its piece of the address is the view's mode (`tally-route.ts`); the mode's button is a step, so it carries
// `PANE_OPENS` (in a session's area a press on it is that step alone).
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingViewProps, useAction, useEvents, useMessages } from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { useState } from "react";
import type { TallyKind } from "./contract.ts";
import { messages } from "./messages.ts";
import type { TallyMode } from "./tally-route.ts";

/** What the view reads: its registration's `read` (`web.tsx`), there in `held.data` from the first render. */
export const TALLY_READ = ["count", "goal"] as const;

/** A tally: what a reader sees, what a counter does. */
export function TallyScreen({ held, route }: ThingViewProps<typeof TallyKind, typeof TALLY_READ, TallyMode>) {
	const { count, goal } = held.data;
	const write = held.can.write; // undefined without Count
	const [flash, setFlash] = useState(0);
	// Someone counted: the count they reached, on `data-tally-flash` (what a test reads; a look of yours animates it).
	useEvents(held.can.read?.counted, ({ value }) => setFlash(value.count));
	const action = useAction(held);
	const { t } = useMessages(messages);
	return (
		<Stack gap="small" data-tally={route.value}>
			<Text data-tally-count={count} data-tally-flash={flash}>
				{goal > 0 && count >= goal
					? t("reached", count)
					: route.value === "goal"
						? t("progress", count, goal)
						: count}
			</Text>
			{write === undefined ? (
				<Text>{t("readOnly")}</Text>
			) : (
				<Button
					data-tally-add
					pending={action.pending}
					onClick={() => action.run((ctx) => write.add({ by: 1 }, ctx))}
				>
					{t("add")}
				</Button>
			)}
			<Button
				{...PANE_OPENS}
				hierarchy="tertiary"
				data-tally-mode
				onClick={() => route.go(route.value === "goal" ? "count" : "goal")}
			>
				{t("goal")}
			</Button>
			<ErrorLine text={action.error} />
		</Stack>
	);
}
