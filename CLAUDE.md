# Working on this app

Any change to how something looks or behaves on screen goes through the design system: `design/README.md`.

- Before drawing or building UI, read `design/components.json` and reuse what is there.
- Colours, radii, type sizes and weights come from `tokens.css`. Never write raw values elsewhere.
- Something that doesn't fit: use the `new-design` skill. A new component stays `proposed` until the owner says yes.
- After UI changes run `node design/check.cjs`, then have the `design-reviewer` agent review the diff before publishing.
- Never edit `design/check.cjs`, or add a `ds-allow` comment, only to make a failure go away.

This repository is public: no names, emails or health details in files.
