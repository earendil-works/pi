// A redesign of the coding rail's foot as apps.md teaches it (test code): `RailFootView` replaced through `Components`
// with `replaces`, so it wins whatever its place in plugin order. It draws its own controls over the model it is given:
// a collapse of its own (Elanor's `Sidebar.Trigger`) in the sidebar, Close in the drawer, the things switch and Settings.

import { Sidebar } from "@earendil-works/elanor-react";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { type RailFootModel, RailFootView } from "@earendil-works/pi-roam/v1/web/coding";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(RailFootView, MyFoot, { replaces: true })]);
});

/** The replaced foot: one button per part of the model it draws. */
function MyFoot({ model }: { readonly model: RailFootModel }) {
	const { frame, settings, things } = model;
	return (
		<div data-test-my-foot={frame.kind}>
			{frame.kind === "sidebar" ? (
				<Sidebar.Trigger data-test-my-collapse="">{frame.collapsed ? "Expand" : "Collapse"}</Sidebar.Trigger>
			) : (
				<button data-test-my-close="" onClick={frame.close} type="button">
					Close
				</button>
			)}
			<button
				data-test-my-things={things.shown}
				onClick={() => things.show(things.shown === "all" ? "none" : "all")}
				type="button"
			>
				Things
			</button>
			{settings === undefined ? null : (
				<button data-test-my-settings={settings.pressed ? "on" : "off"} onClick={settings.toggle} type="button">
					Settings
				</button>
			)}
		</div>
	);
}
