# Hello

A starter plugin: a counter with a view.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm run test:page` runs the view in a page of a real browser: it needs Chrome or Chromium (`CHROMIUM_BIN` names one it
doesn't find by itself).

`package.json` names one exact version of `@earendil-works/pi-roam` in `devDependencies`: a newer Pi goes on giving this
plugin the contracts of that version. To use something newer, raise it with `npm install --save-dev --save-exact
@earendil-works/pi-roam@<version>` and the peer range with it (`^<version>`), then run the check and the tests, also when a
bot proposes it (`pi:writing-plugins` §7).

## Tools for agents

The starter has none. Give them through a set (a kind made with `toolSwitches`), so each place decides which of them its
agents have: the recipe "I want to give agents tools" in Pi Roam's docs (`pi:recipes`) is a whole plugin to copy from.

## Other plugins

A plugin this one can't work without goes into `plugin.json`: `requires`, and `requiresFrom` with where it comes from, so
an install brings it along: the recipe "I want my plugin to bring the plugins it needs" (`pi:recipes`).

Other plugins may use what `contract.ts` exports, each built with the release of this one it was written for. So once
released, a contract changes only by its next version, the older ones still served: `pi:plugins` §6, "When other plugins
use yours".
