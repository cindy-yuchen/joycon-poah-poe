import * as THREE from 'three';

/**
 * Clean natural warm honey-wood texture for the Flat Face (平面 / 阳面),
 * matching the crisp warm orange-wood underside in minimalist Jiaobei aesthetics.
 */
function createCleanWoodTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Smooth warm natural camphor/bamboo wood gradient
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#F0B36E');
  grad.addColorStop(0.5, '#E49B52');
  grad.addColorStop(1, '#D5863E');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Delicate, subtle woodgrain lines
  for (let i = 0; i < 120; i++) {
    const x = (i / 120) * size;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    for (let y = 0; y <= size; y += 20) {
      const wave = Math.sin(y * 0.015 + i * 0.3) * 4;
      ctx.lineTo(x + wave, y);
    }
    ctx.strokeStyle =
      i % 2 === 0 ? 'rgba(166, 92, 36, 0.09)' : 'rgba(255, 232, 195, 0.08)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Clean vivid vermilion lacquer texture for the Curved Dome (凸面 / 阴面).
 */
function createCleanVermilionTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.45,
    24,
    size * 0.5,
    size * 0.5,
    size * 0.68
  );
  grad.addColorStop(0, '#F03F2E');
  grad.addColorStop(0.6, '#DC2C1E');
  grad.addColorStop(1, '#B31C12');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Very fine subtle grain so it feels like real painted wood rather than flat plastic
  for (let i = 0; i < 90; i++) {
    const x = (i / 90) * size;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    for (let y = 0; y <= size; y += 24) {
      ctx.lineTo(x + Math.sin(y * 0.02 + i * 0.3) * 3, y);
    }
    ctx.strokeStyle = 'rgba(110, 12, 8, 0.05)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Builds a clean, sculptural crescent Moon Block (圣杯 / 筊杯) BufferGeometry:
 *   Group 0 -> Flat Face (+Y / 平面 / 阳面)
 *   Group 1 -> Curved Dome (-Y / 凸面 / 阴面)
 */
function buildMoonBlockGeometry(mirror = 1) {
  const segU = 56;
  const segV = 28;

  const halfLength = 1.48;
  const maxHalfWidth = 0.6;
  const maxDomeDepth = 0.62;
  const crescentBend = 0.56;
  const yCenterOffset = maxDomeDepth * 0.28;

  const positions = [];
  const uvs = [];
  const indicesFlat = [];
  const indicesDome = [];

  function evalPoint(u, v, isFlat) {
    const uSq = Math.min(1, u * u);
    const vSq = Math.min(1, v * v);
    const taper = Math.pow(Math.max(0, 1 - uSq), 0.52);

    const vMapped = v >= 0 ? v * 1.12 : v * 0.88;
    const centerX = mirror * (crescentBend * (1 - uSq) - crescentBend * 0.44);
    const x = centerX + mirror * (vMapped * maxHalfWidth * taper);
    const z = u * halfLength;

    let y;
    if (isFlat) {
      const edgeSoft = Math.pow(Math.max(0, (1 - uSq) * (1 - vSq)), 0.14);
      y = 0.022 * edgeSoft;
    } else {
      const dome = Math.pow(Math.max(0, 1 - uSq), 0.56) * Math.pow(Math.max(0, 1 - vSq), 0.6);
      y = -maxDomeDepth * dome;
    }

    return [x, y + yCenterOffset, z];
  }

  const stride = segV + 1;

  // Flat face (+Y)
  for (let iu = 0; iu <= segU; iu++) {
    const u = (iu / segU) * 2 - 1;
    for (let iv = 0; iv <= segV; iv++) {
      const v = (iv / segV) * 2 - 1;
      const [x, y, z] = evalPoint(u, v, true);
      positions.push(x, y, z);
      uvs.push(iv / segV, iu / segU);
    }
  }
  for (let iu = 0; iu < segU; iu++) {
    for (let iv = 0; iv < segV; iv++) {
      const a = iu * stride + iv;
      const b = (iu + 1) * stride + iv;
      const c = (iu + 1) * stride + (iv + 1);
      const d = iu * stride + (iv + 1);
      if (mirror > 0) {
        indicesFlat.push(a, b, c, a, c, d);
      } else {
        indicesFlat.push(a, c, b, a, d, c);
      }
    }
  }

  // Curved dome (-Y)
  const domeOffset = (segU + 1) * (segV + 1);
  for (let iu = 0; iu <= segU; iu++) {
    const u = (iu / segU) * 2 - 1;
    for (let iv = 0; iv <= segV; iv++) {
      const v = (iv / segV) * 2 - 1;
      const [x, y, z] = evalPoint(u, v, false);
      positions.push(x, y, z);
      uvs.push(iv / segV, iu / segU);
    }
  }
  for (let iu = 0; iu < segU; iu++) {
    for (let iv = 0; iv < segV; iv++) {
      const a = domeOffset + iu * stride + iv;
      const b = domeOffset + (iu + 1) * stride + iv;
      const c = domeOffset + (iu + 1) * stride + (iv + 1);
      const d = domeOffset + iu * stride + (iv + 1);
      if (mirror > 0) {
        indicesDome.push(a, c, b, a, d, c);
      } else {
        indicesDome.push(a, b, c, a, c, d);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex([...indicesFlat, ...indicesDome]);
  geometry.addGroup(0, indicesFlat.length, 0);
  geometry.addGroup(indicesFlat.length, indicesDome.length, 1);
  geometry.computeVertexNormals();
  return geometry;
}

const sharedWoodTex = createCleanWoodTexture();
const sharedRedTex = createCleanVermilionTexture();

export function createMoonBlockMesh(side = 'left') {
  const mirror = side === 'left' ? -1 : 1;
  const geometry = buildMoonBlockGeometry(mirror);

  const flatMat = new THREE.MeshPhysicalMaterial({
    map: sharedWoodTex,
    roughness: 0.48,
    metalness: 0.02,
    clearcoat: 0.12,
    clearcoatRoughness: 0.45,
  });

  const domeMat = new THREE.MeshPhysicalMaterial({
    map: sharedRedTex,
    roughness: 0.26,
    metalness: 0.04,
    clearcoat: 0.68,
    clearcoatRoughness: 0.2,
  });

  const mesh = new THREE.Mesh(geometry, [flatMat, domeMat]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const group = new THREE.Group();
  group.add(mesh);

  return { group, mesh };
}
