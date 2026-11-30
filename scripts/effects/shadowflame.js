import { vertex, fragment } from "./shadowflame-shaders.js?v=26.11.28.4";
import { createAnimationLoop } from "./animation-loop.js?v=26.10.18.12";

/* 保留 Shadowflame 噪声和火星运动；高度与火星起点匹配当前两侧抬高的设计。 */
const CONFIG = Object.freeze({
    coreColor: "#ffffff", flameColor: "#d4d4d4", backgroundColor: "#000000",
    speed: 0.6, warp: 1, detail: 4, shimmer: 0.5, height: 0.82, grain: 0.05,
    flameWidth: 1.6, sparkCount: 60, sparkSize: 1.2, sparkSpeed: 1
});
const TIME_WRAP = 300.0;
const SPRITE_PX = 32;

const hexToRgb = hex => {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    if (!result) return [1, 1, 1];
    return [parseInt(result[1],16)/255, parseInt(result[2],16)/255, parseInt(result[3],16)/255];
};

function buildSparkSprite(coreHex) {
    const c = document.createElement("canvas");
    c.width = SPRITE_PX; c.height = SPRITE_PX;
    const g = c.getContext("2d");
    if (!g) return c;
    const mid = SPRITE_PX / 2;
    const [cr,cg,cb] = hexToRgb(coreHex);
    const to255 = v => Math.round(v * 255);
    const lift = v => Math.round((v + (1-v)*0.6)*255);
    const core = `${to255(cr)},${to255(cg)},${to255(cb)}`;
    const grad = g.createRadialGradient(mid,mid,0,mid,mid,mid);
    grad.addColorStop(0,`rgb(${lift(cr)},${lift(cg)},${lift(cb)})`);
    grad.addColorStop(0.22,`rgba(${core},1)`);
    grad.addColorStop(0.5,`rgba(${core},0.55)`);
    grad.addColorStop(1,`rgba(${core},0)`);
    g.fillStyle = grad;
    g.fillRect(0,0,SPRITE_PX,SPRITE_PX);
    return c;
}

// Static pixel silhouette for reduced motion and devices without WebGL2.
let stillFlame;
function installStillFlame(container) {
    if (!stillFlame) {
        const plate = document.createElement("canvas");
        plate.width = 192;
        plate.height = 110;
        const brush = plate.getContext("2d");
        if (!brush) return;
        for (let x = 0; x < plate.width; x++) {
            const side = Math.abs(2*x/(plate.width-1)-1);
            const shape = 10+44*side*side;
            const tongues = .62+.16*Math.sin(x*.14)+.12*Math.cos(x*.35+1)+.09*Math.sin(x*.57);
            for (const [height, opacity] of [[1,.42],[.75,.76],[.42,1]]) {
                const depth = Math.round(shape*tongues*height);
                brush.fillStyle = "rgba(255,255,255,"+opacity+")";
                brush.fillRect(x,plate.height-depth,1,depth);
            }
        }
        stillFlame = 'url("'+plate.toDataURL()+'")';
    }
    container.classList.add("use-still-flame");
    container.style.setProperty("--still-flame",stillFlame);
}

export function createShadowflame(container, reducedMotion, cinematic = false) {
    const live = { ...CONFIG, paused: false, reducedMotion };
    const canvas = document.createElement("canvas");
    canvas.className = "shadowflame-canvas";
    canvas.setAttribute("aria-hidden","true");
    let gl = null;
    try { gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" }); } catch { /* 下方使用静态兜底 */ }
    if (!gl) container.classList.add("is-fallback");
    const shaders = [];
    let program = null, buffer = null;
    const disposeGL = () => {
        if (!gl) return;
        if (buffer) gl.deleteBuffer(buffer);
        if (program) gl.deleteProgram(program);
        shaders.forEach(shader => gl.deleteShader(shader));
        canvas.remove();
    };
    if (gl) try {
        const compile = (type, source) => {
            const shader = gl.createShader(type);
            shaders.push(shader);
            gl.shaderSource(shader,source); gl.compileShader(shader);
            if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
            return shader;
        };
        program = gl.createProgram();
        gl.attachShader(program,compile(gl.VERTEX_SHADER,vertex));
        gl.attachShader(program,compile(gl.FRAGMENT_SHADER,fragment));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
        gl.useProgram(program);
        buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
        gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
        const position = gl.getAttribLocation(program,"position");
        gl.enableVertexAttribArray(position);
        gl.vertexAttribPointer(position,2,gl.FLOAT,false,0,0);
    } catch (error) {
        console.warn("Shadowflame 不可用，已使用静态背景。",error.message);
        disposeGL(); gl.getExtension("WEBGL_lose_context")?.loseContext();
        container.classList.add("is-fallback");
        gl = null;
    }
    if (gl) container.append(canvas);
    if (!gl || reducedMotion) installStillFlame(container);
    const u = gl && Object.fromEntries(["iResolution","iTime","uSpeed","uWarp","uDetail","uShimmer","uHeight","uWidth","uGrain","uCoreColor","uFlameColor","uBgColor"].map(name => [name,gl.getUniformLocation(program,name)]));
    const sparkCanvas = document.createElement("canvas");
    sparkCanvas.className = "shadowflame-sparks";
    sparkCanvas.setAttribute("aria-hidden","true");
    container.append(sparkCanvas);
    const sctx = sparkCanvas.getContext("2d");
    const sparkDpr = Math.min(devicePixelRatio || 1,2);
    let sparkW = 0, sparkH = 0, sparks = [], sprite = null, spriteKey = "";

    let sparkSeconds = 0;
    const makeSpark = initial => {
        const travel = sparkH + 16;
        const delay = Math.random() * sparkH * (initial ? .96 : .08);
        const start = live.reducedMotion && initial ? Math.random() * travel : -delay;
        return { x:Math.random()*sparkW, distance:start, travel,
            period:7+Math.random()*4, vy:.55+Math.random()*1.25, sway:Math.random()*Math.PI*2,
            size:live.sparkSize*(.35+Math.random()*Math.random()*1.9), seed:Math.random()*Math.PI*2 };
    };
    const syncSparkCount = () => {
        const target = Math.max(0,Math.round(live.sparkCount));
        if (sparks.length > target) sparks.length = target;
        else while (sparks.length < target) sparks.push(makeSpark(true));
    };
    const stepAndDrawSparks = (dt,m) => {
        if (!sctx) return;
        sctx.clearRect(0,0,sparkW,sparkH);
        syncSparkCount();
        if (sparks.length === 0) return;
        const L = live;
        sparkSeconds += dt*m;
        const rise = L.sparkSpeed*m;
        const key = L.coreColor;
        if (key !== spriteKey) { sprite = buildSparkSprite(key); spriteKey = key; }
        if (!sprite) return;
        const fscale = Math.min(3,dt*60);
        sctx.globalCompositeOperation = "lighter";
        for (let i=0;i<sparks.length;i++) {
            const s = sparks[i];
            s.distance += s.vy*rise*1.4*fscale;
            if (s.distance >= s.travel) { sparks[i] = makeSpark(false); continue; }
            if (s.distance < 0) continue;
            const life = s.distance/s.travel;
            const y = sparkH+8-s.distance;
            const x = s.x + 12*Math.sin(s.sway+s.distance*.009);
            const fadeIn = Math.min(1,life*15);
            const fadeOut = Math.min(1,(1-life)*9);
            const flick = 0.73+0.27*Math.sin(s.seed+sparkSeconds*2*Math.PI/s.period);
            const a = fadeIn*fadeOut*flick*(0.45+0.55*m);
            if (a <= 0.01) continue;
            const rad = (s.size*(1-life*0.35)+0.5)*1.9;
            sctx.globalAlpha = Math.min(1,a);
            sctx.drawImage(sprite,x-rad,y-rad,rad*2,rad*2);
        }
        sctx.globalAlpha = 1;
    };

    let simTime = 0;
    let contextLost = false;
    let motion = live.paused || live.reducedMotion ? 0 : 1;
    let isVisible = true;
    let isPageVisible = !document.hidden;
    const syncUniforms = () => {
        gl.useProgram(program);
        gl.uniform1f(u.iTime,simTime);
        for (const [name,value] of [["uSpeed",live.speed],["uWarp",live.warp],["uDetail",live.detail],["uShimmer",live.shimmer],["uHeight",live.height],["uWidth",live.flameWidth],["uGrain",live.grain]]) gl.uniform1f(u[name],value);
        // The preview and cross-song mixes retain their original palette.
        const red = cinematic ? Number(container.ownerDocument.documentElement.style.getPropertyValue("--calamity-red")) || 0 : 0;
        gl.uniform3f(u.uCoreColor, 1, 1-.64*red, 1-.85*red);
        gl.uniform3f(u.uFlameColor, .83+.12*red, .83-.74*red, .83-.76*red);
        gl.uniform3fv(u.uBgColor,hexToRgb(live.backgroundColor));
    };
    const renderStill = () => {
        if (gl && !contextLost && live.flame) { syncUniforms(); gl.drawArrays(gl.TRIANGLES,0,3); }
        if (live.sparks) stepAndDrawSparks(0,motion);
    };
    const loop = createAnimationLoop({
        target: container,
        // 只控制绘制分辨率/帧率，不更改着色器或运动公式。
        fps: 30, dpr: rect => 1 / Math.max(2, Math.round(rect.width/330)),
        gl: () => gl,
        onResize: ({width,height,dpr}) => {
            const w = Math.max(1,Math.floor(width)), h = Math.max(1,Math.floor(height));
            canvas.width = Math.max(1,Math.round(w*dpr)); canvas.height = Math.max(1,Math.round(h*dpr));
            if (gl && !contextLost) {
                gl.viewport(0,0,canvas.width,canvas.height);
                gl.uniform2f(u.iResolution,gl.drawingBufferWidth,gl.drawingBufferHeight);
            }
            if (sctx) {
                sparkCanvas.width = Math.floor(w*sparkDpr); sparkCanvas.height = Math.floor(h*sparkDpr);
                sparkW = w; sparkH = h;
                sctx.setTransform(sparkDpr,0,0,sparkDpr,0,0);
            }
            renderStill();
        },
        onFrame: ({dt}) => {
            const L = live;
            const wantMotion = !isVisible || !isPageVisible || L.paused || L.reducedMotion ? 0 : 1;
            motion += (wantMotion-motion)*Math.min(1,dt*4);
            if (wantMotion === 0 && motion < 0.001) motion = 0;
            simTime += dt*motion;
            if (simTime > TIME_WRAP) simTime -= TIME_WRAP;
            if (L.flame && gl && !contextLost) { syncUniforms(); gl.drawArrays(gl.TRIANGLES,0,3); }
            if (L.sparks) stepAndDrawSparks(dt,motion);
            if ((!L.sparks && (!gl || contextLost)) || (wantMotion === 0 && motion === 0)) return false;
        },
        onDispose: () => {
            sprite = null; sparks = []; disposeGL(); sparkCanvas.remove();
            if (gl && !contextLost) gl.getExtension("WEBGL_lose_context")?.loseContext();
            container.classList.remove("use-still-flame");
        }
    });
    const io = new IntersectionObserver(([entry]) => {
        isVisible = entry.isIntersecting;
        if (isVisible && isPageVisible) loop.start(); else loop.stop();
    },{threshold:0});
    io.observe(container);
    const onContextLost = event => {
        event.preventDefault(); contextLost = true;
        installStillFlame(container);
        container.classList.add("is-fallback"); canvas.style.visibility = "hidden";
    };
    canvas.addEventListener("webglcontextlost",onContextLost);
    loop.resize(); loop.start();
    return {
        setState({flame, sparks, paused = false, reducedMotion = false, pageVisible = true}) {
            if (reducedMotion && !live.reducedMotion) installStillFlame(container);
            if (!reducedMotion && gl && !contextLost) container.classList.remove("use-still-flame");
            live.flame = flame; live.sparks = sparks;
            canvas.style.opacity = flame ? "1" : "0";
            sparkCanvas.style.opacity = sparks ? "1" : "0";
            live.paused = paused; live.reducedMotion = reducedMotion; isPageVisible = pageVisible;

            if (!pageVisible) { loop.stop(); return; }
            if (reducedMotion) motion = 0;
            loop.start();
        },
        suspend() { loop.stop(); },
        destroy() { canvas.removeEventListener("webglcontextlost",onContextLost); io.disconnect(); loop.dispose(); }
    };
}

let connection = null;

export function applyShadowflameSong(flame, sparks, audio) {
    if (!audio) return;
    if (!connection) connection = connectAudio(audio);
    connection.select(flame, sparks);
}

function connectAudio(audio) {
    const controller = new AbortController();
    const listen = (target,type,callback) => target.addEventListener(type,callback,{signal:controller.signal});
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let flame = false, sparks = false, playing = !audio.paused && !audio.ended;
    let engine = null, layer = null, hideTimer = null;
    const destroy = () => {
        clearTimeout(hideTimer); hideTimer = null;
        engine?.destroy(); engine = null;
        if (layer) { layer.replaceChildren(); layer.hidden = true; layer.classList.remove("is-fallback"); }
    };
    const sync = () => {
        const foregroundBlocked = document.body.classList.contains("locked") || document.body.classList.contains("creator-lightbox-open") || document.body.classList.contains("is-another-world-obscured");
        const wanted = (flame || sparks) && playing && !audio.paused && !audio.ended && !audio.error &&
            !document.hidden && !foregroundBlocked;
        if (wanted) {
            clearTimeout(hideTimer); hideTimer = null;
            if (!layer) {
                layer = document.createElement("div"); layer.id = "shadowflame-background";
                layer.setAttribute("aria-hidden","true"); document.body.append(layer);
            }
            layer.hidden = false;
            layer.classList.toggle("sparks-only", !flame);
            if (!engine) engine = createShadowflame(layer,reduced.matches,true);
            layer.classList.add("is-visible");
            engine.setState({ flame, sparks, reducedMotion: reduced.matches, pageVisible: true });
        } else if (layer) {
            layer.classList.remove("is-visible");
            engine?.suspend();
            if (document.hidden) destroy();
            else if (hideTimer === null) hideTimer = setTimeout(destroy,550);
        }
    };
    for (const type of ["playing"]) listen(audio,type,() => { playing = true; sync(); });
    for (const type of ["pause","ended","error","emptied","abort","waiting","loadstart"]) listen(audio,type,() => { playing = false; sync(); });
    listen(document,"visibilitychange",sync);
    listen(reduced,"change",sync);
    const observer = new MutationObserver(sync);
    observer.observe(document.body,{attributes:true,attributeFilter:["class"]});
    listen(window,"pagehide",event => {
        destroy();
        if (!event.persisted) { observer.disconnect(); controller.abort(); }
    });
    listen(window,"pageshow",sync);
    return { select(showFlame, showSparks) { flame = showFlame; sparks = showSparks; sync(); } };
}
