# easyeda-bridge

Agent 与嘉立创 EDA 专业版之间的任务级桥接层。

仓库：https://github.com/tisxs/easyeda-bridge

```text
Agent ──MCP / Node──▶ easyeda-bridge ──CLI──▶ JLCEDA Pro 编辑器扩展 API
```

Agent 只提交 JSON 计划；会话开关、分批、超时、保存、DRC、截图与结构化回传由本层负责。

## 环境

- Windows + Node.js >= 18（本机验证 v24.11.1）
- JLCEDA Pro CLI（本机 `D:\lceda-pro\lceda-pro.exe`，编辑器 4.1.128）
- 路径写在 `config.json` 的 `cliPath`，也可用 `LCEDA_PRO_CLI` 或 `--cli` 覆盖

自检（PowerShell 下必须接 `| Out-String`，否则看不到输出）：

```powershell
& 'D:\lceda-pro\lceda-pro.exe' doctor | Out-String
```

期望 `connected:true`、`versionMatch:true`。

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
- `--project` 可以是 `.eprj3` 文件或所在目录，目录会自动定位索引文件。
- 通用参数：`--timeout <ms>`、`--keep`（调试用，保留会话）、`--cli <路径>`。
- `apply-plan.js` 额外支持 `--skip-drc`、`--capture [sch|pcb]`、`--drc-timeout <ms>`。
- 所有命令只输出一个 JSON 信封 `{ ok, operation, data, error }`，失败时退出码为 1。

## 计划格式

见 `plans/plan.example.json`。一个文件包含三个阶段，可只填其中一部分：

| 字段 | 含义 |
| --- | --- |
| `components[]` | `deviceName`、`designator`、`x`、`y` 必填；`libraryUuid`/`subPartName`/`rotation`/`pageName` 可选 |
| `netFlags[]` | `net`、`x`、`y` 必填；`type`（默认 `Power`）、`rotation`、`pageName` 可选 |
| `wires[]` | `points` 为 `[[x,y],...]` 折线，至少两点；`net`、`pageName` 可选 |
| `schematicName` / `pageName` | 缺省取第一张原理图 / 第一页 |
| `save` | 默认 `true`，每批结束保存原理图 |

执行顺序固定为 **元件 → 网络符号 → 导线**，因为网络符号先命名网络，导线再引用它。

## 已验证行为与约束

- 无头会话 `open --headless true` → `invoke --code-file` → `session close --destroy` 已在本机跑通。
- `invoke` 的 `ok:true` 只表示代码执行完成；本层同时检查每个 Source API 返回的 `ok/error`，失败计入 `data.failed`。
- `--args` 与 `--code` 受 Windows 约 32 KB 命令行限制：源码一律走 `--code-file`，计划按约 9000 字符分批。
- Source API 写入后网表 / DRC 异步刷新（约 1 秒）；`apply-plan.js` 因此在新会话中做 DRC 与截图。
- `sch_Drc.check(true,false,true)` 返回详细数组；只有 `fatalError + error` 为 0 才算通过，`warn` 单独计数。
- 导线不做吸附：端点必须完全重合，相邻点必须水平或垂直，零长度段与斜线在本地校验即拒绝。
- **无头会话限制（4.1.128 实测）**：`open --headless true` 拿不到原理图图页，`sch_Drc.check` 报 `doctype(0) not support`，`activateDocument` 返回 `false`。DRC、截图、按位号查找器件等画布操作必须在可见 GUI 会话执行。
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
- 网络标签与符号的保守间距由 `labelClearance` 控制，缺省为 2 格；普通短桩加大到 40mil，避免文字贴近符号。
- VCC/3V3 等电源标签放在器件上方，GND/VSS 标签放在同 X 坐标下方；`powerOffset` 控制到器件的距离。
- 移动时只删除并重建属于目标器件的单引脚、带网络标签短桩；其他导线和标签保持不动。共享导线、多引脚直连线或无标签导线会在预检阶段报 `UNSUPPORTED_SHARED_WIRE`，不会静默改写。
- `--dry-run` 只读取真实几何并模拟最终版面；`--check` 不移动器件，只检查当前原理图。写入后依次等待落盘与画布一致，再执行版面检查和可选 DRC/截图。

## 自动对齐引脚

`auto-connect.js` 读取器件真实引脚几何，自动生成引出线与网络标签，无需手写坐标：

```powershell
node auto-connect.js --session <会话ID> --designator U1 --stub 40 --capture
node auto-connect.js --session <会话ID> --designator U1 --pins 4,8 --cleanup
```

- 内部调用 `SCH_SourcePin.getGeometry`，按引脚 `side` 决定引出线方向（左侧向左、右侧向右）。
- 短桩缺省为 40mil；已有器件需要整体移动并保持电源/地上下对齐时，优先使用 `sch-layout.js`。
- 网络名默认取引脚名，可用 `--net-map '{"4":"GND","8":"VCC"}'` 覆盖；`--pins` 限定只连部分引脚。
- `--cleanup` 删除指定名称的旧网络符号（默认 VCC/GND）与全部旧导线，用于返工。
- 结束后自动 `save` → 等落盘 → DRC → 可选截图，报告写入 `reports/`。

## 网表导出与独立连通性验证

```powershell
node netlist.js --session <会话ID> --pair U1,U2
node netlist.js --session <会话ID> --out reports\my-netlist.json
```

- 调 `SCH_ManufactureData.getNetlistFile(name,'EasyEDA')` 导出原始网表到 `reports/netlist-<时间戳>.json`，同时写出简化版 `parts + nets`。
- `--pair U1,U2` 做**独立于 DRC** 的逐脚断言：两器件引脚号集合一致、同号引脚同网、每个网络的成员恰好是预期的引脚对。
- 不加 `--pair` 时报告未连接引脚；`stats` 始终给出器件数、引脚数、网络数与单端网络列表。
- 失败类型：`PART_NOT_FOUND`、`MISSING_PIN`、`NET_MISMATCH`、`NET_MEMBERS`、`UNCONNECTED_PINS`，并以退出码 1 返回。
- 已用故意错连/缺脚/断开的网表做反向自测，确认断言会报错而非永远通过。

## PCB 导入、摆放与两侧网表比对

```powershell
node pcb-place.js --session <会话ID> --plan plans\pcb.example.json --capture
node pcb-place.js --session <会话ID> --plan plans\pcb.example.json --skip-import
```

- 计划格式：`{ "importChanges": true, "pcb": [{ "designator": "U1", "x": 1000, "y": 1000, "rotation": 0 }] }`，坐标单位为 PCB 数据单位（mil），必须显式指定，不做自动布局。
- 流程：导出原理图网表 → 激活 PCB → `importChanges(undefined, true)` 全量导入 → 逐个 `modify` 摆放 → **重新 `get` 回读坐标** → 保存 → 从焊盘重建 PCB 网表 → 与原理图逐脚 diff。
- 比对错误类型：`MISSING_IN_PCB`、`EXTRA_IN_PCB`、`NET_MISMATCH`，全部为空才算通过。
- **PCB 网表不要用 `pcb_Net.getNetlist()`**：本版本实测返回空字符串。脚本改用 `PCB_PrimitiveComponent.getAllPinsByPrimitiveId` 读取每个焊盘的 `PadNumber/Net/X/Y/Layer`，这是可靠的独立依据。
- **坐标回读必须带容差**：曾读回 `999.9999999999999` 而非 `1000`，脚本用 `1e-6` 容差判定，避免浮点误报。
- `--skip-import` 用于已导入后的纯验证，避免重复全量导入；`save` 带 20 秒超时保护。

## 布局与布线

```powershell
node pcb-route.js --session <会话ID> --plan plans\route.example.json --dry-run
node pcb-route.js --session <会话ID> --plan plans\route.example.json --capture
```

顺序固定为**先布局、再布线**：`plan.layout` 先调整器件位置，然后读取真实焊盘坐标，由 `lib/route.js` 生成走线几何，Node 侧自检无交叉后才写入。

- 走线策略：同名焊盘对采用「顶层短竖线 → 过孔 → 底层水平线 → 过孔 → 顶层短竖线」，通道按 `offset + index*pitch` 等距排开，因此走线平行、无蛇形绕行、无跨网络交叉。
- 参数：`width`（线宽 mil）、`offset`（首通道距焊盘排距离）、`pitch`（通道间距）、`topLayer`/`bottomLayer`、`viaHole`/`viaDiameter`。
- `nets` 可限定只布部分网络；`--dry-run` 只输出规划与交叉检查。
- 验证：`crossings` 为空才允许写入；写完跑 `pcb_Drc.check`，并可用焊盘+走线+过孔做 BFS 连通性复核。

本例实测：U2 移至 `(2000,1000)` 与 U1 同向等距对齐，8 网络共 24 段走线、16 过孔，`crossings:[]`、`pcb_Drc` 返回空分组，8 个网络 BFS 连通性全部通过。

## 铺铜与板边检查

```powershell
node pcb-pour.js --session <会话ID> --check-only                      # 只做板边检查
node pcb-pour.js --session <会话ID> --plan plans\pour.example.json --capture
```

- 板框从 `PCB_PrimitivePolyline`（层 11）读取，`getState_Polygon()` 返回对象而非字符串，形如 `{polygon:["R",0,3000,4000,3000,0,0]}`，即 `x∈[0,4000]`、`y∈[0,3000]`。
- 板边检查覆盖走线端点、过孔（扣外径半径）、焊盘，报告最小距离与低于阈值的项；`--edge-limit` 默认 10mil。
- 铺铜用 `pcb_MathPolygon.createPolygon(['R',x,y,w,h,0,0])` 造轮廓，`PCB_PrimitivePour.create(net,layer,polygon,'solid',...)` 后**必须调用实例的 `rebuildCopperRegion()`**，再用 `getCopperRegion()` 确认有填充。
- 铺铜轮廓按板框内缩 100mil，避免间距规则把整片铜削掉；两层 GND 均 `filled:true`，铺铜后 `pcb_Drc.check` 仍为空。
- 脚本只关闭自己打开的 CLI 会话，不会触碰你在 GUI 中打开的窗口。

## Agent 接入

官方 CLI 自带 MCP，可直接挂到 Agent：

```toml
[mcp_servers.lceda-pro]
command = 'D:\lceda-pro\lceda-pro.exe'
args = ["--mcp", "stdio"]
```

分工建议：MCP 用于探索（`doc api`、会话查询、一次性小改动），批量规整操作走这里的六个脚本，保证可复现、可审计。

## 下一步

1. 在一个**复制出来的测试工程**上跑 `apply-plan.js`，确认元件、网络符号、导线与 DRC 全链路。
2. 用 `doc api --search` 核对 `LIB_Symbol.getGeometry`，把引脚坐标读取加入计划生成，替代手写坐标。
3. 增加 `netlist` 导出与逐脚比对，作为 DRC 之外的第二道校验。
4. 需要 PCB 侧时，再补 `importChanges` + `pcb_PrimitiveComponent.modify` 的批量摆放脚本。
