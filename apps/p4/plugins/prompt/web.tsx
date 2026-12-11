// The prompt plugin's web facet: its kinds' page entries (each its title and icon, no view of its own, and its Settings
// part, which the coding app's settings sheet and the base's Settings show: the instructions' text; the AGENTS.md
// files', the skills' and the prompt templates' notes and switches, with what an agent at the place gets; their make
// steps, prefilled from above), the plugin's heading in the add dialog, the skill mention's `@` source, the prompt
// templates' `/` completion, and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import {
	BuildIcon,
	DescriptionIcon,
	DraftIcon,
	EditSquareIcon,
	pluginTitle,
	thingPage,
} from "@earendil-works/p4/v1/web";
import { AgentsFilesMake, AgentsFilesSettings } from "./agents-files-form.tsx";
import { AgentsFilesKind, InstructionsKind, SkillsKind, TemplatesKind } from "./contract.ts";
import { InstructionsSettings } from "./instructions-settings.tsx";
import { messages } from "./messages.ts";
import { promptPlugin } from "./plugin.ts";
import { skillMentionPage } from "./skill-mention-web.tsx";
import { SkillsMake, SkillsSettings } from "./skills-form.tsx";
import { templateCompletion } from "./template-completion.tsx";
import { TemplatesMake, TemplatesSettings } from "./templates-form.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: promptPlugin.name, title: messages.message("plugin"), Icon: EditSquareIcon });
	thingPage(self, InstructionsKind, {
		title: messages.message("kindTitle"),
		Icon: EditSquareIcon,
		views: [],
		Settings: InstructionsSettings,
	});
	thingPage(self, AgentsFilesKind, {
		title: messages.message("agentsFilesTitle"),
		Icon: DescriptionIcon,
		views: [],
		Make: AgentsFilesMake,
		Settings: AgentsFilesSettings,
		hiddenLine: messages.message("agentsFilesHidden"),
	});
	thingPage(self, SkillsKind, {
		title: messages.message("skillsTitle"),
		Icon: BuildIcon,
		views: [],
		Make: SkillsMake,
		Settings: SkillsSettings,
		hiddenLine: messages.message("skillsHidden"),
	});
	thingPage(self, TemplatesKind, {
		title: messages.message("templatesTitle"),
		Icon: DraftIcon,
		views: [],
		Make: TemplatesMake,
		Settings: TemplatesSettings,
		hiddenLine: messages.message("templatesHidden"),
	});
	skillMentionPage(self);
	templateCompletion(self);
	self.contribute(Translations, messages.translations);
});
