# Hotkey Tooltips

> Built with help from [Claude Code](https://claude.com/claude-code).

A Civilization VII mod that shows a button's currently-assigned keyboard
shortcut right inside its tooltip, so you can learn and confirm hotkeys without
digging through the controls menu.

For example, hovering the **Alert** unit action shows:

> **Alert (V)**
> Wake Unit when an enemy is nearby.

## Features

- **Live keys.** The shortcut is read from your current bindings every time a
  tooltip appears, so it always matches what you actually have set. Rebind a key
  and the tooltip updates.
- **Controller-aware.** When you're playing with a controller, no keyboard key
  is shown.
- **Unit actions.** Covers the unit actions that have a bound key: Move, Ranged
  Attack, Skip Turn, Sleep, Heal, Fortify, Alert, and Auto-Explore.
- **Menu buttons.** Covers the sub-system dock buttons: Tech tree, Civic tree,
  Traditions, Resource Allocation, Great Works, Religion, Advisors, and Legacies.
  Several of these (Tech, Civic, Traditions) replace their tooltip with live
  progress text and show no title — for those a **"Title (Key)"** line is added
  above the existing content, so you keep the research/progress info *and* see
  the shortcut. For example, hovering the Tech tree button shows:

  > **Technology (T)**
  > Researching Pottery — 3 turns left.
- **No noise.** Buttons whose action has no keyboard binding (e.g. Delete) are
  left untouched — there's simply nothing to show.

## Installation

Copy the `hotkey-tooltips` folder into your mods directory:

```
…/Sid Meier's Civilization VII/Mods/
```

Then enable **Hotkey Tooltips** in the in-game Add-Ons menu.

## Notes

- The key is shown in parentheses, e.g. `(V)`, because the game's text styler
  treats square brackets as markup.
- Other mods can opt their own buttons in by setting
  `data-hotkey-action="<ActionId>"` (any `ActionId` from the game's input
  config) on the button element.

## Compatibility

- Requires the `base-standard` module (always present).
- Does not modify any base-game files; loads as a single UI script and wraps the
  core tooltip pipeline. Safe with saved games.
