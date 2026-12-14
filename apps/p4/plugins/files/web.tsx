// The files plugin's web facet: its panes, the viewers' registry, the `file` mention's page side and the `attach` part.
// The File pane is opened only by what opens a file. Viewers are registered by name, the first by plugin name keeping
// one.

import { collectedByKey, defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf, DescriptionIcon, FolderIcon } from "@earendil-works/p4/v1/web";
import { SessionParts, sidePart } from "@earendil-works/p4/v1/web/transcript";
import { attachPart } from "./attach.tsx";
import {
	FilePane,
	FilePicker,
	FilePreview,
	FilesPane,
	type FileViewer,
	FileViewers,
	FolderPicker,
	fileViewer,
} from "./contract.web.ts";
import { fileMentionPage } from "./file-mention-web.tsx";
import { FilePaneView } from "./file-pane.tsx";
import { FilePreviewPart } from "./file-preview.tsx";
import { FilesPane as FilesPaneView } from "./files-pane.tsx";
import { SOUND_VIEWER, VIDEO_VIEWER } from "./media-viewer.tsx";
import { messages } from "./messages.ts";
import { PAGE_VIEWER } from "./page-viewer.tsx";
import { PDF_VIEWER } from "./pdf-viewer.tsx";
import { FilePickerSheet, FolderPickerSheet } from "./picker.tsx";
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
			icon: FolderIcon,
			component: FilesPaneView,
			route: filesRoute,
		}),
		sidePart({
			token: FilePane,
			title: messages.message("fileTitle"),
			icon: DescriptionIcon,
			component: FilePaneView,
			route: filesRoute,
			placement: "apart",
			opens: "open",
		}),
	]);
	self.contribute(Components, [
		componentOf(FilePreview, FilePreviewPart),
		componentOf(FolderPicker, FolderPickerSheet),
		componentOf(FilePicker, FilePickerSheet),
	]);
	fileMentionPage(self);
	attachPart(self);
	self.contribute(Translations, messages.translations);
});
