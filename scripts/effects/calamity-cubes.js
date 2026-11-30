// The trail starts on the rotating cube's perspective silhouette. Each of the
// twelve edges carries a tapered strip; only edges between front and back faces draw.
function makeTrailSurface() {
    const points = [], sections = [], normalsA = [], normalsB = [], indices = [];
    const rings = 18;
    for (let axis = 0; axis < 3; axis++) {
        const a = (axis + 1) % 3, b = (axis + 2) % 3;
        for (const signA of [-1, 1]) for (const signB of [-1, 1]) {
            const base = points.length / 3;
            const na = [0,0,0], nb = [0,0,0];
            na[a] = signA; nb[b] = signB;
            for (let ring = 0; ring <= rings; ring++) {
                for (const end of [-.5, .5]) {
                    const corner = [0,0,0];
                    corner[axis] = end; corner[a] = signA * .5; corner[b] = signB * .5;
                    points.push(...corner); sections.push(ring/rings);
                    normalsA.push(...na); normalsB.push(...nb);
                }
                if (ring < rings) {
                    const i = base + 2*ring;
                    indices.push(i,i+1,i+2, i+2,i+1,i+3);
                }
            }
        }
    }
    const geom = new THREE.BufferGeometry();
    geom.setIndex(indices);
    geom.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
    geom.setAttribute('section',new THREE.Float32BufferAttribute(sections,1));
    geom.setAttribute('faceA',new THREE.Float32BufferAttribute(normalsA,3));
    geom.setAttribute('faceB',new THREE.Float32BufferAttribute(normalsB,3));
    return geom;
}

const trailVertex = `
attribute vec4 carrier, orientation;
attribute vec3 drift, faceA, faceB;
attribute float section;
uniform float clockTime;
varying float travel, side;
vec3 rotateBy(vec4 q,vec3 v){ return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
void main(){
    float size=carrier.w;
    vec3 toEye=(cameraPosition-carrier.xyz)/size;
    bool frontA=dot(toEye,rotateBy(orientation,faceA))>.5;
    bool frontB=dot(toEye,rotateBy(orientation,faceB))>.5;
    if(frontA==frontB){ gl_Position=vec4(2.,2.,2.,1.); return; }

    vec3 axis=vec3(drift.xy/max(length(drift.xy),.0001),0.);
    vec3 crossAxis=vec3(-axis.y,axis.x,0.);
    vec3 offset=rotateBy(orientation,position);
    // Width of this oriented box perpendicular to its direction of travel.
    vec3 localSide=rotateBy(vec4(-orientation.xyz,orientation.w),crossAxis);
    float halfWidth=.5*dot(abs(localSide),vec3(1.));
    side=dot(offset,crossAxis)/halfWidth;
    travel=section;
    float tailLength=2.8+.5*sin(drift.z)+.13*sin(1.9*clockTime+drift.z);
    float taper=pow(1.-section,1.18);
    float bend=.105*sin(section*5.-clockTime*2.+drift.z)*sin(section*3.14159);
    vec3 world=carrier.xyz+size*(offset*taper+axis*(section*tailLength)+crossAxis*bend);
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`;
const trailFragment = `
uniform float flames;
varying float travel,side;
void main(){
    // Quantize in the tail's own coordinates as well as on the screen raster.
    // The white steps turn with the silhouette and stay coherent in motion.
    float strip=min(floor(abs(side)*5.),4.)/4.;
    float segment=min(floor(travel*12.),11.)/11.;
    float body=(.95-.64*strip*strip)*pow(1.-segment,.67);
    float coverage=floor(body*7.+.5)/7.;
    if(coverage<=0.)discard;
    gl_FragColor=vec4(vec3(1.),coverage*flames);
}`;

// Stage four keeps its soft, circular light bloom on a separate, inexpensive quad.
const haloVertex = `
attribute vec4 carrier;
varying vec2 field;
void main(){
    field=position.xy*8.;
    vec4 view=modelViewMatrix*vec4(carrier.xyz,1.);
    float depth=-view.z;
    view.xy+=field*carrier.w;
    view.z-=carrier.w*.88;
    view.xy*=-view.z/max(depth,.001);
    gl_Position=projectionMatrix*view;
}`;
const haloFragment = `
uniform float halo;
varying vec2 field;
void main(){
    float alpha=exp(-3.8*dot(field,field))*.65*halo;
    if(alpha<.012)discard;
    gl_FragColor=vec4(vec3(1.),alpha);
}`;

// Each shell starts on the rotated cube's projected corners. Expand in screen
// pixels so the illuminated outline also stays attached near the viewport edge.
const rimVertex = `
attribute vec4 carrier, orientation;
uniform vec2 rasterSize;
uniform float widthPixels;
vec3 rotateBy(vec4 q,vec3 v){return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v);}
void main(){
    vec4 center=projectionMatrix*viewMatrix*vec4(carrier.xyz,1.);
    vec4 edge=projectionMatrix*viewMatrix*vec4(carrier.xyz+rotateBy(orientation,position*carrier.w),1.);
    vec2 delta=(edge.xy/edge.w-center.xy/center.w)*rasterSize*.5;
    float radius=max(.001,length(delta));
    edge.xy+=2.*edge.w/rasterSize * delta/radius * min(widthPixels,radius*.22);
    gl_Position=edge;
}`;
const whiteFragment = `
uniform float intensity;
void main(){ gl_FragColor=vec4(vec3(1.),intensity); }`;
const presentVertex = `
varying vec2 texCoord;
void main(){texCoord=uv;gl_Position=vec4(position.xy,0.,1.);}`;
const presentFragment = `
uniform sampler2D image;
varying vec2 texCoord;
void main(){gl_FragColor=texture2D(image,texCoord);}`;

// Layers 0/1 are the site's regular back/front layers. Layers 2/3 are used
// only during this synchronous offscreen pass. Restore borrowed meshes before
// returning to the event loop so dragging, capture and hit testing see them.
const pixelLayer = layer => layer+2;
export function createCalamityCubes(scene,capacity) {
    let batches, trailMaterial, haloMaterial, rims, skin, pulse;
    const black=new THREE.Color(0x000000), white=new THREE.Color(0xffffff);
    const resolution=new THREE.Vector2(), cssSize=new THREE.Vector2();
    const borrowed=[], originalLayers=[];
    function attribute(size) {
        return new THREE.InstancedBufferAttribute(new Float32Array(capacity*size),size).setUsage(THREE.DynamicDrawUsage);
    }
    function attach(layer,surface,material,attributes,order) {
        const geom=new THREE.InstancedBufferGeometry();
        geom.setIndex(surface.index);
        for (const [name,buffer] of Object.entries({...surface.attributes,...attributes})) geom.setAttribute(name,buffer);
        geom.instanceCount=0;
        const mesh=new THREE.Mesh(geom,material);
        mesh.layers.set(pixelLayer(layer)); mesh.frustumCulled=false; mesh.renderOrder=order; mesh.visible=false;
        scene.add(mesh);
        return mesh;
    }
    function allocate() {
        trailMaterial=new THREE.ShaderMaterial({vertexShader:trailVertex,fragmentShader:trailFragment,
            side:THREE.DoubleSide,transparent:true,depthWrite:false,
            uniforms:{clockTime:{value:0},flames:{value:0}}});
        haloMaterial=new THREE.ShaderMaterial({vertexShader:haloVertex,fragmentShader:haloFragment,
            transparent:true,depthWrite:false,uniforms:{halo:{value:0}}});
        rims=[2.8,1.25].map(width=>new THREE.ShaderMaterial({vertexShader:rimVertex,fragmentShader:whiteFragment,
            side:THREE.BackSide,transparent:true,depthWrite:false,
            uniforms:{widthPixels:{value:width},rasterSize:{value:resolution},intensity:{value:0}}}));
        skin=window.material.clone();
        const trail=makeTrailSurface(), cube=new THREE.BoxGeometry(1,1,1), quad=new THREE.PlaneGeometry(1,1);
        const screen=new THREE.PlaneGeometry(2,2);
        batches=[0,1].map(layer=>{
            const carrier=attribute(4),orientation=attribute(4),drift=attribute(3);
            const target=new THREE.WebGLRenderTarget(1,1,{minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,generateMipmaps:false});
            target.texture.generateMipmaps=false;
            // Render-target RGB already contains the coverage from blended edges.
            const presentation=new THREE.ShaderMaterial({vertexShader:presentVertex,fragmentShader:presentFragment,
                uniforms:{image:{value:target.texture}},transparent:true,depthTest:false,depthWrite:false,
                blending:THREE.CustomBlending,blendSrc:THREE.OneFactor,blendDst:THREE.OneMinusSrcAlphaFactor});
            const screenMesh=new THREE.Mesh(screen,presentation);
            screenMesh.layers.set(layer);screenMesh.renderOrder=-1;screenMesh.frustumCulled=false;screenMesh.visible=false;
            scene.add(screenMesh);
            return {carrier,orientation,drift,count:0,target,screenMesh,layer,
                trail:attach(layer,trail,trailMaterial,{carrier,orientation,drift},-3),
                rings:rims.map((mat,i)=>attach(layer,cube,mat,{carrier,orientation},i-2)),
                halo:attach(layer,quad,haloMaterial,{carrier},-4)};
        });
    }
    return {
        begin(score,pulseSkin) {
            pulse=pulseSkin?.parent ? pulseSkin : null;
            if (!score || !(score.cubeTint || score.white || pulse)) return false;
            if (!batches) allocate();
            skin.color.copy(window.material.color).lerp(black,score.cubeTint).lerp(white,score.white);
            skin.emissive.setRGB(0,0,0).lerp(white,score.white*.76);
            trailMaterial.uniforms.clockTime.value=score.time;
            trailMaterial.uniforms.flames.value=score.meteor;
            haloMaterial.uniforms.halo.value=score.white;
            rims[0].uniforms.intensity.value=score.cubeTint*.27;
            rims[1].uniforms.intensity.value=score.cubeTint*.91;
            for(const b of batches){
                b.count=0; b.trail.visible=score.meteor>0; b.halo.visible=score.white>0;
                for(const ring of b.rings)ring.visible=score.cubeTint>0;
            }
            return true;
        },
        paint(mesh,index,score,camera) {
            if (!(score.cubeTint || score.white || mesh===pulse?.parent))return;
            const {x,y,z}=mesh.position,size=mesh.scale.x;
            const h=(camera.position.z-z)*Math.tan(camera.fov*Math.PI/360);
            if(Math.abs(y-camera.position.y)>h+size*4 || Math.abs(x-camera.position.x)>h*camera.aspect+size*4)return;
            const mask=mesh.layers.mask,layer=(mask&2)?1:0;
            const b=batches[layer],i=b.count++,q=mesh.quaternion;
            borrowed.push(mesh);originalLayers.push(mask);
            mesh.layers.set(pixelLayer(layer));mesh.material=skin;
            if(mesh===pulse?.parent)pulse.traverse(object=>{object.layers.mask=mesh.layers.mask;});
            b.carrier.setXYZW(i,x,y,z,size);
            b.orientation.setXYZW(i,q.x,q.y,q.z,q.w);
            if(b.trail.visible)b.drift.setXYZ(i,mesh.userData.speedX,mesh.userData.speedY,index*.89);
        },
        bake(renderer,camera) {
            if(!borrowed.length)return;
            renderer.getSize(cssSize);
            const cell=Math.max(2,Math.min(4,Math.round(cssSize.x/350)));
            resolution.set(Math.max(1,Math.round(cssSize.x/cell)),Math.max(1,Math.round(cssSize.y/cell)));
            const target=renderer.getRenderTarget(), mask=camera.layers.mask;
            try {
                for(const b of batches){
                    if(!b.count)continue;
                    b.carrier.needsUpdate=true;
                    if(b.trail.visible || b.rings[0].visible)b.orientation.needsUpdate=true;
                    if(b.trail.visible)b.drift.needsUpdate=true;
                    b.trail.geometry.instanceCount=b.halo.geometry.instanceCount=b.count;
                    for(const ring of b.rings)ring.geometry.instanceCount=b.count;
                    b.target.setSize(resolution.x,resolution.y);
                    camera.layers.set(pixelLayer(b.layer));
                    renderer.setRenderTarget(b.target);
                    renderer.render(scene,camera);
                    b.screenMesh.visible=true;
                }
            } finally {
                renderer.setRenderTarget(target);camera.layers.mask=mask;
            }
            for(const mesh of borrowed)mesh.visible=false;
            // The no-foreground-canvas path uses camera.layers.enableAll().
            for(const b of batches){
                b.halo.visible=b.trail.visible=false;
                for(const ring of b.rings)ring.visible=false;
            }
        },
        finish() {
            for(let i=0;i<borrowed.length;i++){
                const mesh=borrowed[i];
                mesh.material=window.material;mesh.visible=true;mesh.layers.mask=originalLayers[i];
                if(mesh===pulse?.parent)pulse.traverse(object=>{object.layers.mask=mesh.layers.mask;});
            }
            borrowed.length=0;originalLayers.length=0;
            for(const b of batches) {
                b.screenMesh.visible=b.halo.visible=b.trail.visible=false;
                for(const ring of b.rings)ring.visible=false;
            }
        }
    };
}

// Re-enter from beyond an edge. Only a small distributed subset is brought
// near the camera if a seek finds the original waiting field far outside it.
const entrances = new WeakMap();
export function recycleScoredCube(mesh,id,score,camera) {
    const p=mesh.position;
    const rising=score.upward>.5;
    if (!(rising || score.meteor>.05)) return;
    const h=(camera.position.z-p.z)*Math.tan(camera.fov*Math.PI/360), w=h*camera.aspect;
    const pad=mesh.scale.x*4+2, dir=rising ? 1 : -1;
    if (id%40===0) {
        const outside=(p.y-camera.position.y)*dir>h+pad || Math.abs(p.x-camera.position.x)>w+pad;
        const tooFar = entrances.get(mesh)!==dir && Math.abs(p.y-camera.position.y)>2*h+pad;
        if (outside || tooFar) {
            p.y=camera.position.y-dir*(h+pad+h*((id*.618)%1));
            p.x=camera.position.x+(Math.random()*1.8-.9)*w;
            entrances.set(mesh,dir);
        }
    } else if (rising && p.y>camera.position.y+h+pad) {
        const span=Math.max(innerHeight,2*(h+pad));
        p.y=camera.position.y-h-pad-((p.y-camera.position.y-h-pad)%span);
    }
}