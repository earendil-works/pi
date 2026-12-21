// A page-level caller of Files' pickers (test code, `plugins/files/test/picker.test.ts`): a page hold that opens the
// folder or file picker a test names, as a form would, through `useSheet` and the `FolderPicker` and `FilePicker`
// tokens. A test dispatches `picker-probe.open` on `window` with `{ pick, workspace, machine, start? }` as `detail`;
// a pick is written to `data-picker-probe-picked` on the document and closes the sheet; `data-picker-probe` marks it
// ready.

import { defineFacet, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { pageHold, useComponent, useSheet } from "@earendil-works/pi-roam/v1/web";
import { FilePicker, FolderPicker } from "@earendil-works/pi-roam/v1/web/files";
import { useEffect, useState } from "react";

export default defineFacet((_host, self) => {
	pageHold(self, PickerProbe);
});

/** What a test asks to open (the event's detail: test input, so a cast). */
type Asked = {
	readonly pick: "folder" | "file";
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly start?: string;
};

/** Opens the picker each `picker-probe.open` event names, and writes what it picked. */
function PickerProbe() {
	const sheet = useSheet();
	const [asked, setAsked] = useState<Asked | undefined>(undefined);
	const Folder = useComponent(FolderPicker);
	const File = useComponent(FilePicker);
	useEffect(() => {
		const open = (event: Event) => {
			setAsked((event as CustomEvent<Asked>).detail);
			sheet.open("picker");
		};
		window.addEventListener("picker-probe.open", open);
		document.documentElement.dataset.pickerProbe = "";
		return () => {
			window.removeEventListener("picker-probe.open", open);
			delete document.documentElement.dataset.pickerProbe;
		};
	}, [sheet]);
	const Picker = asked?.pick === "file" ? File : Folder;
	if (asked === undefined || Picker === undefined || !sheet.isOpen("picker")) return null;
	return (
		<Picker
			machine={asked.machine}
			onClose={sheet.close}
			onPick={(path) => {
				document.documentElement.dataset.pickerProbePicked = path;
				sheet.close();
			}}
			workspace={asked.workspace}
			{...(asked.start === undefined ? {} : { start: asked.start })}
		/>
	);
}
