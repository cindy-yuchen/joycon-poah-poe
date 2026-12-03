import { MadgwickAHRS } from './ahrs.js';

const NINTENDO_VENDOR_ID = 0x057e;
const PRODUCT_JOYCON_L = 0x2006;
const PRODUCT_JOYCON_R = 0x2007;
const PRODUCT_PRO = 0x2009;

// Physical scaling constants from Nintendo Switch LSM6DS3 IMU (±8G, ±2000 dps)
const ACCEL_SCALE_G = 8.0 / 32768.0; // ~0.00024414 G per LSB
const GYRO_SCALE_DPS = 2000.0 / 32768.0; // ~0.061035 deg/s per LSB
const GYRO_SCALE_RPS = GYRO_SCALE_DPS * (Math.PI / 180);

const BATTERY_LABELS = {
  8: { text: '满电', pct: 100 },
  6: { text: '充足', pct: 75 },
  4: { text: '中等', pct: 50 },
  2: { text: '偏低', pct: 25 },
  1: { text: '极低', pct: 10 },
  0: { text: '耗尽', pct: 0 },
};

const STORAGE_KEY_FLIPS = 'cyber-bobei-face-flips-v1';

function loadSavedFlips() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY_FLIPS) || '{}');
  } catch {
    return {};
  }
}

function saveFlip(side, flipSign) {
  try {
    const data = loadSavedFlips();
    data[side] = flipSign;
    localStorage.setItem(STORAGE_KEY_FLIPS, JSON.stringify(data));
  } catch {
    // ignore storage errors
  }
}

/**
 * Single Joy-Con WebHID controller wrapper with true 200Hz IMU parsing,
 * Madgwick 6-DOF quaternion fusion, LED assignment, and HD Rumble support.
 */
export class JoyConController {
  /**
   * @param {HIDDevice} device
   * @param {'left' | 'right'} side
   */
  constructor(device, side) {
    this.device = device;
    this.side = side; // 'left' | 'right'
    this.productId = device.productId;
    this.productName = device.productName || (side === 'left' ? 'Joy-Con (L)' : 'Joy-Con (R)');
    this.packetCounter = 0;

    // Hardware axis polarity:
    // Joy-Con (L): raw +X = bottom, +Y = right rail, +Z = buttons face UP
    // Joy-Con (R): PCB mounted inverted on Y & Z -> raw +X = bottom, +Y = left rail, +Z = back face
    // User can also invert via "平放校准" or "翻转正反面".
    const saved = loadSavedFlips();
    this.userFlip = saved[side] === -1 ? -1 : 1;

    this.ahrs = new MadgwickAHRS({ beta: 0.085, sampleFreq: 200 });

    this.battery = { text: '--', pct: null, charging: false };
    this.lastAccel = { x: 0, y: 1, z: 0 };
    this.lastRawAccel = { x: 0, y: 0, z: 1 };
    this.lastGyroDps = { x: 0, y: 0, z: 0 };
    this.accelMagnitude = 1.0;
    this.gyroMagnitudeDps = 0;
    this.packetRateHz = 0;
    this._packetTimestamps = [];
    this._lastButtons = {};
    this._boundOnInput = this._onInputReport.bind(this);
    this._onUpdate = null;
    this._onButtonPress = null;
    this.isReady = false;
  }

  async init(onUpdate, onButtonPress) {
    this._onUpdate = onUpdate;
    this._onButtonPress = onButtonPress;

    if (!this.device.opened) {
      await this.device.open();
    }

    this.device.addEventListener('inputreport', this._boundOnInput);

    // USB HID handshake if connected via grip/cable (safe no-op over Bluetooth)
    await this._tryEnableUSBMode();

    // Send subcommands sequentially with small gaps so Bluetooth HID stack processes every one
    await this._sendSubcommand(0x03, [0x30]); // Standard Full Mode (60Hz with 3x IMU subframes)
    await this._sleep(40);
    await this._sendSubcommand(0x40, [0x01]); // Enable 6-axis IMU
    await this._sleep(40);
    await this._sendSubcommand(0x48, [0x01]); // Enable Vibration (HD Rumble)
    await this._sleep(40);
    // Light Player LED 1 for Left, LED 2 for Right
    await this._sendSubcommand(0x30, [this.side === 'left' ? 0x01 : 0x02]);

    this.isReady = true;
  }

  async close() {
    try {
      this.device.removeEventListener('inputreport', this._boundOnInput);
    } catch {
      // ignore
    }
    this.isReady = false;
  }

  /**
   * Calibrate flat: user places Joy-Con flat on desk with buttons facing UP.
   * Automatically detects if Z polarity needs flipping, zeros gyro bias & yaw.
   */
  calibrateFlatButtonsUp() {
    // Check current vertical projection of raw accel after default L/R normalization
    const mappedNoFlip = this._mapRawToThree(
      this.lastRawAccel.x,
      this.lastRawAccel.y,
      this.lastRawAccel.z,
      1
    );
    // If mapped Y is strongly negative while user says buttons are UP, flip!
    if (mappedNoFlip.y < -0.35) {
      this.userFlip = -1;
    } else if (mappedNoFlip.y > 0.35) {
      this.userFlip = 1;
    }
    saveFlip(this.side, this.userFlip);

    const mapped = this._mapRawToThree(
      this.lastRawAccel.x,
      this.lastRawAccel.y,
      this.lastRawAccel.z,
      this.userFlip
    );
    this.ahrs.alignFromGravity(mapped.x, mapped.y, mapped.z);
    this.ahrs.zeroYaw();
    return this.userFlip;
  }

  toggleFlipFace() {
    this.userFlip = this.userFlip === 1 ? -1 : 1;
    saveFlip(this.side, this.userFlip);
    const mapped = this._mapRawToThree(
      this.lastRawAccel.x,
      this.lastRawAccel.y,
      this.lastRawAccel.z,
      this.userFlip
    );
    this.ahrs.alignFromGravity(mapped.x, mapped.y, mapped.z);
    return this.userFlip;
  }

  /**
   * Trigger a short tactile HD Rumble pulse (e.g. wooden clack on throw impact).
   */
  async pulseRumble(lowFreq = 160, highFreq = 320, amplitude = 0.45, durationMs = 110) {
    if (!this.device.opened) return;
    try {
      await this._sendRumble(lowFreq, highFreq, amplitude);
      setTimeout(() => {
        if (this.device.opened) {
          this._sendRumble(160, 320, 0).catch(() => {});
        }
      }, durationMs);
    } catch {
      // Ignore rumble failure if Bluetooth busy
    }
  }

  _sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async _tryEnableUSBMode() {
    try {
      const has0x80 = this.device.collections?.[0]?.outputReports?.some(
        (r) => r.reportId === 0x80
      );
      if (has0x80) {
        await this.device.sendReport(0x80, new Uint8Array([0x01]));
        await this._sleep(20);
        await this.device.sendReport(0x80, new Uint8Array([0x02]));
        await this._sleep(20);
        await this.device.sendReport(0x80, new Uint8Array([0x04]));
      }
    } catch {
      // Normal over Bluetooth
    }
  }

  async _sendSubcommand(subcommandId, args = []) {
    const packet = new Uint8Array(10 + args.length);
    packet[0] = this.packetCounter++ & 0x0f;
    // Neutral rumble bytes (bytes 1..8)
    packet[1] = 0x00;
    packet[2] = 0x01;
    packet[3] = 0x40;
    packet[4] = 0x40;
    packet[5] = 0x00;
    packet[6] = 0x01;
    packet[7] = 0x40;
    packet[8] = 0x40;
    packet[9] = subcommandId;
    for (let i = 0; i < args.length; i++) {
      packet[10 + i] = args[i];
    }
    await this.device.sendReport(0x01, packet);
  }

  async _sendRumble(lowFrequency, highFrequency, amplitude) {
    const clamp = (v, min, max) => Math.min(Math.max(v, min), max);
    const data = new Uint8Array(9);
    data[0] = this.packetCounter++ & 0x0f;

    if (amplitude <= 0.001) {
      data.set([0x00, 0x01, 0x40, 0x40, 0x00, 0x01, 0x40, 0x40], 1);
      await this.device.sendReport(0x10, data);
      return;
    }

    const lf = clamp(lowFrequency, 40.875885, 626.286133);
    const hf = clamp(highFrequency, 81.75177, 1252.572266);
    const encodedHf = (Math.round(32 * Math.log2(hf * 0.1)) - 0x60) * 4;
    const encodedLf = Math.round(32 * Math.log2(lf * 0.1)) - 0x40;

    const amp = clamp(amplitude, 0, 1);
    let encodedAmp;
    if (amp < 0.117) {
      encodedAmp = (Math.log2(amp * 1000) * 32 - 0x60) / (5 - amp * amp) - 1;
    } else if (amp < 0.23) {
      encodedAmp = Math.log2(amp * 1000) * 32 - 0x60 - 0x5c;
    } else {
      encodedAmp = (Math.log2(amp * 1000) * 32 - 0x60) * 2 - 0xf6;
    }

    let lfAmp = Math.round(encodedAmp) * 0.5;
    const parity = lfAmp % 2;
    if (parity > 0) lfAmp--;
    lfAmp = (lfAmp >> 1) + 0x40;
    if (parity > 0) lfAmp |= 0x8000;

    data[1] = encodedHf & 0xff;
    data[2] = (Math.round(encodedAmp) & 0xff) + ((encodedHf >>> 8) & 0xff);
    data[3] = (encodedLf & 0xff) + ((lfAmp >>> 8) & 0xff);
    data[4] = lfAmp & 0xff;
    // Mirror to second motor bytes
    data[5] = data[1];
    data[6] = data[2];
    data[7] = data[3];
    data[8] = data[4];

    await this.device.sendReport(0x10, data);
  }

  /**
   * Maps raw Joy-Con IMU vector (rx, ry, rz) into unified Three.js right-handed body frame:
   *   X = Right, Y = Up (Flat face normal), Z = Toward user.
   */
  _mapRawToThree(rx, ry, rz, flipSign = this.userFlip) {
    let jx = rx;
    let jy = ry;
    let jz = rz;

    // Normalize Right Joy-Con PCB 180-deg flip around X axis (determinant +1)
    if (this.productId === PRODUCT_JOYCON_R) {
      jy = -jy;
      jz = -jz;
    }

    // Optional user face flip (180-deg rotation around X axis -> preserves right-handedness!)
    if (flipSign === -1) {
      jy = -jy;
      jz = -jz;
    }

    // Cyclic permutation (X_3 = Y_jc, Y_3 = Z_jc, Z_3 = X_jc) -> determinant +1
    return {
      x: jy,
      y: jz,
      z: jx,
    };
  }

  _onInputReport(event) {
    const { data, reportId } = event;
    if (!data || data.byteLength < 12) return;

    // Track packet rate
    const now = performance.now();
    this._packetTimestamps.push(now);
    while (this._packetTimestamps.length > 0 && now - this._packetTimestamps[0] > 1000) {
      this._packetTimestamps.shift();
    }
    this.packetRateHz = this._packetTimestamps.length;

    // Only 0x30 (Standard Full Mode) has IMU data
    if (reportId !== 0x30 || data.byteLength < 48) {
      return;
    }

    // Battery nibble: byte 1 (in data without reportId) high nibble
    const connBatt = data.getUint8(1);
    const battNibble = (connBatt >> 4) & 0x0f;
    const charging = (battNibble & 0x01) === 1;
    const levelKey = battNibble & 0x0e;
    const battInfo = BATTERY_LABELS[levelKey] || { text: '正常', pct: 60 };
    this.battery = { text: battInfo.text, pct: battInfo.pct, charging };

    // Parse buttons (bytes 2, 3, 4 without reportId)
    const bRight = data.getUint8(2);
    const bShared = data.getUint8(3);
    const bLeft = data.getUint8(4);
    const buttons = {
      a: !!(bRight & 0x08),
      b: !!(bRight & 0x04),
      x: !!(bRight & 0x02),
      y: !!(bRight & 0x01),
      r: !!(bRight & 0x40),
      zr: !!(bRight & 0x80),
      l: !!(bLeft & 0x40),
      zl: !!(bLeft & 0x80),
      up: !!(bLeft & 0x02),
      down: !!(bLeft & 0x01),
      left: !!(bLeft & 0x08),
      right: !!(bLeft & 0x04),
      sr: !!(bRight & 0x10) || !!(bLeft & 0x10),
      sl: !!(bRight & 0x20) || !!(bLeft & 0x20),
      plus: !!(bShared & 0x02),
      minus: !!(bShared & 0x01),
      home: !!(bShared & 0x10),
      capture: !!(bShared & 0x20),
    };

    // Detect rising edge button presses for shortcuts (A/right = confirm, B/down = reset, +/- = calibrate)
    if (this._onButtonPress) {
      for (const key of ['a', 'b', 'right', 'down', 'plus', 'minus', 'l', 'r', 'zl', 'zr']) {
        if (buttons[key] && !this._lastButtons[key]) {
          this._onButtonPress(this.side, key);
        }
      }
    }
    this._lastButtons = buttons;

    // Parse 3 consecutive IMU frames at byte offsets 12, 24, 36 (each 12 bytes, 5ms apart = 200Hz)
    let sumAx = 0;
    let sumAy = 0;
    let sumAz = 0;
    let sumGxDps = 0;
    let sumGyDps = 0;
    let sumGzDps = 0;
    let rawAx = 0;
    let rawAy = 0;
    let rawAz = 0;

    for (let i = 0; i < 3; i++) {
      const off = 12 + i * 12;
      const rAx = data.getInt16(off + 0, true) * ACCEL_SCALE_G;
      const rAy = data.getInt16(off + 2, true) * ACCEL_SCALE_G;
      const rAz = data.getInt16(off + 4, true) * ACCEL_SCALE_G;

      const rGx = data.getInt16(off + 6, true);
      const rGy = data.getInt16(off + 8, true);
      const rGz = data.getInt16(off + 10, true);

      const acc = this._mapRawToThree(rAx, rAy, rAz);
      const gyroRps = this._mapRawToThree(
        rGx * GYRO_SCALE_RPS,
        rGy * GYRO_SCALE_RPS,
        rGz * GYRO_SCALE_RPS
      );
      const gyroDps = this._mapRawToThree(
        rGx * GYRO_SCALE_DPS,
        rGy * GYRO_SCALE_DPS,
        rGz * GYRO_SCALE_DPS
      );

      this.ahrs.update(gyroRps.x, gyroRps.y, gyroRps.z, acc.x, acc.y, acc.z, 0.005);

      sumAx += acc.x;
      sumAy += acc.y;
      sumAz += acc.z;
      sumGxDps += gyroDps.x;
      sumGyDps += gyroDps.y;
      sumGzDps += gyroDps.z;
      rawAx = rAx;
      rawAy = rAy;
      rawAz = rAz;
    }

    this.lastRawAccel = { x: rawAx, y: rawAy, z: rawAz };
    this.lastAccel = { x: sumAx / 3, y: sumAy / 3, z: sumAz / 3 };
    this.lastGyroDps = { x: sumGxDps / 3, y: sumGyDps / 3, z: sumGzDps / 3 };
    this.accelMagnitude = Math.hypot(this.lastAccel.x, this.lastAccel.y, this.lastAccel.z);
    this.gyroMagnitudeDps = Math.hypot(
      this.lastGyroDps.x,
      this.lastGyroDps.y,
      this.lastGyroDps.z
    );

    if (this._onUpdate) {
      this._onUpdate(this.side, this.getSnapshot());
    }
  }

  getSnapshot() {
    const flatDot = this.ahrs.getFlatFaceUpDot();
    // Face classification: flatDot > 0 => flat side facing UP (平面/阳), else curved side UP (凸面/阴)
    // Also detect edge/standing cup (立杯!) when |flatDot| < 0.22
    let face = flatDot >= 0 ? 'flat' : 'curved';
    if (Math.abs(flatDot) < 0.22) {
      face = 'edge';
    }

    return {
      side: this.side,
      connected: true,
      name: this.productName,
      battery: this.battery,
      quaternion: this.ahrs.getDisplayQuaternion(),
      euler: this.ahrs.getEulerDegrees(),
      accel: this.lastAccel,
      accelMag: this.accelMagnitude,
      gyroDps: this.lastGyroDps,
      gyroMag: this.gyroMagnitudeDps,
      flatDot,
      face,
      packetRateHz: this.packetRateHz,
      userFlip: this.userFlip,
    };
  }
}

/**
 * Manages Left & Right Joy-Con WebHID connections, including auto-discovery of
 * previously paired & authorized Joy-Cons on page load.
 */
export class JoyConManager extends EventTarget {
  constructor() {
    super();
    this.supported = typeof navigator !== 'undefined' && 'hid' in navigator;
    this.controllers = {
      left: null,
      right: null,
    };
    this._deviceMap = new Map();
    this._initialized = false;
  }

  async start() {
    if (!this.supported || this._initialized) return;
    this._initialized = true;

    navigator.hid.addEventListener('connect', ({ device }) => {
      if (device.vendorId === NINTENDO_VENDOR_ID) {
        this._attachDevice(device).catch((err) => console.warn('Joy-Con connect failed:', err));
      }
    });

    navigator.hid.addEventListener('disconnect', ({ device }) => {
      this._detachDevice(device);
    });

    // Auto-reconnect Joy-Cons already authorized by Chrome and connected via Mac Bluetooth!
    await this.scanAuthorizedDevices();
  }

  async scanAuthorizedDevices() {
    if (!this.supported) return 0;
    try {
      const devices = await navigator.hid.getDevices();
      let attached = 0;
      for (const device of devices) {
        if (device.vendorId === NINTENDO_VENDOR_ID) {
          const ok = await this._attachDevice(device);
          if (ok) attached++;
        }
      }
      return attached;
    } catch (err) {
      console.warn('getDevices error:', err);
      return 0;
    }
  }

  /**
   * Prompts user with browser WebHID picker for Joy-Con (L) / (R) / Pro Controller.
   * @param {'any' | 'left' | 'right'} targetSide
   */
  async requestConnect(targetSide = 'any') {
    if (!this.supported) {
      throw new Error('当前浏览器不支持 WebHID，请使用 Chrome / Edge / Arc 打开。');
    }

    const filters =
      targetSide === 'left'
        ? [{ vendorId: NINTENDO_VENDOR_ID, productId: PRODUCT_JOYCON_L }]
        : targetSide === 'right'
        ? [{ vendorId: NINTENDO_VENDOR_ID, productId: PRODUCT_JOYCON_R }]
        : [
            { vendorId: NINTENDO_VENDOR_ID, productId: PRODUCT_JOYCON_L },
            { vendorId: NINTENDO_VENDOR_ID, productId: PRODUCT_JOYCON_R },
            { vendorId: NINTENDO_VENDOR_ID, productId: PRODUCT_PRO },
          ];

    const devices = await navigator.hid.requestDevice({ filters });
    let count = 0;
    for (const device of devices) {
      const ok = await this._attachDevice(device);
      if (ok) count++;
    }
    return count;
  }

  async _attachDevice(device) {
    if (this._deviceMap.has(device)) return true;

    let side = null;
    if (device.productId === PRODUCT_JOYCON_L) {
      side = 'left';
    } else if (device.productId === PRODUCT_JOYCON_R) {
      side = 'right';
    } else if (device.productId === PRODUCT_PRO) {
      side = !this.controllers.left ? 'left' : 'right';
    } else {
      return false;
    }

    // Close existing controller on this side if replaced
    if (this.controllers[side]) {
      await this.controllers[side].close();
    }

    const ctrl = new JoyConController(device, side);
    this.controllers[side] = ctrl;
    this._deviceMap.set(device, ctrl);

    await ctrl.init(
      (s, snapshot) => {
        this.dispatchEvent(new CustomEvent('imu', { detail: { side: s, snapshot } }));
      },
      (s, button) => {
        this.dispatchEvent(new CustomEvent('button', { detail: { side: s, button } }));
      }
    );

    // Subtle welcome rumble!
    ctrl.pulseRumble(180, 360, 0.25, 90);

    this.dispatchEvent(
      new CustomEvent('statuschange', {
        detail: {
          side,
          connected: true,
          left: !!this.controllers.left,
          right: !!this.controllers.right,
        },
      })
    );
    return true;
  }

  _detachDevice(device) {
    const ctrl = this._deviceMap.get(device);
    if (!ctrl) return;
    const side = ctrl.side;
    ctrl.close();
    this._deviceMap.delete(device);
    if (this.controllers[side] === ctrl) {
      this.controllers[side] = null;
    }
    this.dispatchEvent(
      new CustomEvent('statuschange', {
        detail: {
          side,
          connected: false,
          left: !!this.controllers.left,
          right: !!this.controllers.right,
        },
      })
    );
  }

  calibrateAllFlat() {
    const res = {};
    if (this.controllers.left) res.left = this.controllers.left.calibrateFlatButtonsUp();
    if (this.controllers.right) res.right = this.controllers.right.calibrateFlatButtonsUp();
    return res;
  }

  zeroYawAll() {
    this.controllers.left?.ahrs.zeroYaw();
    this.controllers.right?.ahrs.zeroYaw();
  }

  toggleFlip(side) {
    return this.controllers[side]?.toggleFlipFace();
  }

  rumbleBoth(lowFreq = 160, highFreq = 320, amplitude = 0.45, durationMs = 110) {
    this.controllers.left?.pulseRumble(lowFreq, highFreq, amplitude, durationMs);
    this.controllers.right?.pulseRumble(lowFreq, highFreq, amplitude, durationMs);
  }

  getConnectedCount() {
    return (this.controllers.left ? 1 : 0) + (this.controllers.right ? 1 : 0);
  }
}
