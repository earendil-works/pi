// The memo control's reader, never reloaded in the control: a page hold (the chrome's frame draws it on every page)
// drawing a memoized button given `ByProp`'s handler as a prop, and a button reading `ById`'s handler itself
// (`contract.web.ts`).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { pageHold, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { memo } from "react";
import { ById, ByProp } from "./contract.web.ts";

/** A button given its handler: memoized, so a parent's render with the same handler skips it. */
const PropButton = memo(function PropButton({ onClick }: { readonly onClick: (() => void) | undefined }) {
	return <button type="button" data-hot-swap-memo="prop" onClick={onClick} />;
});

/** A button that reads its handler where it is used. */
function IdButton() {
	const handler = useRegistry(ById)?.[0];
	return <button type="button" data-hot-swap-memo="id" onClick={handler} />;
}

/** Both buttons. */
function Reader() {
	const handler = useRegistry(ByProp)?.[0];
	return (
		<span data-hot-swap-memo="">
			<PropButton onClick={handler} />
			<IdButton />
		</span>
	);
}

export default defineFacet((host, self) => {
	host.serve(ByProp, { compose: (table) => table.map((entry) => entry.value) });
	host.serve(ById, { compose: (table) => table.map((entry) => entry.value) });
	pageHold(self, Reader);
});
