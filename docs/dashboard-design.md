# 天耀仪表盘设计记录

## 读屏顺序

1. 本机代理是否运行，选中了哪个节点，可以做什么操作？
2. 这一分钟的下载和上传速率如何，本次会话累计流量多少？
3. 哪个路由模式生效，系统代理和 TUN 是否开启，本机使用哪个端口？
4. 有哪些节点、服务器和活跃连接，最近发生了什么？

无节点、已选节点、运行中使用相同的布局。只切换连接栏中的操作和各项数据。首次使用时把导入与 VPS 部署放在连接栏，不用引导页替换仪表盘。

## 对照资料

| 公开界面 | 观察与取舍 |
| --- | --- |
| [Clash Verge Rev](https://github.com/clash-verge-rev/clash-verge-rev/blob/HEAD/docs/preview_dark.png) | 当前节点、网络设置与代理模式有各自的位置。把节点选择和连接按钮放在一起，模式和开关独立放在右侧。 |
| [MetaCubeXD](https://github.com/MetaCubeX/metacubexd/blob/HEAD/docs/pc/overview.png) | 区分实时速率、累计量与连接数。天耀没有提供历史内存和代理分布数据，保留单张流量图。 |
| [yacd](https://github.com/haishanh/yacd) | 速率大字紧邻曲线，读数与图例合并。 |
| [Zashboard](https://github.com/Zephyruso/zashboard/blob/HEAD/readme/pc.png) | 多组节点并列适合筛选。仪表盘只保留四个快捷节点，完整分组在节点页。 |
| [Beszel](https://beszel.dev/image/dashboard.png) | 同一指标依靠对齐比较，限制颜色数量。节点每行固定名称、延迟和控制位置。 |
| [Uptime Kuma](https://github.com/louislam/uptime-kuma) | 可用性历史与当前状态分别展示。天耀只记录当前延迟，不能据此计算可用率。 |
| [Tabler](https://github.com/tabler/tabler) | 图表与摘要共享网格。减少嵌套卡片和介绍横幅。 |
| [Tremor](https://github.com/tremorlabs/tremor) | 将颜色用于区分数据系列，下载和上传颜色独立于用户选择的主题。 |
| [Homepage](https://github.com/gethomepage/homepage) | 分组快捷入口适合多服务启动页。持续监测场景优先保证刻度、速率和状态的对比度。 |

| 源码与文档 | 实现依据 |
| --- | --- |
| [Carbon Charts](https://github.com/carbon-design-system/carbon-charts/blob/HEAD/packages/docs/src/routes/Dashboards.tsx) | 先明确仪表盘的用途。把查看状态与处理状态放在同一屏。 |
| [shadcn/ui](https://github.com/shadcn-ui/ui/blob/HEAD/apps/v4/registry/new-york-v4/blocks/dashboard-01/components/chart-area-interactive.tsx) | 数值曲线、时间刻度、悬停读数共同表达时间序列。 |
| [Tremor Blocks](https://github.com/tremorlabs/tremor-blocks/blob/HEAD/src/content/components/area-charts/area-chart-01.tsx) | 图例与悬停读数共用数值格式。 |
| [Ant Design Pro](https://github.com/ant-design/ant-design-pro/blob/HEAD/src/pages/dashboard/analysis/components/IntroduceRow.tsx) | 主读数与补充字段分层，累计量放在速率图下方。 |

## 验收条件

- 使用默认窗口和 1120 × 720 最小窗口。测试空数据、已配置节点、连接和断开，观察主操作与读数位置。
- 无采样时不绘制数据线。时间轴覆盖最近 60 秒，按时间戳定位，不把刚连接的几秒拉伸成一分钟。
- 断开时禁用依赖内核运行的开关，系统代理异常恢复入口仍可用。
- 检查选择节点、路由切换、活动连接列表、导入节点、添加服务器和日志跳转。

## 实际窗口

以下截图使用独立数据目录和紫色主题。待连接页使用示例节点，运行中页面的流量来自本机回环测试，不能用来评价外网性能。

### 空节点

![空节点时查看默认配置](screenshots/dashboard-empty.png)

### 待连接

![选择测试节点](screenshots/dashboard-ready.png)

### 运行中

![本地测试流量](screenshots/dashboard.png)
