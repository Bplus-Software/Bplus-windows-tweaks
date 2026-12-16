# B+ Windows Tweaks

Analysis-based Windows cleaner and optimizer by Bplus Software. Windows 10 and 11, 64-bit.

- Clean: every item shows size and why it can be removed. Safe items are pre-selected, Review items are moved to the Recycle Bin. Files in use are skipped.
- Optimize: presets with undo for every change.
- Startup manager, installed apps, big files, privacy traces, file shredder, restore points, weekly automatic clean.
- Updates come from GitHub Releases (Settings > Updates).

No general-purpose registry optimizer or driver updater. The Registry review can remove only explicitly selected, rechecked current-user references after an exact backup and a confirmed Windows restore point. System keys and uncertain results are read-only.

Build: `npm install`, `npm test`, then package with electron-builder (`win-unpacked`) and `build/installer.nsi`.
