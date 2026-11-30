import { createShadowflame } from "../effects/shadowflame.js?v=26.11.28.5";
import { createAvatar, loadSummitPack } from "../effects/summit-avatar.js?v=26.11.22.8";

const W = 240, H = 135;
const tau = Math.PI * 2;
const cycle = n => n - Math.floor(n);

function drawCube(ctx, x, y, radius, angle, glow) {
    const points = [];
    for (let i = 0; i < 8; i++) {
        const a = i & 1 ? 1 : -1, b = i & 2 ? 1 : -1, c = i & 4 ? 1 : -1;
        const xx = a*Math.cos(angle) - c*Math.sin(angle);
        const z = a*Math.sin(angle) + c*Math.cos(angle);
        points.push([x + radius*xx, y + radius*(b*.88 - z*.47), z*.88 + b*.47]);
    }
    const faces = [[0,1,3,2], [4,5,7,6], [0,4,6,2], [1,5,7,3], [0,1,5,4], [2,3,7,6]];
    faces.sort((a,b) => a.reduce((v,i) => v+points[i][2],0) - b.reduce((v,i) => v+points[i][2],0));
    ctx.save();
    if (glow) { ctx.shadowColor = "#fff"; ctx.shadowBlur = 16*glow; }
    for (const face of faces.slice(3)) {
        const brightness = Math.round(91 + face[0]*7 + (face[2] % 3)*15 + glow*125);
        ctx.fillStyle = "rgb("+brightness+" "+brightness+" "+brightness+")";
        ctx.beginPath();
        face.forEach((i,k) => k ? ctx.lineTo(...points[i].slice(0,2)) : ctx.moveTo(...points[i].slice(0,2)));
        ctx.closePath(); ctx.fill();
    }
    ctx.restore();
}

function drawScene(ctx, key, t, level, art) {
    const bg = ctx.createLinearGradient(0,0,W,H);
    bg.addColorStop(0,"#414145"); bg.addColorStop(.6,"#252527"); bg.addColorStop(1,"#151516");
    ctx.fillStyle = bg; ctx.fillRect(0,0,W,H);
    if (key === "sparks" || key === "flame") return;
    if (key === "snow") {
        ctx.fillStyle = "#343438"; ctx.fillRect(36,101,175,22);
        for (let i=0;i<59;i++) {
            const x = cycle(i*.618 + .028*t)*W;
            const y = cycle(i*.423 + t*(.12 + i%4*.023))*H;
            const size = 1 + i%4;
            ctx.fillStyle = ["#879198","#c4ccd0","#ecf0f2"][i%3];
            ctx.fillRect(Math.floor(x),Math.floor(y),size,size);
            if (size>2) ctx.fillRect(Math.floor(x)+1,Math.floor(y)-1,size-2,size+2);
        }
        ctx.fillStyle = "#d5dbdc";
        for (let x=36;x<211;x+=3) {
            const h = 2 + Math.floor((1+Math.sin(x*.08+t*.24))*1.5);
            ctx.fillRect(x,101-h,3,h);
        }
        return;
    }
    if (key === "game") {
        const phase = cycle(t / 2.4);
        const jump = Math.max(0, 1-((phase-.53)/.29)**2);
        const x = W*(.25+.47*(1-Math.cos(t*1.15))/2);
        const y = 100-42*jump;
        ctx.fillStyle = "#89898b"; ctx.fillRect(23,101,W-46,2);
        const facing = Math.sin(t*1.15)>=0 ? 1 : -1;
        art.avatar.draw({pose:jump ? (phase<.53 ? "jumpFast" : "fallFast") : "runFast",
            facing, vx:65*facing, x:0,y:0,dashes:1,dashAge:-1,jumpHold:jump},1,art.dt);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(art.avatar.el, Math.round(x-36), Math.round(y-51),72,60);
        return;
    }
    if (key === "wave") {
        for (let layer=0;layer<3;layer++) {
            ctx.beginPath(); ctx.moveTo(0,H);
            for (let x=0;x<=W;x+=2) {
                const env = Math.sin(Math.PI*x/W);
                const y = H-12 - env*(22+12*Math.sin(x*.028+t*1.8+layer)+8*Math.cos(x*.076-t*2.2))*(1+.26*layer);
                ctx.lineTo(x,y);
            }
            ctx.lineTo(W,H);ctx.closePath();ctx.fillStyle=["#57575d","#89899080","#d4d4d77a"][layer];ctx.fill();
        }
        return;
    }
    const speed = key === "cubes" ? .34*level : .24;
    for (let i=0;i<7;i++) {
        const x = cycle(i*.617-t*speed*.075)*(W+36)-18;
        const y = cycle(i*.371-t*speed*.105)*(H+32)-16;
        const glow = key === "flash" && i===4 ? Math.max(0,Math.cos(t*2.35))**8 : 0;
        drawCube(ctx,x,y,5+i%4*2,t*speed+i,glow);
    }
    if (key === "eyes" && art.eyes?.naturalWidth) {
        const s = 82 + 19*level + 5*Math.sin(t*3.4);
        ctx.drawImage(art.eyes,(W-s)/2,(H-s)/2,s,s);
    }
    if (key === "shade") {
        ctx.save(); ctx.globalAlpha = .48+.16*Math.sin(t*.9);
        if (art.shade?.naturalWidth) ctx.drawImage(art.shade,0,0,W,H);
        else { ctx.fillStyle="#080809";ctx.fillRect(0,0,W,H); }
        ctx.restore();
    }
}

export function initializeEffectPreview(options, getLevel) {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const card = document.createElement("div");
    card.className = "effect-preview"; card.hidden = true;
    card.setAttribute("aria-hidden","true");
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d");
    const fire = document.createElement("div");
    fire.className = "effect-preview-fire"; fire.hidden = true;
    card.append(canvas,fire);
    document.body.append(card);
    const art = {dt:0};
    let row = null, engine = null, avatarLoad = null;
    let frame = 0, last = 0, time = 0, hideTimer = 0;

    function place(x,y) {
        const w = card.offsetWidth, h = card.offsetHeight;
        const left = x+16+w < innerWidth-5 ? x+16 : x-w-16;
        const top = y-h-13 > 5 ? y-h-13 : y+16;
        card.style.transform = "translate("+Math.max(4,Math.min(innerWidth-w-4,left))+"px,"+
            Math.max(4,Math.min(innerHeight-h-4,top))+"px)";
    }
    function draw(now) {
        frame=0;
        if (!row || document.hidden) return;
        const key=row.dataset.effect;
        if (!last || now-last>=38 || motion.matches) {
            art.dt=last && !motion.matches ? Math.min(.1,(now-last)/1000) : 0;
            time+=art.dt; last=now;
            drawScene(ctx,key,time,getLevel(key),art);
        }
        if (!motion.matches && key!=="flame" && key!=="sparks") frame=requestAnimationFrame(draw);
    }
    function paint() {
        cancelAnimationFrame(frame); last=0; draw(performance.now());
    }
    function show(next,x,y) {
        if (!ctx || !next || document.hidden || options.closest("[inert]")) return;
        clearTimeout(hideTimer);
        card.hidden=false;
        place(x,y);
        if (row===next) return;
        row=next;
        const key=row.dataset.effect;
        if ((key==="eyes" || key==="shade") && !art[key]) {
            const img=new Image(); art[key]=img;
            img.onload=()=>{ if (row?.dataset.effect===key) paint(); };
            img.src=new URL(key==="eyes" ? "../../images/bossrush-eyes/bossrush-eyes.png" :
                "../../images/bossrush-eyes/black-picture.png",import.meta.url);
        }
        if (key==="game" && !art.avatar) {
            art.avatar=createAvatar(null,null);
            avatarLoad ??= loadSummitPack("madeline").then(skin=>{
                if (skin) art.avatar=createAvatar(skin,null);
                if (row?.dataset.effect==="game") paint();
            });
        }
        const liveFire=key==="flame" || key==="sparks";
        fire.hidden=!liveFire; fire.dataset.effect=key;
        if (liveFire) {
            engine ??= createShadowflame(fire,motion.matches);
            engine.setState({flame:key==="flame",sparks:key==="sparks",reducedMotion:motion.matches,pageVisible:true});
        } else engine?.setState({flame:false,sparks:false,pageVisible:false});
        time=1.25; paint();
        // Flush the hidden state so first hover animates too.
        if (!card.classList.contains("is-visible")) { void card.offsetWidth; card.classList.add("is-visible"); }
    }
    function hide() {
        if (!row && card.hidden) return;
        row=null;
        cancelAnimationFrame(frame); engine?.suspend();
        card.classList.remove("is-visible");
        clearTimeout(hideTimer);
        hideTimer=setTimeout(()=>{
            card.hidden=true;
            engine?.destroy(); engine=null; fire.replaceChildren(); fire.classList.remove("is-fallback");
        },motion.matches ? 0 : 190);
    }
    function hover(event) {
        if (event.pointerType==="mouse") show(event.target.closest("[data-effect]"),event.clientX,event.clientY);
    }
    options.addEventListener("pointerover",hover);
    options.addEventListener("pointermove",hover);
    options.addEventListener("pointerout",event=>{
        if (event.pointerType==="mouse" && !options.contains(event.relatedTarget?.closest?.("[data-effect]") ?? null)) hide();
    });
    options.addEventListener("focusin",event=>{
        if (!event.target.matches(":focus-visible")) return;
        const target=event.target.closest("[data-effect]");
        if (target) { const r=target.getBoundingClientRect();show(target,r.right,r.top); }
    });
    options.addEventListener("focusout",event=>{ if (!options.contains(event.relatedTarget)) hide(); });
    options.addEventListener("input",()=>{ if (row && motion.matches) paint(); });
    motion.addEventListener("change",hide);
    document.addEventListener("visibilitychange",hide);
    window.addEventListener("pagehide",hide);
    window.addEventListener("blur",hide);
    window.addEventListener("scroll",hide,{capture:true,passive:true});
    window.addEventListener("resize",hide);
    return {hide};
}
