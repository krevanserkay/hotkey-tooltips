// ─────────────────────────────────────────────────────────────────────────────
// Hotkey Tooltips
//
// Appends the currently-assigned keyboard shortcut to button tooltips that have
// one (e.g. "Alert (V)"). Works by wrapping TooltipController.showTooltip — the
// single point where every tooltip path converges, with the hovered element and
// its raw `data-tooltip-content` string. We resolve an input-action for the
// element and splice ` (KEY)` into the tooltip's title line. The key string is
// queried live from Input each time the tooltip shows, so it always reflects the
// player's current bindings (and disappears when a controller is in use).
//
// NOTE: the key is wrapped in parentheses, not square brackets — Locale.stylize
// parses "[...]" as markup tags and would strip an injected "[V]".
//
// Resolution order for an element's input-action:
//   1. an explicit `data-hotkey-action="<actionId>"` attribute (walked up the
//      DOM) — lets other mods opt their own buttons in.
//   2. a built map from the tooltip's title text → action id, covering base-game
//      unit actions and sub-system-dock menu buttons that ship without tags.
// ─────────────────────────────────────────────────────────────────────────────

import { TooltipController } from '/core/ui/tooltips/tooltip-controller.js';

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

// Sub-system-dock menu buttons: tooltip localization key → input action id.
// (Verified against panel-sub-system-dock.js button callbacks / hotkey listeners.)
const MENU_ACTIONS = {
    "LOC_UI_VIEW_TECH_TREE": "open-techs",
    "LOC_UI_VIEW_CIVIC_TREE": "open-civics",
    "LOC_UI_VIEW_TRADITIONS": "open-traditions",
    "LOC_UI_VIEW_RESOURCE_ALLOCATION": "open-trade",
    "LOC_UI_VIEW_GREAT_WORKS": "open-greatworks",
    "LOC_UI_VIEW_RELIGION": "open-religion",
    "LOC_UI_VIEW_ADVISORS": "open-advisors",
    "LOC_UI_VIEW_LEGACIES": "open-legacies",
};

// Lazily-built map: localized title text → input action id.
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
    for (const [locKey, action] of Object.entries(MENU_ACTIONS)) {
        map.set(Locale.compose(locKey), action);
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

// Splice the key into the title (first line) of the content string. If the title
// is wrapped in a [STYLE] tag, keep the key inside it so it shares the styling.
// NOTE: Locale.stylize parses square brackets as markup tags, so an injected
// "[V]" gets stripped as an unknown tag. Use parentheses instead.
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

function decorateContent(element, content) {
    if (!element || !content) {
        return content;
    }
    // Leave custom component tooltips alone — they parse their own content.
    if (element.getAttribute && element.getAttribute("data-tooltip-component")) {
        return content;
    }

    let actionId = findTaggedAction(element);
    if (!actionId) {
        if (titleToAction === null) {
            titleToAction = buildTitleMap();
        }
        actionId = titleToAction.get(extractTitle(content)) ?? null;
    }
    if (!actionId) {
        return content;
    }

    const keyDisplay = getKeyDisplay(actionId);
    if (!keyDisplay) {
        return content;
    }
    return injectKey(content, keyDisplay);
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
