# v1.0.67 额度回归对照

这些截图来自 Edge 159 加载的桌面渲染包。演示只使用构造数据和本地模拟宿主，未读取真实账号、调用模型或更新客户端。基线为 [v1.0.67](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/tag/v1.0.67)，对应上游 [#378](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/378) 与 [#379](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/379)。

| 范围 | 对应提交 | 从哪里开始看 |
|---|---|---|
| 个人用量 | [73f3ec3](https://github.com/Leon40818/antigravity-context-viewer/commit/73f3ec3ac1a92489e64e0c9f39dcffed725178f8) | [原版周排行](release/week-ten.png) · [修正后](charts/week-ten.png) |
| 探测与重试 | [cd643f1](https://github.com/Leon40818/antigravity-context-viewer/commit/cd643f1d67a36fe88d051bb09d025f560f0bfc6c) | [租约状态图](probe-lease.png) · [Mermaid 源文件](probe-lease.mmd) |
| 上下文洞察、账单和看板 | [4923d4b](https://github.com/Leon40818/antigravity-context-viewer/commit/4923d4b2610fd02c498e5847dde39ef8c0bf5fe5) | [原版账单](release/billing.png) · [接入周账本后](linked/billing.png) |

## 周额度图表

在本地日期 2026-12-19，分别输入 12 月 19 日 8 个百分点、10 月 11 日 4 个百分点、8 月 30 日 2 个百分点和 6 月 1 日 1 个百分点。其余日期无观测。

| 所选视图 | 原版合计 | 修正后合计 | 入选记录 |
|---|---:|---:|---|
| [近 10 周排行](charts/week-ten.png) | 12% | 8% | 12/19 |
| [前 10 周](charts/week-ten-prev.png) | 翻页不可用 | 6% | 8/30 和 10/11 |
| 近 16 周对比 | 12% | 12% | 10/11 和 12/19 |
| 9 至 12 月 | 12% | 12% | 10/11 和 12/19 |
| [5 至 8 月](charts/four-months-prev.png) | 15% | 3% | 6/01 和 8/30 |
| 近 19 周 | 14% | 14% | 8/30、10/11 和 12/19 |

[切换完整记录](chart-toggle.csv)包含发布版、图表修复版、三项改动同时合入的本地组合版。每轮先选时间范围和子图，仅切换「Token 总量 → 周额度 % → Token 总量」。1090 px 和 380 px 都用单日记录，844 px 分别用多日记录及无周额度观测的记录。每个版本含 15 个子图 × 4 种场景 × 3 个状态，共 180 行。记录检查选中项、对应图形节点宽高及可见性、容器溢出和非法数值。原版在无观测时缺少 3 幅月图，修复版与组合版均为 180/180。

[Token 月图](charts/month-tokens.png)和[周额度月图](charts/month-quota.png)来自同一个 12 月样本，有 17 天观测。37.08M Token 是本地记录，126.1% 是跨周重置后累计的订阅扣减。两者不能按固定汇率换算。[容量卡](charts/estimate.png)使用[独立的 28 天估算示例](../capacity-example.cjs)，共 99 个匹配区间，53.04M ÷ 176.8 × 100 ≈ 30M Token。不同模型是分别替换模型的假设，不能相加。采样覆盖率也不能解释为估算准确率。

## 自动起计

模拟主机已登记一次探测，进程没有收到完成回执，执行租约为 2 分钟，冷却为默认的 30 分钟。用可控时钟调用只读状态接口，检查 0、119999、120000、180000、1799999、1800000、1860000 毫秒。原版从第 2 分钟到第 30 分钟前仍显示进行中。修复版只在前 2 分钟显示进行中，然后进入冷却，第 30 分钟恢复待命。两个版本都没有发送任何请求。

`node --test tests/meter-quota-autostart.test.js tests/meter-issue287-idle-disk-io.test.js` 可复核超时和无核心辅助函数时的记录重试。真实自动起计默认关闭，主动启用后可能消耗额度或产生费用。

## 跨页面联动

[56 天逐日档位](threshold-levels.csv)中，light 代表 3 / 15 / 60M，heavy 代表 80 / 240 / 600M。固定同一组日志，仅改变经典热力图的分界值。发布版的上下文洞察有 0 格响应，联动后有 38 格改变，选中日 40M 从 L3 变到 L1。会话模式的 56 格前后完全一致。数据分别来自图格的 `data-level` 与日期属性。

账单对照使用同一份周额度样本，当前剩余 72%，每周重置一次，提供 30 个历史余额读数，无本地调用区间。画布分成 64 个时间段。剩余低于 99% 的柱从 1 根增至 53 根，用来说明历史曲线如何响应已有读数。柱子是渲染时间段，不能当成 53 个独立观测。整周估算和当前剩余百分比分别展示。

[看板初始状态](linked/board-first.png)和[周窗口启动后](linked/board-second.png)使用模拟启用的两个额度池。7D 与 5H 同时满额未计时时，主池只显示 7D 待命。确认周窗口已启动后，5H 才能成为待命目标。点击只定位到设置，不触发探测。
