// The host bridge plugin's web facet: the page's side of the bridge to the app that shows it (`page-bridge.ts`), the
// start of the host bridge (ERNDL-1202; the whole of it: ERNDL-1106). In a browser it does nothing.

import { defineFacet } from "@earendil-works/p3/v1";
import { servePageBridge } from "./page-bridge.ts";

export default defineFacet((host) => servePageBridge(host));
