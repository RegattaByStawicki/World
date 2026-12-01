import * as THREE from 'three';

// Woda: proceduralne fale (suma kierunkowych fal + drobna zmarszczka), fresnel z kolorem nieba,
// odblask słońca, mgła zgodna ze sceną. Bez drugiego renderu odbić — lekkie także na telefonie.

export function buildWater(sunDir: THREE.Vector3, fog: THREE.FogExp2) {
  const uniforms = {
    uTime: { value: 0 },
    uSun: { value: sunDir.clone().normalize() },
    uSunColor: { value: new THREE.Color(1.0, 0.92, 0.78) },
    uDeep: { value: new THREE.Color(0x1d3a45) },
    uShallow: { value: new THREE.Color(0x3f6a6c) },
    uSkyHorizon: { value: new THREE.Color(0xc6d8e2) },
    uSkyZenith: { value: new THREE.Color(0x5d8fbf) },
    uFogColor: { value: fog.color },
    uFogDensity: { value: fog.density },
    uWind: { value: new THREE.Vector2(0.8, 0.6).normalize() },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      varying vec3 vWorld; varying float vDist;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vec4 mv = viewMatrix * w; vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform vec3 uSun; uniform vec3 uSunColor; uniform vec3 uDeep; uniform vec3 uShallow;
      uniform vec3 uSkyHorizon; uniform vec3 uSkyZenith; uniform vec3 uFogColor; uniform float uFogDensity; uniform vec2 uWind;
      varying vec3 vWorld; varying float vDist;
      // pochodne sumy fal -> normalna
      vec2 wave(vec2 p, vec2 d, float k, float a, float s) {
        float ph = dot(p, d) * k + uTime * s;
        return d * (a * k * cos(ph));
      }
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      void main() {
        vec2 p = vWorld.xz;
        // gradient z kilku oktaw szumu (bez regularnych wzorów), wygaszanie wysokich częstotliwości z odległością
        vec2 g = vec2(0.0);
        float amp = 0.9, freq = 0.06;
        vec2 drift = uWind * uTime;
        mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
        vec2 pp = p;
        for (int i = 0; i < 5; i++) {
          float fade = clamp(1.0 - vDist * freq / 28.0, 0.0, 1.0);
          vec2 q = pp * freq + drift * (0.35 + 0.25 * float(i)) * freq * 6.0;
          float e = 0.12;
          float n0 = noise(q), nx = noise(q + vec2(e, 0.0)), nz = noise(q + vec2(0.0, e));
          g += vec2(nx - n0, nz - n0) / e * amp * freq * fade;
          pp = rot * pp; amp *= 0.62; freq *= 2.07;
        }
        g += wave(p, uWind, 0.35, 0.05, 1.4) * clamp(1.0 - vDist / 600.0, 0.0, 1.0);
        g *= 1.1;
        vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 V = normalize(cameraPosition - vWorld);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 R = reflect(-V, N);
        vec3 sky = mix(uSkyHorizon, uSkyZenith, pow(clamp(R.y, 0.0, 1.0), 0.6));
        vec3 body = mix(uShallow, uDeep, clamp(0.35 + V.y * 0.6, 0.0, 1.0));
        float diff = max(dot(N, uSun), 0.0);
        vec3 col = mix(body * (0.55 + 0.45 * diff), sky, fres);
        vec3 H = normalize(uSun + V);
        float spec = pow(max(dot(N, H), 0.0), 380.0) * 6.0 + pow(max(dot(N, H), 0.0), 60.0) * 0.25;
        col += uSunColor * spec;
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
        col = mix(col, uFogColor, fogF);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const geo = new THREE.PlaneGeometry(30000, 30000, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -1;
  return { mesh, uniforms };
}
