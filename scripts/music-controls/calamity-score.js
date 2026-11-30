// Seconds on the local DM DOKURO recording. Each envelope is seekable.
export const revelation = 374.173;
export const defaultDuration = 733.388;
const coda = 8 * 60 + 25;
const turn = coda + 13;
const whitePeak = 10 * 60 + 12;
const nativeMotion = whitePeak + 18;
const nativeSky = whitePeak + 26;
const clamp = value => Math.max(0, Math.min(1, value));
function ramp(time, start, end) {
    const x = clamp((time - start) / (end - start));
    return x * x * (3 - 2 * x);
}
export function calamityTier(t) {
    if (t < coda) return 1 + ramp(t, 177, 192) + 2 * ramp(t, 361, revelation + 2);
    if (t < turn) return 4 * (1 - ramp(t, coda, turn));
    if (t < whitePeak) return ramp(t, turn, turn + 4) + 7 * ramp(t, turn + 4, whitePeak);
    // One manual tier is twice the site's regular speed.
    return 8 - 7.5 * ramp(t, whitePeak, nativeMotion);
}
export let cubeScore = null;
export function setCubeScore(score) { cubeScore = score; }
export function scoreAt(t, duration, reduced) {
    const phase = t < 189 ? 'grief' : t < revelation ? 'lament' : t < coda ? 'epiphany' : 'acceptance';
    const late = ramp(t, coda, turn);
    const red = (reduced ? .35 : 1) * ramp(t, 373, revelation) * (1-ramp(t,revelation,revelation+2.5));
    const cubeTint = ramp(t, revelation, revelation + 5) * (1 - late);
    const normal = ramp(t, whitePeak, nativeMotion);
    const skyRemaining = 1 - ramp(t, whitePeak, nativeSky);
    const white = ramp(t, coda, turn + 8) * skyRemaining;
    const upward = t >= turn ? 1 - normal : 0;
    return {
        phase, red, cubeTint, white, tier: calamityTier(t),
        shade: ramp(t,189,193) * (1-late),
        monochrome: white,
        whiteSpread: ramp(t, coda, whitePeak) * skyRemaining,
        meteor: reduced ? 0 : cubeTint * (1-ramp(t,coda,coda+3)),
        spin: 1 - .88 * late * (1 - normal),
        upward,
        normal, flash: t < duration - 28,
        sparks: 1-ramp(t,duration-42,duration-30),
        fire: (1-.66*late)*(1-ramp(t,duration-32,duration-20))
    };
}