import * as THREE from 'three';

/**
 * 6-DOF Madgwick AHRS Filter tuned for Nintendo Switch Joy-Con 200Hz IMU (3 samples per 15ms packet).
 * Operates directly in Three.js right-handed world space:
 *   +X = Right, +Y = Up (Flat face normal when resting flat), +Z = Toward viewer.
 */
export class MadgwickAHRS {
  constructor({ beta = 0.08, sampleFreq = 200 } = {}) {
    this.beta = beta;
    this.defaultDt = 1 / sampleFreq;
    // Quaternion (w, x, y, z) representing orientation from body -> world
    this.q = new THREE.Quaternion(0, 0, 0, 1);
    this.initialized = false;

    // Online stationary gyroscope bias estimator (rad/s)
    this.gyroBias = { x: 0, y: 0, z: 0 };
    this.stationaryFrames = 0;

    // Yaw zero offset (so user can re-center heading)
    this.yawOffset = 0;

    // Filtered gravity in body frame (for rock-solid flat/curved face reading)
    this.gravityBody = new THREE.Vector3(0, 1, 0);
  }

  reset() {
    this.q.set(0, 0, 0, 1);
    this.initialized = false;
    this.yawOffset = 0;
  }

  /**
   * Align current orientation to horizontal plane using accelerometer,
   * and zero yaw heading.
   */
  alignFromGravity(ax, ay, az) {
    const g = new THREE.Vector3(ax, ay, az);
    if (g.lengthSq() < 0.04) return;
    g.normalize();
    // We want body vector g to point along world +Y (0, 1, 0)
    const up = new THREE.Vector3(0, 1, 0);
    const alignQ = new THREE.Quaternion().setFromUnitVectors(g, up);
    this.q.copy(alignQ).normalize();
    this.yawOffset = 0;
    this.initialized = true;
  }

  /**
   * Zero only the yaw (heading around world Y) while keeping current tilt.
   */
  zeroYaw() {
    const euler = new THREE.Euler().setFromQuaternion(this.q, 'YXZ');
    this.yawOffset = euler.y;
  }

  /**
   * Update filter with one IMU sample (gyro in rad/s, accel in G, both in Three.js body frame).
   * @param {number} gx
   * @param {number} gy
   * @param {number} gz
   * @param {number} ax
   * @param {number} ay
   * @param {number} az
   * @param {number} [dt]
   */
  update(gx, gy, gz, ax, ay, az, dt = this.defaultDt) {
    const aNorm = Math.hypot(ax, ay, az);
    const gNorm = Math.hypot(gx, gy, gz);

    // Online gyro bias learning when controller is very still
    if (Math.abs(aNorm - 1.0) < 0.08 && gNorm < 0.06) {
      this.stationaryFrames++;
      const alpha = this.stationaryFrames < 100 ? 0.05 : 0.005;
      this.gyroBias.x += (gx - this.gyroBias.x) * alpha;
      this.gyroBias.y += (gy - this.gyroBias.y) * alpha;
      this.gyroBias.z += (gz - this.gyroBias.z) * alpha;
    } else {
      this.stationaryFrames = 0;
    }

    const cgx = gx - this.gyroBias.x;
    const cgy = gy - this.gyroBias.y;
    const cgz = gz - this.gyroBias.z;

    // Low-pass gravity vector in body frame when near 1G
    if (aNorm > 0.3 && aNorm < 2.2) {
      const inv = 1 / aNorm;
      const k = Math.abs(aNorm - 1.0) < 0.25 ? 0.14 : 0.03;
      this.gravityBody.x += (ax * inv - this.gravityBody.x) * k;
      this.gravityBody.y += (ay * inv - this.gravityBody.y) * k;
      this.gravityBody.z += (az * inv - this.gravityBody.z) * k;
      this.gravityBody.normalize();
    }

    if (!this.initialized && aNorm > 0.5) {
      this.alignFromGravity(ax, ay, az);
      return;
    }

    // Quaternion components (Three.js stores x, y, z, w)
    let q0 = this.q.w;
    let q1 = this.q.x;
    let q2 = this.q.y;
    let q3 = this.q.z;

    // Rate of change of quaternion from gyroscope
    let qDot1 = 0.5 * (-q1 * cgx - q2 * cgy - q3 * cgz);
    let qDot2 = 0.5 * (q0 * cgx + q2 * cgz - q3 * cgy);
    let qDot3 = 0.5 * (q0 * cgy - q1 * cgz + q3 * cgx);
    let qDot4 = 0.5 * (q0 * cgz + q1 * cgy - q2 * cgx);

    // Gradient descent corrective step when acceleration is close to 1G (avoid corrupting tilt during throw!)
    const accelTrust = Math.abs(aNorm - 1.0) < 0.35 ? 1.0 : 0.15;
    if (aNorm > 0.15) {
      const recipNorm = 1 / aNorm;
      const nax = ax * recipNorm;
      const nay = ay * recipNorm;
      const naz = az * recipNorm;

      // Objective function: align estimated world +Y (0, 1, 0) rotated into body frame with (nax, nay, naz)
      // Body-frame representation of world +Y = q* * (0, 1, 0) * q:
      //   vx = 2(q1*q2 + q0*q3)
      //   vy = q0^2 - q1^2 + q2^2 - q3^2 = 1 - 2(q1^2 + q3^2)
      //   vz = 2(q2*q3 - q0*q1)
      const f1 = 2 * (q1 * q2 + q0 * q3) - nax;
      const f2 = 1 - 2 * (q1 * q1 + q3 * q3) - nay;
      const f3 = 2 * (q2 * q3 - q0 * q1) - naz;

      // Jacobian^T * f
      let s0 = 2 * q3 * f1 - 2 * q1 * f3;
      let s1 = 2 * q2 * f1 - 4 * q1 * f2 - 2 * q0 * f3;
      let s2 = 2 * q1 * f1 + 2 * q3 * f3;
      let s3 = 2 * q0 * f1 - 4 * q3 * f2 + 2 * q2 * f3;

      const sNorm = Math.hypot(s0, s1, s2, s3);
      if (sNorm > 1e-8) {
        const invS = 1 / sNorm;
        const gain = this.beta * accelTrust;
        qDot1 -= gain * s0 * invS;
        qDot2 -= gain * s1 * invS;
        qDot3 -= gain * s2 * invS;
        qDot4 -= gain * s3 * invS;
      }
    }

    q0 += qDot1 * dt;
    q1 += qDot2 * dt;
    q2 += qDot3 * dt;
    q3 += qDot4 * dt;

    const invQ = 1 / Math.hypot(q0, q1, q2, q3);
    this.q.set(q1 * invQ, q2 * invQ, q3 * invQ, q0 * invQ);
  }

  /**
   * Returns world quaternion with yawOffset removed.
   */
  getDisplayQuaternion(target = new THREE.Quaternion()) {
    if (Math.abs(this.yawOffset) < 1e-6) {
      return target.copy(this.q);
    }
    const invYaw = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      -this.yawOffset
    );
    return target.copy(invYaw).multiply(this.q);
  }

  /**
   * Returns Euler angles in degrees { pitch, roll, yaw } for HUD display.
   */
  getEulerDegrees() {
    const q = this.getDisplayQuaternion();
    const euler = new THREE.Euler().setFromQuaternion(q, 'YXZ');
    const RAD2DEG = 180 / Math.PI;
    return {
      yaw: euler.y * RAD2DEG,
      pitch: euler.x * RAD2DEG,
      roll: euler.z * RAD2DEG,
    };
  }

  /**
   * Returns cos(theta) between body +Y (flat face normal) and world +Y (up).
   * +1.0 => Flat face (平面/阳面) pointing straight UP
   * -1.0 => Curved dome (凸面/阴面) pointing straight UP
   */
  getFlatFaceUpDot() {
    const flatNormalWorld = new THREE.Vector3(0, 1, 0).applyQuaternion(this.q);
    return flatNormalWorld.y;
  }
}
