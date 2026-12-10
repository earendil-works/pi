// The files plugin's web facet: the Files pane and the File pane as side entries of a session view (`SessionParts`,
// piece `<machine>/<path…>`; the File pane opened only by what opens a file, apart from the views before it), the
// registry of viewers (`FileViewers`, by name, the first by plugin name keeping one) with its own (text, picture,
// sound, video, PDF, page), the tokens' implementations (`FileLink`: a path that opens in the File pane;
// `FilePreview`: a file shown in place; the pickers and Browse), the `file` mention type's page side
// (`file-mention-web.tsx`: `@` lists files), the composer's `attach` part (`attach.tsx`: a file from the browser
// uploaded to the session's uploads folder), and the plugin's texts.

import { collectedByKey, defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf, DescriptionIcon, FolderIcon } from "@earendil-works/p4/v1/web";
import { SessionParts, sidePart } from "@earendil-works/p4/v1/web/transcript";
import { attachPart } from "./attach.tsx";
import {
	FileLink,
	FilePane,
	FilePicker,
	FilePreview,
	FilesPane,
	type FileViewer,
	FileViewers,
	FolderBrowse,
	FolderPicker,
	fileViewer,
} from "./contract.web.ts";
import { FileLinkPart } from "./file-link.tsx";
import { fileMentionPage } from "./file-mention-web.tsx";
import { FilePaneView } from "./file-pane.tsx";
import { FilePreviewPart } from "./file-preview.tsx";
import { FilesPane as FilesPaneView } from "./files-pane.tsx";
import { SOUND_VIEWER, VIDEO_VIEWER } from "./media-viewer.tsx";
import { messages } from "./messages.ts";
import { PAGE_VIEWER } from "./page-viewer.tsx";
import { PDF_VIEWER } from "./pdf-viewer.tsx";
import { FilePickerSheet, FolderBrowseButton, FolderPickerSheet } from "./picker.tsx";
import { PICTURE_VIEWER } from "./picture-viewer.tsx";
import { filesRoute } from "./spot.ts";

export default defineFacet((host, self) => {
	host.serve(FileViewers, {
		compose: (table, { report }) => collectedByKey<FileViewer>(table, (entry) => entry.viewer, report),
	});
	for (const viewer of [PICTURE_VIEWER, SOUND_VIEWER, VIDEO_VIEWER, PDF_VIEWER, PAGE_VIEWER]) fileViewer(self, viewer);
	self.contribute(SessionParts, [
		sidePart({
			token: FilesPane,
			title: messages.message("title"),
			Icon: FolderIcon,
			component: FilesPaneView,
			route: filesRoute,
		}),
		sidePart({
			token: FilePane,
			title: messages.message("fileTitle"),
			Icon: DescriptionIcon,
			component: FilePaneView,
			route: filesRoute,
			placement: "apart",
			opens: "open",
		}),
	]);
	self.contribute(Components, [
		componentOf(FileLink, FileLinkPart),
		componentOf(FilePreview, FilePreviewPart),
		componentOf(FolderPicker, FolderPickerSheet),
		componentOf(FilePicker, FilePickerSheet),
		componentOf(FolderBrowse, FolderBrowseButton),
	]);
	fileMentionPage(self);
	attachPart(self);
	self.contribute(Translations, messages.translations);
});
