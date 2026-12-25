# Dice

Two tools for a session's agents: `roll` rolls dice, `pick` picks one of several texts at random.

## What it adds
- **Dice tools** (kind `acme.dice.tools`, one of the agent tools): one at Global, named "Dice tools", a switch per tool
  and "Agents in here can change this". Settings → Things → Agent tools → Dice tools switches them for a place and everything
  below it (Override here), or takes them out (Disable here).

## For agents
`acme__dice__tools`, while the dice tools in effect have them on:
- `roll({ sides?, times? })`: answers `{ rolls }`; one die with six sides unless said.
- `pick({ from })`: answers `{ picked }`.
