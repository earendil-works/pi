// The hot-swap probe's consumer (`test/hot-swap-controls.test.ts`): a server plugin importing the donor's `value.ts` by
// relative path; once the donor is removed its rebuild fails, which the probe must report though nobody edited it.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { name } from "../hot-swap-donor/value.ts";

export default defineFacet(() => {
	if (name === "") throw new Error("the consumer needs the donor's name");
});
