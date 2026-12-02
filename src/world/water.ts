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
    // odbicia w przestrzeni ekranu i prześwit dna (potok renderowania podaje kolor i głębię sceny)
    tScene: { value: null as THREE.Texture | null }, tDepth: { value: null as THREE.Texture | null },
    uRes: { value: new THREE.Vector2(1, 1) }, uNear: { value: 0.3 }, uFar: { value: 16000 },
    uProj: { value: new THREE.Matrix4() }, uView: { value: new THREE.Matrix4() }, uSSR: { value: 1 }, uHasDepth: { value: 0 },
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
      uniform sampler2D tScene; uniform sampler2D tDepth; uniform vec2 uRes; uniform float uNear; uniform float uFar;
      uniform mat4 uProj; uniform mat4 uView; uniform float uSSR; uniform float uHasDepth;
      varying vec3 vWorld; varying float vDist;
      float linDepth(vec2 uv) {
        float d = texture2D(tDepth, uv).x * 2.0 - 1.0;
        return 2.0 * uNear * uFar / (uFar + uNear - d * (uFar - uNear));
      }
      // rzut punktu swiata: xy = uv ekranu, z = glebokosc w ukladzie kamery
      vec3 proj(vec3 p) {
        vec4 v = uView * vec4(p, 1.0); vec4 c = uProj * v;
        return vec3(c.xy / c.w * 0.5 + 0.5, -v.z);
      }
      // pochodne sumy fal -> normalna
      vec2 wave(vec2 p, vec2 d, float k, float a, float s) {
        float ph = dot(p, d) * k + uTime * s;
        return d * (a * k * cos(ph));
      }
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      void main() {
        vec2 suv = gl_FragCoord.xy / uRes;
        float sceneZ = uHasDepth > 0.5 ? linDepth(suv) : 1e6;
        // reczny test glebokosci: lad/obiekty nad woda zaslaniaja wode
        if (sceneZ < vDist - 0.02) discard;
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
        // odbicie w przestrzeni ekranu: marsz promienia od powierzchni wody
        vec3 refl = sky; float hitA = 0.0;
        if (uSSR > 0.5 && uHasDepth > 0.5 && vDist < 2500.0) {
          vec3 Rr = normalize(vec3(R.x, max(R.y, 0.02), R.z));
          float t = 0.6 + vDist * 0.004, prevT = 0.0;
          for (int i = 0; i < 40; i++) {
            vec3 q = vWorld + Rr * t;
            vec3 s = proj(q);
            if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0 || s.z < 0.0) break;
            float z = linDepth(s.xy);
            float dz = s.z - z;
            if (dz > 0.0 && dz < 2.0 + t * 0.08) {
              // dokladniej: polowienie miedzy poprzednim a obecnym krokiem
              float a = prevT, b = t;
              for (int k = 0; k < 5; k++) { float m = 0.5 * (a + b); vec3 sm = proj(vWorld + Rr * m); if (sm.z - linDepth(sm.xy) > 0.0) b = m; else a = m; }
              vec3 sh = proj(vWorld + Rr * b);
              vec2 e = smoothstep(0.0, 0.08, sh.xy) * smoothstep(0.0, 0.08, 1.0 - sh.xy);
              hitA = e.x * e.y * (1.0 - float(i) / 40.0);
              refl = mix(sky, texture2D(tScene, sh.xy).rgb, hitA);
              break;
            }
            prevT = t; t *= 1.16; t += 0.4;
          }
        }
        vec3 body = mix(uShallow, uDeep, clamp(0.35 + V.y * 0.6, 0.0, 1.0));
        float diff = max(dot(N, uSun), 0.0);
        // prześwit: plytka woda pokazuje dno (zalamane), glebsza — kolor wody
        float thick = uHasDepth > 0.5 ? max(sceneZ - vDist, 0.0) : 100.0;
        vec3 under = texture2D(tScene, clamp(suv + N.xz * 0.012 * min(thick, 3.0), 0.001, 0.999)).rgb;
        float absorb = 1.0 - exp(-thick * 0.55);
        vec3 bodyC = mix(under * vec3(0.55, 0.68, 0.62), body * (0.55 + 0.45 * diff), clamp(absorb, 0.0, 1.0));
        float fr2 = mix(fres, max(fres, 0.25), hitA);
        vec3 col = mix(bodyC, refl, fr2);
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
