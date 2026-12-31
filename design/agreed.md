# Agreed trainer screens, not built yet

Assessed from the agreed mockups against the live components. The mockups' CSS is not to be copied: build each item with `tokens.css`, then add it to `components.json`.

## Text styles

| Role | Size / weight | Token today |
|---|---|---|
| Titles | 20px wide, 660 | new: `--fs-125` |
| Drawer tags | 18.4px wide, 660 | `--fs-115` |
| Section labels | 16.8px, 600 | `--fs-105`, `--fw-semi` |
| Row names, values, buttons | 16px, 600 | `--fs-100`, `--fw-semi` |
| Small text | 14.4px, 450, muted | `--fs-90`, new: `--fw-small` 450 |

Only `--fs-125` and `--fw-small` are new.

## Use as it is
Activity log table (Set log), form cards (Section card + Field), section labels and read-only text, note box in a card (Habit tiles textarea), stacked summary numbers (Stat tiles).

## Extend an existing component

| Need | Extend | With |
|---|---|---|
| Slim header on sub-screens | Back bar | title and one line under it |
| Three tabs | Segmented tabs | third column, count or red dot |
| Tick table in a week | Set log | read-only tick cells |
| Week of day squares | Week schedule | small squares, split, empty |
| Outline "Add" button | Mark-done button | rename to Outline button; pair side by side or stacked |
| Discard / remove as text | Quiet and danger buttons | nothing new |
| Outline filter chips, choice chips | Chips | light-background variant, disabled |
| Rows: before and after, detail, exercise history | Exercise list | one row with variants, not four |
| Status banner, undo | Section card and the message bar | tone and an action |

## Create

| New component | Why nothing existing works |
|---|---|
| Drawer (white card with tag, opens) | Stacked cards rotate colours and overlap; drawers are white with gaps |
| Status tag | No tag exists: yellow to do, grey waiting, lime opened |
| Bottom pop-up (tall fixed, or small) | The only overlay is the full-screen scanner |
| Stepper row (minus, value, plus) | No numeric stepper exists |
| Status mark and key (done, part, missed, rest) | The week picker shows only done |
| Twelve-week calendar | The program map has no labels or taps |
| History graph and small row graph | No line graph exists |
| Sticky send bar | No pinned action inside a page |
| Search field and picture grid | No search exists |

## Settle before building
- **Secondary button:** live is grey, the new screens use an ink outline. Changing the live one needs a picture and a yes.
- **Selected role card:** live is lilac, the mockups use ink.
- **Colours:** use existing tokens for the near-copies in the mockups: danger `#a3180f` to `--danger`, `#ffe27a` to `--lemon`, `#17151c` to `--ink`, `#5d5a68` to `--muted`.
- **Still to decide as tokens:** pop-up backdrop, row divider, current-week highlight, empty-day and grey-tag fills.
