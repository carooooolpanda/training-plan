# Design system

The code is the source of truth. There is no separate design file to keep in step.

| What | Where |
|---|---|
| Colours, corner radii, type sizes, weights | `tokens.css` |
| Component styles | `style.css`; the plan editor and trainer pages in `trainer.css`, under `.tr` |
| Component list: purpose, classes, example, status | `design/components.json` |
| Gallery (every component, drawn live) | `design/index.html` |
| Automatic check | `node design/check.cjs` |
| How the trainer screens were mapped to components | `design/agreed.md` |

## Rules

1. **Reuse first.** Look in the gallery before drawing or writing anything.
2. **Tokens only.** No raw colour, radius, type size or weight outside `tokens.css`. No inline `style`.
3. **Registered classes only.** The app may use a class only if a `live` or `agreed` component lists it.
4. **One black (primary) button per screen.** Everything else is secondary: `class="second"`, ink outline, on light backgrounds. On the dark top, use the lime button.
5. **Each thing once.** Don't show the same information twice; one button per action.
6. **Choosing what to do next: stack the buttons. Small tools or tight space: side by side.**
7. **Colour is never the only signal.** Pair it with a word, a shape or a tick.
8. **Touch targets are at least 48px** (44px for round icon holders inside a larger tappable row).
9. **Motion is optional:** inside `prefers-reduced-motion: no-preference`.

An exception needs `/* ds-allow: reason */` (CSS) or `// ds-allow: reason` (JS) on the same line.

## Adding something new

Work down this ladder and stop at the first step that solves the need.

1. **Use** an existing component as it is.
2. **Compose** existing components.
3. **Extend** one with a variant, when the job is the same and only the emphasis differs.
4. **Create** a new component, only when none of the above can do the job.

For steps 3 and 4, answer these before building:

- What does the person need to do or know here? (not "what should it look like")
- Which components were considered, and what exactly fails with each?
- Where else will it be used? One place only is a reason to compose instead.
- Which states: empty, long text, 320px wide, offline or failed, keyboard focus?
- Does it need a new token? Say why no existing one works.

Then:

1. Add it to `components.json` with status `proposed`. The check blocks the app from using it.
2. Show a picture to the owner. For an open direction, show three options and recommend one.
3. On a yes, set it to `agreed`, build it, and set it to `live` when it ships.
4. Remove a replaced component's styles and mark it `retired`.

Only the owner's yes moves something out of `proposed`.

## Who helps

- `experience-designer`: advice on flows, layout and illustration before building. It advises only.
- `design-reviewer`: checks built changes before publishing.

## The automatic check

Turn the commit gate on once in every fresh copy of the repository: `git config core.hooksPath .githooks`.
It cannot judge everything. Duplicate components, classes passed into a helper as text, and classes added to an existing entry are for the reviewer.

## Publishing

`tokens.css` is part of the offline app: bump `CACHE` in `sw.js` with any published change.

## Known debts

Kept as they are, because changing them changes how the app looks. Each needs a picture and a yes.

- 18 type sizes, several almost identical (0.80, 0.82 and 0.85rem; 1.15 and 1.2rem).
- 14 corner radii (28 and 30px, 22 and 24px are hard to tell apart).
- 8 weights between 400 and 700.
- Spacing is not tokenised yet. New work should use steps of 4px: 4, 8, 12, 16, 20, 24.
- Four button looks overlap: primary, mark-done outline, full-width, link button.
