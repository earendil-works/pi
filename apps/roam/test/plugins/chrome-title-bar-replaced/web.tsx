// A redesign of the window's title bar (test code): `TitleBarView` replaced through `Components` with `replaces`,
// rendering the built-in view (`BuiltIn`) with a model of its own: the item `roam-test.dropped` left out, the item
// `roam-test.end` at the bar's end in the account's place, the account and the title gone. Its page hold puts the three
// items in the bar on every page.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, pageHold } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem, TitleBarView, type TitleBarViewProps } from "@earendil-works/pi-roam/v1/web/chrome";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(TitleBarView, MyBar, { replaces: true })]);
	pageHold(self, Items);
});

/** The replaced bar: the built-in one over a model of its own. */
function MyBar(model: TitleBarViewProps) {
	const { BuiltIn } = model;
	const end = model.items.find((item) => item.id === "roam-test.end");
	const items = model.items.filter((item) => item.id !== "roam-test.dropped" && item !== end);
	return <BuiltIn {...model} account={end?.node ?? null} items={items} title={null} />;
}

/** Three items in the bar, named. */
function Items() {
	return (
		<>
			<TitleBarItem id="roam-test.kept">
				<button data-test-kept="" type="button">
					Kept
				</button>
			</TitleBarItem>
			<TitleBarItem id="roam-test.dropped">
				<button data-test-dropped="" type="button">
					Dropped
				</button>
			</TitleBarItem>
			<TitleBarItem id="roam-test.end">
				<button data-test-end="" type="button">
					End
				</button>
			</TitleBarItem>
		</>
	);
}
