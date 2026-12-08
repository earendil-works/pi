// The providers plugin's web facet (target §5, §7): the "Model provider" heading of the add dialog (the interface's
// owner's), each built-in kind's page entry (its provider's name as its title, its make step the sign-in form, its
// Settings part), the model picker's component (its token and hooks are `contract.web.ts`'s, `/v1/web`), the coding
// app's Model providers settings section, and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import {
	CodingSettings,
	Components,
	componentOf,
	interfaceHeading,
	KeyIcon,
	pluginTitle,
	thingPage,
} from "@earendil-works/p4/v1/web";
import { BUILT_IN_MODEL_PROVIDERS, flowOf, ModelProviderV1 } from "./contract.ts";
import { ModelPicker } from "./contract.web.ts";
import { BUILT_IN_PROVIDERS } from "./kinds.ts";
import { messages } from "./messages.ts";
import { ModelPickerView } from "./model-picker.tsx";
import { ModelProviderStatus, modelProviderSettings } from "./model-provider-settings.tsx";
import { providersPlugin } from "./plugin.ts";
import { signInMake } from "./sign-in-form.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: providersPlugin.name, title: messages.message("plugin"), Icon: KeyIcon });
	interfaceHeading(self, ModelProviderV1, { title: messages.message("modelProvider"), Icon: KeyIcon });
	for (const [at, Kind] of BUILT_IN_MODEL_PROVIDERS.entries()) {
		// The kinds are declared from `BUILT_IN_PROVIDERS`, in its order.
		const { name } = BUILT_IN_PROVIDERS[at]!;
		thingPage(self, Kind, {
			title: messages.message("providerText", name),
			Icon: KeyIcon,
			views: [],
			Make: signInMake(flowOf(Kind), name),
			Settings: modelProviderSettings(flowOf(Kind)),
			Status: ModelProviderStatus,
		});
	}
	self.contribute(Components, [componentOf(ModelPicker, ModelPickerView)]);
	self.contribute(CodingSettings, [
		{
			id: providersPlugin.id("providers"),
			title: messages.message("modelProviders"),
			description: messages.message("providersLine"),
			order: 30,
			levels: ["root", "place"],
			type: "kind",
			kind: ModelProviderV1,
		},
	]);
	self.contribute(Translations, messages.translations);
});
