// The files plugin on the server: `Files { workspace, machine }` (`files-object.ts`) and the download route
// (`download.ts`), both over a machine's host reached anew for each use (`places.ts`).

import { defineFacet } from "@earendil-works/p4/v1";
import { serveDownload } from "./download.ts";
import { serveFiles } from "./files-object.ts";

export default defineFacet((host) => {
	serveFiles(host);
	serveDownload(host);
});
