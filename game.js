import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js';

const canvas=document.querySelector('#world');
const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.65)); renderer.setSize(innerWidth,innerHeight); renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap; renderer.outputColorSpace=THREE.SRGBColorSpace; renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.12;
const scene=new THREE.Scene(); scene.background=new THREE.Color('#a9c5cf'); scene.fog=new THREE.Fog('#b9c9c8',95,280);
const camera=new THREE.PerspectiveCamera(54,innerWidth/innerHeight,.1,420);
scene.add(new THREE.HemisphereLight('#e4f2fa','#627264',2.05));
const sun=new THREE.DirectionalLight('#fff0d6',3.3); sun.position.set(-42,65,-32); sun.castShadow=true; sun.shadow.mapSize.set(2048,2048); sun.shadow.camera.left=-90; sun.shadow.camera.right=90; sun.shadow.camera.top=90; sun.shadow.camera.bottom=-90; sun.shadow.bias=-.00015; scene.add(sun);
const fill=new THREE.DirectionalLight('#b5d8ff',1.25); fill.position.set(45,28,60); scene.add(fill);
const mat=(color,roughness=.65,metalness=0)=>new THREE.MeshStandardMaterial({color,roughness,metalness});
const groundMat=mat('#a3a99a',.91), asphalt=mat('#474e50',.94), white=mat('#e8e5d8',.8), orange=mat('#f35a31',.45), dark=mat('#20282b',.58), glassMat=new THREE.MeshPhysicalMaterial({color:'#7396a0',roughness:.18,metalness:.1,transparent:true,opacity:.48,side:THREE.DoubleSide}), rubber=mat('#101315',.83), metal=mat('#899197',.31,.78), lightMat=new THREE.MeshStandardMaterial({color:'#fff1d2',emissive:'#ffdd97',emissiveIntensity:1.6}), redLight=new THREE.MeshStandardMaterial({color:'#ff3928',emissive:'#dd1d0c',emissiveIntensity:1.1});
function box(parent,name,pos,size,material,cast=true){const m=new THREE.Mesh(new THREE.BoxGeometry(...size),material);m.name=name;m.position.set(...pos);m.castShadow=cast;m.receiveShadow=true;parent.add(m);return m}
function cylinder(parent,pos,r1,r2,h,material,rot=[0,0,0],segments=20){const m=new THREE.Mesh(new THREE.CylinderGeometry(r1,r2,h,segments),material);m.position.set(...pos);m.rotation.set(...rot);m.castShadow=true;parent.add(m);return m}
function ground(){const floor=new THREE.Mesh(new THREE.PlaneGeometry(460,460),groundMat);floor.rotation.x=-Math.PI/2;floor.position.y=-.09;floor.receiveShadow=true;scene.add(floor);
 const road=new THREE.Mesh(new THREE.PlaneGeometry(30,300),asphalt);road.rotation.x=-Math.PI/2;road.position.set(0,-.045,-45);road.receiveShadow=true;scene.add(road);
 for(let x=-15;x<=15;x+=2){const ln=new THREE.Mesh(new THREE.PlaneGeometry(.035,300),mat(x%4===0?'#cbc6ae':'#656b68',.9));ln.rotation.x=-Math.PI/2;ln.position.set(x,.001,-45);scene.add(ln)}
 for(let z=-194;z<105;z+=2){const ln=new THREE.Mesh(new THREE.PlaneGeometry(30,.025),mat('#6a706a',.9));ln.rotation.x=-Math.PI/2;ln.position.set(0,.002,z);scene.add(ln)}
 for(let z=70;z>-180;z-=10){box(scene,'distance marker',[-13,.018,z],[.75,.025,.11],white,false);const sign=box(scene,'marker post',[-13.65,.5,z],[.055,1,.055],dark,false);}
 // perimeter retaining walls and distant hills
 for(const [x,z,len] of [[-45,-34,210],[45,-34,210],[-22,-150,46],[22,-150,46]]){box(scene,'perimeter barrier',[x,.62,z],[.75,1.2,len],mat('#96958b'),true);for(let p=-len/2+3;p<len/2;p+=8)box(scene,'barrier stripe',[x<0?x+.39:x-.39,.69,z+p],[.035,.7,1.3],orange,false)}
 // horizon blocks
 for(let i=0;i<38;i++){const x=(i%13-6)*31,z=-165-Math.floor(i/13)*32,h=8+(i*17%19);const b=box(scene,'distant berm',[x,h/2-1.6,z],[24,h,14],mat(i%3?'#8a9995':'#82928d'),false);b.castShadow=false;}
}
ground();
const obstacles=[];
function barrier(x,z,w=11,rot=0){const g=new THREE.Group();g.position.set(x,.58,z);g.rotation.y=rot;const b=box(g,'impact barrier',[0,0,0],[w,1.15,.85],mat('#bcb7a9'),true);for(let x=-w/2+.6;x<w/2;x+=1.3)box(g,'barrier marking',[x,0,.435],[.48,.9,.025],orange,false);scene.add(g);obstacles.push({x,z,r:w*.5+1,kind:'wall',group:g})}
barrier(0,-42,15);barrier(-16,-83,12,-.55);barrier(15,-105,13,.4);
// impact poles and pole bases
for(const [x,z] of [[-8,-20],[8,-20],[-7,-61],[7,-61],[0,-73]]){cylinder(scene,[x,.28,z],1.2,1.35,.55,mat('#686e6e'));cylinder(scene,[x,2.1,z],.17,.17,3.8,metal);cylinder(scene,[x,3.95,z],.23,.23,.18,orange);obstacles.push({x,z,r:.78,kind:'pole'})}
// launch ramp and suspension humps
const ramp=new THREE.Mesh(new THREE.BoxGeometry(8,1,11),mat('#777e7b'));ramp.position.set(11,.48,-4);ramp.rotation.x=-.19;ramp.castShadow=true;ramp.receiveShadow=true;scene.add(ramp);
for(let i=0;i<5;i++){const hum=new THREE.Mesh(new THREE.BoxGeometry(9,.3,1.4),mat(i%2?'#777c78':'#9a9b8e'));hum.position.set(-10,.13,20+i*5);hum.castShadow=true;scene.add(hum)}
// cliff approach and drop
box(scene,'cliff warning lip',[0,.04,-132],[30,.18,3],orange,false);const drop=new THREE.Mesh(new THREE.BoxGeometry(30,20,5),mat('#6b7770'));drop.position.set(0,-10,-137);scene.add(drop);
for(let i=0;i<18;i++){const x=-65+(i*37%130),z=-185+(i*23%145);const bush=new THREE.Mesh(new THREE.IcosahedronGeometry(1.7+(i%4)*.5,1),mat(i%2?'#687b69':'#83917c'));bush.position.set(x,.5,z);bush.scale.y=.7;bush.castShadow=true;scene.add(bush)}
const cars=[{name:'VOLT',trim:'RS',sub:'ELECTRIC SPORT SEDAN',year:'2024',color:'#f1f0eb',width:1.92,length:4.7,height:1.43,power:25,mass:1.12},{name:'NOVA',trim:'LX',sub:'1990s EXECUTIVE SEDAN',year:'1996',color:'#b8c2c1',width:1.88,length:4.55,height:1.48,power:19,mass:1.05},{name:'TITAN',trim:'HD',sub:'HEAVY-DUTY PICKUP',year:'2023',color:'#527c6b',width:2.08,length:5.6,height:1.88,power:21,mass:1.55},{name:'AERO',trim:'V12',sub:'MID-ENGINE HYPERCAR',year:'2025',color:'#df4938',width:2,length:4.45,height:1.2,power:31,mass:.94}];
let carIndex=0,car,carParts={},wheels=[],velocity=0,steer=0,yaw=0,damage=0,distance=0,slow=false,camMode='chase',camYaw=0,camZoom=7.6,impactG=0,air=0,toastTimer=0;
function makeCar(){if(car)scene.remove(car);car=new THREE.Group();scene.add(car);const spec=cars[carIndex],paint=new THREE.MeshPhysicalMaterial({color:spec.color,metalness:.62,roughness:.27,clearcoat:.9,clearcoatRoughness:.2});carParts={}; wheels=[];
 // main chassis and distinct crumple-zone panels
 carParts.chassis=box(car,'reinforced chassis',[0,.55,0],[spec.width*.83,.48,spec.length*.79],dark);
 carParts.hood=box(car,'hinged hood',[0,1.06,-spec.length*.31],[spec.width*.91,.22,spec.length*.32],paint);carParts.hood.userData.base=[0,1.06,-spec.length*.31];
 carParts.frontBumper=box(car,'front bumper',[0,.56,-spec.length*.51],[spec.width*1.03,.22,.18],metal);carParts.frontBumper.userData.base=[0,.56,-spec.length*.51];
 carParts.rearBumper=box(car,'rear bumper',[0,.57,spec.length*.51],[spec.width*1.03,.23,.18],metal);carParts.rearBumper.userData.base=[0,.57,spec.length*.51];
 carParts.trunk=box(car,'trunk lid',[0,1.04,spec.length*.34],[spec.width*.9,.2,spec.length*.25],paint);carParts.trunk.userData.base=[0,1.04,spec.length*.34];
 box(car,'lower body',[0,.82,0],[spec.width,.48,spec.length*.6],paint);
 // cabin structure
 const cab=new THREE.Group();cab.position.set(0,1.05,-.42);car.add(cab);const shape=new THREE.Shape();shape.moveTo(-spec.width*.46,0);shape.lineTo(-spec.width*.35,.48);shape.quadraticCurveTo(-spec.width*.31,.58,-spec.width*.17,.59);shape.lineTo(spec.width*.22,.59);shape.quadraticCurveTo(spec.width*.31,.57,spec.width*.35,.47);shape.lineTo(spec.width*.46,0);shape.lineTo(-spec.width*.46,0);const geom=new THREE.ExtrudeGeometry(shape,{depth:.88,bevelEnabled:true,bevelSegments:2,steps:1,bevelSize:.035,bevelThickness:.035});const cabin=new THREE.Mesh(geom,paint);cabin.castShadow=true;cabin.receiveShadow=true;cab.add(cabin);
 // windows: broad dark windshield / rear / side panes
 const glass=mat('#27383e',.17,.08);glass.transparent=true;glass.opacity=.78;
 const wind=box(cab,'windshield',[0,.25,.015],[spec.width*.78,.34,.035],glass);wind.rotation.x=-.52;
 const rear=box(cab,'rear glass',[0,.25,.86],[spec.width*.75,.32,.035],glass);rear.rotation.x=.52;
 for(const side of [-1,1]){for(const z of [.22,.64]){const win=box(cab,'side window',[side*spec.width*.465,.31,z],[.025,.34,.34],glass);}}
 // pillars, front/rear windshield edges
 for(const side of [-1,1])for(const z of [.02,.86]){const pillar=box(cab,'roof pillar',[side*spec.width*.45,.29,z],[.09,.58,.1],paint);pillar.rotation.x=z<.1?-.22:.22;}
 // Doors independently articulated and breakable
 carParts.doors=[];for(const side of [-1,1])for(const z of [-.13,.34]){const door=box(car,'hinged door',[side*(spec.width*.5+.025),.84,z*spec.length*.9],[.1,.58,.68],paint);door.userData={side,base:[side*(spec.width*.5+.025),.84,z*spec.length*.9]};carParts.doors.push(door);const handle=box(car,'door handle',[side*(spec.width*.5+.083),1.01,z*spec.length*.9-.04],[.025,.035,.16],metal,false)}
 // fenders, mirrors, grille, lamps and rear lights
 for(const side of [-1,1]){for(const z of [-spec.length*.35,spec.length*.35]){const f=box(car,'wheel arch fender',[side*spec.width*.48,.72,z],[.12,.32,.72],paint);f.position.y=.78}
 const mirror=box(car,'side mirror',[side*spec.width*.57,1.32,-.54],[.22,.13,.25],paint);mirror.rotation.y=side*.16;
 box(car,'headlight',[side*spec.width*.33,.92,-spec.length*.49],[.42,.12,.15],lightMat,false);box(car,'taillight',[side*spec.width*.34,.91,spec.length*.49],[.4,.15,.12],redLight,false)}
 box(car,'front grille',[0,.72,-spec.length*.51-.005],[.66,.25,.035],dark,false);
 // pickup bed / hypercar rear deck cues
 if(carIndex===2){box(car,'pickup bed',[0,1.09,spec.length*.29],[spec.width*.86,.12,spec.length*.32],dark);for(const side of [-1,1])box(car,'bed rail',[side*spec.width*.43,1.34,spec.length*.28],[.1,.46,spec.length*.4],paint);box(car,'cab roof',[0,2.2,-.18],[spec.width*.78,.12,1.15],paint)}
 if(carIndex===3){box(car,'rear aero wing',[0,1.34,spec.length*.46],[spec.width*1.02,.1,.3],dark);}
 // realistic multi-spoke wheels
 for(const side of [-1,1])for(const z of [-spec.length*.34,spec.length*.35]){const wg=new THREE.Group();wg.position.set(side*(spec.width*.5),.43,z);car.add(wg);const tire=new THREE.Mesh(new THREE.CylinderGeometry(.42,.42,.29,28),rubber);tire.rotation.z=Math.PI/2;tire.castShadow=true;wg.add(tire);const rim=new THREE.Mesh(new THREE.CylinderGeometry(.27,.27,.305,24),metal);rim.rotation.z=Math.PI/2;wg.add(rim);for(let k=0;k<10;k++){const a=k*Math.PI/5;const sp=box(wg,'alloy spoke',[side*.16,.0,0],[.22,.035,.045],white,false);sp.position.y=Math.cos(a)*.18;sp.position.z=Math.sin(a)*.18;sp.rotation.x=-a;}
 const hub=cylinder(wg,[side*.17,0,0],.075,.075,.33,dark,[0,0,Math.PI/2],16);wheels.push({group:wg,side,z,spin:0})}
 car.position.set(0,0,7);car.rotation.y=0;velocity=0;yaw=0;steer=0;damage=0;distance=0;air=0;updateDamageUI();}
makeCar();
// Procedural dust, sparks and glass flecks, all pooled
const particles=[];for(let i=0;i<80;i++){const m=new THREE.Mesh(new THREE.TetrahedronGeometry(.045),i%4===0?mat('#ffc75c',.4):i%4===1?mat('#ff6537',.4):glassMat);m.visible=false;scene.add(m);particles.push({mesh:m,life:0,v:new THREE.Vector3()})}
function burst(point,power=1,count=14){for(let i=0;i<count;i++){const p=particles.find(x=>x.life<=0);if(!p)break;p.life=.3+Math.random()*.55;p.mesh.visible=true;p.mesh.position.copy(point);p.v.set((Math.random()-.5)*power*9,Math.random()*power*8,(Math.random()-.5)*power*9);p.mesh.scale.setScalar(.6+Math.random()*1.7)}}
const keys={};addEventListener('keydown',e=>{keys[e.code]=true;if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code))e.preventDefault()});addEventListener('keyup',e=>keys[e.code]=false);
const touch={gas:false,brake:false,left:false,right:false};document.querySelectorAll('[data-control]').forEach(btn=>{const key=btn.dataset.control;for(const ev of ['pointerdown'])btn.addEventListener(ev,e=>{e.preventDefault();touch[key]=true;btn.setPointerCapture(e.pointerId)});for(const ev of ['pointerup','pointercancel','lostpointercapture'])btn.addEventListener(ev,e=>{e.preventDefault();touch[key]=false})});
function showToast(text){const el=document.querySelector('#toast');el.textContent=text;el.classList.add('show');toastTimer=1.8}
function updateDamageUI(){const pct=Math.max(0,Math.round(100-damage));document.querySelector('#integrity').textContent=pct+'%';document.querySelector('#integrity-bar').style.width=pct+'%';document.querySelector('#integrity-bar').style.background=pct>60?'#a7e4ba':pct>30?'#ffbf63':'#ff5428';document.querySelector('#damage-dot').style.background=pct>60?'#a7e4ba':pct>30?'#ffbf63':'#ff5428';document.querySelector('#damage-state').textContent=pct>85?'SYSTEMS NOMINAL':pct>60?'BODY DAMAGE DETECTED':pct>30?'STRUCTURE COMPROMISED':'CRITICAL DAMAGE';}
function repair(){damage=0;for(const [key,p] of Object.entries(carParts)){if(key==='doors'){p.forEach(d=>{d.position.set(...d.userData.base);d.rotation.set(0,0,0)});continue}if(p.userData.base){p.position.set(...p.userData.base);p.rotation.set(0,0,0)}}car.position.set(0,0,7);car.rotation.set(0,0,0);velocity=0;yaw=0;updateDamageUI();showToast('VEHICLE REPAIRED / SYSTEMS NOMINAL')}
function switchCar(step){carIndex=(carIndex+step+cars.length)%cars.length;makeCar();const s=cars[carIndex];document.querySelector('#vehicle-name').innerHTML=`${s.name} <em>${s.trim}</em>`;document.querySelector('#vehicle-sub').innerHTML=`${s.sub} <span>·</span> ${s.year}`;document.querySelector('#vehicle-index').textContent=String(carIndex+1).padStart(2,'0');document.querySelector('#vehicle-count').textContent=`${String(carIndex+1).padStart(2,'0')} / 04`;showToast('VEHICLE CONFIGURATION LOADED')}
document.querySelector('#repairBtn').onclick=repair;document.querySelector('#resetBtn').onclick=()=>{repair();showToast('TEST RUN RESET')};document.querySelector('#prevCar').onclick=()=>switchCar(-1);document.querySelector('#nextCar').onclick=()=>switchCar(1);document.querySelector('#slowBtn').onclick=e=>{slow=!slow;e.currentTarget.classList.toggle('active',slow);showToast(slow?'SLOW-MOTION ENABLED':'NORMAL SPEED')};document.querySelectorAll('[data-camera]').forEach(b=>b.onclick=()=>{camMode=b.dataset.camera;document.querySelectorAll('[data-camera]').forEach(x=>x.classList.toggle('active',x===b));document.querySelector('#camera-name').textContent=camMode.toUpperCase()+' CAMERA'});
// Touch drag orbit and pinch zoom (camera drag ignored on controls/UI)
let dragging=false,lastX=0,lastY=0,lastPinch=0;canvas.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.button!==0)return;dragging=true;lastX=e.clientX;lastY=e.clientY;canvas.setPointerCapture(e.pointerId)});canvas.addEventListener('pointermove',e=>{if(!dragging)return;camYaw-=(e.clientX-lastX)*.006;camZoom=THREE.MathUtils.clamp(camZoom+(e.clientY-lastY)*.025,4.4,16);lastX=e.clientX;lastY=e.clientY});canvas.addEventListener('pointerup',()=>dragging=false);canvas.addEventListener('pointercancel',()=>dragging=false);
function pinch(e){if(e.touches?.length===2){const d=Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY);if(lastPinch)camZoom=THREE.MathUtils.clamp(camZoom+(lastPinch-d)*.015,4.4,16);lastPinch=d}else lastPinch=0}canvas.addEventListener('touchmove',pinch,{passive:true});
let last=performance.now(),elapsed=0;function frame(now){requestAnimationFrame(frame);let dt=Math.min(.033,(now-last)/1000);last=now;elapsed+=dt;if(slow)dt*=.28;
 // low-cost semi-implicit vehicle dynamics with fixed visual frame and bounded speed
 const accel=(keys.KeyW||keys.ArrowUp||touch.gas)?1:0,brake=(keys.KeyS||keys.ArrowDown||touch.brake)?1:0,left=(keys.KeyA||keys.ArrowLeft||touch.left)?1:0,right=(keys.KeyD||keys.ArrowRight||touch.right)?1:0,hand=keys.Space?1:0;
 const spec=cars[carIndex],oldV=velocity;if(accel)velocity+=spec.power*dt;if(brake)velocity-=29*dt;velocity*=Math.max(0,1-(hand?2.7:.34)*dt);velocity=THREE.MathUtils.clamp(velocity,-10,49);steer=THREE.MathUtils.damp(steer,right-left,5,dt);yaw+=steer*velocity*.011*dt;const forward=new THREE.Vector3(-Math.sin(yaw),0,-Math.cos(yaw));car.position.x+=forward.x*velocity*dt;car.position.z+=forward.z*velocity*dt;
 // wheel bump travel, chassis roll and suspension
 const bump= Math.abs(Math.sin(car.position.z*1.4))*((Math.abs(car.position.x+10)<4&&car.position.z>15&&car.position.z<42)?.12:.018);const turnRoll=-steer*Math.min(Math.abs(velocity)/22,1)*.075;car.rotation.set(0,yaw,turnRoll);car.position.y=air>0?Math.max(0,air-=dt*2):bump;
 wheels.forEach(w=>{w.spin-=velocity*dt/.42;w.group.rotation.x=w.spin});
 // obstacle collision, simplified broad phase, deform panels by impact side
 let collided=false;for(const o of obstacles){const dx=car.position.x-o.x,dz=car.position.z-o.z,dist=Math.hypot(dx,dz),reach=o.kind==='wall'?o.r+1.5:1.35;if(dist<reach){const impact=Math.abs(velocity);if(impact>1.3){const impulse=Math.min(35,impact*1.18);velocity=-velocity*.24;car.position.x+=dx/(dist||1)*(reach-dist+.14);car.position.z+=dz/(dist||1)*(reach-dist+.14);damage=Math.min(100,damage+impulse*.7);impactG=impulse/9.81;const local=car.worldToLocal(new THREE.Vector3(o.x,1,o.z));if(local.z<-.4){carParts.hood.position.y=1.06+Math.min(.62,damage*.009);carParts.hood.rotation.x=-Math.min(.35,damage*.004);carParts.frontBumper.position.y=Math.max(.12,.56-damage*.006);carParts.frontBumper.rotation.x=Math.min(.25,damage*.003)}else if(Math.abs(local.x)>0.6){const side=Math.sign(local.x);carParts.doors.forEach(d=>{if(d.userData.side===side){d.position.x+=side*Math.min(.48,damage*.005);d.rotation.z=side*Math.min(.3,damage*.003)}})}else{carParts.trunk.position.y=1.04+Math.min(.3,damage*.004)}if(damage>55){carParts.rearBumper.rotation.x=Math.min(.3,(damage-55)*.007)}const pt=new THREE.Vector3(o.x,1,o.z);burst(pt,Math.min(1.6,impact/18),Math.min(24,Math.floor(impact)+8));showToast(impact>18?'COLLISION / DEFORMATION RECORDED':'IMPACT REGISTERED');updateDamageUI();collided=true;break}else{velocity=0;car.position.x+=dx/(dist||1)*.08;car.position.z+=dz/(dist||1)*.08}}}
 // soft perimeter, no map exit
 car.position.x=THREE.MathUtils.clamp(car.position.x,-25,25);if(car.position.z>95){car.position.z=95;velocity=Math.min(0,velocity)}if(car.position.z< -140){air=Math.max(air,.5);car.position.y=Math.max(car.position.y,.7);}
 if(Math.abs(oldV-velocity)>8)impactG=Math.max(impactG,Math.abs(oldV-velocity)/9.81);impactG=THREE.MathUtils.damp(impactG,0,2,dt);distance+=Math.abs(velocity)*dt;
 for(const p of particles){if(p.life>0){p.life-=dt;p.mesh.position.addScaledVector(p.v,dt);p.v.y-=12*dt;p.mesh.scale.multiplyScalar(.985);if(p.life<=0)p.mesh.visible=false}}
 if(toastTimer>0){toastTimer-=dt;if(toastTimer<=0)document.querySelector('#toast').classList.remove('show')}
 const kmh=Math.round(Math.abs(velocity)*3.6);document.querySelector('#speed').textContent=String(kmh).padStart(3,'0');document.querySelector('#gear').textContent=velocity<-.5?'R':velocity>.5?String(Math.min(6,Math.ceil(kmh/40))):'N';document.querySelector('#gforce').innerHTML=`${Math.max(.1,impactG).toFixed(1)} <small>G</small>`;document.querySelector('#distance').innerHTML=`${String(Math.floor(distance)).padStart(3,'0')} <small>M</small>`;
 // Camera modes, damped follow, free orbit
 let target,camPos;if(camMode==='chase'){target=car.position.clone().add(new THREE.Vector3(0,1.05,0));const back=new THREE.Vector3(Math.sin(yaw+camYaw),0,Math.cos(yaw+camYaw));camPos=target.clone().addScaledVector(back,camZoom).add(new THREE.Vector3(0,camZoom*.48,0))}else if(camMode==='hood'){target=car.localToWorld(new THREE.Vector3(0,1.25,-1.25));camPos=target.clone().add(new THREE.Vector3(0,.18,-1.4)).applyAxisAngle(new THREE.Vector3(0,1,0),yaw)}else{target=car.localToWorld(new THREE.Vector3(0,1.35,-.3));camPos=target.clone().add(new THREE.Vector3(0,.12,-.2)).applyAxisAngle(new THREE.Vector3(0,1,0),yaw)}
 camera.position.lerp(camPos,1-Math.exp(-4.4*dt));camera.lookAt(target);renderer.render(scene,camera)}
requestAnimationFrame(frame);setTimeout(()=>{const l=document.querySelector('#loading');l.style.opacity='0';setTimeout(()=>l.remove(),650)},420);
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);renderer.setPixelRatio(Math.min(devicePixelRatio,1.65))});
