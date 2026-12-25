import * as THREE from 'three';

const quadVert = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const brightFrag = `
  precision highp float; varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uThreshold; uniform float uSoft;
  void main(){
    vec3 c = texture2D(tDiffuse, vUv).rgb;
    float br = max(c.r, max(c.g, c.b));
    float k = smoothstep(uThreshold, uThreshold + uSoft, br);
    gl_FragColor = vec4(c * k, 1.0);
  }`;

const blurFrag = `
  precision highp float; varying vec2 vUv; uniform sampler2D tDiffuse; uniform vec2 uDir;
  void main(){
    vec3 c = texture2D(tDiffuse, vUv).rgb * 0.227027;
    c += texture2D(tDiffuse, vUv + uDir * 1.384615).rgb * 0.316216;
    c += texture2D(tDiffuse, vUv - uDir * 1.384615).rgb * 0.316216;
    c += texture2D(tDiffuse, vUv + uDir * 3.230769).rgb * 0.070270;
    c += texture2D(tDiffuse, vUv - uDir * 3.230769).rgb * 0.070270;
    gl_FragColor = vec4(c, 1.0);
  }`;

const compositeFrag = `
  precision highp float; varying vec2 vUv;
  uniform sampler2D tScene; uniform sampler2D tBloom; uniform float uBloom; uniform float uExposure; uniform float uTime; uniform float uVignette; uniform float uSaturation;
  vec3 aces(vec3 x){ const float a=2.51, b=0.03, c=2.43, d=0.59, e=0.14; return clamp((x*(a*x+b))/(x*(c*x+d)+e), 0.0, 1.0); }
  vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0/2.4)) - 0.055, step(vec3(0.0031308), c)); }
  void main(){
    vec3 col = texture2D(tScene, vUv).rgb;
    vec3 bl = texture2D(tBloom, vUv).rgb;
    col += bl * uBloom;
    col *= uExposure;
    // gentle filmic shoulder + warm highlights
    col = aces(col);
    col = toSRGB(col);
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(l), col, uSaturation);
    col = (col - 0.5) * 1.045 + 0.5;
    col *= vec3(1.015, 1.005, 0.985);
    vec2 q = vUv - 0.5;
    float vig = smoothstep(0.86, 0.28, length(q * vec2(1.05, 1.0)));
    col *= mix(1.0, vig, uVignette);
    float n = fract(sin(dot(vUv * 1024.0 + uTime * 13.7, vec2(12.9898, 78.233))) * 43758.5453);
    col += (n - 0.5) * 0.016;
    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }`;

export class PostFX {
  constructor(renderer, opts = {}) {
    this.renderer = renderer;
    this.w = 1; this.h = 1;
    const hdr = { type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.sceneRT = new THREE.WebGLRenderTarget(1, 1, { ...hdr, samples: opts.samples ?? 4 });
    this.brightRT = new THREE.WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: false, samples: 0 });
    this.blurA = new THREE.WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: false, samples: 0 });
    this.blurB = new THREE.WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: false, samples: 0 });
    this.quadGeo = new THREE.PlaneGeometry(2, 2);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.scene = new THREE.Scene();
    this.quad = new THREE.Mesh(this.quadGeo, null); this.quad.frustumCulled = false; this.scene.add(this.quad);
    this.brightMat = new THREE.ShaderMaterial({ vertexShader: quadVert, fragmentShader: brightFrag, uniforms: { tDiffuse: { value: null }, uThreshold: { value: opts.threshold ?? 0.86 }, uSoft: { value: 0.72 } }, depthTest: false, depthWrite: false });
    this.blurMat = new THREE.ShaderMaterial({ vertexShader: quadVert, fragmentShader: blurFrag, uniforms: { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false });
    this.compMat = new THREE.ShaderMaterial({ vertexShader: quadVert, fragmentShader: compositeFrag, uniforms: { tScene: { value: this.sceneRT.texture }, tBloom: { value: this.blurB.texture }, uBloom: { value: opts.bloom ?? 0.55 }, uExposure: { value: opts.exposure ?? 1.06 }, uTime: { value: 0 }, uVignette: { value: opts.vignette ?? 0.42 }, uSaturation: { value: opts.saturation ?? 1.06 } }, depthTest: false, depthWrite: false });
  }
  setSize(w, h) {
    this.w = w; this.h = h;
    this.sceneRT.setSize(w, h);
    const bw = Math.max(2, Math.floor(w / 4)), bh = Math.max(2, Math.floor(h / 4));
    this.brightRT.setSize(bw, bh); this.blurA.setSize(bw, bh); this.blurB.setSize(bw, bh);
    this._bw = bw; this._bh = bh;
  }
  _pass(mat, target) {
    this.quad.material = mat; this.renderer.setRenderTarget(target); this.renderer.clear(); this.renderer.render(this.scene, this.cam);
  }
  render(scene, camera, dt = 0.016) {
    const r = this.renderer;
    r.setRenderTarget(this.sceneRT); r.clear(); r.render(scene, camera);
    // bright extract
    this.brightMat.uniforms.tDiffuse.value = this.sceneRT.texture; this._pass(this.brightMat, this.brightRT);
    // two ping-pong gaussian blur pairs for a soft, wide glow
    for (let i = 0; i < 2; i++) {
      this.blurMat.uniforms.uDir.value.set((i === 0 ? 1.0 : 0.55) / this._bw, 0); this.blurMat.uniforms.tDiffuse.value = this.brightRT.texture; this._pass(this.blurMat, this.blurA);
      this.blurMat.uniforms.uDir.value.set(0, (i === 0 ? 1.0 : 0.55) / this._bh); this.blurMat.uniforms.tDiffuse.value = this.blurA.texture; this._pass(this.blurMat, this.blurB);
      if (i === 0) continue;
    }
    this.compMat.uniforms.uTime.value += dt; this.compMat.uniforms.tScene.value = this.sceneRT.texture; this.compMat.uniforms.tBloom.value = this.blurB.texture;
    this._pass(this.compMat, null);
  }
}
