---
name: new-design
description: Assess a new screen, component or visual change before it is designed or built in this app. Use whenever a request needs something that may not exist in the design system yet.
---

1. Read `design/README.md`, `design/components.json` and `design/agreed.md`.
2. State the need in one sentence, in terms of what the person does or knows.
3. Walk the ladder: use, compose, extend, create. Stop at the first that works and say why the earlier steps fail.
4. If it is use or compose, build it with existing classes. No registry change.
5. If it is extend or create, add the entry as `proposed`, draw it with the tokens, and show the owner a picture (three options when the direction is open, one recommended). Wait for a yes.
6. After the yes: set `agreed`, build, set `live` when published, run `node design/check.cjs`, and have `design-reviewer` review the diff.

Talk to the owner in plain language.
