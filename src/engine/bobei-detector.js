/**
 * Divination verdict definitions following authentic Minnan / Taiwanese 博杯 (掷筊) tradition.
 */
export const VERDICTS = {
  sheng: {
    type: 'sheng',
    title: '圣杯',
    traditional: '聖筊',
    pinyin: 'SHÈNG BĒI',
    pattern: '一平一凸 · 一阳一阴',
    badge: '神明应允 · 大吉',
    verses: [
      '阴阳合德，心诚则灵；所问之事，顺势可成。',
      '一俯一仰应天机，神明首肯，安心前行。',
      '吉兆已现，如风送帆，放手去做便是。',
      '天地相和，万事顺遂，此念正当其时。',
    ],
  },
  xiao: {
    type: 'xiao',
    title: '笑杯',
    traditional: '笑筊',
    pinyin: 'XIÀO BĒI',
    pattern: '两平朝上 · 双阳',
    badge: '神明莞尔 · 意未明',
    verses: [
      '两面俱阳，神明含笑不语：或问法尚糊，或你心中已有答案。',
      '时机未至亦非不可，不妨理清所求，诚心再掷一卦。',
      '此事尚在两可之间，莫急莫躁，换个问法再试。',
      '天机微露笑意，此事多半由你自己拿主意便好。',
    ],
  },
  yin: {
    type: 'yin',
    title: '阴杯',
    traditional: '陰筊',
    pinyin: 'YĪN BĒI',
    pattern: '两凸朝上 · 双阴',
    badge: '神明不应 · 暂缓',
    verses: [
      '两面俱覆，神明摇头示意：此事宜缓，不可强求。',
      '此刻机缘未熟，退一步静观其变，另寻良策为上。',
      '盖杯示警，且收锋芒，待风向转明再作定夺。',
      '暂时不宜轻举妄动，静心沉淀反能避开暗礁。',
    ],
  },
  li: {
    type: 'li',
    title: '立杯',
    traditional: '立筊',
    pinyin: 'LÌ BĒI',
    pattern: '筊杯侧立 · 奇象',
    badge: '千载难逢 · 显灵',
    verses: [
      '居然掷出罕见立杯！气场极强，必有要事或大机缘将至！',
      '杯立不倒，异象现前，速记此刻心中所念！',
    ],
  },
};

export function evaluateBobei(leftFace, rightFace) {
  let key;
  if (leftFace === 'edge' || rightFace === 'edge') {
    key = 'li';
  } else if (leftFace !== rightFace) {
    key = 'sheng';
  } else if (leftFace === 'flat' && rightFace === 'flat') {
    key = 'xiao';
  } else {
    key = 'yin';
  }

  const base = VERDICTS[key];
  const verse = base.verses[Math.floor(Math.random() * base.verses.length)];
  return {
    ...base,
    verse,
    leftFace,
    rightFace,
    timestamp: Date.now(),
  };
}

export function faceLabel(face) {
  if (face === 'flat') return '平面 (阳)';
  if (face === 'curved') return '凸面 (阴)';
  if (face === 'edge') return '侧立 (奇)';
  return '--';
}

const SENSITIVITY_PRESETS = {
  soft: {
    label: '轻掷护机 (枕头/软垫)',
    armAccelDelta: 0.52,
    armGyroDps: 185,
    impactAccelDelta: 0.42,
    settleAccelDelta: 0.16,
    settleGyroDps: 20,
    settleDurationMs: 420,
  },
  standard: {
    label: '标准抛掷',
    armAccelDelta: 0.88,
    armGyroDps: 260,
    impactAccelDelta: 0.65,
    settleAccelDelta: 0.15,
    settleGyroDps: 18,
    settleDurationMs: 460,
  },
  vigorous: {
    label: '强甩防误触',
    armAccelDelta: 1.4,
    armGyroDps: 360,
    impactAccelDelta: 0.9,
    settleAccelDelta: 0.14,
    settleGyroDps: 16,
    settleDurationMs: 500,
  },
};

/**
 * Throw & Landing State Machine for real Joy-Con IMU streams.
 * States:
 *   LIVE     -> real-time 360° tracking
 *   ARMED    -> toss/shake detected in progress
 *   SETTLING -> landed and waiting ~450ms for complete stillness
 *   RESULT   -> verdict locked; picks up again automatically if user lifts controllers
 */
export class BobeiDetector extends EventTarget {
  constructor() {
    super();
    this.state = 'LIVE';
    this.sensitivityKey = 'soft'; // Default to soft/pillow-friendly so users don't smash Joy-Cons!
    this.latest = { left: null, right: null };

    this._armedAt = 0;
    this._settleStartedAt = 0;
    this._resultAt = 0;
    this._lastClackAt = 0;
    this._peakG = 1.0;
    this._activeSides = new Set();
  }

  get preset() {
    return SENSITIVITY_PRESETS[this.sensitivityKey] || SENSITIVITY_PRESETS.soft;
  }

  setSensitivity(key) {
    if (SENSITIVITY_PRESETS[key]) {
      this.sensitivityKey = key;
    }
  }

  setConnectedSides(leftConnected, rightConnected) {
    this._activeSides.clear();
    if (leftConnected) this._activeSides.add('left');
    if (rightConnected) this._activeSides.add('right');
    if (!leftConnected) this.latest.left = null;
    if (!rightConnected) this.latest.right = null;
  }

  resetToLive() {
    if (this.state !== 'LIVE') {
      this.state = 'LIVE';
      this._settleStartedAt = 0;
      this._peakG = 1.0;
      this._emitState();
    }
  }

  /**
   * Manually capture the current Joy-Con resting posture as a throw result
   * (useful when user shakes/places very gently or presses L/R/ZL/ZR button).
   */
  forceJudgeCurrentPose() {
    if (this._activeSides.size === 0) return null;
    return this._finalizeResult(performance.now());
  }

  /**
   * Feed each IMU packet into the state machine.
   */
  ingest(side, snapshot) {
    this.latest[side] = snapshot;
    if (this._activeSides.size === 0) return;

    const now = performance.now();
    const p = this.preset;

    // Aggregate motion energy across all connected Joy-Cons
    let maxAccelDelta = 0;
    let maxGyro = 0;
    let allStill = true;

    for (const s of this._activeSides) {
      const snap = this.latest[s];
      if (!snap) return; // Wait until all connected Joy-Cons have reported at least once
      const aDelta = Math.abs(snap.accelMag - 1.0);
      if (aDelta > maxAccelDelta) maxAccelDelta = aDelta;
      if (snap.gyroMag > maxGyro) maxGyro = snap.gyroMag;
      if (aDelta > p.settleAccelDelta || snap.gyroMag > p.settleGyroDps) {
        allStill = false;
      }
    }

    if (this.state === 'LIVE') {
      if (maxAccelDelta > p.armAccelDelta || maxGyro > p.armGyroDps) {
        this.state = 'ARMED';
        this._armedAt = now;
        this._settleStartedAt = 0;
        this._peakG = 1 + maxAccelDelta;
        this._emitState();
      }
    } else if (this.state === 'ARMED') {
      if (1 + maxAccelDelta > this._peakG) {
        this._peakG = 1 + maxAccelDelta;
      }

      // Detect impact bounce clacks during landing
      if (maxAccelDelta > p.impactAccelDelta && now - this._armedAt > 120 && now - this._lastClackAt > 140) {
        this._lastClackAt = now;
        this.dispatchEvent(new CustomEvent('impact', { detail: { intensity: Math.min(1, maxAccelDelta / 2.2) } }));
      }

      // Transition to SETTLING once both Joy-Cons become still after at least 180ms of motion
      if (allStill && now - this._armedAt > 180) {
        this.state = 'SETTLING';
        this._settleStartedAt = now;
        this._emitState();
      }

      // Failsafe: if continuously shaken for > 8s without dropping, keep armed until put down
    } else if (this.state === 'SETTLING') {
      if (!allStill) {
        // Still bouncing or user hasn't let go yet
        if (maxAccelDelta > p.impactAccelDelta && now - this._lastClackAt > 130) {
          this._lastClackAt = now;
          this.dispatchEvent(new CustomEvent('impact', { detail: { intensity: Math.min(1, maxAccelDelta / 2.2) } }));
        }
        this.state = 'ARMED';
        this._settleStartedAt = 0;
        this._emitState();
      } else if (now - this._settleStartedAt >= p.settleDurationMs) {
        this._finalizeResult(now);
      }
    } else if (this.state === 'RESULT') {
      // Auto-reset to LIVE when user picks Joy-Cons back up after a short 1.4s reading window
      if (now - this._resultAt > 1400 && (maxAccelDelta > 0.42 || maxGyro > 145)) {
        this.state = 'LIVE';
        this._emitState();
      }
    }
  }

  _finalizeResult(now) {
    let leftFace;
    let rightFace;
    let singleControllerFallback = false;

    if (this.latest.left && this.latest.right) {
      leftFace = this.latest.left.face;
      rightFace = this.latest.right.face;
    } else if (this.latest.left) {
      leftFace = this.latest.left.face;
      rightFace = Math.random() < 0.52 ? 'flat' : 'curved';
      singleControllerFallback = true;
    } else if (this.latest.right) {
      rightFace = this.latest.right.face;
      leftFace = Math.random() < 0.52 ? 'flat' : 'curved';
      singleControllerFallback = true;
    } else {
      return null;
    }

    const verdict = evaluateBobei(leftFace, rightFace);
    verdict.peakG = Number(this._peakG.toFixed(2));
    verdict.singleControllerFallback = singleControllerFallback;
    verdict.source = 'joycon';

    this.state = 'RESULT';
    this._resultAt = now;
    this._emitState();
    this.dispatchEvent(new CustomEvent('result', { detail: verdict }));
    return verdict;
  }

  _emitState() {
    this.dispatchEvent(new CustomEvent('statechange', { detail: { state: this.state } }));
  }
}
