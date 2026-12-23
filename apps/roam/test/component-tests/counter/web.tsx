// The counter on the page: the kind's title and icon, its one view (the count, and +1 for those who may count), its
// texts.
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	ErrorLine,
	type ThingViewProps,
	thingPage,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { CounterKind, CounterView } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	thingPage(self, CounterKind, {
		title: messages.message("kindTitle"),
		icon: AddIcon,
		// Content: people make counters and count in them. A kind whose things shape a place instead (settings, a
		// service, credentials, machines) is configuration and says `configuration: true` here.
		views: [
			{ id: CounterView, title: messages.message("view"), area: "main", component: CounterScreen, read: ["count"] },
		],
	});
	self.contribute(Translations, messages.translations);
});

/** A counter: its count for a reader, +1 for a counter. */
function CounterScreen({ held }: ThingViewProps<typeof CounterKind, ["count"]>) {
	const { count } = held.data; // there: the view renders once its hold is ready
	const write = held.can.write; // undefined without Write
	const action = useAction(held);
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
			<ErrorLine text={action.error} />
		</Stack>
	);
}
