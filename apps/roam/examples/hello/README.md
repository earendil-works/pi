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

## Tools for agents

The starter has none. Give them through a set (a kind made with `toolSwitches`), so each place decides which of them its
agents have: the recipe "I want to give agents tools" in Pi Roam's docs (`pi:recipes`) is a whole plugin to copy from.
