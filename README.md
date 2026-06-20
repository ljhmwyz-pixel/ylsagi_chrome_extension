# YLS Codex Monitor Chrome Extension

独立 Chrome 插件，用于查看 `https://code.ylsagi.com/codex/info` 返回的 Codex 用量数据。

## 功能

- 工具栏 badge 显示当前最高用量百分比。
- Popup 首屏展示今日、本周用量、剩余额度、请求数和 Token 数。
- 支持 Bearer Token 本地保存、清除和手动刷新。
- 支持 30 秒到 1 小时的自动刷新。
- 接口失败时保留上次成功数据，并明确标记缓存状态。
- 可展开查看接口原始 JSON，方便排查字段变化。

## UI 依赖

Popup 使用原生 HTML/CSS/JavaScript 实现，不依赖 CDN，也不需要构建步骤。界面图标保存在 `assets/ui-icons`。

## 安装

1. 打开 Chrome，进入 `chrome://extensions`。
2. 开启右上角“开发者模式”。
3. 点击“加载已解压的扩展程序”。
4. 选择本目录：


## 使用

1. 点击浏览器工具栏里的插件图标。
2. 打开“设置”。
3. 粘贴 Bearer Token，选择自动刷新间隔。
4. 点击“保存并刷新”。

Token 会保存在本机 Chrome storage，只用于请求 `https://code.ylsagi.com/codex/info`。

## 对同类插件的交互取舍

常见监控类 Chrome 插件通常有三类模式：

- 自动刷新类：强调刷新间隔、倒计时、手动刷新和后台定时。
- API/服务监控类：强调状态、错误原因、最后成功时间和缓存数据。
- 用量追踪类：强调剩余额度、风险等级、工具栏 badge 和趋势概览。

当前插件优先实现这些高价值交互：

- 首屏不放复杂表单，只显示关键用量和风险状态。
- badge 提前暴露状态，不必每次点开 Popup。
- Token 设置收起到二层，降低日常查看干扰。
- 错误时不清空页面，继续展示上次成功数据。
- 保留原始 JSON，便于接口字段变化时快速诊断。

## 后续可优化

- 增加桌面通知：用量超过 70%、90% 时提醒。
- 增加历史趋势：保存最近 24 小时/7 天的用量快照。
- 增加多账号：保存多组 Token 并快速切换。
- 增加 Options 页面：把 Token、刷新间隔、阈值、通知设置从 Popup 拆出去。
- 增加深色模式：跟随浏览器 `prefers-color-scheme`。
- 增加导出诊断：复制当前状态、错误和原始 JSON。

## 文件结构

```txt
manifest.json
assets/
  logo2.png        Popup 品牌图
  ui-icons/        Popup 操作图标
src/
  background.js   后台请求、缓存、自动刷新、badge
  constants.js    接口和刷新配置
  shared.js       用量格式化和状态工具
popup/
  popup.html      插件弹窗
  popup.css       弹窗样式
  popup.js        弹窗交互
```
