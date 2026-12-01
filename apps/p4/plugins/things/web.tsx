// The things plugin's web facet: its page registries and texts (`page-registries.ts`) and the page's components
// behind `/v1/web`'s tokens (`SheetFrame`; target §18). The views' host is ERNDL-1254's.

import { defineFacet } from "@earendil-works/p4/v1";
import { Components, componentOf } from "@earendil-works/p4/v1/web";
import { SheetFrame } from "./contract.web.ts";
import { servePageRegistries } from "./page-registries.ts";
import { FramedSheet } from "./sheet-frame.tsx";

export default defineFacet((host, self) => {
	servePageRegistries(host, self);
	self.contribute(Components, [componentOf(SheetFrame, FramedSheet)]);
});
