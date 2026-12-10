// A redesign of the coding rail as apps.md teaches it (test code): `RailView` replaced through `Components` with
// `replaces`, so it wins whatever its place in plugin order, with nothing reported. It draws the rail's root and the
// sections over the model it is given (the rows through `RailRowView`, as the built-in Places would).

import { defineFacet } from "@earendil-works/p4/v1";
import { Components, componentOf } from "@earendil-works/p4/v1/web";
import { RailView } from "@earendil-works/p4/v1/web/coding";
import type { RailModel } from "../../../plugins/coding/rail-model.ts";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(RailView, MyRail, { replaces: true })]);
});

/** The replaced rail: its own mark, the root, and the sections the model gives. */
function MyRail({ model }: { readonly model: RailModel }) {
	return (
		<nav data-test-my-rail={model.root}>
			{model.sections.map(({ id, Section }) => (
				<section data-test-my-section={id} key={id}>
					<Section model={model} root={model.root} />
				</section>
			))}
		</nav>
	);
}
