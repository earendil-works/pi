// The agents' docs tools' installed names: named under the docs tools kind (`pi.docs.tools`), beside its own make,
// config and switch, for the worker facet that installs them and the texts that name them. Data only.

import { agentKind, agentTool } from "@earendil-works/pi-roam/v1";
import { DocsToolsKind } from "./contract.ts";

/** The tools' namespace: the docs tools kind's. */
export const DOCS_TOOLS = agentKind(DocsToolsKind.name);

/** `list`: Pi Roam's docs and every plugin's, each with its title, summary and size. */
export const DOCS_LIST = agentTool(DocsToolsKind.name, "list");

/** `read`: one doc's text, a section of it, a part of either, or its outline. */
export const DOCS_READ = agentTool(DocsToolsKind.name, "read");
