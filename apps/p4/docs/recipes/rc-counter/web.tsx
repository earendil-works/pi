// The counter on the page: the kind's title and icon, its one view (the count, and +1 for those who may count), its
// texts.
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations, withTicks } from "@earendil-works/p4/v1";
import { AddIcon, type ThingViewProps, thingPage, useAction, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import { CounterKind, CounterView } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	thingPage(self, CounterKind, {
		title: messages.message("kindTitle"),
		Icon: AddIcon,
		views: [{ view: CounterView, title: messages.message("view"), area: "main", View: CounterScreen }],
	});
	self.contribute(Translations, messages.translations);
});

/** A counter: its count for a reader, +1 for a counter. */
function CounterScreen({ ref }: ThingViewProps<typeof CounterKind>) {
	const count = useWatch(withTicks(ref, "read")?.count); // every tick of the kind includes Read
	const write = withTicks(ref, "write"); // undefined without Write
	const action = useAction();
	const { t } = useMessages(messages);
	return (
		<Stack gap="small">
			<Text data-counter-count={count}>{count}</Text>
			{write !== undefined && (
				<Button
					data-counter-increment
					pending={action.pending}
					onClick={() => action.run((ctx) => write.increment(ctx))}
				>
					{t("increment")}
				</Button>
			)}
			{action.error && <Text role="alert">{action.error}</Text>}
		</Stack>
	);
}
