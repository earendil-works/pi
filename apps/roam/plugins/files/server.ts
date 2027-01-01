// The files plugin on the server: `Files { workspace, machine }` (`files-object.ts`) with what a person reaches there
// (`PlaceFolders`, the place kinds' folders sources by kind, followed for a place by `PlaceFoldersOf`), the download
// and page routes (`download.ts`) and the upload route (`upload.ts`), all over a machine's host reached anew for each
// use (`places.ts`, `transfer.ts`), the file types names say (`FileTypes`: the extensions it knows, any plugin's beside
// them), which the download route types files by, and the page's permission to show the viewers' media and frames.

import { collectedByKey, contribute, defineFacet, keyedEntries } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
import { serveAttachSlots } from "./attach-slots.ts";
import { PlaceFolders, PlaceRules } from "./contract.server.ts";
import { type FileType, FileTypes, fileTypes } from "./contract.ts";
import { serveDownload } from "./download.ts";
import { KNOWN_TYPES } from "./file-type.ts";
import { serveFiles } from "./files-object.ts";
import { servePlaceFoldersOf } from "./place-folders.ts";
import { PLACE_RULES } from "./place-rules.ts";
import { filesPlugin } from "./plugin.ts";
import { serveUpload } from "./upload.ts";

/**
 * What the page's CSP needs for the viewers (`file-view.tsx`): a picture's bytes show from a blob URL, which
 * `img-src 'self' data:` blocks (a blob URL holds bytes the page itself fetched; an `img` never runs them); a sound or a
 * video plays from the download route, which the baseline's `default-src 'none'` blocks for `audio` and `video`; a
 * page shows in a frame from the page route (`'self'`, sandboxed by its own CSP), a PDF in the browser's own viewer
 * from a blob URL typed `application/pdf` (a frame of a blob the page made, which keeps the page's CSP).
 */
const MEDIA_CSP: Readonly<Record<string, readonly string[]>> = {
	"img-src": ["blob:"],
	"media-src": ["'self'"],
	"frame-src": ["'self'", "blob:"],
};

export default defineFacet((host, self) => {
	host.serve(FileTypes, {
		compose: (table, { report }) => collectedByKey<FileType>(table, (entry) => entry.extension, report),
	});
	fileTypes(self, KNOWN_TYPES);
	host.serve(PlaceFolders, {
		compose: (table, { report }) =>
			keyedEntries(table, (entry) => (entry === null ? undefined : { [entry.kind]: entry }), report),
	});
	host.serve(PlaceRules, { compose: () => PLACE_RULES });
	servePlaceFoldersOf(host);
	serveAttachSlots(host);
	serveFiles(host);
	serveDownload(host);
	serveUpload(host);
	contribute(host, filesPlugin.id("page-media"), (self) => self.contribute(Http, { csp: MEDIA_CSP }));
});
