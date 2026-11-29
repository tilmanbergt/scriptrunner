# Scripts from others

Scripts are easy to share: someone posts one, you copy it into `EXPORT/SuperRunner/Scripts/`. You
don't have to read the code to run it safely. SuperRunner checks every script before it runs.

## What SuperRunner guarantees

- **A script only proposes.** Nothing in your notes changes until you have looked at the changes and
  tapped **Apply**. You can uncheck any change. Removed keywords are listed once more before Apply, and
  keyword changes can be undone.
- **A script gets only what its header declares**, and only if your
  [settings](settings.md#what-scripts-may-do) allow it. The Scripts tab says in plain words what that is.
- **Nothing leaves your device.** SuperRunner has no network access, so scripts don't either.
- **No files are deleted.** SuperRunner can't delete files, and scripts write files only into
  `EXPORT/SuperRunner/Outputs/`.

## How SuperRunner checks a script

Before a script runs, SuperRunner looks at its code. A script that uses something that would get around
these rules (code built from text, SuperRunner's internals, changing JavaScript's built-in objects)
doesn't run. The Scripts tab shows "● error" and a message that starts with
**"This script tries to get around SuperRunner's checks."**, followed by the line. If a script you got
from someone shows this, don't use it, and tell the person who shared it. While a script runs, the same
protections stay in place: if it tries anyway, it is stopped and nothing it planned is kept.

These checks are strong, but they aren't a mathematical proof. The limits above that the Supernote itself
enforces (no network, no deleted files) hold in every case.

## Before you run a new script

A script you haven't run before, or one that changed since you last ran it, is marked **new** in the list.

1. Read what it declares on the right ("This script reads …, changes …"). Does that fit what it says it does?
2. If it needs more than your settings allow, it shows "● too much". Only widen the settings if you
   understand why the script needs it; a script that reads keywords doesn't need to delete anything.
3. Run it on a test note or a test folder first.
4. Look at the changes before you tap **Apply**. Many changes, or removals you didn't expect, are a reason
   to tap **Discard**.
