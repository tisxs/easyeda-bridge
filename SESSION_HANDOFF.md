# 嘉立创 EDA Agent Bridge：会话交接记录

保存时间：2026-12-25 10:59:51 +08:00
Codex 当前任务名：`嘉立创EDA Agent Bridge 搭建`
Codex threadId：`01a2aaf6-fd32-7ba3-bdb0-a00c03f80aa5`

> 本文件是跨重启续做所需的上下文快照，不是逐字聊天记录。重启后可直接在新会话中要求 Agent 阅读本文件并继续。

## 1. 用户目标

搭建 Agent 与嘉立创 EDA 专业版之间的高效接口，让 Agent 能规整地批量放置元器件、连线或放置网络标识符、执行 DRC，并形成可重复的执行与验证闭环。

当前阶段只关注 Agent 对软件的操作能力与效率，不评价电路功能和设计合理性。

## 2. 已确定的架构

```text
Agent
  ├─ MCP：文档查询、环境探索、一次性小改动
  └─ Node 任务脚本：可复现的批量操作
          ↓
C:\Users\osr\Desktop\easyeda-bridge
          ↓  lceda-pro open / invoke / session close
D:\lceda-pro\lceda-pro.exe
          ↓
嘉立创 EDA 专业版编辑器扩展 API（eda.*）
```

不自行重复实现官方 CLI 已有的会话管理、超时与 JSON 回传。官方 CLI 自带 MCP，批量规整操作则使用本地 `easyeda-bridge` 的任务脚本。

## 3. 已验证的环境事实

- Windows，默认 shell 为 PowerShell，工作目录为 `C:\Users\osr\Desktop`。
- Node.js：`v24.11.1`。
- CLI：`D:\lceda-pro\lceda-pro.exe`。
- 编辑器与 bridgeVersion：`4.1.128` / `4.1.128.eafc08c8`。
- `doctor` 已验证：`connected:true`、`versionMatch:true`、`resultChannel:true`。
- CLI 支持 `open`、`invoke`、`session list/close`、`doc api`、`format validate`、`--mcp stdio|http`。
- PowerShell 直接执行该 CLI 时可能捕获不到 stdout，必须接 `| Out-String`；Node `spawnSync` 已验证可以正常取得 JSON。
- MCP 配置已写入 `C:\Users\osr\.codex\config.toml` 第 79-81 行，并已通过当前会话的 MCP 工具实际调用 `doctor` 验证成功：

```toml
[mcp_servers.lceda-pro]
command = 'D:\lceda-pro\lceda-pro.exe'
args = ["--mcp", "stdio"]
```

## 4. 已完成的验证

1. 无头编辑器会话打开成功：`open --headless true`。
2. 使用 `invoke --code-file` 在无头会话内执行 `tmp/smoke.js` 成功。
3. 编辑器返回版本 `4.1.128`，以下命名空间均存在：
   `sch_Drc`、`pcb_Drc`、`sch_SourcePrimitiveComponent`、`sch_SourcePrimitiveWire`、`pcb_PrimitiveComponent`、`dmt_EditorControl`、`lib_Device`。
4. 冒烟会话 `a806ed5a-041f-44f6-9313-869399863197` 已通过 `session close --destroy true` 关闭。
5. 通过 `doc api` 核对过 `SCH_SourcePrimitiveComponent.add`、`addNetFlag`、`SCH_SourcePrimitiveWire.add`、`SCH_Drc.check` 的说明与参数。
6. 桥接层 11 个 JS 文件通过 `node --check`；`config.json`、`package.json`、`plans/plan.example.json` 均通过 JSON 解析。
7. `tmp/selftest.cjs` 自测通过：CLI 定位、doctor、计划读取、分批以及斜线导线拒绝均正常。

## 5. 已生成的文件

根目录：`C:\Users\osr\Desktop\easyeda-bridge`

- `lib/cli.js`：CLI 定位、项目打开、invoke、会话关闭、JSON 信封、参数解析。
- `lib/snippets.js`：在编辑器 async function body 中执行的 Source API、DRC、截图代码片段。
- `lib/plans.js`：JSON 计划读取与校验；约 9000 字符分批，避免 Windows 命令行长度限制。
- `lib/batch.js`：place/netflag/wire 共用的分批执行与结果汇总。
- `lib/tasks.js`：DRC、截图、报告和图片写入。
- `place.js`：批量放置原理图器件。
- `netflag.js`：批量放置网络符号。
- `wire.js`：批量创建正交导线。
- `drc.js`：原理图 DRC，报告写入 `reports/`。
- `capture.js`：原理图或 PCB 截图，图片写入 `screenshots/`。
- `apply-plan.js`：按“元件 → 网络符号 → 导线”执行，在新会话中 DRC，可选截图。
- `plans/plan.example.json`：示例计划，**坐标只是占位值**。
- `README.md`：使用说明和约束。
- `tmp/smoke.js`：编辑器端冒烟代码，不能当作普通 Node 文件运行。
- `tmp/selftest.cjs`：本地自测脚本。

常用命令：

```powershell
Set-Location 'C:\Users\osr\Desktop\easyeda-bridge'
node .\tmp\selftest.cjs
node place.js      --project <工程路径> --plan plans\plan.example.json
node netflag.js    --project <工程路径> --plan plans\plan.example.json
node wire.js       --project <工程路径> --plan plans\plan.example.json
node drc.js        --project <工程路径>
node capture.js    --project <工程路径> --doc sch --page 1
node apply-plan.js --project <工程路径> --plan plans\plan.example.json --capture
```

所有任务脚本统一返回 `{ ok, operation, data, error }`，失败时退出码为 1。

## 6. 必须保留的实现约束

- `invoke` 顶层 `ok:true` 只说明代码运行结束，不代表业务操作成功；脚本已继续检查每个 Source API 的 `ok/error`。
- 大型源码走 `--code-file`；`--args` 必须是 JSON 对象，计划按约 9000 字符分批。
- Source API 写入后，网表和 DRC 异步刷新，通常约 1 秒；`apply-plan.js` 在新会话里做 DRC/截图。
- `sch_Drc.check(true,false,true)` 返回详细数组；当前脚本以 `fatalError + error === 0` 为通过，warning 单独计数。
- 导线 API 不吸附：端点必须完全一致，只接受水平/垂直段；零长度和斜线由本地校验提前拒绝。
- 元件放置前应使用 `LIB_Symbol.getGeometry` 获取真实锚点、包围盒与引脚相对坐标；目前尚未接入自动生成坐标。
- 当前只实现原理图侧批量操作。PCB 的 `importChanges`、批量移动、布线、铺铜与 PCB 几何复核尚未加入此骨架。
- 只关闭脚本自己创建的 CLI 会话，绝不能关闭用户 GUI 会话。

## 7. 文档来源的边界

- 用户最初提供在线页面 `https://prodocs.lceda.cn/cn/api/user-guide/using-extension.html`，但在线检索未成功，不能声称已经读取该正文。
- 本地 `C:\Users\osr\Desktop\嘉立创EDA专业版用户指南.html` 实际保存的是文档首页，配套 metadata 只有导航和远程资源映射，不是目标正文。
- 后续实现主要依据本机 CLI 的 `--help`、`doc api` 实时返回，以及本地参考技能 `C:\Users\osr\.codex\skills\easyeda-eprj3-skill-main` 中已有代码。

## 8. 保存时的状态与未完成事项

- 用户 GUI 工程 `C:\Users\osr\Desktop\fewacnao\fewacnao.eprj3` 已由 `apply-plan.js` 写入示例内容：1 个器件（U1）、2 个网络符号（VCC/GND）、2 段导线。该写入是用户明确要求的。
- DRC 已通过（0 error / 2 warn，warning 为悬空引脚与浮动标记），截图保存为 `screenshots/P1.png`。
- **重要限制**：无头会话（`open --headless true`）在当前版本取不到原理图页面，`sch_Drc.check` 报 `doctype(0) not support`；DRC 与截图只能在可见 GUI 会话中执行。脚本已改为调用 `activateDocument` + `waitForDocumentReady` 并复用用户 GUI 会话。
- 已新增 `auto-connect.js` + `lib/connect.js`：通过 `SCH_SourcePin.getGeometry` 读取真实引脚坐标与 `side`，自动生成引出线与网络标签。U1、U2 各 8 个引脚已自动连接，最终 DRC `0 error / 0 warn`，截图 `screenshots/P1.png`。
- 新踩到的坑（已修复并写入 README）：写完 Source 后必须 `SCH_SourceDocument.waitForPersistReady({projectId})`，否则关会话会丢改动；无头会话不能做画布操作，脚本现均支持 `--session` 复用 GUI 会话；`SHOWDANDLING` 是单端网络提示，同名网络成对后即消失。
- 已新增 `netlist.js` + `lib/netlist.js`：导出 EasyEDA JSON 网表（原始 + 简化 parts/nets 两份），`--pair U1,U2` 独立逐脚断言，不依赖 DRC。fewacnao 实测 `parts:2 pins:16 nets:8`、无单端网络、无未连接引脚、`problems:[]`。已用故意错连/缺脚/断开/缺器件做反向自测，确认会正确报错。
- Codex MCP 已配置并验证：`connected:true`、`versionMatch:true`、`resultChannel:true`。
- 已完成 PCB 侧验证：新增 `pcb-place.js` + `lib/pcb.js`，`importChanges(undefined,true)` 成功把 U1/U2 导入 PCB，按 mil 坐标批量摆放（U1 1000,1000；U2 2400,1000），回读坐标一致（浮点用 1e-6 容差）。PCB 网表改用焊盘重建（`pcb_Net.getNetlist()` 实测返回空字符串），与原理图逐脚 diff `netlistProblems:[]`，16 焊盘 8 网络完全对应。截图 `screenshots/pcb.png` 可见两器件同排、飞线正确。
- 上次结束时等待用户选择：先在测试工程副本跑真实 `apply-plan`，还是先接 `getGeometry` 自动生成坐标。用户尚未选择。

## 9. 重启后的推荐续做顺序

## 8.1 布局与布线（本次新增）

- 新增 `pcb-route.js`、`lib/route.js`、`lib/route-write.js`、`plans/route.example.json`。
- 顺序为先布局后布线：U2 移至 `(2000,1000)`，与 U1 同向、同 Y、等距对齐。
- 走线策略：每网络「顶层短竖线 → 过孔 → 底层水平线 → 过孔 → 顶层短竖线」，通道等距排开，无蛇形、无跨网络交叉。
- 实测结果：8 网络 24 段走线 + 16 过孔全部创建成功，`crossings:[]`，`pcb_Drc.check` 返回空分组；独立 BFS 连通性复核 8 个网络全部 `connected:true`。
- 截图 `screenshots/pcb.png`：两排各 4 条平行等距走线，器件对齐。
- 未做：铺铜、生产制造规则复核（板边/孔环/阻抗/叠层）、3D 装配检查。客户端 DRC 通过不等于可投产。
- 已完成铺铜与板边检查：新增 `pcb-pour.js`、`lib/pour.js`、`plans/pour.example.json`。板框读自层 11 polyline（`getState_Polygon` 返回对象），范围 `x 0..4000 / y 0..3000`；板边检查 80 个图元，最小间距 729mil，无违规。顶层与底层 GND 铺铜按板框内缩 100mil 创建并 `rebuildCopperRegion`，两层 `filled:true`，铺铜后 `pcb_Drc.check` 为空。
- 仍未做：生产规则复核（孔环/叠层/阻抗/载流）、3D 装配检查、Gerber 导出。

1. 重新打开 Codex 近期任务 `嘉立创EDA Agent Bridge 搭建`；若找不到任务，新建会话并粘贴下面的恢复提示词。
2. 运行 `& 'D:\lceda-pro\lceda-pro.exe' doctor | Out-String`，确认客户端与 CLI 恢复连接。
3. 运行 `node C:\Users\osr\Desktop\easyeda-bridge\tmp\selftest.cjs`，确认桥接文件与 Node 环境正常。
4. 不直接操作用户原工程。先复制一个测试工程，再决定是验证现有 `apply-plan`，还是优先实现 `getGeometry` 自动布局。
5. 真实写入后必须检查返回的 `data.failed`，并复核 DRC 报告与截图，不能只看进程退出码。

## 10. 可直接粘贴的新会话恢复提示词

```text
请读取 C:\Users\osr\Desktop\easyeda-bridge\SESSION_HANDOFF.md 和 C:\Users\osr\Desktop\easyeda-bridge\README.md，继续“嘉立创EDA Agent Bridge 搭建”任务，最新状态以第 12 节为准。复用可见 GUI 会话，不要关闭；先运行 sch-layout.js --check --skip-drc 和 netlist.js --pair U1,U2 复核当前原理图。暂不做生产制造向检查，不要擅自更改 U2 的器件或封装绑定。
```

## 11. 本机工具备注

本次 PowerShell 中 `apply_patch.bat` 无法可靠传递多行补丁。实际通过其底层 `codex.exe --codex-run-as-apply-patch` 并转义双引号后成功写文件。若重启后遇到同样问题，先检查 `apply_patch` 的命令定义与传参方式，不要反复重写相同补丁。

## 12. 原理图版面规范化（最新状态，以此节为准）

- 用户要求暂不做生产制造向检查；本轮只处理原理图布局、连线、网络标签和连通性。
- 新增 `sch-layout.js`、`lib/sch-layout.js`、`plans/sch-layout.example.json`，支持 `--dry-run`、真实写入和 `--check` 只读复核。
- U1 已移至 `(300,500)`，U2 已移至 `(700,500)`，均位于 A4 中央绘图区，不再处于底部标题栏区域；器件保持同向、同 Y、等间距。
- 16 条原短桩及 16 个关联网络标签已随器件联动重建。普通短桩从 20mil 改为 40mil，标签与符号保留至少约 2 格净距。
- VCC 标签位于每个器件上方，GND 标签位于同一 X 坐标正下方；导线全部正交，不穿越器件本体，器件和标签均无重叠。
- 写入前模拟和写入后实际几何检查均得到 `components:2 wires:16 labels:16`、`errors:[]`、`warnings:[]`。EDA 折线折点会返回重复顶点，`parseLine` 已做连续重复点归一化，避免误报零长度线段。
- 最新截图：`screenshots/P1.png`。独立网表报告：`reports/netlist-2026-12-25T08-06-57-109Z.json`，结果为 2 器件、16 引脚、8 网络，无单端网络、无未连接引脚，U1/U2 逐脚比对 `problems:[]`。
- 当前原理图 DRC 的几何检查通过，但客户端另报 U2 `MISSDEVICE` 与 `MISSFOOTPRINT`（`reports/sch-layout-2026-12-25T08-06-13-148Z.json`）。本轮未擅自变更器件型号或封装绑定；这不影响上述逐脚网表连通性结论。
- 自动联动目前只接受单引脚、带网络标签的局部短桩。共享导线、多引脚直连线和无标签导线会在写入前拒绝，后续如需移动这类电路，应先由 Agent 给出明确的新走线路径。
- 继续复用可见 GUI 会话 `c8cbca9a-2a43-4928-9ae1-58e7f9486608`，不要关闭。常用复核命令：

```powershell
node sch-layout.js --session c8cbca9a-2a43-4928-9ae1-58e7f9486608 --plan plans\sch-layout.example.json --check --skip-drc --capture
node netlist.js --session c8cbca9a-2a43-4928-9ae1-58e7f9486608 --pair U1,U2
```
