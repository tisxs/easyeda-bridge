# easyeda-bridge

Agent 与嘉立创 EDA 专业版之间的任务级桥接层。

仓库：https://github.com/tisxs/easyeda-bridge

```text
Agent ──MCP / Node──▶ easyeda-bridge ──CLI──▶ JLCEDA Pro 编辑器扩展 API
```

Agent 只提交 JSON 计划；会话开关、分批、超时、保存、DRC、截图与结构化回传由本层负责。

## 当前工程与交接

实际设计工程是桌面 `C:\Users\whlhz\Desktop\feiwon\feiwon.eprj3`，用户在其他终端绘制。本轮仅审查桥接，未读取或修改该设计；此前空白工程记录不代表其当前状态。

已确定方案：官方 **STLINK-V3MODS 模块底板**，SWD + SWO + 复位，USB-C 供电，目标板自行供电。官方引脚及封装资料尚未取得，离线模糊搜索未找到准确模块。详见 [SESSION_HANDOFF.md](SESSION_HANDOFF.md)，接手时重新读取实际工程和会话状态。

仓库只保留桥接源码、示例计划、文档、运行必需的空白模板和回归测试。临时代码、报告、截图和测试工程默认写入桌面 `easyeda-bridge-artifacts/`；可用 `EASYEDA_BRIDGE_ARTIFACTS` 指定其他桌面目录。示例计划来自历史双器件演示，不能直接应用到 feiwon。

## 官方 API 审查（2026-12-27）

本机重新核实为 **4.1.140.8cc86230**。已阅读官方指南全部 13 页并核对相关参考及本机签名；差距、版本依据、实测/模拟测试和未覆盖项见 [API 审查报告](docs/api-audit-20261227.md)。本轮 **55/55 测试通过**，独立 OFFLINE 工程完成走线/过孔回读、磁盘核对、原理图 Source 保存、重开、短路反例、详细 DRC、飞线与 Gerber 导出。

```powershell
node inspect-bridge.js
node inspect-bridge.js --session <会话ID> --pcb
node export-pcb.js --session <会话ID> --kind gerber --out 'C:\Users\whlhz\Desktop\board-gerber.zip'
# 网表 File 输出取决于当前工程；本轮独立焊盘夹具未取得有效文件，命令会报错
node export-pcb.js --session <会话ID> --kind netlist --out 'C:\Users\whlhz\Desktop\board-netlist.json'
```

诊断区分方法存在、查询返回、不可用及失败；存在方法不等于已验证。导出拒绝覆盖，检查字节数和磁盘读回，`designValidated:false` 表示未替代设计/制造验收。实际差分对、规则、等长组可读取；官方极速引擎有成对布线参数，但本轮缺少叠层、接口时序和阻抗依据，没有执行或宣称差分设计合格。普通路由器继续拒绝差分网，且会检查工程里的实际差分定义。

## 学习中心规范与审查

依据用户指定的[电子硬件设计学习中心](https://wiki.lceda.cn/zh-hans/design-production/)，建立了 **162 个 URL 的逐节覆盖清单**（150 个目录链接及 12 个关联页面）。来源、实现映射和人工审查范围见 [覆盖清单](docs/learning-center-coverage.md)，配置与验收方法见 [工程规则说明](docs/engineering-rules.md)。不是所有内容都能由编辑器脚本自动验证；选型、SI/PI、热、机械和制造条件需要项目证据，教育管理小节只保留参考。

```powershell
npm test
# 在桌面生成所有小节的审查模板，拒绝覆盖已有文件
node design-review.js --init --all-sections
node design-review.js --plan <审查文件.json>
# 对任意电路检查预期网络和 NC 引脚
node netlist.js --session <会话ID> --expect <连接意图.json>
```

审查模板记录版本、审阅人、证据和交付文件摘要；未完成的 ERC、网表、PCB DRC、关键电路、机械、DFM 或制造预览不能报通过。文件校验只证明完整性和摘要一致，不冒充生产文件内容或电路功能验收。

## 环境

- Windows + Node.js >= 18（当前本机 v26.1.0）
- JLCEDA Pro CLI（当前本机 `D:\Software_Tool\lceda-pro\lceda-pro.exe`，编辑器 4.1.140）
- 官方 CLI 从 V4.1.70 起内置；详细 PCB DRC/飞线要求 4.1.93+，Source 落盘 4.1.106+，原理图一致性 4.1.118+。完整桥接仅在 4.1.140 实测，缺失必要接口会拒绝操作
- 路径写在 `config.json` 的 `cliPath`，也可用 `LCEDA_PRO_CLI` 或 `--cli` 覆盖

自检（PowerShell 下必须接 `| Out-String`，否则看不到输出）：

```powershell
& 'D:\Software_Tool\lceda-pro\lceda-pro.exe' doctor | Out-String
```

编辑器服务运行时应返回 `connected:true`、`versionMatch:true`；服务尚未启动时 `connected:false` 不等于安装失败。CLI 会写应用日志目录，受限终端需要相应写权限。

## 离线新建完整工程

```powershell
node create-project.js --out 'C:\Users\whlhz\Desktop\my-board'
# 可选：用本地客户端严格格式校验，再两轮打开、保存、关闭验证
node create-project.js --out 'C:\Users\whlhz\Desktop\another-board' --verify
# 对已生成且未打开的空白工程单独复核（会保存文档）
node project-verify.js --project 'C:\Users\whlhz\Desktop\my-board'
```

默认创建只读本地模板、写本地文件，**不需要启动 EDA、不调用 CLI、不联网、无需登录或安装 npm 依赖**。模板由 4.1.140 官方客户端在全离线模式生成，已完成客户端重开验证。

以上路径是新建工程示例；不要用已有 `feiwon` 再执行创建。`project-verify.js` 只用于空白工程，且会保存文件，不用于已开始绘图的工程验收。

```text
my-board/
├── my-board.eprj3
├── sch/Schematic1/
│   ├── P1.esch2
│   └── Schematic1.ecfg
└── pcb/PCB1.epcb2
```

- `.eprj3` 是工程索引，必须与 `sch/`、`pcb/` 一起保留；原理图实际扩展名为 `.esch2`，PCB 为 `.epcb2`。
- 包含一块板、带 A4 图框的空原理图和空 PCB；板框及电路内容可随后通过现有桥接添加。
- `--out` 为新工程的最终目录，可使用中文/空格路径；工程名默认为目录名。可显式传 `--name`，但必须与目录名一致。`--description` 设置描述。
- 已有目录/文件一律拒绝，无覆盖参数。先在临时目录生成并校验，再独占创建目标目录，工程索引最后写入；失败时只清理本次写入的文件。
- 每次生成独立的文档/板标识，并同步更新工程关联和内嵌图框引用。模板文件有摘要检测，发现意外修改即拒绝创建。
- `--verify` 会启动脚本专用的隐藏 `OFFLINE` 会话，不改变全局模式、不关闭用户会话。要求支持 `open --mode offline` 的 CLI，当前验证版本为 4.1.140；其他旧版本未验证。客户端需要对自己的日志目录有写权限。
- 输出仍为 JSON 信封。可选客户端验证失败时，已生成工程保留，`ok:false`、`data.project` 返回实际路径；未加 `--verify` 时 `validation.editor` 为 `not-run`，不冒充客户端验收。
- 官方单文件校验中的跨文件引用 `info` 由桥接的工程级关联检查补足；不做生产制造检查。

测试：`npm run test:project`。本机 9 项测试通过，包括中文路径、引用损坏拒绝、并发保护、失败清理，以及 Node 26 权限模型下禁止网络与子进程时创建成功。

实现说明见 [离线创建方案](docs/offline-project-design.md)，模板来源见 [模板说明](templates/blank-4.1.140/README.md)。

## 基础任务脚本

```powershell
node place.js      --project <工程路径> --plan plans\plan.example.json
node netflag.js    --project <工程路径> --plan plans\plan.example.json
node wire.js       --project <工程路径> --plan plans\plan.example.json
node drc.js        --project <工程路径>
node capture.js    --project <工程路径> --doc sch --page 1
node apply-plan.js --project <工程路径> --plan plans\plan.example.json --capture
```

- 所有脚本都支持 `--session <可见会话ID>` 替代 `--project`，复用已打开的 GUI 会话且不关闭它。**推荐优先使用 `--session`**。
- 会话 ID 用 `lceda-pro session list | Out-String` 查询，取 `origin:"user"` 且 `path` 指向目标工程的那条。
- `--project` 可以是 `.eprj3` 文件或所在目录，目录必须恰好包含一个工程索引，存在歧义即拒绝。
- 通用参数：`--timeout <ms>`、`--keep`（调试用，保留会话）、`--cli <路径>`。
- `apply-plan.js` 额外支持 `--skip-drc`、`--capture [sch|pcb]`、`--drc-timeout <ms>`。
- 所有命令只输出一个 JSON 信封 `{ ok, operation, data, error }`，失败时退出码为 1。
- 创建会话不自动重试；通用工程入口可用 `--mode offline`，仅在本机帮助确认支持会话级模式后调用。`invoke` 超时不会取消编辑器代码：失败信封保留原始错误、`sessionId`、`codeFile` 和 `outcomeUnknown`，不得直接重放写入；自动打开的会话在结果不明或业务失败时保留供回读处理。

## 计划格式

见 `plans/plan.example.json`。一个文件包含三个阶段，可只填其中一部分：

| 字段 | 含义 |
| --- | --- |
| `components[]` | `deviceName`、`designator`、`x`、`y` 必填；`libraryUuid`/`subPartName`/`rotation`/`pageName` 可选 |
| `netFlags[]` | `net`、`x`、`y` 必填；`type`（默认 `Power`）、`rotation`、`pageName` 可选 |
| `wires[]` | `points` 为 `[[x,y],...]` 折线，至少两点；`net`、`pageName` 可选 |
| `schematicName` / `pageName` | 多原理图须指定名称；Source 批处理缺省第一页，布局/自动连线在多图页时须显式指定 |
| `save` | 默认 `true`，每批结束保存原理图 |

执行顺序固定为 **元件 → 网络符号 → 导线**，因为网络符号先命名网络，导线再引用它。

原理图坐标/短桩单位为 **10 mil**，PCB 坐标/线宽为 **mil**；DRC 配置有自己的 `unit`，不能将配置数值未经换算用于几何接口。

## 已验证行为与约束

- 无头会话 `open --headless true` → `invoke --code-file` → `session close --destroy` 已在本机跑通。
- `invoke` 的 `ok:true` 只表示代码执行完成；本层同时检查每个 Source API 返回的 `ok/error`，失败计入 `data.failed`。
- `--args` 与 `--code` 受 Windows 约 32 KB 命令行限制：源码一律走 `--code-file`，计划按约 9000 字符分批。
- Source 写入后显式检查画布一致性与落盘屏障结果；不把固定延时作为完成依据。`apply-plan.js` 在同一会话完成写入和检查，避免重复打开窗口。
- `sch_Drc.check(true,false,true)` 返回详细数组；只有 `fatalError + error` 为 0 才算通过，`warn` 单独计数。
- 导线不做吸附：端点必须完全重合，相邻点必须水平或垂直，零长度段与斜线在本地校验即拒绝。
- **版本相关行为**：旧机器 4.1.128 无头会话曾取不到图页；本轮 4.1.140 隐藏会话已验证原理图/PCB 打开保存、PCB DRC/飞线和 Gerber。真实器件全流程、截图等仍须按项目验证。
- **写完必须等落盘**：`SCH_SourceDocument.waitForPersistReady({ projectId, timeoutMs })`，否则关闭会话时改动可能丢失（曾出现放置返回成功但工程文件中没有该器件）。
- **落盘与画布是两条链路**：磁盘最新用 `waitForPersistReady`，画布/DRC 最新用 `sch_Document.waitForAllDocsConsistent`。
- `SHOWDANDLING` 表示单端网络（该网络只有一个引脚），同名网络接到第二个器件引脚后即可消除；`CHECKFLOATPIN` 则是引脚完全没接线。

## 原理图规整布局与联动（推荐）

`sch-layout.js` 用于已有器件的显式坐标布局、关联短桩与网络标签联动重建，以及写入前后的版面检查。计划示例见 `plans/sch-layout.example.json`。

```powershell
node sch-layout.js --session <会话ID> --plan plans\sch-layout.example.json --dry-run
node sch-layout.js --session <会话ID> --plan plans\sch-layout.example.json --capture
node sch-layout.js --session <会话ID> --plan plans\sch-layout.example.json --check --skip-drc --capture
```

- `moves[]` 必须明确给出位号和目标 `x/y`，不做黑盒自动排版；`grid` 缺省为 10，`stub` 缺省为 40。
- `drawingArea` 限定专用元件摆放区，`titleBlock` 为禁入区；器件本体、标签或两者间距不合格时拒绝写入。
- 检查器件重叠与间距、导线穿越符号、不同网络交叉、非正交线、标签压符号、标签互相重叠及标签脱离导线。
- 网络标签与符号的保守间距由 `labelClearance` 控制，缺省为 2 格；普通短桩为 40 个原理图单位（400 mil），避免文字贴近符号。
- VCC/3V3 等电源标签放在器件上方，GND/VSS 标签放在同 X 坐标下方；`powerOffset` 控制到器件的距离。
- 移动时只删除并重建属于目标器件的单引脚、带网络标签短桩；其他导线和标签保持不动。共享导线、多引脚直连线或无标签导线会在预检阶段报 `UNSUPPORTED_SHARED_WIRE`，不会静默改写。
- `--dry-run` 只读取真实几何并模拟最终版面；`--check` 不移动器件，只检查当前原理图。写入后依次等待落盘与画布一致，再执行版面检查和可选 DRC/截图。

## 自动对齐引脚

`auto-connect.js` 读取器件真实引脚几何，自动生成引出线与网络标签，无需手写坐标：

```powershell
node auto-connect.js --session <会话ID> --designator U1 --stub 40 --capture
node auto-connect.js --session <会话ID> --designator U1 --pins 4,8 --cleanup --cleanup-ids <旧图元ID1,旧图元ID2>
```

- 内部调用 `SCH_SourcePin.getGeometry`，支持左、右、上、下四个引脚方向，未知方向拒绝推断。
- 短桩缺省为 40 个原理图单位（400 mil）；已有器件需要整体移动并保持电源/地上下对齐时，优先使用 `sch-layout.js`。
- 网络名默认取引脚名，可用 `--net-map '{"4":"GND","8":"VCC"}'` 覆盖；`--pins` 限定只连部分引脚。
- `--cleanup` 必须同时提供 `--cleanup-ids`，仅移除明确列出的旧网络符号/导线，不能删除目标器件或整页所有导线。省略 ID 列表即在写入前拒绝。
- 结束后自动 `save` → 等落盘 → DRC → 可选截图，报告写入桌面产物目录的 `reports/`。

## 网表导出与独立连通性验证

```powershell
node netlist.js --session <会话ID> --pair U1,U2
node netlist.js --session <会话ID> --out 'C:\Users\whlhz\Desktop\my-netlist.json'
```

- 调 `SCH_ManufactureData.getNetlistFile(name,'EasyEDA')` 导出原始网表到桌面产物目录的 `reports/netlist-<时间戳>.json`，同时写出简化版 `parts + nets`。
- `--pair U1,U2` 做**独立于 DRC** 的逐脚断言：两器件引脚号集合一致、同号引脚同网、每个网络的成员恰好是预期的引脚对。
- 不加 `--pair` 时报告未连接引脚；`stats` 始终给出器件数、引脚数、网络数与单端网络列表。
- 失败类型：`PART_NOT_FOUND`、`MISSING_PIN`、`NET_MISMATCH`、`NET_MEMBERS`、`UNCONNECTED_PINS`，并以退出码 1 返回。
- 已用故意错连/缺脚/断开的网表做反向自测，确认断言会报错而非永远通过。

## PCB 导入、摆放与两侧网表比对

下述电路操作的实测数据来自旧机器 4.1.128 的双器件演示工程，不代表当前 feiwon 已有这些内容或通过验证。

```powershell
node pcb-place.js --session <会话ID> --plan plans\pcb.example.json --capture
node pcb-place.js --session <会话ID> --plan plans\pcb.example.json --skip-import
```

- 计划格式：`{ "importChanges": true, "pcb": [{ "designator": "U1", "x": 1000, "y": 1000, "rotation": 0 }] }`，坐标单位为 PCB 数据单位（mil），必须显式指定，不做自动布局。
- 流程：导出原理图网表 → 激活 PCB → `importChanges(undefined, true)` 全量导入 → 逐个 `modify` 摆放 → **重新 `get` 回读坐标** → 保存 → 从焊盘重建 PCB 网表 → 与原理图逐脚 diff。
- 比对错误类型：`MISSING_IN_PCB`、`EXTRA_IN_PCB`、`NET_MISMATCH`，全部为空才算通过。
- **PCB 网表仍使用真实焊盘比对**：本轮 `pcb_Net.getNetlist('EasyEDA')` 在独立焊盘夹具中超时，不能宣称该版本所有工程均支持或均不支持。脚本继续读取器件焊盘 `PadNumber/Net/X/Y/Layer`，同号焊盘网络冲突会失败；网络分配一致不等于铜已经连通。
- **坐标回读必须带容差**：曾读回 `999.9999999999999` 而非 `1000`，脚本用 `1e-6` 容差判定，避免浮点误报。
- `--skip-import` 跳过全量导入，计划内的摆放仍会执行。保存不再使用无法取消底层操作的 20 秒竞速超时；受 CLI 总预算限制，结果不明时不得重试写入。`pcb-place.js` 回读坐标/旋转/图层，并对本地单 PCB 的 eprj3 核对实际存盘字段。

## 布局与布线

```powershell
node pcb-route.js --session <会话ID> --plan plans\route.example.json --dry-run
node pcb-route.js --session <会话ID> --plan plans\route.example.json --capture
```

顺序固定为**先布局、再布线**：先用 `pcb-place.js` 完成器件摆放。路由计划的 `layout` 现在只核对实际位置，不再移动器件，避免 `--dry-run` 产生写入副作用。随后读取真实焊盘坐标，由 `lib/route.js` 生成走线几何，通过本地及编辑器双重检查后才写入。

- PCB 走线规则：**主走线横平竖直，转弯使用 45° 倒角，不允许直角或锐角**。45° 指倒角线相对水平/竖直的方向，相邻线段的内夹角为 135°；原理图正交连线规则不变。
- 走线策略：同名焊盘对采用「顶层竖直引出 → 45° 倒角 → 过孔 → 底层水平通道 → 过孔 → 45° 倒角 → 顶层竖直引入」。过孔处也检查方向变化，不能用换层掩盖直角。
- 参数：`width`（线宽 mil）、`offset`（首通道距焊盘排距离）、`pitch`（通道间距）、`chamfer`（倒角 X/Y 投影长度，默认 20mil）、`clearance`（异网铜边距，默认 6mil）、`topLayer`/`bottomLayer`（仅顶底铜层）、`viaHole`/`viaDiameter`。`offset` 必须大于 `chamfer`，焊盘 X 间距须大于两倍 `chamfer`；空间不足时报错，不退回直角。数值为演示默认，不代表所有工艺的制造能力或载流保证。
- `nets` 可限定只布部分网络；`--dry-run` 只输出规划与交叉检查。
- 验证：`styleErrors`、`crossings`、`rules.errors` 为空且没有遗漏/跳过网络才允许写入。保留角度、交叉、线宽、孔环、板框/禁布区及网络限制检查；拒绝已有线段、圆弧、铜层折线、过孔和铺铜。该策略不提供完整障碍物避让，特殊铜仍须 DRC。写后比对实际几何（允许原生拆线）、孔径及本地 eprj3 存盘记录，要求详细 DRC 无违规/无失败项、全部飞线分页读完且为零；未知结果不能通过。
- `netRules` 显式指定网络类别和约束；差分、时钟、RF 等专用网络拒绝套用通道路由。它不从网名推断协议，也不计算阻抗、回流完整性或载流能力。

新规则每个双焊盘网络生成 5 段线与 2 个过孔（8 网络共 40 段、16 过孔）。`npm run test:route` 验证倒角、连通端点、角度拒绝、斜线交叉和写入前门禁。历史 24 段走线的客户端验收属于旧策略；当前版本验证结果见 SESSION_HANDOFF，不自动修改已有工程。

## 铺铜与板边检查

```powershell
node pcb-pour.js --session <会话ID> --check-only                      # 只做板边检查
node pcb-pour.js --session <会话ID> --plan plans\pour.example.json --capture
```

- 板框从 `PCB_PrimitivePolyline`（层 11）读取，`getState_Polygon()` 返回对象而非字符串，形如 `{polygon:["R",0,3000,4000,3000,0,0]}`，即 `x∈[0,4000]`、`y∈[0,3000]`。
- 板边检查仅支持单个无圆角、轴对齐矩形，覆盖走线半线宽、过孔外径、常见焊盘外形和旋转；未知外形报未覆盖并失败，不能仅凭焊盘中心宣称通过。`--edge-limit` 默认 10mil。
- 铺铜用 `pcb_MathPolygon.createPolygon(['R',x,y,w,h,0,0])` 造轮廓，创建后必须 `rebuildCopperRegion()`，再用 `getCopperRegion().getState_PourFills()` 确认填充区域非空；保存、重建失败或未知结果均失败。显式给出网络、矩形和顶底层，不重复追加已有铺铜。
- 示例铺铜轮廓内缩 100mil，仅适用于示例板框；实际计划需匹配本板外形及工艺要求。铺铜后自动运行 PCB DRC；填充存在不证明无孤铜或网络全部连通。
- 当前铺铜输出显式标记 `persistence.verified:false` 和 `designVerified:false`：尚未对磁盘 POUR/POURED 的完整填充几何做语义比对。`ok` 仅表示已完成的内存操作及检查，不能当作持久化/制造验收。
- 脚本只关闭自己打开的 CLI 会话，不会触碰你在 GUI 中打开的窗口。

## Agent 接入

官方 CLI 自带 MCP，可直接挂到 Agent：

```toml
[mcp_servers.lceda-pro]
command = 'D:\Software_Tool\lceda-pro\lceda-pro.exe'
args = ["--mcp", "stdio"]
```

以上为配置示例，不表示当前终端已经配置 MCP。MCP 可用于文档查询和环境探索，批量操作使用仓库中的任务脚本。

## 继续开发

1. 其他终端按 [交接记录](SESSION_HANDOFF.md) 接手 feiwon，先取得官方模块的可靠引脚和封装资料。
2. 对真实选用器件读取几何，生成专用计划；旧布局联动只支持单引脚带标签短桩，旧路由脚本只支持特定焊盘对策略。
3. 新电路写入后重新检查落盘、原理图/PCB 网表、DRC 和截图；历史演示结果不能替代新工程验收。
