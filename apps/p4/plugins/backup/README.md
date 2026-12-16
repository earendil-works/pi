# Backup

Backup targets, uploads and restore, and what a restore carries over on top of the restored Pi.

The Pi's backup may take its switch and target from `pi.json` (`kinds["pi.backup.backup"].value`, `backup-policy.ts`):
a target in its stored form (`{ "type": "folder", "settings": { "machine": …, "path": … } }`, the machine by id or by key;
a Radius target names its organization), and a lock there fixes the fields it names. Uploads and the catch-up run only
while backup is on and no lock on it is being applied (`effectsOpen`): an upload begins only then, and one whose target
changed while it waited is refused.
