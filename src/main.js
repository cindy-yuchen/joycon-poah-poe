import './styles.css';
import { JoyConManager } from './joycon/webhid-driver.js';
import { AltarScene } from './scene/altar-scene.js';
import { BobeiDetector, evaluateBobei } from './engine/bobei-detector.js';
import { TempleAudio } from './engine/audio.js';

const stageCanvas = document.getElementById('stage');
const stagePane = document.getElementById('stage-pane');
const altar = new AltarScene(stageCanvas, stagePane);
const joyconMgr = new JoyConManager();
const detector = new BobeiDetector();
const audio = new TempleAudio();

let isSimulating = false;
let hasResult = false;
let toastTimer = null;

const dom = {
  webhidWarning: document.getElementById('webhid-warning'),
  btnDismissWarning: document.getElementById('btn-dismiss-warning'),
  stageCaption: document.getElementById('stage-caption'),
  questionInput: document.getElementById('question-input'),

  slot: {
    left: document.getElementById('slot-left'),
    right: document.getElementById('slot-right'),
  },
  icon: {
    left: document.getElementById('icon-left'),
    right: document.getElementById('icon-right'),
  },
  dot: {
    left: document.getElementById('dot-left'),
    right: document.getElementById('dot-right'),
  },
  state: {
    left: document.getElementById('state-left'),
    right: document.getElementById('state-right'),
  },

  verdictArea: document.getElementById('verdict-area'),
  verdictWord: document.getElementById('verdict-word'),
  verdictSub: document.getElementById('verdict-sub'),

  btnConfirm: document.getElementById('btn-confirm'),
  btnReset: document.getElementById('btn-reset'),

  btnConnect: document.getElementById('btn-connect'),
  railJcDot: document.getElementById('rail-jc-dot'),
  btnSound: document.getElementById('btn-sound'),
  iconSoundOn: document.getElementById('icon-sound-on'),
  iconSoundOff: document.getElementById('icon-sound-off'),
  btnCalibrate: document.getElementById('btn-calibrate'),
  btnSimulate: document.getElementById('btn-simulate'),
  btnFullscreen: document.getElementById('btn-fullscreen'),
  iconFsEnter: document.getElementById('icon-fs-enter'),
  iconFsExit: document.getElementById('icon-fs-exit'),
  btnGuide: document.getElementById('btn-guide'),

  toast: document.getElementById('toast'),
  guideModal: document.getElementById('guide-modal'),
  btnCloseGuide: document.getElementById('btn-close-guide'),
  btnFlipLeft: document.getElementById('btn-flip-left'),
  btnFlipRight: document.getElementById('btn-flip-right'),
};

const ICON_PATH_FLAT = 'M4 10 C12 20, 28 20, 36 10 Z'; // Flat side UP (cup bowl down)
const ICON_PATH_CURVED = 'M4 14 C12 4, 28 4, 36 14 Z'; // Curved dome UP

function showToast(msg, duration = 2200) {
  dom.toast.textContent = msg;
  dom.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => dom.toast.classList.add('hidden'), duration);
}

function setCupFaceUI(side, face, rolling = false) {
  const slot = dom.slot[side];
  const path = dom.icon[side].querySelector('path');
  const label = dom.state[side];

  slot.classList.remove('flat', 'curved', 'rolling');
  if (rolling) {
    slot.classList.add('rolling');
    label.textContent = '翻滚中';
    return;
  }

  if (face === 'flat') {
    slot.classList.add('flat');
    path.setAttribute('d', ICON_PATH_FLAT);
    label.textContent = '平面';
  } else if (face === 'curved') {
    slot.classList.add('curved');
    path.setAttribute('d', ICON_PATH_CURVED);
    label.textContent = '凸面';
  } else if (face === 'edge') {
    slot.classList.add('flat');
    label.textContent = '侧立';
  } else {
    label.textContent = '—';
  }
}

function updateCaption() {
  const count = joyconMgr.getConnectedCount();
  dom.stageCaption.classList.remove('active');

  if (isSimulating) {
    dom.stageCaption.textContent = '翻滚中…';
    dom.stageCaption.classList.add('active');
    return;
  }
  if (count === 0) {
    dom.stageCaption.textContent = '点击右侧手柄图标连接 Joy-Con，或点确认模拟掷杯';
    return;
  }
  if (detector.state === 'ARMED') {
    dom.stageCaption.textContent = '翻滚中…';
    dom.stageCaption.classList.add('active');
  } else if (detector.state === 'SETTLING') {
    dom.stageCaption.textContent = '落杯中…';
    dom.stageCaption.classList.add('active');
  } else if (hasResult) {
    dom.stageCaption.textContent = '按手柄 A 键再掷一次';
  } else {
    dom.stageCaption.textContent =
      count === 2 ? '双 Joy-Con 360° 实时同步 · 掷出或按 A 确认' : '已连 1 只 Joy-Con · 掷出或按 A 确认';
    dom.stageCaption.classList.add('active');
  }
}

function updateConfirmButtonLabel() {
  const hasJoyCon = joyconMgr.getConnectedCount() > 0;
  if (hasResult) {
    dom.btnConfirm.textContent = hasJoyCon ? '再博一次 (A)' : '再掷一次';
  } else {
    dom.btnConfirm.textContent = hasJoyCon ? '确认定杯 (A)' : '模拟掷杯';
  }
}

function renderVerdict(verdict) {
  hasResult = true;

  const shortMap = {
    sheng: '一平一凸',
    xiao: '双平朝上',
    yin: '双凸朝上',
    li: '侧立奇象',
  };

  setCupFaceUI('left', verdict.leftFace, false);
  setCupFaceUI('right', verdict.rightFace, false);

  dom.verdictArea.className = `verdict-area type-${verdict.type} pop`;
  dom.verdictWord.textContent = verdict.title;
  dom.verdictSub.textContent = shortMap[verdict.type] || '';

  audio.playVerdict(verdict.type);
  if (verdict.source === 'joycon') {
    joyconMgr.rumbleBoth(
      verdict.type === 'yin' ? 105 : 190,
      verdict.type === 'yin' ? 210 : 400,
      0.42,
      140
    );
  }

  updateConfirmButtonLabel();
  updateCaption();
}

function clearVerdict() {
  hasResult = false;
  dom.verdictArea.className = 'verdict-area';
  dom.verdictWord.textContent = '待掷杯';
  dom.verdictSub.textContent =
    joyconMgr.getConnectedCount() > 0 ? '掷出手柄或按 A 确认' : '点击按钮或按 Space 模拟掷杯';

  if (joyconMgr.getConnectedCount() === 0) {
    setCupFaceUI('left', null);
    setCupFaceUI('right', null);
    altar.resetIdlePose();
  }

  detector.resetToLive();
  updateConfirmButtonLabel();
  updateCaption();
}

// =========================================================================
// Joy-Con WebHID Wiring
// =========================================================================
let lastUiTick = 0;

joyconMgr.addEventListener('statuschange', ({ detail }) => {
  const { side, connected, left, right } = detail;
  dom.dot.left.classList.toggle('online', left);
  dom.dot.right.classList.toggle('online', right);
  dom.railJcDot.classList.toggle('online', left || right);

  altar.setControllerLive('left', left);
  altar.setControllerLive('right', right);
  detector.setConnectedSides(left, right);

  if (connected) {
    showToast(`已连接 ${side === 'left' ? 'Joy-Con (L)' : 'Joy-Con (R)'}`);
  } else {
    setCupFaceUI(side, null);
    showToast(`${side === 'left' ? 'Joy-Con (L)' : 'Joy-Con (R)'} 已断开`);
  }

  updateConfirmButtonLabel();
  updateCaption();
});

joyconMgr.addEventListener('imu', ({ detail }) => {
  const { side, snapshot } = detail;
  detector.ingest(side, snapshot);

  if (!isSimulating) {
    altar.updateFromHardware(side, snapshot, detector.state);
  }

  const now = performance.now();
  if (now - lastUiTick > 50 && !hasResult) {
    lastUiTick = now;
    const isRolling = detector.state === 'ARMED' || detector.state === 'SETTLING';
    setCupFaceUI(side, snapshot.face, isRolling);
  }
});

// Joy-Con A button = primary confirm / next toss! (+/- = calibrate)
joyconMgr.addEventListener('button', ({ detail }) => {
  const { button } = detail;
  if (button === 'a' || button === 'right') {
    handleConfirmOrNext();
  } else if (button === 'plus' || button === 'minus') {
    handleCalibrate();
  } else if (button === 'b' || button === 'down') {
    clearVerdict();
  }
});

detector.addEventListener('statechange', ({ detail }) => {
  if (detail.state === 'ARMED') {
    hasResult = false;
    dom.verdictArea.className = 'verdict-area';
    dom.verdictWord.textContent = '翻滚中…';
    dom.verdictSub.textContent = '等待落杯';
    setCupFaceUI('left', null, true);
    setCupFaceUI('right', null, true);
  } else if (detail.state === 'LIVE' && hasResult) {
    clearVerdict();
  }
  updateCaption();
});

detector.addEventListener('impact', ({ detail }) => {
  audio.playWoodClack(0.55 + detail.intensity * 0.45, 0.92 + Math.random() * 0.16);
});

detector.addEventListener('result', ({ detail }) => {
  audio.playWoodClack(0.82, 1.0);
  renderVerdict(detail);
});

// =========================================================================
// Actions
// =========================================================================
async function handleConnect() {
  if (!joyconMgr.supported) {
    showToast('请使用 Chrome / Edge / Arc 打开以支持 WebHID');
    return;
  }
  try {
    const added = await joyconMgr.requestConnect('any');
    if (added === 0) {
      showToast('未选择新的手柄，请确认已在系统蓝牙配对');
    }
  } catch (err) {
    showToast(`连接失败：${err.message || err}`);
  }
}

function handleCalibrate() {
  if (joyconMgr.getConnectedCount() === 0) {
    showToast('请先连接 Joy-Con');
    return;
  }
  joyconMgr.calibrateAllFlat();
  joyconMgr.rumbleBoth(220, 420, 0.22, 65);
  showToast('平放校准完成（按键朝上 = 平面）');
}

function handleConfirmOrNext() {
  if (joyconMgr.getConnectedCount() > 0) {
    if (hasResult) {
      clearVerdict();
      joyconMgr.rumbleBoth(200, 380, 0.18, 55);
    } else {
      detector.forceJudgeCurrentPose();
    }
  } else {
    handleSimulatedToss();
  }
}

async function handleSimulatedToss() {
  if (isSimulating) return;
  isSimulating = true;
  hasResult = false;
  dom.verdictArea.className = 'verdict-area';
  dom.verdictWord.textContent = '翻滚中…';
  dom.verdictSub.textContent = '';
  setCupFaceUI('left', null, true);
  setCupFaceUI('right', null, true);
  updateCaption();

  audio.playWoodClack(0.35, 1.3);

  const { leftFace, rightFace } = await altar.runSimulatedToss((side, bounceNum, impactVel) => {
    const pitch = side === 'left' ? 0.95 : 1.08;
    audio.playWoodClack(Math.min(1, impactVel / 5.5), pitch + bounceNum * 0.04);
  });

  isSimulating = false;
  const verdict = evaluateBobei(leftFace, rightFace);
  verdict.source = 'simulation';
  renderVerdict(verdict);
}

// Event bindings
dom.btnConfirm.addEventListener('click', handleConfirmOrNext);
dom.btnReset.addEventListener('click', clearVerdict);
dom.btnConnect.addEventListener('click', handleConnect);
dom.btnCalibrate.addEventListener('click', handleCalibrate);
dom.btnSimulate.addEventListener('click', handleSimulatedToss);

dom.btnSound.addEventListener('click', () => {
  audio.enabled = !audio.enabled;
  dom.btnSound.classList.toggle('active', audio.enabled);
  dom.iconSoundOn.classList.toggle('hidden', !audio.enabled);
  dom.iconSoundOff.classList.toggle('hidden', audio.enabled);
});

async function toggleFullscreen() {
  const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  try {
    if (!isFs) {
      const el = document.documentElement;
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen) {
        el.webkitRequestFullscreen();
      }
    } else {
      if (document.exitFullscreen) {
        await document.exitFullscreen();
      } else if (document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
      }
    }
  } catch {
    showToast('当前窗口不支持自动全屏');
  }
}

function syncFullscreenIcon() {
  const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  dom.btnFullscreen.classList.toggle('active', isFs);
  dom.iconFsEnter.classList.toggle('hidden', isFs);
  dom.iconFsExit.classList.toggle('hidden', !isFs);
}

dom.btnFullscreen.addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', syncFullscreenIcon);
document.addEventListener('webkitfullscreenchange', syncFullscreenIcon);

dom.btnGuide.addEventListener('click', () => dom.guideModal.classList.remove('hidden'));
dom.btnCloseGuide.addEventListener('click', () => dom.guideModal.classList.add('hidden'));
dom.guideModal.addEventListener('click', (e) => {
  if (e.target === dom.guideModal) dom.guideModal.classList.add('hidden');
});

dom.btnFlipLeft.addEventListener('click', () => {
  if (!joyconMgr.controllers.left) return showToast('左 Joy-Con 未连接');
  joyconMgr.toggleFlip('left');
  showToast('已翻转左杯正反面');
});
dom.btnFlipRight.addEventListener('click', () => {
  if (!joyconMgr.controllers.right) return showToast('右 Joy-Con 未连接');
  joyconMgr.toggleFlip('right');
  showToast('已翻转右杯正反面');
});

dom.btnDismissWarning.addEventListener('click', () => {
  dom.webhidWarning.classList.add('hidden');
});

window.addEventListener('keydown', (e) => {
  if (document.activeElement === dom.questionInput) return;
  if (e.code === 'Space' || e.key === 'Enter' || e.key.toLowerCase() === 'a') {
    e.preventDefault();
    handleConfirmOrNext();
  } else if (e.key.toLowerCase() === 'c') {
    handleCalibrate();
  } else if (e.key.toLowerCase() === 'f') {
    toggleFullscreen();
  } else if (e.key === 'Escape') {
    dom.guideModal.classList.add('hidden');
  }
});

// Boot
async function boot() {
  if (!joyconMgr.supported) {
    dom.webhidWarning.classList.remove('hidden');
  }
  altar.start();
  updateConfirmButtonLabel();
  updateCaption();
  await joyconMgr.start();
}

boot();
