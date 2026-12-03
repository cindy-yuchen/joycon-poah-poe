# 博杯 · `joycon-poa̍h-poe`

> 用 **Nintendo Switch 左右 Joy-Con 手柄** 当作一对红木筊杯，在浏览器里通过 **WebHID API** 实时读取 200Hz 六轴 IMU 数据，以极简深色 3D 圣杯 360° 实时还原手柄姿态，抛掷落地（或按手柄 `A` 键确认）后自动判出 **圣杯 / 笑杯 / 阴杯**。

🌐 **在线体验地址**：**https://joycon-poah-poe.pages.dev**

> ⚠️ 需使用支持 WebHID 的 Chromium 内核浏览器（**Chrome / Edge / Arc**）连接 Joy-Con；无手柄或使用其他浏览器时也可直接体验 3D 模拟掷杯。

---

## 功能亮点

- **双 Joy-Con 实时 360° 同步**：同时识别已配对的 `Joy-Con (L)` 与 `Joy-Con (R)`，分别驱动左杯、右杯 3D 模型 360° 实时翻滚，自动点亮 1P / 2P 指示灯并在下次打开页面时自动重连已授权手柄。
- **抛掷自动判杯 + 手柄 `A` 键快捷确认**：支持轻抛（床面/抱枕/软垫保护手柄）落地静止后自动读取重力朝向出结果，也可随时按手柄 **`A` 键** 直接确认定杯或开启下一卦。
- **极简深色视觉与程序化 3D 圣杯**：纯深灰磨砂舞台，Three.js 程序化雕刻新月形红漆拱背（凸面）+ 暖木底面（平面），零外部模型与音频文件依赖。
- **触觉与声学反馈**：纯 Web Audio 合成红木叩击与钟磬/木鱼音效，同时向 Joy-Con 发送 HD 震动反馈。
- **网页全屏 & 无手柄模拟**：右侧悬浮工具栏支持一键网页全屏（`F`）与 3D 物理模拟掷杯（`Space`）。

---

## 使用方法

### 1. Mac / PC 蓝牙配对 Switch Joy-Con（100% 纯软件，不改手柄）

1. **进入配对模式**：将左、右 Joy-Con 从 Switch 机身滑轨取下，长按内侧滑轨中间的 **黑色小圆点（Sync 配对键）** 约 3–5 秒，直到侧面 4 颗绿灯开始来回跑动（跑马灯）。
2. **系统蓝牙连接**：打开电脑 `系统设置 → 蓝牙`，分别点击连接 **`Joy-Con (L)`** 和 **`Joy-Con (R)`**。
3. **浏览器授权 WebHID**：用 **Chrome / Edge / Arc** 打开 [https://joycon-poah-poe.pages.dev](https://joycon-poah-poe.pages.dev)，点击最右侧悬浮条顶部的 **手柄图标**，在弹窗中选中已连接的 Joy-Con（两只可依次授权）。
4. **平放校准（推荐首次使用执行一次）**：将两只手柄 **按键面朝上** 平放桌面，点击右侧 **准星校准图标**（或直接按手柄 `+` / `-` 键，或键盘 `C`）。校准后：
   - **按键面朝上** = **平面（阳面，暖木色）**
   - **弧形背面朝上** = **凸面（阴面，朱红色）**
5. **开始博杯**：
   - 拿起两只手柄转动，画面中的左右 3D 圣杯会实时 360° 同步跟随；
   - 在**床铺 / 抱枕 / 软垫**上轻抛（默认已针对软垫轻掷调优，避免摔伤手柄），落地静止约 0.4 秒后自动出结果；
   - 或放稳后直接按手柄 **`A` 键**确认结果，再按 **`A` 键**重置进入下一卦。

> **如何恢复给 Switch 用？**
> 本项目仅做纯软件蓝牙读取与临时 LED/震动控制，**不会刷写或修改 Joy-Con 任何固件**。用完直接把 Joy-Con **插回 Switch 机身两侧滑轨**即可自动重新配对。

### 2. 按键与快捷键速查

| 触发方式 | 作用 |
| --- | --- |
| Joy-Con **`A`**（或左手柄 `→`） | 确认当前朝向出杯 / 已有结果时重置准备下一卦 |
| Joy-Con **`B`**（或左手柄 `↓`） | 重置当前状态 |
| Joy-Con **`+` / `-`** 或键盘 **`C`** | 平放校准（归零航向并自动校正正反面极性） |
| 键盘 **`Space`** / **`Enter`** | 确认结果（未连手柄时触发 3D 模拟掷杯） |
| 键盘 **`F`** | 进入 / 退出网页全屏 |
| 鼠标拖拽 / 滚轮 | 360° 旋转、缩放观察 3D 圣杯 |

### 3. 博杯判卦规则

| 结果 | 圣杯朝向组合 | 含义 |
| --- | --- | --- |
| **圣杯** | 一平一凸（一阳一阴） | 神明应允 / 可行 |
| **笑杯** | 双平朝上（双阳） | 意未明或时机未熟，可重问再掷 |
| **阴杯** | 双凸朝上（双阴） | 神明不应 / 暂缓 |
| **立杯** | 任一杯近乎垂直侧立（`\|cos θ\| < 0.22`） | 罕见奇象彩蛋 |

---

## 技术原理

### 整体数据链路

```mermaid
flowchart LR
  A["Switch Joy-Con (L / R)<br/>LSM6DS3 六轴 IMU"] -->|"蓝牙 HID"| B["浏览器 WebHID API<br/>0x01 子命令激活 0x30/0x40"]
  B -->|"60Hz 封包 × 3子帧 = 200Hz"| C["原始 Int16LE 解码<br/>±8G 加速度 / ±2000dps 陀螺仪"]
  C --> D["左右手柄轴系归一<br/>+ Madgwick 6-DOF 四元数融合"]
  D --> E["Three.js 3D 圣杯<br/>SLERP 实时 360° 渲染"]
  D --> F["抛掷落地状态机<br/>LIVE → ARMED → SETTLING → RESULT"]
  F --> G["重力矢量投影判定<br/>圣杯 / 笑杯 / 阴杯 + 音效/HD震动"]
```

### 1. 为什么桌面浏览器能直读 Joy-Con 陀螺仪？

标准浏览器 `Gamepad API` 仅暴露按键与摇杆，不开放 IMU。而 Chromium 的 **`WebHID API`** 允许网页直接收发蓝牙 HID 原始报文（Vendor ID `0x057e`，左柄 Product ID `0x2006`，右柄 `0x2007`）：

1. 通过 Output Report `0x01` 发送子命令 `0x03 [0x30]` 切换为 **Standard Full Mode**；
2. 发送子命令 `0x40 [0x01]` 开启内置 6 轴 **IMU**；
3. 发送子命令 `0x48 [0x01]` 开启 **HD Rumble**，并用 `0x30` 点亮玩家 LED（左柄 1 灯、右柄 2 灯）。

### 2. `0x30` 输入报告的 200Hz 原始 IMU 解析

开启后，Joy-Con 以约 60Hz 发送 Report ID `0x30` 的输入报告，每个报告在字节偏移 `12–47`（WebHID 已剥离 Report ID 字节）内连续打包 **3 组间隔 5ms 的 IMU 采样帧**（等效 **200Hz**），每帧 12 字节小端有符号整数（`Int16LE`）：

| 帧内偏移 | 字段 | 物理量换算 |
| --- | --- | --- |
| `0 – 5` | 加速度计 X / Y / Z | `raw × (8 / 32768) ≈ raw × 0.00024414 G` |
| `6 – 11` | 陀螺仪 X / Y / Z | `raw × (2000 / 32768) × (π / 180) ≈ raw × 0.00106526 rad/s` |

由于左右 Joy-Con 内部 PCB 安装方向关于 X 轴翻转 180°，驱动层对右柄（`0x2007`）对 `(Y, Z)` 取反（行列式为 `+1`，保持右手坐标系），再经循环置换 `(X₃ = Y_jc, Y₃ = Z_jc, Z₃ = X_jc)` 映射到 Three.js 世界坐标系（`+Y` 朝上为平面法线）。

### 3. Madgwick 六轴四元数姿态融合（[src/joycon/ahrs.js](src/joycon/ahrs.js)）

- 对每包 3 组子帧逐帧以 `dt = 0.005s` 执行 **6-DOF Madgwick 梯度下降滤波**，直接输出无万向节死锁的四元数；
- **静止零偏自学习**：当 `|‖a‖ - 1G| < 0.08` 且角速度低于阈值时，持续自适应收敛陀螺仪零偏，大幅降低漂移；
- **高动态自适应权重**：抛掷翻滚期间加速度远离 `1G` 时自动降低加速度计修正权重，防止离心力与撞击尖峰拉歪 3D 姿态。

### 4. 抛掷状态机与正反面判定（[src/engine/bobei-detector.js](src/engine/bobei-detector.js)）

- **状态流转**：`LIVE`（实时追踪）→ 检测加速度变化或高角速度进入 `ARMED`（翻滚中）→ 落稳后进入 `SETTLING`（连续静止 ~420ms 防弹跳误判）→ 锁定 `RESULT`（出杯）；再次拿起手柄会自动恢复 `LIVE`。
- **正反面计算**：将杯体局部平面法向量 `(0, 1, 0)` 经融合四元数旋转至世界坐标系，读取其竖直分量 `flatDot = n_world.y`：
  - `flatDot > 0` → **平面朝上（阳面）**
  - `flatDot < 0` → **凸面朝上（阴面）**
  - `|flatDot| < 0.22` → **侧立（立杯）**

### 5. 程序化 3D 圣杯建模与音效合成

- **3D 几何**（[src/scene/moon-block.js](src/scene/moon-block.js)）：基于双参数曲面 `(u, v) ∈ [-1, 1]²` 实时生成水密新月几何体，将平滑拱背与微倒角平面拆分为两个材质组，并用 Canvas 程序化绘制朱红大漆与暖木纹理（零外部 `.glb` 模型加载耗时）。
- **声学合成**（[src/engine/audio.js](src/engine/audio.js)）：使用 Web Audio API 叠加带通滤波瞬态噪声与硬木腔体共振谐波模拟红木落地叩击声，并分别为圣杯/笑杯/阴杯合成钟磬、木鱼与古钟音效。

---

## 项目结构

```text
├── index.html                    # 极简深色分栏主界面
├── public/
│   └── favicon.svg               # 圣杯 SVG 网页图标
├── src/
│   ├── main.js                   # 主控制器（WebHID、3D 舞台、按键与交互编排）
│   ├── styles.css                # 深色极简样式表
│   ├── joycon/
│   │   ├── webhid-driver.js      # Switch Joy-Con WebHID 协议驱动（0x30 IMU / LED / HD 震动）
│   │   └── ahrs.js               # 200Hz Madgwick 6-DOF 四元数融合与零偏校准
│   ├── engine/
│   │   ├── bobei-detector.js     # 抛掷检测状态机与圣杯/笑杯/阴杯判定
│   │   └── audio.js              # Web Audio 红木叩击与钟磬音效合成
│   └── scene/
│       ├── moon-block.js         # Three.js 程序化新月圣杯几何与纹理
│       └── altar-scene.js        # 极简 3D 舞台、360° 跟随与物理模拟抛掷
├── package.json
└── vite.config.js
```

---

## 本地运行与部署

### 本地开发

```bash
git clone https://github.com/cindy-yuchen/joycon-poah-poe.git
cd joycon-poah-poe
npm install
npm run dev
```

使用 Chrome / Edge / Arc 打开 `http://localhost:5173`（WebHID 仅在 `localhost` 或 `https://` 安全上下文下可用）。

### 部署到 Cloudflare Pages

```bash
npm run build
npx wrangler login
npx wrangler pages project create joycon-poah-poe --production-branch main
npm run deploy
```

---

## 致谢与参考

- 灵感来源：小红书「赛博博杯」（AirPods + iPhone 版，作者 @yetone）
- Switch 蓝牙 HID 协议逆向文档：[dekuNukem/Nintendo_Switch_Reverse_Engineering](https://github.com/dekuNukem/Nintendo_Switch_Reverse_Engineering)
- WebHID Joy-Con 参考实现：[tomayac/joy-con-webhid](https://github.com/tomayac/joy-con-webhid)

## License

[MIT](./LICENSE)
