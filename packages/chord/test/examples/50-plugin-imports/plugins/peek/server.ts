// The peek plugin's server facet: a file of the repository outside any plugin (`shared/format.ts`) and the notes
// plugin's web contract file, both copied into its script.

import { defineFacet } from "@acme/app/v3";
import { notesPanel } from "../notes/contract.web.ts";
import { counted } from "../shared/format.ts";

export default defineFacet(() => console.log(notesPanel.title, counted(2, "note")));
