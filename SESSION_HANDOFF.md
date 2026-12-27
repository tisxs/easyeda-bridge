# 嘉立创 EDA Agent Bridge：会话交接

更新日期：2026-12-27（官方 API 审查轮）。本轮结果见下节；后文学习中心/空白创建记录保留为历史背景，不等于本轮实测。

## 本轮完成：官方 API 审查

- 请求范围：读取官方指南全部章节及相关参考，实际改代码、测试、文档并同步 Git。已完成 13 页指南阅读，本机签名及接口探测；差距分类、官方链接、版本和证据见 [API 审查报告](docs/api-audit-20261227.md) 和 [来源摘要](docs/api-audit-sources.json)。
- 本轮开始工作区干净，基线 `b97dbe0`；既有 36 项测试通过。最终 **55/55** 测试通过，无跳过；全部 JS 和生成脚本语法检查通过。
- 新增 `inspect-bridge.js`（环境/能力/差分规则只读诊断）和 `export-pcb.js`（Gerber/网表文件导出，拒绝覆盖、字节及回读校验）。方法存在不等于已验证；导出不代表制造验收。
- 修复 CLI 重复 open、错误码丢失、超时关闭仍运行会话；共享原理图同步屏障严格检查结果，同一会话完成 apply-plan；补网表遗漏/空比较/重复位号、PCB 旋转/层回读、精确焊盘坐标和独立焊盘、走线几何/存盘比对、详细 DRC/完整飞线分页。保持主干横平竖直、45° 倒角和无直角/锐角限制。
- 原理图单位明确为 **10 mil**，`stub:40` 为 **400 mil**；PCB 几何为 mil，DRC 规则配置另有单位。自动连线支持四个引脚方向，未知方向拒绝；cleanup 改为必须提供具体图元 ID，多图选择不再静默落到错误图页。
- 独立 OFFLINE 实测：走线/过孔回读和磁盘核对成功；故意短路被详细 DRC 拒绝；删除后保存、原理图 Source 写入、关闭重开、DRC/飞线均通过。重开原生拆线从 2 段变 3 段，几何覆盖比对通过。Gerber 导出 12586 字节并读盘一致。
- 差分定义/读取/磁盘 NET 标记已实测；网络长度返回 800 mil。官方有成对布线、间距和等长组接口，但缺叠层、接口时序、阻抗/长度依据，本轮没有执行成对布线或声称差分合格。实际差分网络已被普通路由器拒绝，不能靠省略计划 `kind` 绕过。
- 真实失败：独立焊盘夹具的 `PCB_Net.getNetlist('EasyEDA')` 超时，`PCB_ManufactureData.getNetlistFile` 未返回有效非空 File。不能推广成所有工程均不支持；保留焊盘逐脚比对。`PCB_SourceDocument` 没有本机可查询签名，未采用。
- 尚未闭环：真实器件导入/摆放全链路复测、铺铜 POUR/POURED 完整填充落盘比对、复杂板/云工程/其他版本/差分设计验收。铺铜输出显式为 `persistence.verified:false`、`designVerified:false`，其操作成功不能当作整个设计验收。
- 本轮资料与中间产物全部在 **`C:\Users\whlhz\Desktop\easyeda-api-audit-20261227`**，含 `api-review-board`、`roundtrip-board` 两个工程。所有专用测试会话已收尾；差分聚合调用超时后未重放，经过只读/磁盘核对及检查剩余脚本后才关闭，不把超时当作已取消。
- 没有操作 `feiwon`，未进行发布、下单或真实设计外部提交。用户授权同步 `origin/main`，具体提交号和远程一致性以 Git 当前记录为准。

## 当前工作与用户要求

- 桥接位于 `C:\Users\whlhz\Desktop\easyeda-bridge`。
- 实际电路工程位于 **`C:\Users\whlhz\Desktop\feiwon\feiwon.eprj3`**，不在仓库内。保留整个 `feiwon` 文件夹，不能只复制工程索引。
- 用户明确表示：**feiwon 电路板绘制在其他终端进行。** 本终端最新任务是官方扩展 API 审查、桥接优化、验证并同步 Git；不改动 feiwon。允许在桌面独立临时工程中验证桥接。
- 历史创建时 `feiwon` 包含一块板、带 A4 图框的原理图和空 PCB，当时本终端没有绘制 ST-LINK。本轮未读取它，不能据历史记录断言其他终端尚未绘图。
- 已关闭本次遗留的 CLI 隐藏 OFFLINE 会话 `d57dc8d8-2dbf-4525-8a7c-c266a132352d`。其他终端接手时重新查询会话，不复用旧 ID，不关闭用户窗口。

## feiwon 已确认的设计需求

用户已选择全部推荐项：

1. 基于官方 **STLINK-V3MODS 模块**设计底板，使用模块自带的官方固件。
2. 调试接口为 **SWD + SWO + 复位**。
3. **USB-C 供电，目标板自行供电**，不设计向目标板提供可开关 3.3V 的方案。

尚未完成选型、原理图、PCB、板框及制造规则。尺寸、接口封装、模块 USB 实际接入方式等必须结合可靠资料确认，以上需求不等于已经验证硬件兼容性。

### 资料与器件库现状

- 尝试从 ST 官网获取 UM2502 用户手册、STLINK-V3MODS data brief，以及文档编号 `dm00550689.pdf`，均返回 HTTP 567；**没有成功取得或阅读 PDF**。
- 本机离线系统库 UUID：`0819f05c4eef4c71ace90d822a990e87`；另有本地库“模块元件库”和“FlyBack”。
- `LIB_Device.search('STLINK-V3MODS', ...)` 是模糊搜索，返回 ESP 模块、晶振等不相关项；**不能当作匹配的 STLINK-V3MODS 器件**。
- `LIB_Device.batchSearchDevices` 本地文档明确：全离线模式不可用；半离线/在线批量查询需相应网络可用。普通模糊搜索需核对真实型号、引脚和封装。
- 后续先取得官方引脚表、推荐连接和封装尺寸，再选用或建立准确的模块库；不根据相似搜索结果猜引脚。

## 当前环境

| 项目 | 当前值 |
| --- | --- |
| 系统 | Windows / PowerShell |
| Node | v26.1.0，代码要求 >=18 |
| CLI | `D:\Software_Tool\lceda-pro\lceda-pro.exe` |
| 客户端 | `4.1.140.8cc86230`，以 CLI/EXE 版本为准 |
| 全局模式 | HALF_OFFLINE；本次测试会话单独使用 OFFLINE |
| 配置 | 仓库 `config.json`，可用 `LCEDA_PRO_CLI` 或 `--cli` 覆盖 |

官方 CLI 从 V4.1.70 起内置；`waitForAllDocsConsistent` 要求 V4.1.118+；本次会话级 `open --mode offline` 仅在 4.1.140 实测。官方说明：<https://prodocs.lceda.cn/cn/api/guide/cli.html>。

PowerShell 捕获 CLI 输出需 `| Out-String`；Node `spawnSync` 可以直接取得 JSON。CLI 必须写应用日志 `C:\Users\whlhz\Documents\LCEDA-Pro\logs`，沙箱外调用可能需要环境授权。用户要求的桌面工程也不在仓库写入范围内。

没有编辑器服务运行时，`doctor` 的 `connected:false` 不代表安装失败。打开会话后再核对连接与版本。当前终端没有配置新的 MCP；README 中只是配置示例，旧电脑的 MCP 配置不可视为本机已安装。

## 已实现的离线创建功能

```powershell
node create-project.js --out 'C:\Users\whlhz\Desktop\new-board'
node create-project.js --out 'C:\Users\whlhz\Desktop\checked-board' --verify
```

不得对已有 `feiwon` 再执行创建；已有目标一律拒绝覆盖。`--out` 是最终工程目录，工程名与目录名一致。

- `create-project.js` / `lib/project-create.js`：纯 Node 本地模板实例化，不调用 CLI、不联网、无需登录和 npm 依赖。
- `lib/eprj3.js`：空白工程结构与跨文档引用检查；不是任意已绘制电路的通用验证器。
- `templates/blank-4.1.140`：官方客户端在 OFFLINE 会话创建保存的空白模板；这是运行时必需数据，**不可当作生成物删除**。
- `project-verify.js`：可选官方严格格式校验，随后两轮专用 OFFLINE 会话打开、保存原理图和 PCB、等待落盘、关闭、重开；只关闭自己的会话。仅用于空白工程，会保存文件。
- `test/project-create.test.js`：9 项测试通过，包括中文路径、独立文档 ID、拒绝覆盖、引用损坏、失败清理、并发保护和禁止网络/子进程时创建成功。最后一项需 Node 26。
- 原始生成物通过官方严格格式校验，error/warning 均为 0；跨文件引用 info 由工程级检查覆盖。两个测试工程完成两轮真实打开/保存/关闭验证；`feiwon` 本身通过本地结构校验并成功打开读取。

生成目录：

```text
feiwon/
├── feiwon.eprj3
├── sch/Schematic1/
│   ├── P1.esch2
│   └── Schematic1.ecfg
└── pcb/PCB1.epcb2
```

格式细节、模板来源与已知限制见 `docs/offline-project-design.md` 和 `templates/blank-4.1.140/README.md`。

## 原有桥接能力与使用边界

### 学习中心审查及桥接补强（2026-12-27）

- 来源：<https://wiki.lceda.cn/zh-hans/design-production/>。抓取目录 150 个链接及 12 个站内关联页面，共 **162 个 URL**，全部 HTML 和页面脚本成功取得；页面资源中发现 927 个图片引用。另行视觉查看布局指导 9 张图、走线指导 12 张图；没有宣称其余图片和视频均完成内容验收。
- `docs/learning-center-coverage.json` / `.md` 保存逐节来源、摘要指纹、适用类别和实现映射；`docs/engineering-rules.md` 说明约束、例值局限和人工审查边界。网站特定芯片/板型的阻抗、线宽、等长等值不作为通用硬规则。
- `lib/pcb-rules.js`：可配置线宽、铜边距、孔径、孔环、矩形板边/禁布区，以及按网络约束层、线长与过孔数。两焊盘通道路由拒绝显式声明的差分、时钟、RF 等专用网络。未分类网络有提示，不从网名猜协议。
- `pcb-route --dry-run` 修复器件移动副作用：路由 `layout` 只核对现有位置，调整须先用 `pcb-place`。漏选网络、跳过网络、空路由、错误焊盘层均不能静默通过；写入前拒绝已有线段/过孔/铺铜，防止重复叠加。
- `lib/drc.js` 以官方 PCB 布尔模式 + 详细分组树双重验收，未知格式不算通过。原理图未知 DRC 格式同样失败。保存返回 false、保存异常和落盘异常向上层传递，批处理失败后停止后续阶段。
- `lib/board-edge.js` 对常见焊盘外形/旋转计入边距，未知外形失败；只支持单个无圆角轴对齐矩形。铺铜检查真实填充子区域、拒绝重复追加，并执行 DRC。
- `netlist.js --expect` 支持任意预期网络成员及 NC，不再只依赖 U1/U2 同号引脚示例。
- `design-review.js --init --all-sections` 在桌面建立逐节审查模板；复核版本、证据、审查人、七个工程验收关口及七类交付文件摘要。用户提供的审查证据只做完整性检查；不自动验证器件功能、SI/PI、热、机械或生产文件内部内容，也不自动下单。
- 默认临时代码、报告、截图、审查模板及测试工作目录均移到桌面 `easyeda-bridge-artifacts`，可用 `EASYEDA_BRIDGE_ARTIFACTS` 覆盖。此次资料及验证根目录为 **`C:\Users\whlhz\Desktop\easyeda-bridge-validation-20261227`**；不在仓库存放中间产物。

此前学习中心轮的验证记录（本轮结果见文件开头）：

- `npm test`：36 项回归测试通过（离线创建 9、走线 8、工程约束 19）。包括 Node 26 权限模型下禁止网络与子进程的创建测试。
- 本机官方 4.1.140 CLI 核实 DRC、保存、焊盘形状/旋转、铺铜填充和图层接口。特别注意 PCB `getCopperRegion()` 返回填充图元对象，须调用 `getState_PourFills()` 取得数组，不能把对象本身当成数组。
- 桌面独立工程 `easyeda-bridge-validation-20261227/live-1798365986040` 通过官方格式检查及两轮 OFFLINE 保存、关闭、重开。第三次打开初始异步就绪不足，验证脚本增加轮询后继续成功；不能认为 `open` 返回即已就绪。
- 实际写入一个双焊盘 GND 测试网络：**5 段倒角线、2 个过孔**，PCB DRC 通过；顶/底铺铜分别生成 9/1 个填充子区域，铺铜后 DRC 通过；包含独立圆焊盘的板边检查通过。加入故意短路后 DRC 失败（2 个分组），正确拒绝。
- 测试专用 CLI 会话已关闭，未关闭其他用户会话；没有修改 feiwon。原文、抓取脚本、拼图和 `live-verification.json` 全部留在桌面验证目录。
- 真实编辑器测试仅证明此双焊盘用例，不等于任意板或 ST-LINK 的验收；PCB 保存成功仍需在重要交付中核对磁盘及重开。

### 新增 PCB 走线规范

用户要求主走线横平竖直，不走直角或锐角。实现为水平/竖直主干 + 45° 倒角，相邻线段内角 135°。

- `lib/route.js` 每网改为 5 段线 + 2 个过孔；`chamfer` 默认 20mil，空间不足即拒绝。异网检查支持 45° 段和铜边距。
- `lib/route-style.js` 统一检查角度，过孔换层连接也不得出现直角/锐角；`pcb-route.js` 和 `lib/route-write.js` 双重写入门禁。生成结果不会被计划中的自带 tracks/vias 覆盖。
- `plans/route.example.json` 增加倒角与间距，`npm run test:route` 提供几何和写入拒绝测试。
- 没有修改 feiwon；新策略已在上述桌面独立测试工程执行布线/DRC。对已有布线的整改须另行执行，不由脚本静默处理。
- 此规则仅针对 PCB 铜线，不改变原理图正交导线，也不改变板框。

- 批量原理图放置、网络标签、正交线：`place.js` / `netflag.js` / `wire.js` / `apply-plan.js`。
- 引脚几何连线、布局联动：`auto-connect.js` / `sch-layout.js`。
- DRC、截图、网表独立比对：`drc.js` / `capture.js` / `netlist.js`。
- PCB 导入与摆放、特定双器件布线、铺铜：`pcb-place.js` / `pcb-route.js` / `pcb-pour.js`。
- `plans/*.example.json` 是旧双器件演示计划，不是 feiwon 电路，坐标和网络不能直接套用。路由器只实现特定同名焊盘对的通道策略，不是通用任意电路自动布线。
- 原有电路任务曾在另一台电脑的 4.1.128 / fewacnao 工程验证；没有在当前 feiwon 完成全流程复测。旧工程的 U1/U2、DRC、截图结论不代表 feiwon。

必须保留的执行约束：

1. `invoke` 顶层 `ok:true` 仅表示执行结束，还需检查业务 `ok`、`failed`、保存及落盘错误。
2. 大型代码走 `--code-file`；JSON 参数分批，避免 Windows 命令行长度限制。
3. 先读 `LIB_Symbol.getGeometry` / `SCH_SourcePin.getGeometry` 获取真实坐标，再连线；导线不自动吸附。
4. 写后等待 `SCH_SourceDocument.waitForPersistReady({projectId})`；画布/网表/DRC另等 `sch_Document.waitForAllDocsConsistent`。
5. 工程树、文档打开均为异步；`open` 返回不等于工程/文档就绪。4.1.140 隐藏会话已验证文档打开/保存，DRC/截图等操作仍需各自验证。
6. 官方新工程首次打开会异步补建默认文档，过早手动添加会重复创建板和图页。离线模板路径避开此问题。
7. 仅关闭脚本自己创建的会话；不要在其他终端/编辑器持有工程时直接写盘。
8. 原 PCB 网表接口曾返回空字符串，已有实现从真实焊盘重建网表；坐标比较使用容差。

## 此前清理记录

- 删除仓库 `tmp/` 中的探测脚本、会话文件、下载缓存和临时测试工程。
- 删除 `reports/` 旧测试报告、`screenshots/` 旧截图及空的 `designs/` 下载目录；验收结论已记入本文件和设计说明。
- 仓库 `projects/` 已按用户此前要求删除。`projects/offline-demo` 不再存在；当前工作工程仅为桌面 `feiwon`。
- 已删除本次在 `D:\WorkStation\JLC_Project` 创建的两个空白探测工程 `BridgeOfflineProbe-1798352646504`、`NativeTargetProbe`；保留 feiwon 和原有工程。
- 仓库中的旧 `tmp/`、`reports/`、`screenshots/`、`projects/` 仍保留忽略规则；当前命令默认产物已改为桌面目录，不再在仓库重建它们。
- 保留源码、示例计划、模板、测试和必要设计文档。用户已要求将今天的更新同步到远程 `origin/main`；实际提交与同步状态以 `git log`、`git status` 和远程分支为准。

## 其他终端恢复提示

```text
读取 C:\Users\whlhz\Desktop\easyeda-bridge\SESSION_HANDOFF.md 和 README.md。
先阅读 docs/api-audit-20261227.md，核对 Git、客户端版本及会话；桥接审查已完成，本轮产物在桌面 easyeda-api-audit-20261227。
feiwon 由其他终端设计，本桥接维护终端不要自动开始绘制。
用户已确定：官方 STLINK-V3MODS 模块底板，SWD + SWO + 复位，USB-C 供电，目标板自行供电。
空白工程及官方手册下载失败是早期记录，接手真实设计时须重新核对，不能当作当前状态。
先核实当前工程和会话、取得可靠引脚及封装资料，再实施；不要执行旧双器件演示计划，不要复用旧会话 ID。
```
