// ─────────────────────────────────────────────────────────────────────────────
// Hotkey Tooltips
//
// Surfaces a button's currently-assigned keyboard shortcut in its tooltip
// (e.g. "Alert (V)", "Technology (T)"). Works by wrapping
// TooltipController.showTooltip — the single point where every tooltip path
// converges, with the hovered element and its raw `data-tooltip-content` string.
// We resolve an input-action for the element and splice ` (KEY)` into the
// tooltip's title line. The key string is queried live from Input each time the
// tooltip shows, so it always reflects the player's current bindings (and
// disappears when a controller is in use).
//
// NOTE: the key is wrapped in parentheses, not square brackets — Locale.stylize
// parses "[...]" as markup tags and would strip an injected "[V]".
//
// Two shapes of tooltip are handled:
//   • Unit actions ship a title line already (e.g.
//     "[STYLE:...]Alert[/STYLE][n]Wake Unit...") — we inject the key into it.
//   • Sub-system-dock menu buttons (Tech, Civic, Traditions, …) often DON'T
//     have a title: their tooltip is overwritten with dynamic progress text
//     ("Researching Pottery, 3 turns"). For those we PREPEND a styled
//     "Title (Key)" line and keep the dynamic content beneath it.
//
// Resolution order for an element's input-action:
//   1. an explicit `data-hotkey-action="<actionId>"` attribute (walked up the
//      DOM) — lets other mods opt their own buttons in.
//   2. a sub-system-dock button identified by its stable modifier CSS class
//      (tech, civic, gov, …) — robust against the dynamic-content overwrite.
//   3. a built map from the tooltip's title text → action id, covering base-game
//      unit actions that ship a title.
// ─────────────────────────────────────────────────────────────────────────────

import { TooltipController } from '/core/ui/tooltips/tooltip-controller.js';

// Style class for a prepended title line. Reuses the base-standard unit-action
// title style (always loaded) so menu titles match unit-action tooltip titles.
const TITLE_STYLE = "unit-action__tooltip-title";

// Unit operation type → input action id (the names the hotkey manager dispatches
// and that Input.getActionIdByName understands). Mirrors unit-actions.js.
const UNIT_OP_ACTIONS = {
    "UNITOPERATION_MOVE_TO": "unit-move",
    "UNITOPERATION_RANGE_ATTACK": "unit-ranged-attack",
    "UNITOPERATION_AIR_ATTACK": "unit-ranged-attack",
    "UNITOPERATION_NAVAL_ATTACK": "unit-ranged-attack",
    "UNITOPERATION_SKIP_TURN": "unit-skip-turn",
    "UNITOPERATION_SLEEP": "unit-sleep",
    "UNITOPERATION_REST_UNTIL_HEALED": "unit-heal",
    "UNITOPERATION_FORTIFY": "unit-fortify",
    "UNITOPERATION_ALERT": "unit-alert",
    "UNITOPERATION_AUTOMATE_EXPLORE": "unit-auto-explore",
};

// Sub-system-dock buttons, keyed by the stable `modifierClass` that
// panel-sub-system-dock.js adds to each button element. Each maps to the
// button's title localization key and its input action id. Identifying by class
// (rather than tooltip text) survives the dynamic progress-text overwrite that
// strips the title from Tech/Civic/Traditions tooltips.
// (Verified against panel-sub-system-dock.js createButton/addRingButton data.)
const DOCK_BUTTONS = {
    "tech":       { title: "LOC_UI_VIEW_TECH_TREE",           action: "open-techs" },
    "civic":      { title: "LOC_UI_VIEW_CIVIC_TREE",          action: "open-civics" },
    "gov":        { title: "LOC_UI_VIEW_TRADITIONS",          action: "open-traditions" },
    "resources":  { title: "LOC_UI_VIEW_RESOURCE_ALLOCATION", action: "open-trade" },
    "greatworks": { title: "LOC_UI_VIEW_GREAT_WORKS",         action: "open-greatworks" },
    "religion":   { title: "LOC_UI_VIEW_RELIGION",            action: "open-religion" },
    "advisors":   { title: "LOC_UI_VIEW_ADVISORS",            action: "open-advisors" },
    "legacies":   { title: "LOC_UI_VIEW_LEGACIES",            action: "open-legacies" },
};

// Lazily-built map: localized unit-action title text → input action id.
let titleToAction = null;

function buildTitleMap() {
    const map = new Map();
    try {
        for (const op of GameInfo.UnitOperations) {
            const action = UNIT_OP_ACTIONS[op.OperationType];
            if (action && op.Name) {
                map.set(Locale.compose(op.Name), action);
            }
        }
    } catch (e) {
        console.warn("hotkey-tooltips: failed building unit-op map", e);
    }
    return map;
}

// Walk up the DOM looking for an explicit data-hotkey-action tag.
function findTaggedAction(element) {
    let node = element;
    while (node && node.getAttribute) {
        const a = node.getAttribute("data-hotkey-action");
        if (a) {
            return a;
        }
        node = node.parentElement;
    }
    return null;
}

// Walk up the DOM looking for a known sub-system-dock button (by modifier class).
// Returns { title, action } or null.
function findDockButton(element) {
    let node = element;
    while (node && node.classList) {
        for (const cls of Object.keys(DOCK_BUTTONS)) {
            if (node.classList.contains(cls)) {
                return DOCK_BUTTONS[cls];
            }
        }
        node = node.parentElement;
    }
    return null;
}

// Pull the plain title text out of a tooltip content string: take the first line
// (before [n]) and strip [STYLE:...] / [/STYLE] markup.
function extractTitle(content) {
    const firstLine = content.split("[n]")[0];
    return firstLine
        .replace(/\[STYLE:[^\]]*\]/g, "")
        .replace(/\[\/STYLE\]/g, "")
        .trim();
}

// Resolve the live keyboard/mouse display string for an input action id, or null.
function getKeyDisplay(actionId) {
    const id = Input.getActionIdByName(actionId);
    if (id === null || id === void 0 || id < 0) {
        return null;
    }
    const deviceType = Input.getActionDeviceType(id);
    if (deviceType !== InputDeviceType.Keyboard && deviceType !== InputDeviceType.Mouse) {
        return null;
    }
    // Don't surface a keyboard key while the player is driving with a controller.
    const activeDevice = Input.getActiveDeviceType();
    if (activeDevice !== InputDeviceType.Keyboard && activeDevice !== InputDeviceType.Mouse) {
        return null;
    }
    const display = Input.getGestureDisplayString(id, 0, deviceType, InputContext.ALL);
    return display ? display : null;
}

// Splice the key into an EXISTING title (first line) of the content string. If
// the title is wrapped in a [STYLE] tag, keep the key inside it so it shares the
// styling. Used for unit actions, whose tooltip already has a title line.
function injectKey(content, keyDisplay) {
    const tag = ` (${keyDisplay})`;
    const nlIdx = content.indexOf("[n]");
    const firstLine = nlIdx === -1 ? content : content.slice(0, nlIdx);
    const rest = nlIdx === -1 ? "" : content.slice(nlIdx);
    // Avoid double-injecting if somehow already present.
    if (firstLine.includes(tag)) {
        return content;
    }
    const closeIdx = firstLine.lastIndexOf("[/STYLE]");
    let newFirst;
    if (closeIdx !== -1 && firstLine.slice(closeIdx).trim() === "[/STYLE]") {
        newFirst = firstLine.slice(0, closeIdx) + tag + firstLine.slice(closeIdx);
    } else {
        newFirst = firstLine + tag;
    }
    return newFirst + rest;
}

// Build a "Title (Key)" line in the dock title style.
function titleLine(titleText, keyDisplay) {
    const key = keyDisplay ? ` (${keyDisplay})` : "";
    return `[STYLE:${TITLE_STYLE}]${titleText}${key}[/STYLE]`;
}

// Handle a sub-system-dock button: ensure the tooltip shows "Title (Key)" and,
// when present, the dynamic content beneath it.
//   • If the content is just the static label (no dynamic text), collapse to a
//     single "Title (Key)" line so we don't duplicate the title.
//   • Otherwise prepend a styled "Title (Key)" line above the dynamic content.
function decorateDockButton(content, info) {
    const keyDisplay = getKeyDisplay(info.action);
    const titleText = Locale.compose(info.title);
    // Resolve the content now: it may be a raw LOC key (e.g.
    // "LOC_SUB_SYSTEM_TECH_NO_RESEARCH") or already-composed text. Composing
    // first means the prepended title won't break LOC-key resolution.
    const composed = Locale.compose(content);

    // Content is just the button's own label → no dynamic info to preserve.
    if (composed.trim() === titleText.trim()) {
        if (!keyDisplay) {
            return content;
        }
        return titleLine(titleText, keyDisplay);
    }

    // Dynamic content (progress text, etc.) → keep it, prepend the title line.
    return `${titleLine(titleText, keyDisplay)}[n]${composed}`;
}

function decorateContent(element, content) {
    if (!element || !content) {
        return content;
    }
    // Leave custom component tooltips alone — they parse their own content.
    if (element.getAttribute && element.getAttribute("data-tooltip-component")) {
        return content;
    }

    // 1. Explicit opt-in tag.
    const taggedAction = findTaggedAction(element);
    if (taggedAction) {
        const keyDisplay = getKeyDisplay(taggedAction);
        return keyDisplay ? injectKey(content, keyDisplay) : content;
    }

    // 2. Sub-system-dock menu button (identified by class, content may be dynamic).
    const dockInfo = findDockButton(element);
    if (dockInfo) {
        return decorateDockButton(content, dockInfo);
    }

    // 3. Unit action whose tooltip already carries a title line.
    if (titleToAction === null) {
        titleToAction = buildTitleMap();
    }
    const actionId = titleToAction.get(extractTitle(content)) ?? null;
    if (!actionId) {
        return content;
    }
    const keyDisplay = getKeyDisplay(actionId);
    return keyDisplay ? injectKey(content, keyDisplay) : content;
}

// Hook `showTooltip(x, y, context, content)` — the single point where ALL paths
// converge (mouse hover via showTooltipCoord, gamepad focus via
// showTooltipElement, scroll-into-view, etc. all funnel here).
const originalShowTooltip = TooltipController.prototype.showTooltip;
TooltipController.prototype.showTooltip = function (x, y, context, content) {
    let newContent = content;
    try {
        newContent = decorateContent(context, content);
    } catch (e) {
        console.warn("hotkey-tooltips: decorate failed", e);
        newContent = content;
    }
    return originalShowTooltip.call(this, x, y, context, newContent);
};
