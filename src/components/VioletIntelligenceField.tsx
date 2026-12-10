'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

function StaticVioletFallback() {
  return (
    <svg
      viewBox="0 0 1200 720"
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid slice"
      role="img"
      aria-label="Decorative Foxy holographic kitsune mask and transaction network topology"
      style={{ display: 'block', width: '100%', height: '100%' }}
    >
      <defs>
        <radialGradient id="violetFieldGlow" cx="68%" cy="46%" r="54%">
          <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.38" />
          <stop offset="38%" stopColor="#2a114b" stopOpacity="0.42" />
          <stop offset="100%" stopColor="#090611" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="maskFacetGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#2a114b" stopOpacity="0.92" />
          <stop offset="55%" stopColor="#171025" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#0b0715" stopOpacity="0.98" />
        </linearGradient>
      </defs>
      <rect width="1200" height="720" fill="#090611" />
      <rect width="1200" height="720" fill="url(#violetFieldGlow)" />
      <g transform="translate(835, 345)">
        <circle r="245" fill="none" stroke="rgba(167,139,250,0.14)" strokeWidth="1" strokeDasharray="4 8" />
        <ellipse rx="232" ry="96" transform="rotate(-18)" fill="none" stroke="rgba(139,92,246,0.34)" strokeWidth="1.15" />
        <ellipse rx="205" ry="74" transform="rotate(24)" fill="none" stroke="rgba(34,211,238,0.24)" strokeWidth="1" />
        <g stroke="rgba(167,139,250,0.28)" strokeWidth="1">
          <path d="M 0 0 Q -105 -120 -195 -105" fill="none" />
          <path d="M 0 0 Q 115 -118 205 -78" fill="none" />
          <path d="M 0 0 Q 118 90 175 138" fill="none" />
          <path d="M 0 0 Q -110 95 -168 134" fill="none" />
          <line x1="-195" y1="-105" x2="205" y2="-78" strokeDasharray="3 6" />
          <line x1="205" y1="-78" x2="175" y2="138" strokeDasharray="3 6" />
        </g>
        {/* Sculpted Geometric Foxy Kitsune Mask */}
        <polygon
          points="-94,-118 -34,-62 0,-74 34,-62 94,-118 78,-12 104,22 0,116 -104,22 -78,-12"
          fill="url(#maskFacetGrad)"
          stroke="#a78bfa"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <polyline
          points="-78,-12 0,16 78,-12"
          fill="none"
          stroke="rgba(196,181,253,0.45)"
          strokeWidth="1.1"
        />
        <polyline
          points="-34,-62 0,16 34,-62"
          fill="none"
          stroke="rgba(139,92,246,0.55)"
          strokeWidth="1.1"
        />
        <line x1="0" y1="-74" x2="0" y2="116" stroke="rgba(196,181,253,0.35)" strokeWidth="1" />
        {/* Kitsune slit eyes */}
        <polygon points="-58,-12 -22,-2 -34,12 -64,2" fill="#22d3ee" opacity="0.88" />
        <polygon points="58,-12 22,-2 34,12 64,2" fill="#22d3ee" opacity="0.88" />
        {/* Whisker markings */}
        <path d="M -86,28 L -46,38 M -78,46 L -44,52" stroke="#8b5cf6" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M 86,28 L 46,38 M 78,46 L 44,52" stroke="#8b5cf6" strokeWidth="1.6" strokeLinecap="round" />
        {/* Network satellite nodes */}
        <circle cx="-195" cy="-105" r="5.5" fill="#171025" stroke="#a78bfa" strokeWidth="1.6" />
        <circle cx="205" cy="-78" r="5.5" fill="#171025" stroke="#22d3ee" strokeWidth="1.6" />
        <circle cx="175" cy="138" r="5.5" fill="#171025" stroke="#34d399" strokeWidth="1.6" />
        <circle cx="-168" cy="134" r="5" fill="#171025" stroke="#c4b5fd" strokeWidth="1.5" />
      </g>
    </svg>
  );
}

const BACKDROP_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BACKDROP_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec2 uPointer;
  uniform float uMobile;
  uniform float uWarp;
  varying vec2 vUv;

  void main() {
    vec2 center = mix(vec2(0.68, 0.49), vec2(0.50, 0.41), uMobile) + uPointer * 0.032;
    vec2 d = vUv - center;
    d.x *= mix(1.42, 0.9, uMobile);
    float dist = length(d);

    float aura = exp(-dist * 2.85) * (0.42 + uWarp * 0.18);
    float innerHalo = exp(-dist * 5.6) * (0.28 + uWarp * 0.22);
    float pulse = 0.92 + 0.08 * sin(uTime * 0.95 - dist * 4.8);

    // Subtle forensic meridian horizon
    float gridMask = smoothstep(0.72, 0.04, vUv.y) * smoothstep(0.96, 0.22, dist);
    vec2 gridUv = vec2((vUv.x - 0.5) / max(0.18, 0.95 - vUv.y), 1.0 / max(0.12, 0.95 - vUv.y));
    vec2 gridCell = abs(fract(gridUv * 3.4 - vec2(0.0, uTime * 0.08)) - 0.5);
    float line = 1.0 - smoothstep(0.01, 0.038, min(gridCell.x, gridCell.y));

    vec3 colVoid = vec3(0.035, 0.024, 0.067);     // #090611
    vec3 colDeep = vec3(0.165, 0.067, 0.294);     // #2A114B
    vec3 colPrimary = vec3(0.545, 0.361, 0.965);  // #8B5CF6
    vec3 colCyan = vec3(0.133, 0.827, 0.933);     // #22D3EE

    vec3 color = colVoid;
    color += colDeep * aura * 1.55;
    color += colPrimary * innerHalo * pulse;
    color += mix(colPrimary, colCyan, 0.28) * line * gridMask * 0.075;

    gl_FragColor = vec4(color, 1.0);
  }
`;

const HOLO_VERT = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;
  void main() {
    vLocalPos = position;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    vNormalView = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const HOLO_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uWarp;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;

  void main() {
    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewPos);
    float fresnel = pow(1.0 - abs(dot(N, V)), 2.05);
    float scanWave = smoothstep(0.55, 1.0, sin(vLocalPos.y * 9.5 - uTime * 2.6) * 0.5 + 0.5);
    float fineLines = 0.9 + 0.1 * sin(vLocalPos.y * 42.0 - uTime * 4.0);

    vec3 core = vec3(0.085, 0.055, 0.155);     // Deep obsidian-violet
    vec3 edge = vec3(0.585, 0.405, 0.985);     // Vivid Violet
    vec3 highlight = vec3(0.840, 0.790, 0.996);// Bright Lavender Rim
    vec3 cyan = vec3(0.133, 0.827, 0.933);     // #22D3EE

    vec3 col = mix(core, edge, fresnel * 0.98);
    col += highlight * pow(fresnel, 2.75) * (0.78 + uWarp * 0.45) * fineLines;
    col += mix(edge, cyan, 0.44) * scanWave * 0.20;

    gl_FragColor = vec4(col, 0.94);
  }
`;

const PARTICLE_VERT = /* glsl */ `
  attribute float aScale;
  attribute float aPhase;
  uniform float uTime;
  uniform float uPixelRatio;
  varying float vAlpha;
  varying float vPhase;

  void main() {
    vec3 pos = position;
    pos.y += mod(uTime * 0.18 + aPhase * 0.6, 5.2) - 2.6;
    pos.x += cos(uTime * 0.45 + aPhase * 1.4) * 0.11;
    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = aScale * uPixelRatio * (126.0 / max(1.0, -mvPosition.z));
    float fadeEdge = 1.0 - smoothstep(1.9, 2.6, abs(pos.y));
    vAlpha = (0.32 + 0.58 * (0.5 + 0.5 * sin(uTime * 1.6 + aPhase))) * fadeEdge;
    vPhase = aPhase;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const PARTICLE_FRAG = /* glsl */ `
  varying float vAlpha;
  varying float vPhase;
  void main() {
    float dist = length(gl_PointCoord - vec2(0.5));
    if (dist > 0.5) discard;
    float glow = pow(1.0 - dist * 2.0, 2.25);
    vec3 violet = vec3(0.655, 0.545, 0.980);
    vec3 cyan = vec3(0.133, 0.827, 0.933);
    vec3 emerald = vec3(0.204, 0.827, 0.600);
    vec3 col = mix(violet, cyan, step(4.5, mod(vPhase, 6.283)));
    col = mix(col, emerald, step(5.85, mod(vPhase, 6.283)));
    gl_FragColor = vec4(col, glow * vAlpha);
  }
`;

/**
 * Constructs a faceted 3D Kitsune (Foxy) holographic mask with swept pointed ears,
 * angular brow plates, recessed eye sockets, and tapered muzzle planes.
 */
function buildFoxyMaskGeometry(): THREE.BufferGeometry {
  // Key symmetric anchor points (X mirrored, Y vertical, Z forward depth)
  const v = {
    foreheadTop: [0, 0.82, 0.24],
    foreheadMid: [0, 0.46, 0.46],
    bridgeTop: [0, 0.18, 0.58],
    snoutTip: [0, -0.58, 0.82],
    chinTip: [0, -1.04, 0.46],

    browL: [-0.52, 0.48, 0.36],
    browR: [0.52, 0.48, 0.36],

    templeL: [-0.94, 0.54, 0.04],
    templeR: [0.94, 0.54, 0.04],

    earTipL: [-1.18, 1.68, -0.22],
    earTipR: [1.18, 1.68, -0.22],
    earInnerL: [-0.46, 0.84, 0.14],
    earInnerR: [0.46, 0.84, 0.14],
    earBackL: [-0.98, 0.72, -0.34],
    earBackR: [0.98, 0.72, -0.34],

    cheekHighL: [-1.06, 0.04, 0.12],
    cheekHighR: [1.06, 0.04, 0.12],
    cheekLowL: [-0.82, -0.44, 0.24],
    cheekLowR: [0.82, -0.44, 0.24],

    jawL: [-0.44, -0.82, 0.34],
    jawR: [0.44, -0.82, 0.34],

    socketInnerL: [-0.24, 0.12, 0.48],
    socketInnerR: [0.24, 0.12, 0.48],
    socketOuterL: [-0.74, 0.24, 0.28],
    socketOuterR: [0.74, 0.24, 0.28],

    backCrown: [0, 0.58, -0.44],
    backBase: [0, -0.68, -0.36],
  } as const;

  const positions: number[] = [];
  const pushTri = (a: readonly number[], b: readonly number[], c: readonly number[]) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  // Central forehead & crown plates
  pushTri(v.foreheadTop, v.earInnerL, v.foreheadMid);
  pushTri(v.foreheadTop, v.foreheadMid, v.earInnerR);
  pushTri(v.earInnerL, v.browL, v.foreheadMid);
  pushTri(v.earInnerR, v.foreheadMid, v.browR);
  pushTri(v.foreheadMid, v.browL, v.bridgeTop);
  pushTri(v.foreheadMid, v.bridgeTop, v.browR);

  // Swept Fox Ears (front + inner bevel + back depth)
  pushTri(v.earTipL, v.templeL, v.earInnerL);
  pushTri(v.earTipL, v.earInnerL, v.earBackL);
  pushTri(v.earTipL, v.earBackL, v.templeL);
  pushTri(v.earInnerL, v.templeL, v.browL);

  pushTri(v.earTipR, v.earInnerR, v.templeR);
  pushTri(v.earTipR, v.earBackR, v.earInnerR);
  pushTri(v.earTipR, v.templeR, v.earBackR);
  pushTri(v.earInnerR, v.browR, v.templeR);

  // Brow ridges & eye-socket framing
  pushTri(v.browL, v.templeL, v.socketOuterL);
  pushTri(v.browL, v.socketOuterL, v.socketInnerL);
  pushTri(v.browL, v.socketInnerL, v.bridgeTop);

  pushTri(v.browR, v.socketOuterR, v.templeR);
  pushTri(v.browR, v.socketInnerR, v.socketOuterR);
  pushTri(v.browR, v.bridgeTop, v.socketInnerR);

  // Cheeks & lower orbital planes
  pushTri(v.templeL, v.cheekHighL, v.socketOuterL);
  pushTri(v.socketOuterL, v.cheekHighL, v.cheekLowL);
  pushTri(v.socketOuterL, v.cheekLowL, v.socketInnerL);
  pushTri(v.socketInnerL, v.cheekLowL, v.snoutTip);
  pushTri(v.bridgeTop, v.socketInnerL, v.snoutTip);

  pushTri(v.templeR, v.socketOuterR, v.cheekHighR);
  pushTri(v.socketOuterR, v.cheekLowR, v.cheekHighR);
  pushTri(v.socketOuterR, v.socketInnerR, v.cheekLowR);
  pushTri(v.socketInnerR, v.snoutTip, v.cheekLowR);
  pushTri(v.bridgeTop, v.snoutTip, v.socketInnerR);

  // Tapered muzzle & lower jaw facets
  pushTri(v.cheekLowL, v.jawL, v.snoutTip);
  pushTri(v.jawL, v.chinTip, v.snoutTip);
  pushTri(v.cheekLowR, v.snoutTip, v.jawR);
  pushTri(v.jawR, v.snoutTip, v.chinTip);

  // Rear structural shell so mask reads cleanly from any orbit angle
  pushTri(v.foreheadTop, v.backCrown, v.earInnerL);
  pushTri(v.foreheadTop, v.earInnerR, v.backCrown);
  pushTri(v.earInnerL, v.backCrown, v.earBackL);
  pushTri(v.earInnerR, v.earBackR, v.backCrown);
  pushTri(v.templeL, v.backCrown, v.cheekHighL);
  pushTri(v.templeR, v.cheekHighR, v.backCrown);
  pushTri(v.cheekHighL, v.backCrown, v.backBase);
  pushTri(v.cheekHighL, v.backBase, v.cheekLowL);
  pushTri(v.cheekHighR, v.backBase, v.backCrown);
  pushTri(v.cheekHighR, v.cheekLowR, v.backBase);
  pushTri(v.cheekLowL, v.backBase, v.jawL);
  pushTri(v.jawL, v.backBase, v.chinTip);
  pushTri(v.cheekLowR, v.jawR, v.backBase);
  pushTri(v.jawR, v.chinTip, v.backBase);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

type PacketCurve = {
  curve: THREE.QuadraticBezierCurve3;
  speed: number;
  phase: number;
  mesh: THREE.Mesh;
};

export function VioletIntelligenceField({ activeTransition = false }: { activeTransition?: boolean }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const transitionRef = useRef(activeTransition);
  transitionRef.current = activeTransition;

  const [fallbackMode, setFallbackMode] = useState(false);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const isLowPower =
      (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4) ||
      window.innerWidth < 768;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isLowPower,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setFallbackMode(true);
      return;
    }

    const rect = container.getBoundingClientRect();
    const width = Math.max(320, Math.round(rect.width));
    const height = Math.max(260, Math.round(rect.height));
    const pixelRatio = Math.min(window.devicePixelRatio || 1, isLowPower ? 1.25 : 1.75);

    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    renderer.setClearColor(0x090611, 1);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 0.08, 9.2);

    // 1. Volumetric Backdrop Shader
    const backdropGeo = new THREE.PlaneGeometry(2, 2);
    const backdropUniforms = {
      uTime: { value: 0 },
      uPointer: { value: new THREE.Vector2(0, 0) },
      uMobile: { value: width < 960 ? 1.0 : 0.0 },
      uWarp: { value: 0 },
    };
    const backdropMat = new THREE.ShaderMaterial({
      vertexShader: BACKDROP_VERT,
      fragmentShader: BACKDROP_FRAG,
      uniforms: backdropUniforms,
      depthWrite: false,
      depthTest: false,
    });
    const backdropMesh = new THREE.Mesh(backdropGeo, backdropMat);
    backdropMesh.frustumCulled = false;
    backdropMesh.renderOrder = -10;
    scene.add(backdropMesh);

    // 2. Master Sculpture Group (right-of-center on desktop)
    const sculptureGroup = new THREE.Group();
    const updateAnchorPosition = (w: number) => {
      const mobile = w < 960;
      const midDesktop = w >= 960 && w < 1260;
      backdropUniforms.uMobile.value = mobile ? 1.0 : 0.0;
      sculptureGroup.position.set(mobile ? 0 : midDesktop ? 2.55 : 2.25, mobile ? 0.52 : 0.06, mobile ? -1.5 : 0);
      sculptureGroup.scale.setScalar(mobile ? 0.82 : midDesktop ? 0.95 : 1.05);
    };
    updateAnchorPosition(width);
    scene.add(sculptureGroup);

    // Studio Lighting
    const ambient = new THREE.AmbientLight(0xc4b5fd, 0.5);
    const violetKey = new THREE.PointLight(0x8b5cf6, 28, 28);
    violetKey.position.set(4.6, 3.6, 5.4);
    const cyanRim = new THREE.PointLight(0x22d3ee, 14, 24);
    cyanRim.position.set(-4.2, -2.4, 3.6);
    scene.add(ambient, violetKey, cyanRim);

    // 3. Foxy Holographic Kitsune Mask Centerpiece
    const foxyPivot = new THREE.Group();
    sculptureGroup.add(foxyPivot);

    const maskGeo = buildFoxyMaskGeometry();
    const holoUniforms = {
      uTime: { value: 0 },
      uWarp: { value: 0 },
    };
    const maskMat = new THREE.ShaderMaterial({
      vertexShader: HOLO_VERT,
      fragmentShader: HOLO_FRAG,
      uniforms: holoUniforms,
      transparent: true,
      side: THREE.DoubleSide,
    });
    const maskMesh = new THREE.Mesh(maskGeo, maskMat);
    foxyPivot.add(maskMesh);

    const maskEdgeGeo = new THREE.EdgesGeometry(maskGeo, 14);
    const maskEdgeMat = new THREE.LineBasicMaterial({
      color: 0xc4b5fd,
      transparent: true,
      opacity: 0.72,
    });
    const maskEdges = new THREE.LineSegments(maskEdgeGeo, maskEdgeMat);
    maskEdges.scale.setScalar(1.004);
    foxyPivot.add(maskEdges);

    // Glowing Kitsune Slit Eyes
    const eyeShape = new THREE.Shape();
    eyeShape.moveTo(0, 0);
    eyeShape.lineTo(0.32, 0.09);
    eyeShape.lineTo(0.24, -0.05);
    eyeShape.lineTo(-0.04, -0.08);
    eyeShape.closePath();
    const eyeGeo = new THREE.ShapeGeometry(eyeShape);
    const eyeMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.94,
    });

    const eyeLeft = new THREE.Mesh(eyeGeo, eyeMat);
    eyeLeft.position.set(-0.56, 0.14, 0.44);
    eyeLeft.rotation.set(0.06, -0.34, -0.2);

    const eyeRight = new THREE.Mesh(eyeGeo, eyeMat);
    eyeRight.position.set(0.56, 0.14, 0.44);
    eyeRight.scale.x = -1;
    eyeRight.rotation.set(0.06, 0.34, 0.2);

    // Kitsune Cheek Whisker Accents & Forehead Diamond Crest
    const accentPoints = [
      // Left whiskers
      -0.84, -0.14, 0.30, -0.44, -0.22, 0.56,
      -0.78, -0.31, 0.32, -0.42, -0.37, 0.55,
      // Right whiskers
      0.84, -0.14, 0.30, 0.44, -0.22, 0.56,
      0.78, -0.31, 0.32, 0.42, -0.37, 0.55,
      // Forehead crest lines
      -0.16, 0.60, 0.44, 0, 0.74, 0.36,
      0.16, 0.60, 0.44, 0, 0.74, 0.36,
    ];
    const accentGeo = new THREE.BufferGeometry();
    accentGeo.setAttribute('position', new THREE.Float32BufferAttribute(accentPoints, 3));
    const accentMat = new THREE.LineBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.85,
    });
    const accentLines = new THREE.LineSegments(accentGeo, accentMat);
    foxyPivot.add(eyeLeft, eyeRight, accentLines);

    // 4. Precision Forensic Astrolabe Rings
    const ringSegments = isLowPower ? 72 : 128;
    const ringGeoA = new THREE.TorusGeometry(2.38, 0.011, 8, ringSegments);
    const ringMatA = new THREE.MeshBasicMaterial({ color: 0x8b5cf6, transparent: true, opacity: 0.42 });
    const ringA = new THREE.Mesh(ringGeoA, ringMatA);
    ringA.rotation.set(Math.PI * 0.38, Math.PI * 0.12, 0);

    const ringGeoB = new THREE.TorusGeometry(3.04, 0.008, 8, ringSegments);
    const ringMatB = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.24 });
    const ringB = new THREE.Mesh(ringGeoB, ringMatB);
    ringB.rotation.set(-Math.PI * 0.28, -Math.PI * 0.16, Math.PI * 0.22);

    sculptureGroup.add(ringA, ringB);

    // 5. Original Transaction-Network Trace Field (Curved Bezier Paths + Flowing Photon Packets)
    const networkGroup = new THREE.Group();
    sculptureGroup.add(networkGroup);

    const nodeCount = isLowPower ? 20 : 32;
    const nodeGeo = new THREE.OctahedronGeometry(0.082, 0);
    const matVioletNode = new THREE.MeshStandardMaterial({
      color: 0x8b5cf6,
      emissive: 0x2a114b,
      emissiveIntensity: 0.95,
      metalness: 0.72,
      roughness: 0.22,
    });
    const matCyanNode = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x0e4959,
      emissiveIntensity: 0.9,
      metalness: 0.68,
      roughness: 0.22,
    });
    const matEmeraldNode = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x0d4434,
      emissiveIntensity: 0.85,
      metalness: 0.65,
      roughness: 0.26,
    });

    const nodePositions: THREE.Vector3[] = [];
    const packetGeo = new THREE.SphereGeometry(0.044, 10, 10);
    const packetMatCyan = new THREE.MeshBasicMaterial({ color: 0x67e8f9 });
    const packetMatViolet = new THREE.MeshBasicMaterial({ color: 0xede9fe });

    const curveGeometries: THREE.BufferGeometry[] = [];
    const packets: PacketCurve[] = [];

    for (let i = 0; i < nodeCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / nodeCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const r = 2.05 + (i % 4) * 0.44;
      const v = new THREE.Vector3(
        r * Math.sin(phi) * Math.cos(theta),
        r * Math.cos(phi) * 0.84,
        r * Math.sin(phi) * Math.sin(theta) * 0.85 - 0.35,
      );
      nodePositions.push(v);

      const nodeMat = i % 7 === 0 ? matEmeraldNode : i % 3 === 0 ? matCyanNode : matVioletNode;
      const nodeMesh = new THREE.Mesh(nodeGeo, nodeMat);
      nodeMesh.position.copy(v);
      nodeMesh.scale.setScalar(i % 4 === 0 ? 1.18 : 0.86);
      networkGroup.add(nodeMesh);
    }

    const traceMatViolet = new THREE.LineBasicMaterial({ color: 0x8b5cf6, transparent: true, opacity: 0.24 });
    const traceMatCyan = new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.22 });

    const traceCount = isLowPower ? 14 : 24;
    for (let i = 0; i < traceCount; i++) {
      const a = nodePositions[i % nodePositions.length];
      const b = nodePositions[(i * 7 + 5) % nodePositions.length];
      const mid = a
        .clone()
        .add(b)
        .multiplyScalar(0.5)
        .normalize()
        .multiplyScalar(2.4 + (i % 3) * 0.35);
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const pts = curve.getPoints(22);
      const cGeo = new THREE.BufferGeometry().setFromPoints(pts);
      curveGeometries.push(cGeo);
      const line = new THREE.Line(cGeo, i % 3 === 0 ? traceMatCyan : traceMatViolet);
      networkGroup.add(line);

      if (i % 2 === 0) {
        const packetMesh = new THREE.Mesh(packetGeo, i % 4 === 0 ? packetMatCyan : packetMatViolet);
        networkGroup.add(packetMesh);
        packets.push({
          curve,
          speed: 0.22 + (i % 5) * 0.055,
          phase: (i * 0.37) % 1,
          mesh: packetMesh,
        });
      }
    }

    // 6. Rising Violet/Cyan Ember Wisps (GLSL Additive Particles)
    const particleCount = isLowPower ? 85 : 190;
    const pPositions = new Float32Array(particleCount * 3);
    const pScales = new Float32Array(particleCount);
    const pPhases = new Float32Array(particleCount);
    for (let i = 0; i < particleCount; i++) {
      const angle = i * 2.39996;
      const rad = 1.65 + ((i * 23) % 100) / 30;
      pPositions[i * 3] = Math.cos(angle) * rad;
      pPositions[i * 3 + 1] = 0;
      pPositions[i * 3 + 2] = Math.sin(angle) * rad * 0.78;
      pScales[i] = 0.75 + ((i * 13) % 10) * 0.14;
      pPhases[i] = (i * 0.53) % (Math.PI * 2);
    }

    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    particleGeo.setAttribute('aScale', new THREE.BufferAttribute(pScales, 1));
    particleGeo.setAttribute('aPhase', new THREE.BufferAttribute(pPhases, 1));

    const particleUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
    };
    const particleMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      uniforms: particleUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const particles = new THREE.Points(particleGeo, particleMat);
    sculptureGroup.add(particles);

    // Pointer tracking
    let pointerX = 0;
    let pointerY = 0;
    const onPointerMove = (e: PointerEvent) => {
      const b = container.getBoundingClientRect();
      if (!b.width || !b.height) return;
      pointerX = ((e.clientX - b.left) / b.width - 0.5) * 2;
      pointerY = ((e.clientY - b.top) / b.height - 0.5) * 2;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    let isVisible = !document.hidden;
    const obs = new IntersectionObserver(
      entries => {
        isVisible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.04 },
    );
    obs.observe(container);

    const onVisChange = () => {
      isVisible = !document.hidden;
    };
    document.addEventListener('visibilitychange', onVisChange);

    const resizeObserver = new ResizeObserver(entries => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(300, Math.round(entry.contentRect.width));
      const h = Math.max(240, Math.round(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      updateAnchorPosition(w);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let warpLevel = 0;
    const packetPos = new THREE.Vector3();

    const positionPackets = (t: number) => {
      for (const p of packets) {
        const u = (p.phase + t * p.speed) % 1;
        p.curve.getPoint(u, packetPos);
        p.mesh.position.copy(packetPos);
      }
    };

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (!reducedMotion && isVisible) {
        const targetWarp = transitionRef.current ? 1.0 : 0.0;
        warpLevel += (targetWarp - warpLevel) * Math.min(1, dt * 4.5);
        const speed = 1.0 + warpLevel * 2.6;
        elapsed += dt * speed;

        backdropUniforms.uTime.value = elapsed;
        backdropUniforms.uWarp.value = warpLevel;
        holoUniforms.uTime.value = elapsed;
        holoUniforms.uWarp.value = warpLevel;
        particleUniforms.uTime.value = elapsed;

        backdropUniforms.uPointer.value.x += (pointerX - backdropUniforms.uPointer.value.x) * 0.05;
        backdropUniforms.uPointer.value.y += (-pointerY - backdropUniforms.uPointer.value.y) * 0.05;

        // Gentle floating + pointer-guided gaze on the Kitsune mask
        foxyPivot.position.y = Math.sin(elapsed * 1.1) * 0.09;
        const targetMaskRotY = -0.22 + pointerX * 0.28 + Math.sin(elapsed * 0.48) * 0.14;
        const targetMaskRotX = pointerY * 0.16 + Math.cos(elapsed * 0.42) * 0.05;
        foxyPivot.rotation.y += (targetMaskRotY - foxyPivot.rotation.y) * 0.06;
        foxyPivot.rotation.x += (targetMaskRotX - foxyPivot.rotation.x) * 0.06;

        networkGroup.rotation.y += dt * 0.11 * speed;
        ringA.rotation.z += dt * 0.14 * speed;
        ringB.rotation.z -= dt * 0.10 * speed;

        positionPackets(elapsed);

        const targetCamZ = 9.2 - warpLevel * 1.35;
        camera.position.z += (targetCamZ - camera.position.z) * 0.08;
        camera.position.x += (pointerX * 0.28 - camera.position.x) * 0.04;
        camera.position.y += (-pointerY * 0.16 + 0.08 - camera.position.y) * 0.04;
        camera.lookAt(0, 0, 0);
      }

      renderer.render(scene, camera);
      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    if (reducedMotion) {
      foxyPivot.rotation.set(0.05, -0.22, 0);
      networkGroup.rotation.set(0.12, 0.35, 0);
      positionPackets(0.35);
      renderer.render(scene, camera);
    } else {
      rafId = window.requestAnimationFrame(renderFrame);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', onVisChange);
      obs.disconnect();
      resizeObserver.disconnect();

      backdropGeo.dispose();
      backdropMat.dispose();
      maskGeo.dispose();
      maskMat.dispose();
      maskEdgeGeo.dispose();
      maskEdgeMat.dispose();
      eyeGeo.dispose();
      eyeMat.dispose();
      accentGeo.dispose();
      accentMat.dispose();
      ringGeoA.dispose();
      ringMatA.dispose();
      ringGeoB.dispose();
      ringMatB.dispose();
      nodeGeo.dispose();
      matVioletNode.dispose();
      matCyanNode.dispose();
      matEmeraldNode.dispose();
      packetGeo.dispose();
      packetMatCyan.dispose();
      packetMatViolet.dispose();
      traceMatViolet.dispose();
      traceMatCyan.dispose();
      for (const geo of curveGeometries) geo.dispose();
      particleGeo.dispose();
      particleMat.dispose();

      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (fallbackMode) {
    return <StaticVioletFallback />;
  }

  return (
    <div
      ref={hostRef}
      style={{ width: '100%', height: '100%' }}
      aria-label="Interactive 3D Foxy holographic mask and transaction network topology"
    />
  );
}
