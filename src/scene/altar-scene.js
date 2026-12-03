import * as THREE from 'three';
import { createMoonBlockMesh } from './moon-block.js';

/**
 * Minimalist dark-matte 3D stage displaying ONLY the twin crescent moon blocks (圣杯).
 * Pure dark background, clean soft studio lighting, real-time 360° Joy-Con orientation,
 * and smooth physics toss simulation.
 */
export class AltarScene {
  constructor(canvas, containerEl) {
    this.canvas = canvas;
    this.containerEl = containerEl;
    this.scene = new THREE.Scene();

    const { width, height } = this._getViewportSize();
    this.camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 50);
    this.cameraYaw = 0;
    this.cameraPitch = 0.52;
    this.cameraDist = 9.0;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this._setupLights();
    this._setupInvisibleShadowCatcher();
    this._setupBlocks();
    this._setupPointerOrbit();

    this.blockState = {
      left: {
        connected: false,
        targetQ: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.18, 0.22, 0.08)),
        targetPos: new THREE.Vector3(-1.18, 0.85, 0),
        currentPos: new THREE.Vector3(-1.18, 0.85, 0),
        shakeEnergy: 0,
      },
      right: {
        connected: false,
        targetQ: new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.18, -0.22, Math.PI - 0.08)),
        targetPos: new THREE.Vector3(1.18, 0.85, 0),
        currentPos: new THREE.Vector3(1.18, 0.85, 0),
        shakeEnergy: 0,
      },
    };

    this.simToss = null;
    this.isSettledOnFloor = false;

    this._clock = new THREE.Clock();
    this._raf = null;
    this._onResize = this._handleResize.bind(this);
    window.addEventListener('resize', this._onResize);
  }

  _getViewportSize() {
    const rect = this.containerEl?.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect?.width || window.innerWidth));
    const height = Math.max(1, Math.floor(rect?.height || window.innerHeight));
    return { width, height };
  }

  _setupLights() {
    // Clean neutral studio lighting so vermilion red & warm wood pop cleanly on dark matte bg
    const ambient = new THREE.AmbientLight(0xffffff, 0.72);
    this.scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0xfff5e8, 0x261d1a, 0.65);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff4e6, 1.9);
    key.position.set(2.2, 8.5, 4.5);
    key.castShadow = true;
    key.shadow.mapSize.width = 1024;
    key.shadow.mapSize.height = 1024;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 20;
    key.shadow.camera.left = -5;
    key.shadow.camera.right = 5;
    key.shadow.camera.top = 5;
    key.shadow.camera.bottom = -5;
    key.shadow.radius = 4;
    this.scene.add(key);

    // Subtle cool-neutral fill from bottom-front so upside-down flat wood face stays crisp
    const fill = new THREE.DirectionalLight(0xffe8d4, 0.75);
    fill.position.set(-3.5, 3.0, 5.0);
    this.scene.add(fill);

    // Soft rim highlight from back
    const rim = new THREE.DirectionalLight(0xffcbb0, 0.55);
    rim.position.set(0, 4.0, -5.5);
    this.scene.add(rim);
  }

  _setupInvisibleShadowCatcher() {
    // Completely transparent floor that only catches a subtle soft shadow beneath the blocks
    const floorGeo = new THREE.PlaneGeometry(16, 16);
    const floorMat = new THREE.ShadowMaterial({ opacity: 0.34 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.receiveShadow = true;
    this.scene.add(floor);
  }

  _setupBlocks() {
    this.blocks = {
      left: createMoonBlockMesh('left'),
      right: createMoonBlockMesh('right'),
    };
    this.blocks.left.group.position.set(-1.18, 0.85, 0);
    this.blocks.right.group.position.set(1.18, 0.85, 0);
    this.blocks.left.group.quaternion.setFromEuler(new THREE.Euler(0.18, 0.22, 0.08));
    this.blocks.right.group.quaternion.setFromEuler(new THREE.Euler(-0.18, -0.22, Math.PI - 0.08));

    this.scene.add(this.blocks.left.group);
    this.scene.add(this.blocks.right.group);
  }

  _setupPointerOrbit() {
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    this.canvas.addEventListener('pointerdown', (e) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    });
    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      this.cameraYaw -= dx * 0.006;
      this.cameraPitch = Math.max(0.12, Math.min(1.45, this.cameraPitch + dy * 0.005));
    });
    window.addEventListener('pointerup', () => {
      dragging = false;
    });
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        this.cameraDist = Math.max(4.6, Math.min(11.5, this.cameraDist + e.deltaY * 0.004));
      },
      { passive: true }
    );
  }

  resetCameraView() {
    this.cameraYaw = 0;
    this.cameraPitch = 0.52;
    this.cameraDist = 9.0;
  }

  setControllerLive(side, connected) {
    this.blockState[side].connected = connected;
  }

  updateFromHardware(side, snapshot, detectorState) {
    const st = this.blockState[side];
    st.connected = true;
    st.targetQ.copy(snapshot.quaternion);

    const motion = Math.min(2.2, Math.abs(snapshot.accelMag - 1.0) * 1.3 + snapshot.gyroMag / 320);
    st.shakeEnergy = st.shakeEnergy * 0.85 + motion * 0.15;

    const restHeight = snapshot.flatDot >= 0 ? 0.45 : 0.24;
    const xBase = side === 'left' ? -1.18 : 1.18;

    if (detectorState === 'RESULT' || detectorState === 'SETTLING') {
      st.targetPos.set(xBase, restHeight, 0);
    } else if (detectorState === 'ARMED') {
      st.targetPos.set(xBase, Math.min(2.2, 0.95 + st.shakeEnergy * 0.8), 0);
    } else {
      st.targetPos.set(xBase, 0.85 + Math.min(0.55, st.shakeEnergy * 0.4), 0);
    }
  }

  runSimulatedToss(onBounce) {
    return new Promise((resolve) => {
      const pickFace = () => (Math.random() < 0.52 ? 'flat' : 'curved');
      const leftFace = pickFace();
      const rightFace = pickFace();

      const makeBody = (side, targetFace) => {
        const startX = side === 'left' ? -1.05 : 1.05;
        const endX = (side === 'left' ? -1.15 : 1.15) + (Math.random() - 0.5) * 0.32;
        const endZ = (Math.random() - 0.5) * 0.8;
        const endYaw = (Math.random() - 0.5) * Math.PI * 1.2;
        const targetPitch = targetFace === 'flat' ? 0 : Math.PI;
        const endQ = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(targetPitch, endYaw, (Math.random() - 0.5) * 0.06, 'YXZ')
        );

        return {
          side,
          targetFace,
          pos: new THREE.Vector3(startX, 0.85, 0.1),
          vel: new THREE.Vector3(
            (endX - startX) * 1.2,
            5.1 + Math.random() * 1.0,
            (endZ - 0.1) * 1.2
          ),
          spinAxis: new THREE.Vector3(
            Math.random() - 0.5,
            Math.random() - 0.5,
            Math.random() - 0.5
          ).normalize(),
          spinSpeed: 12 + Math.random() * 6,
          bounces: 0,
          settled: false,
          endQ,
          restY: targetFace === 'flat' ? 0.45 : 0.24,
        };
      };

      this.simToss = {
        elapsed: 0,
        bodies: {
          left: makeBody('left', leftFace),
          right: makeBody('right', rightFace),
        },
        onBounce,
        resolve,
      };
    });
  }

  start() {
    if (this._raf) return;
    this._clock.start();
    const tick = () => {
      this._raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, this._clock.getDelta());
      const elapsed = this._clock.getElapsedTime();
      this._update(dt, elapsed);
      this.renderer.render(this.scene, this.camera);
    };
    tick();
  }

  _update(dt, elapsed) {
    const horiz = Math.cos(this.cameraPitch) * this.cameraDist;
    this.camera.position.set(
      Math.sin(this.cameraYaw) * horiz,
      Math.sin(this.cameraPitch) * this.cameraDist + 0.35,
      Math.cos(this.cameraYaw) * horiz
    );
    this.camera.lookAt(0, 0.55, 0);

    if (this.simToss) {
      this._stepSimToss(dt);
      return;
    }

    ['left', 'right'].forEach((side) => {
      const st = this.blockState[side];
      const grp = this.blocks[side].group;

      if (st.connected) {
        grp.quaternion.slerp(st.targetQ, Math.min(1, dt * 24));
        st.currentPos.lerp(st.targetPos, Math.min(1, dt * 11));
        grp.position.copy(st.currentPos);
      } else if (!this.isSettledOnFloor) {
        const floatY = 0.85 + Math.sin(elapsed * 1.4 + (side === 'left' ? 0 : 1.5)) * 0.06;
        st.currentPos.lerp(
          new THREE.Vector3(side === 'left' ? -1.18 : 1.18, floatY, 0),
          Math.min(1, dt * 4)
        );
        grp.position.copy(st.currentPos);
        grp.quaternion.slerp(st.targetQ, Math.min(1, dt * 5));
      }
    });
  }

  _stepSimToss(dt) {
    const sim = this.simToss;
    sim.elapsed += dt;
    const gravity = -15.5;
    let allSettled = true;

    for (const side of ['left', 'right']) {
      const b = sim.bodies[side];
      const grp = this.blocks[side].group;

      if (!b.settled) {
        allSettled = false;
        b.vel.y += gravity * dt;
        b.pos.addScaledVector(b.vel, dt);

        if (b.bounces === 0) {
          const dq = new THREE.Quaternion().setFromAxisAngle(b.spinAxis, b.spinSpeed * dt);
          grp.quaternion.premultiply(dq).normalize();
        } else {
          grp.quaternion.slerp(b.endQ, Math.min(1, dt * 11));
        }

        if (b.pos.y <= b.restY) {
          b.pos.y = b.restY;
          if (Math.abs(b.vel.y) > 0.9 && b.bounces < 3) {
            b.bounces++;
            b.vel.y = -b.vel.y * 0.42;
            b.vel.x *= 0.45;
            b.vel.z *= 0.45;
            b.spinSpeed *= 0.4;
            if (sim.onBounce) sim.onBounce(side, b.bounces, Math.abs(b.vel.y));
          } else {
            b.vel.set(0, 0, 0);
            b.settled = true;
            grp.quaternion.copy(b.endQ);
            this.blockState[side].targetQ.copy(b.endQ);
            this.blockState[side].currentPos.copy(b.pos);
          }
        }
        grp.position.copy(b.pos);
      }
    }

    if (allSettled || sim.elapsed > 3.2) {
      const result = {
        leftFace: sim.bodies.left.targetFace,
        rightFace: sim.bodies.right.targetFace,
      };
      this.isSettledOnFloor = true;
      const done = sim.resolve;
      this.simToss = null;
      done(result);
    }
  }

  resetIdlePose() {
    this.isSettledOnFloor = false;
    this.blockState.left.targetQ.setFromEuler(new THREE.Euler(0.18, 0.22, 0.08));
    this.blockState.right.targetQ.setFromEuler(new THREE.Euler(-0.18, -0.22, Math.PI - 0.08));
  }

  _handleResize() {
    const { width, height } = this._getViewportSize();
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }
}
