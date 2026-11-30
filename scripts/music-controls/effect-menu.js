import { calamityTier } from "./calamity-score.js?v=26.11.29.5";
import { initializeEffectPreview } from "./effect-preview.js?v=26.11.28.5";

// Display order follows the labels' pinyin (A–Z), with Latin names in the same sequence.
const choices = [
    ["shade", "暗幕"], ["eyes", "Bossrush"], ["flash", "方块闪光"],
    ["cubes", "方块速度"], ["sparks", "火花"], ["flame", "火焰"],
    ["snow", "落雪与积雪"], ["game", "“Madeline”"], ["wave", "音频响应"]
];
const levels = { eyes: 4, cubes: 4 };
let custom = null;
let enabled = true;

function selection(song) {
    if (custom) return custom;
    if (song?.visualEffect === "pixel-snow") return new Set(["snow", "flash", "game"]);
    if (song?.visualEffect === "shadowflame") return new Set(["flame", "sparks", "flash", "cubes"]);
    if (song?.speedMultiplier > 1) return new Set(["eyes", "shade", "wave", "cubes"]);
    return new Set();
}

export const followsSong = () => custom === null;

export function effectLevel(key, song) {
    if (!custom && key === "cubes" && song?.visualEffect === "shadowflame") {
        const media = document.getElementById("background-music");
        const tier = calamityTier(media?.currentTime || 0);
        return tier === .5 ? 1 : 2 * Math.round(tier);
    }
    return custom ? levels[key] : song?.speedMultiplier || 4;
}

export function songEffects(song) {
    const active = enabled ? new Set(selection(song)) : new Set();
    if (active.has("snow")) active.add("banks");
    return active;
}

export function initializeEffectMenu(getSong, onChange) {
    const panel = document.getElementById("song-effects-menu");
    const button = document.getElementById("song-effects-btn");
    if (!panel || !button) return;
    function checkbox(key, text, parent) {
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.value = key;
        label.append(input, document.createTextNode(text));
        parent.append(label);
        return input;
    }
    const settings = panel.querySelector(".effect-switches");
    const master = checkbox("enabled", "启用播放特效", settings);
    const auto = checkbox("auto", "跟随当前歌曲", settings);
    const options = panel.querySelector(".effect-options");
    const inputs = new Map(), sliders = new Map();
    for (const [key, text] of choices) {
        const row = document.createElement("div");
        row.dataset.effect = key;
        inputs.set(key, checkbox(key, text, row));
        if (Object.hasOwn(levels, key)) {
            const control = document.createElement("div");
            control.className = "effect-level";
            const input = document.createElement("input");
            input.type = "range"; input.min = "1"; input.max = "4"; input.step = "1";
            input.setAttribute("aria-label", text + "档位");
            input.dataset.level = key;
            const value = document.createElement("span");
            value.setAttribute("aria-hidden","true");
            control.append(input, value);
            row.append(control);
            sliders.set(key, {input, value});
        }
        options.append(row);
    }
    function paint() {
        const song = getSong();
        master.checked = enabled;
        auto.checked = custom === null;
        const selected = selection(song);
        for (const [key, input] of inputs) input.checked = selected.has(key);
        for (const [key, {input, value}] of sliders) {
            const tier = effectLevel(key, song)/2;
            const scored = !custom && key === "cubes" && song?.visualEffect === "shadowflame";
            input.min = scored ? "0" : "1";
            input.max = scored ? "8" : "4";
            input.value = String(tier === .5 ? 1 : tier);
            const label = tier === .5 ? "原速" : tier === 0 ? "转向" : tier + " 档";
            input.setAttribute("aria-valuetext", label);
            value.textContent = label;
        }
    }
    function customize() {
        if (custom) return;
        const song = getSong();
        for (const key of sliders.keys()) levels[key] = Math.min(8, Math.max(2, effectLevel(key, song)));
        custom = new Set(selection(song));
    }
    panel.addEventListener("input", ({target}) => {
        if (target === master) enabled = master.checked;
        else if (target === auto && auto.checked) custom = null;
        else {
            customize();
            if (target.dataset.level) {
                levels[target.dataset.level] = Math.min(4, Math.max(1, Number(target.value))) * 2;
                custom.add(target.dataset.level);
            } else if (target !== auto) {
                if (target.checked) custom.add(target.value);
                else custom.delete(target.value);
            }
        }
        paint();
        onChange();
    });
    const preview = initializeEffectPreview(options, key => effectLevel(key, getSong())/2);
    const playlist = button.closest("#playlist-container");
    function setOpen(open) {
        button.setAttribute("aria-expanded", String(open));
        panel.inert = !open;
        playlist.classList.toggle("effects-open", open);
        if (!open) preview.hide();
        paint();
    }
    button.addEventListener("click", () => setOpen(panel.inert));
    playlist.addEventListener("playlistclose", () => setOpen(false));
    playlist.addEventListener("keydown", event => {
        if (event.key === "Escape" && !panel.inert) {
            setOpen(false);
            button.focus({preventScroll:true});
        }
    });
    paint();
    return paint;
}
