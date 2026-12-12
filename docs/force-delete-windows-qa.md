# Force Delete Windows release checks

Use a disposable VM with Windows 11, an ordinary interactive user and no personal data. Use only fresh fixtures under a temporary folder. Never connect a real user's storage. Use a disposable volume to check Recycle Bin unavailable/full policy. Do not configure or run these checks on a personal machine.

| Check | Expected result |
| --- | --- |
| Empty directory and one file on a normal local volume | Recycle option moves it; reopen Recycle Bin, verify the matching original name/location, then restore and verify location and contents. No permanent fallback. |
| Recycling unavailable for the disposable item | Recycle option refuses; its original path and content stay intact. No elevation prompt or permanent deletion. |
| Test editor that holds the fixture without delete sharing | Identify the confirmed ordinary interactive app. The app's own save or cancel decision is possible; no force kill. When it exits, retry once and verify the item in Recycle Bin. |
| Editor declines to close or drive checks fail | Not retried. No other process gets a close request. Test release while the user cancels the dialog as well. |
| Folder handle with no attributable app, multiple holders, an unidentifiable or ineligible process, permission denial | Report what is known, no guessed app name, no close request to an unverified app, and no destructive retry. |
| Item replaced between preview and click, or while closing | Fresh identity check stops action. Nothing is done to the new item by the stale action. |
| Permanent option while Recycle Bin is available | Clicking the options button changes only the view. Cancel leaves fixture intact. Confirm deletes only the selected fixture, without closing apps or scheduling a reboot. Include a partially inaccessible child and verify failure wording and remaining items. |
| Context window and in-app picker, English and Arabic | Same decisions and effects, readable names, separate destructive confirmation; check cancel and read-only recheck. |

Also run the real installer clean, upgrade from 0.3.8, test the updater from 0.3.8 with a controlled authorized candidate, and cold-launch each installed build. Confirm updater metadata, selected installer checksum, application version, preserved settings and install location, and no unintended changes on failure or cancellation. A noninteractive CI runner can help with compilation, temporary-file operations and fixture tests, but it does not by itself prove interactive app closure, save prompts or ordinary-user Windows 11 behavior.

## Other 0.3.9 checks

- Duplicates: both scan modes, two distinct matching files, retained file removed/replaced/modified after scan, hard links, and failed recycle. Verify the remaining file and the reported skip count.
- App leftovers: with Windows System Protection disabled or creation declined, no changes at all and no override. With an independently verified new point, check only selected fixtures are removed with their item backups.
- Updater: use a controlled candidate with the exact checksum, a missing SHA-256 release, and a downloaded fixture edited before Install Now and Install on Close. Only the exact verified candidate can be launched.
- Setup: normal new install/upgrade and interrupted or denied rename, successful rollback with old app files in place, failed rollback with saved directory preserved across retry. Confirm explicit result, exit status, cold-launch, and old/new settings.
