import { trackWaveforms } from "./track-waveforms-data.js?v=26.11.28.4";
import { scoreAt, setCubeScore, defaultDuration } from "./calamity-score.js?v=26.11.30.1";

const track = "media/Stained, Brutal Calamity - DM DOKURO.mp3";
const trackURL = new URL(track, document.baseURI).href;
const root = document.documentElement;
let sky, veil, caption, backdrop, measure, english, words = [], audio, timer, loading, cues;
let index = -1, sung = -1, lastTier = 0, active = false, reduced = false, following = false, onTier, onLayers, lastLayerMask = -1, clearCaptionTimer;
let energy;
const ink = (key,value) => root.style.setProperty('--calamity-'+key,value.toFixed(3));

function prepare() {
    function layer(id, parent, anchor) {
        const node = document.createElement('div');
        node.id=id; node.setAttribute('aria-hidden','true');
        parent.insertBefore(node,anchor);
        return node;
    }
    sky=layer('calamity-sky',document.body,document.body.firstChild);
    const dark=document.getElementById('bossrush-filter');
    veil=layer('calamity-veil',dark.parentElement,dark);
    const clock=document.getElementById('countdown');
    backdrop=layer('calamity-english',clock.parentElement,clock);
    caption=layer('calamity-caption',clock.parentElement,clock);
    measure=document.createElement('canvas').getContext('2d');
    new ResizeObserver(()=>{if(active && english) fitEnglish();}).observe(backdrop);
    const peaks=trackWaveforms[track];
    if(peaks) energy=Uint8Array.from(atob(peaks[1]),c=>c.charCodeAt(0));
}
function fitEnglish() {
    if (!english || !measure || !backdrop.clientWidth) return;
    measure.font='italic bold 100px Georgia,serif';
    const width=backdrop.clientWidth*.95;
    const ceiling=Math.min(width*.32,backdrop.clientHeight*.35);
    let size=ceiling;
    const text=words.map(el=>el.textContent);
    const widths=text.map(word=>measure.measureText(word).width/100);
    const space=measure.measureText(' ').width/100;
    // Find the largest type that fits at most three complete lines.
    for (;size>16;size-=2) {
        let lines=1, line=0;
        for (const w of widths) {
            if(line && line+(space+w)*size>width){lines++;line=0;}
            line+= (line ? space*size : 0)+w*size;
        }
        if(lines<=3 && lines*size<=backdrop.clientHeight*.87 && Math.max(...widths)*size<=width) break;
    }
    english.style.fontSize=size+'px';
}
function cueStart([start, , tokens]) {
    return start + Math.min(0, tokens[0]?.[0] ?? 0);
}
function cueAt(ms) {
    if (!cues) return -1;
    let lo=0,hi=cues.length;
    while(lo<hi){const mid=(lo+hi)>>>1;if(cueStart(cues[mid])<=ms) lo=mid+1;else hi=mid;}
    const i=lo-1;
    return i>=0 && ms<cues[i][0]+cues[i][1] ? i : -1;
}
function removeCaptions() {
    backdrop?.replaceChildren(); caption?.replaceChildren();
    english=null; words=[]; index=-1; sung=-1;
}
function changeLine(next) {
    if (english) {
        backdrop.querySelector('.burning')?.remove();
        const old=english;
        if (reduced) old.remove();
        else {
            old.classList.add('burning');
            old.addEventListener('animationend',e=>{if(e.target===old)old.remove();});
        }
    }
    english=null; words=[]; sung=-1; index=next;

    if(next<0)return;
    english=document.createElement('div');
    english.className='calamity-line';
    if (cues[next][4]) english.classList.add('passage-end');
    const tokens=cues[next][2], count=tokens.reduce((n,token)=>n+token[1].trim().length,0);
    let k=0;
    for(const [,text] of tokens){
        const word=document.createElement('span');
        word.className='lyric-word';
        for(const letter of text.trim()){
            const glyph=document.createElement('i');
            glyph.textContent=letter;glyph.style.setProperty('--lag',(k++/Math.max(count,1)*.64).toFixed(3)+'s');
            word.append(glyph);
        }
        words.push(word); english.append(word,document.createTextNode(' '));
    }
    backdrop.append(english);fitEnglish();
}
function showLine(ms) {
    const next=cueAt(ms);
    if(next!==index)changeLine(next);
    const translation=next>=0 && ms>=cues[next][0] ? cues[next][3] : '';
    if(caption.textContent!==translation)caption.textContent=translation;
    if(next<0)return;
    const row=cues[next];
    let count=0;
    while(count<words.length && ((reduced && ms>=row[0]) || row[2][count][0]<=ms-row[0])) count++;
    if(count!==sung){words.forEach((el,i)=>el.classList.toggle('sung',i<count));sung=count;}
}
function render() {
    if(!active)return;
    const t=audio.currentTime,duration=Number.isFinite(audio.duration) ? audio.duration : defaultDuration;
    const score=scoreAt(t,duration,reduced);
    const level=energy ? energy[Math.max(0,Math.min(energy.length-1,Math.round(t/duration*(energy.length-1))))]/255 : .45;
    sky.dataset.phase=score.phase;
    ink('red',score.red);ink('veil',score.shade);ink('mono',score.monochrome);ink('spread',score.whiteSpread);
    ink('ember',score.red*(.65+.28*level));ink('fire',(.40+.23*level+.13*score.red)*score.fire);ink('sparks',score.sparks);
    setCubeScore(following ? {...score,time:t,reduced} : null);
    const tier=score.tier === .5 ? .5 : Math.round(score.tier);
    if(following && tier!==lastTier){lastTier=tier;onTier?.();}
    if(following) {
        const mask=(score.fire>0 ? 1 : 0) | (score.sparks>0 ? 2 : 0);
        if(mask!==lastLayerMask) { lastLayerMask=mask; onLayers?.(mask); }
    }
    showLine(t*1000);
    timer=setTimeout(render,reduced ? 150 : 45);
}

export function syncCalamityFilm(media, selected, reduce, automatic, updateTier, updateLayers) {
    const wanted=!!(selected && (media?.currentSrc || media?.src)===trackURL && !media.paused && !media.ended && !media.seeking);
    if(wanted===active && reduce===reduced && automatic===following)return;
    clearTimeout(timer);
    clearTimeout(clearCaptionTimer);
    if(wanted && (!active || reduce!==reduced)) removeCaptions();
    if(!wanted && (active || caption)) clearCaptionTimer=setTimeout(removeCaptions,330);
    reduced=reduce; active=wanted; following=automatic; onTier=updateTier; onLayers=updateLayers; lastLayerMask=-1;
    if(!wanted){
        setCubeScore(null);lastTier=0;
        root.classList.remove('calamity-playing');
        for(const key of ['red','veil','mono','spread','ember','fire','sparks'])root.style.removeProperty('--calamity-'+key);
        return;
    }
    audio=media;
    if(!sky)prepare();
    loading??=import('./calamity-lyrics.js?v=26.12.03.1').then(module=>{cues=module.cues;if(active)showLine(audio.currentTime*1000);}).catch(()=>{loading=null;});
    root.classList.add('calamity-playing'); render();
}