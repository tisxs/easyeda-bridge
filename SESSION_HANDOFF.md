# 嘉立创 EDA Agent Bridge：会话交接

更新日期：2026-12-27。此文件是当前状态快照，替代旧机器的累积会话记录。

## 当前工作与用户要求

- 桥接位于 `C:\Users\whlhz\Desktop\easyeda-bridge`。
- 实际电路工程位于 **`C:\Users\whlhz\Desktop\feiwon\feiwon.eprj3`**，不在仓库内。保留整个 `feiwon` 文件夹，不能只复制工程索引。
- 用户明确表示：**电路板绘制将在其他终端进行，本终端只更新文档和清理临时产物，不继续绘图。**
- `feiwon` 由离线创建功能生成，包含一块板、一张带 A4 图框的原理图、一块空 PCB。只进行了读取工程信息和器件搜索，**没有放置 ST-LINK 器件、连线或 PCB 布线**。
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

## 本次清理

- 删除仓库 `tmp/` 中的探测脚本、会话文件、下载缓存和临时测试工程。
- 删除 `reports/` 旧测试报告、`screenshots/` 旧截图及空的 `designs/` 下载目录；验收结论已记入本文件和设计说明。
- 仓库 `projects/` 已按用户此前要求删除。`projects/offline-demo` 不再存在；当前工作工程仅为桌面 `feiwon`。
- 已删除本次在 `D:\WorkStation\JLC_Project` 创建的两个空白探测工程 `BridgeOfflineProbe-1798352646504`、`NativeTargetProbe`；保留 feiwon 和原有工程。
- `tmp/`、`reports/`、`screenshots/`、`projects/` 均设为忽略目录，相关命令运行时按需重建。
- 保留源码、示例计划、模板、测试和必要设计文档。用户已要求将今天的更新同步到远程 `origin/main`；实际提交与同步状态以 `git log`、`git status` 和远程分支为准。

## 其他终端恢复提示

```text
读取 C:\Users\whlhz\Desktop\easyeda-bridge\SESSION_HANDOFF.md 和 README.md。
继续桌面 C:\Users\whlhz\Desktop\feiwon\feiwon.eprj3 的 ST-LINK 电路设计。
用户已确定：官方 STLINK-V3MODS 模块底板，SWD + SWO + 复位，USB-C 供电，目标板自行供电。
此前只做过空白工程创建和只读查询，没有绘制电路；官方手册下载失败且离线库没有准确模块匹配。
先核实当前工程和会话、取得可靠引脚及封装资料，再实施；不要执行旧双器件演示计划，不要复用旧会话 ID。
```
