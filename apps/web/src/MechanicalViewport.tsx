import {useEffect,useRef,useState} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {frameCadCamera,type CameraViewPreset} from './cameraViews';
import {draftFromShape,mechanicalShapeBounds,shapeFromDraft,type MechanicalShapeValue} from './mechanicalDraft';

/** Current RUNTIME inspection projected for display. Never persisted, exported,
 * used as a native request or treated as exact geometry. */
export interface MechanicalViewBody {
  bodyId:string;name:string;shape:MechanicalShapeValue;depthMm:number;
  cuts:readonly {cutFeatureId:string;shape:MechanicalShapeValue;
    extent:{kind:'through_all'}|{kind:'blind';depthMm:number}}[];
}
type ViewEdit='center'|'width'|'height'|'bore';
function outlinePath(shape:MechanicalShapeValue,clockwise=false):THREE.Path {
  const path=new THREE.Path(),x=shape.centerXmm,y=shape.centerYmm;
  if('outerRadiusMm' in shape)path.absarc(x,y,shape.outerRadiusMm,0,Math.PI*2,clockwise);
  else {
    const w=shape.widthMm,h=shape.heightMm;
    if(shape.kind==='rectangle'){
      path.moveTo(x-w/2,y-h/2);path.lineTo(x+w/2,y-h/2);
      path.lineTo(x+w/2,y+h/2);path.lineTo(x-w/2,y+h/2);path.closePath();
    }else if(w>=h){
      const r=h/2,a=(w-h)/2;
      path.moveTo(x-a,y-r);path.lineTo(x+a,y-r);path.absarc(x+a,y,r,-Math.PI/2,Math.PI/2,false);
      path.lineTo(x-a,y+r);path.absarc(x-a,y,r,Math.PI/2,3*Math.PI/2,false);path.closePath();
    }else{
      const r=w/2,a=(h-w)/2;
      path.moveTo(x+r,y-a);path.lineTo(x+r,y+a);path.absarc(x,y+a,r,0,Math.PI,false);
      path.lineTo(x-r,y-a);path.absarc(x,y-a,r,Math.PI,Math.PI*2,false);path.closePath();
    }
  }
  return path;
}
function sliceShape(body:MechanicalViewBody,z:number):THREE.Shape {
  const source=outlinePath(body.shape),shape=new THREE.Shape();shape.curves=source.curves;
  if(body.shape.kind==='annulus'){
    const hole=new THREE.Path();hole.absarc(body.shape.centerXmm,body.shape.centerYmm,
      body.shape.innerRadiusMm,0,Math.PI*2,true);shape.holes.push(hole);
  }
  for(const cut of body.cuts){
    const bottom=cut.extent.kind==='through_all'?0:body.depthMm-cut.extent.depthMm;
    if(z>bottom)shape.holes.push(outlinePath(cut.shape,true));
  }
  return shape;
}
function pathData(shape:MechanicalShapeValue):string {
  const x=shape.centerXmm,y=shape.centerYmm;
  if('outerRadiusMm' in shape){
    const r=shape.outerRadiusMm;
    return 'M '+(x-r)+' '+y+' A '+r+' '+r+' 0 1 0 '+(x+r)+' '+y+' A '+r+' '+r+' 0 1 0 '+(x-r)+' '+y+' Z';
  }
  const w=shape.widthMm,h=shape.heightMm,l=x-w/2,t=y-h/2,r=x+w/2,b=y+h/2;
  if(shape.kind==='rectangle')return 'M '+l+' '+t+' H '+r+' V '+b+' H '+l+' Z';
  if(w>=h){const a=h/2;return 'M '+(l+a)+' '+t+' H '+(r-a)+' A '+a+' '+a+' 0 0 1 '+(r-a)+' '+b+' H '+(l+a)+' A '+a+' '+a+' 0 0 1 '+(l+a)+' '+t+' Z';}
  const a=w/2;return 'M '+l+' '+(t+a)+' A '+a+' '+a+' 0 0 1 '+r+' '+(t+a)+' V '+(b-a)+' A '+a+' '+a+' 0 0 1 '+l+' '+(b-a)+' Z';
}

export function MechanicalViewport({body,sketchMode,disabled,depthBound=false,onShapeEdit,onDepthEdit}:{
  body:MechanicalViewBody;sketchMode:boolean;disabled:boolean;depthBound?:boolean;
  onShapeEdit:(shape:MechanicalShapeValue)=>void;onDepthEdit:(depthMm:number)=>void;
}) {
  const host=useRef<HTMLDivElement>(null),svg=useRef<SVGSVGElement>(null);
  const sceneApi=useRef<{update:(body:MechanicalViewBody)=>void;view:(preset:CameraViewPreset|'fit')=>void;
    projection:(mode:'perspective'|'orthographic')=>void}|null>(null);
  const [projection,setProjection]=useState<'perspective'|'orthographic'>('perspective');
  const projectionRef=useRef(projection);projectionRef.current=projection;
  const [view,setView]=useState<CameraViewPreset|'custom'>('isometric');
  const [error,setError]=useState<string|null>(null),[preview,setPreview]=useState<MechanicalShapeValue|null>(null);
  const gesture=useRef<{mode:ViewEdit;pointerId:number;source:MechanicalViewBody;inverse:DOMMatrix;
    start:{x:number;y:number};capture:SVGCircleElement}|null>(null);
  const previewRef=useRef<MechanicalShapeValue|null>(null);
  const [depthDraft,setDepthDraft]=useState(String(body.depthMm));
  useEffect(()=>{setDepthDraft(String(body.depthMm));setPreview(null);previewRef.current=null;gesture.current=null;},[body]);
  useEffect(()=>{
    const cancel=(event:KeyboardEvent)=>{
      if(event.key!=='Escape'||!gesture.current)return;
      const active=gesture.current;gesture.current=null;previewRef.current=null;setPreview(null);
      if(active.capture.hasPointerCapture(active.pointerId))active.capture.releasePointerCapture(active.pointerId);
      event.preventDefault();
    };window.addEventListener('keydown',cancel);return()=>window.removeEventListener('keydown',cancel);
  },[]);
  useEffect(()=>{
    if(sketchMode||!host.current)return;
    const target=host.current,scene=new THREE.Scene();scene.background=new THREE.Color('#142638');
    const perspective=new THREE.PerspectiveCamera(40,1,.01,100000);
    const orthographic=new THREE.OrthographicCamera(-100,100,100,-100,.01,100000);
    let camera:THREE.PerspectiveCamera|THREE.OrthographicCamera=projectionRef.current==='perspective'?perspective:orthographic;
    const material=new THREE.MeshStandardMaterial({color:'#62b9c4',metalness:.24,roughness:.4,side:THREE.DoubleSide});
    const light=new THREE.DirectionalLight(0xffffff,2.4);light.position.set(-100,-100,200);
    scene.add(new THREE.AmbientLight(0xd6ecff,1.8),light);
    const group=new THREE.Group();scene.add(group);
    let renderer:THREE.WebGLRenderer|null=null,controls:OrbitControls|null=null,resize:ResizeObserver|null=null;
    let frame=0,renderSerial=0,disposed=false,last:MechanicalViewBody|null=null,halfHeight=100;
    let canvasWidth=-1,canvasHeight=-1;
    const render=()=>{
      if(disposed||frame||!renderer)return;
      frame=requestAnimationFrame(()=>{frame=0;if(!renderer||disposed)return;
        camera.updateMatrixWorld(true);renderer.render(scene,camera);
        renderer.domElement.dataset.projection=camera instanceof THREE.PerspectiveCamera?'perspective':'orthographic';
        renderer.domElement.dataset.bodyId=last?.bodyId??'';
        renderer.domElement.dataset.cameraPosition=camera.position.toArray().map(value=>value.toFixed(6)).join(',');
        renderer.domElement.dataset.renderCount=String(++renderSerial);
        renderer.domElement.dataset.geometryCount=String(renderer.info.memory.geometries);
      });
    };
    const measure=()=>{
      const rect=target.getBoundingClientRect(),aspect=rect.width/Math.max(rect.height,1);
      perspective.aspect=aspect;perspective.updateProjectionMatrix();
      orthographic.left=-halfHeight*aspect;orthographic.right=halfHeight*aspect;
      orthographic.top=halfHeight;orthographic.bottom=-halfHeight;orthographic.updateProjectionMatrix();
      // Three resets both drawing-buffer dimensions even when they are equal.
      // Camera-only changes need new projection matrices, not another buffer.
      if(renderer&&(rect.width!==canvasWidth||rect.height!==canvasHeight)){
        renderer.setSize(rect.width,rect.height,false);canvasWidth=rect.width;canvasHeight=rect.height;
      }
      render();
    };
    const fit=(preset:CameraViewPreset|'fit')=>{
      if(!last||!controls)return;
      const bounds=mechanicalShapeBounds(last.shape),rect=target.getBoundingClientRect();
      const framing=frameCadCamera({...bounds,thickness:last.depthMm},rect.width/Math.max(rect.height,1),preset==='fit'?'isometric':preset);
      const direction=preset==='fit'?camera.position.clone().sub(controls.target).normalize():
        new THREE.Vector3(framing.offset.x,framing.offset.y,framing.offset.z);
      if(direction.lengthSq()<.1)direction.set(1,-1,1).normalize();
      controls.target.set(framing.center.x,framing.center.y,framing.center.z);
      camera.position.copy(controls.target).addScaledVector(direction,framing.distance);
      if(preset!=='fit'){camera.up.set(framing.up.x,framing.up.y,framing.up.z);setView(preset);}
      halfHeight=framing.distance*Math.tan(20*Math.PI/180);orthographic.zoom=1;
      measure();controls.update();render();
    };
    const clear=()=>{for(const child of [...group.children]){group.remove(child);(child as THREE.Mesh).geometry.dispose();}};
    const update=(next:MechanicalViewBody)=>{
      try{
        if(next.cuts.length>64||next.depthMm<=0||next.depthMm>10000)throw Error('Unsupported preview bounds');
        shapeFromDraft(draftFromShape(next.shape));
        const levels=[0,...next.cuts.flatMap(c=>c.extent.kind==='blind'?[next.depthMm-c.extent.depthMm]:[]),next.depthMm]
          .filter((v,i,a)=>a.indexOf(v)===i).sort((a,b)=>a-b);
        if(levels.some(z=>!Number.isFinite(z)||z<0||z>next.depthMm))throw Error('Invalid cut depth');
        const meshes:THREE.Mesh[]=[];
        try{for(let i=0;i<levels.length-1;i++){
          const lo=levels[i],hi=levels[i+1];
          const geometry=new THREE.ExtrudeGeometry(sliceShape(next,(lo+hi)/2),{depth:hi-lo,bevelEnabled:false,curveSegments:64});
          geometry.translate(0,0,lo);meshes.push(new THREE.Mesh(geometry,material));
        }}catch(e){for(const mesh of meshes)mesh.geometry.dispose();throw e;}
        const newBody=last?.bodyId!==next.bodyId;
        clear();group.add(...meshes);last=next;setError(null);
        if(newBody)fit('isometric');else render();
      }catch{clear();last=next;setError('Display preview unavailable. The editable semantic document is retained.');render();}
    };
    try{
      renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));
      renderer.domElement.setAttribute('aria-label','Mechanical body preview, not exact B-rep');target.appendChild(renderer.domElement);
      controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=false;
      controls.addEventListener('change',render);controls.addEventListener('start',()=>setView('custom'));
      resize=new ResizeObserver(measure);resize.observe(target);measure();
      sceneApi.current={update,view:fit,projection:mode=>{
        if(!controls)return;
        const old=camera;camera=mode==='perspective'?perspective:orthographic;
        camera.position.copy(old.position);camera.up.copy(old.up);camera.quaternion.copy(old.quaternion);
        if(mode==='orthographic')halfHeight=old.position.distanceTo(controls.target)*Math.tan(20*Math.PI/180);
        controls.object=camera;measure();controls.update();render();
      }};update(body);
    }catch{setError('3D preview could not start. Sketch and numerical editing remain available.');}
    return()=>{disposed=true;sceneApi.current=null;if(frame)cancelAnimationFrame(frame);resize?.disconnect();controls?.dispose();
      clear();material.dispose();renderer?.dispose();renderer?.forceContextLoss();renderer?.domElement.remove();};
  },[sketchMode]);
  useEffect(()=>{sceneApi.current?.update(body);},[body]);
  const shape=preview??body.shape,bounds=mechanicalShapeBounds(body.shape);
  const width=bounds.maxX-bounds.minX,height=bounds.maxY-bounds.minY,pad=Math.max(width,height)*.22,marker=Math.max(width,height)*.018;
  const screenPoint=(x:number,y:number,inverse:DOMMatrix)=>{const point=new DOMPoint(x,y).matrixTransform(inverse);return {x:point.x,y:-point.y};};
  const handle=(mode:ViewEdit,x:number,y:number,label:string)=><circle
    key={mode} role="slider" tabIndex={disabled?-1:0} aria-label={label}
    aria-valuenow={mode==='bore'&&shape.kind==='annulus'?shape.innerRadiusMm*2:
      mode==='width'?('outerRadiusMm' in shape?shape.outerRadiusMm*2:shape.widthMm):
      mode==='height'&&'heightMm' in shape?shape.heightMm:shape.centerXmm}
    data-testid={'mechanical-handle-'+mode} cx={x} cy={y} r={marker}
    fill={mode==='center'?'#73e0df':'#ffd18c'} stroke="#0d2934" strokeWidth={marker*.25}
    style={{cursor:disabled?'default':mode==='center'?'move':'ew-resize'}}
    onPointerDown={event=>{
      if(disabled||event.button!==0||!svg.current)return;
      const matrix=svg.current.getScreenCTM();if(!matrix)return;
      const inverse=matrix.inverse();gesture.current={mode,pointerId:event.pointerId,source:body,inverse,
        start:screenPoint(event.clientX,event.clientY,inverse),capture:event.currentTarget};
      previewRef.current=null;event.currentTarget.setPointerCapture(event.pointerId);event.preventDefault();
    }}
    onPointerMove={event=>{
      const active=gesture.current;if(!active||event.pointerId!==active.pointerId)return;
      const point=screenPoint(event.clientX,event.clientY,active.inverse),original=active.source.shape;
      const step=event.shiftKey?0.1:1,q=(n:number)=>Math.round(n/step)*step;
      let next:MechanicalShapeValue;
      if(mode==='center')next={...original,centerXmm:q(original.centerXmm+point.x-active.start.x),centerYmm:q(original.centerYmm+point.y-active.start.y)};
      else if(mode==='bore'&&original.kind==='annulus')next={...original,innerRadiusMm:q(Math.abs(point.x-original.centerXmm))};
      else if('outerRadiusMm' in original)next={...original,outerRadiusMm:q(Math.hypot(point.x-original.centerXmm,point.y-original.centerYmm))};
      else next={...original,[mode==='height'?'heightMm':'widthMm']:q(2*Math.abs(mode==='height'?point.y-original.centerYmm:point.x-original.centerXmm))};
      previewRef.current=next;
      try{shapeFromDraft(draftFromShape(next));setPreview(next);setError(null);}
      catch{setPreview(null);setError('Proposed dimensions are invalid. Release to inspect the refusal, or Escape to cancel.');}
    }}
    onPointerUp={event=>{
      const active=gesture.current;if(!active||event.pointerId!==active.pointerId)return;
      const next=previewRef.current;gesture.current=null;previewRef.current=null;setPreview(null);
      event.currentTarget.releasePointerCapture(event.pointerId);
      if(next&&active.source===body)onShapeEdit(next);
    }}
    onPointerCancel={()=>{gesture.current=null;previewRef.current=null;setPreview(null);}}
    onKeyDown={event=>{
      if(disabled||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
      event.preventDefault();const step=(event.shiftKey?0.1:1)*(['ArrowDown','ArrowLeft'].includes(event.key)?-1:1);
      if(mode==='center')onShapeEdit({...body.shape,
        [event.key==='ArrowLeft'||event.key==='ArrowRight'?'centerXmm':'centerYmm']:
          (event.key==='ArrowLeft'||event.key==='ArrowRight'?body.shape.centerXmm:body.shape.centerYmm)+step});
      else if(mode==='bore'&&body.shape.kind==='annulus')onShapeEdit({...body.shape,innerRadiusMm:body.shape.innerRadiusMm+step/2});
      else if('outerRadiusMm' in body.shape)onShapeEdit({...body.shape,outerRadiusMm:body.shape.outerRadiusMm+step/2});
      else onShapeEdit({...body.shape,[mode==='height'?'heightMm':'widthMm']:(mode==='height'?body.shape.heightMm:body.shape.widthMm)+step});
    }}/>;
  return <div className="mechanical-viewport" data-testid="mechanical-viewport" data-body-id={body.bodyId}>
    {sketchMode?<svg ref={svg} className="mechanical-sketch" data-testid="mechanical-sketch"
      viewBox={(bounds.minX-pad)+' '+(-bounds.maxY-pad)+' '+(width+2*pad)+' '+(height+2*pad)}
      aria-label={'Editable XY profile of '+body.name}>
      <g transform="scale(1 -1)">
        <path d={pathData(shape)} fill="#356277" stroke="#8bdae4" strokeWidth={marker*.3}/>
        {shape.kind==='annulus'&&<circle cx={shape.centerXmm} cy={shape.centerYmm} r={shape.innerRadiusMm} fill="#142638" stroke="#8bdae4" strokeWidth={marker*.3}/>}
        {body.cuts.map(c=><path key={c.cutFeatureId} d={pathData(c.shape)}
          fill={c.extent.kind==='blind'?'#244254':'#142638'} stroke="#f0c58c" strokeWidth={marker*.3}
          strokeDasharray={c.extent.kind==='blind'?marker+' '+(marker*.5):undefined}/>)}
        {handle('center',shape.centerXmm,shape.centerYmm,'Move mechanical profile centre')}
        {handle('width',shape.centerXmm+('outerRadiusMm' in shape?shape.outerRadiusMm:shape.widthMm/2),shape.centerYmm,
          'outerRadiusMm' in shape?'Edit outer diameter':'Edit profile width')}
        {'heightMm' in shape&&handle('height',shape.centerXmm,shape.centerYmm+shape.heightMm/2,'Edit profile height')}
        {shape.kind==='annulus'&&handle('bore',shape.centerXmm-shape.innerRadiusMm,shape.centerYmm,'Edit bore diameter')}
      </g>
    </svg>:<div className="mechanical-canvas" ref={host} data-testid="mechanical-canvas"/>}
    {!sketchMode&&<nav className="runtime-camera-toolbar" aria-label="Mechanical camera controls">
      {(['isometric','top','front','right'] as const).map(p=><button key={p} type="button"
        data-testid={'mechanical-camera-'+p} aria-pressed={view===p} onClick={()=>sceneApi.current?.view(p)}>{p==='isometric'?'ISO':p.toUpperCase()}</button>)}
      <button type="button" data-testid="mechanical-camera-fit" onClick={()=>sceneApi.current?.view('fit')}>FIT</button>
      <button type="button" data-testid="mechanical-projection" aria-pressed={projection==='orthographic'}
        onClick={()=>{const next=projection==='perspective'?'orthographic':'perspective';setProjection(next);sceneApi.current?.projection(next);}}>
        {projection==='perspective'?'PERSPECTIVE':'ORTHOGRAPHIC'}</button>
    </nav>}
    <div className="mechanical-preview-label"><strong>{body.name}</strong><span>{body.bodyId}</span>
      <small>{preview?'UNCOMMITTED DRAG PREVIEW':'CURRENT SEMANTIC PREVIEW'} · NOT EXACT B-REP</small></div>
    <form className="mechanical-depth-handle" onSubmit={event=>{event.preventDefault();const n=Number(depthDraft);
      if(depthDraft.trim()&&Number.isFinite(n)&&n>0&&n<=10000)onDepthEdit(n);}}>
      <label>{depthBound?'Parameter-bound depth':'Extrusion'}<input type="number" step="any" min="0.001" max="10000" value={depthDraft}
        disabled={disabled||depthBound} onChange={e=>setDepthDraft(e.target.value)} aria-label="Selected mechanical extrusion depth" data-testid="mechanical-depth-grip"/> mm</label>
      <button type="submit" disabled={disabled||depthBound||Number(depthDraft)===body.depthMm} data-testid="mechanical-depth-apply">Apply</button>
    </form>
    {error&&<p className="runtime-3d-preview-error" role="alert">{error}</p>}
  </div>;
}
