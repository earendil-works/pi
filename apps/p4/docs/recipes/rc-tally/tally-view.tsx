// The tally's view: the count for a reader, +1 for a counter, a mark when the goal is reached; `data-tally` hooks for
// tests. Its piece of the address is the view's mode (`tally-route.ts`).
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { withTicks } from "@earendil-works/p4/v1";
import { type ThingViewProps, useAction, useEvents, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import type { TallyKind } from "./contract.ts";
import { messages } from "./messages.ts";
import type { TallyMode } from "./tally-route.ts";

/** A tally: what a reader sees, what a counter does. */
export function TallyScreen({ ref, route }: ThingViewProps<typeof TallyKind, TallyMode>) {
	const read = withTicks(ref, "read"); // every tick of the kind includes Read
	const write = withTicks(ref, "write"); // undefined without Count
	const count = useWatch(read?.count);
	const goal = useWatch(read?.goal);
	const [flash, setFlash] = useState(0);
	useEvents(read?.counted, ({ value }) => setFlash(value.count)); // someone counted: flash the number
	const action = useAction();
	const { t } = useMessages(messages);
	return (
		<Stack gap="small" data-tally={route.value}>
			{count === undefined || goal === undefined ? (
				<Text>{t("loading")}</Text>
			) : (
				<Text data-tally-count={count} data-tally-flash={flash}>
					{goal > 0 && count >= goal
						? t("reached", count)
						: route.value === "goal"
							? t("progress", count, goal)
							: count}
				</Text>
			)}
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
				hierarchy="tertiary"
				data-tally-mode
				onClick={() => route.go(route.value === "goal" ? "count" : "goal")}
			>
				{t("goal")}
			</Button>
			{action.error && <Text role="alert">{action.error}</Text>}
		</Stack>
	);
}
