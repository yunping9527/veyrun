---
description: "通过本机 Codex 和 Cursor CLI 订阅执行 DSH 模型调用。"
kind: "package-reference"
---

# @deepseek-ai/dsh-llm-subscription

[English](README.md) | 中文

## 概述

注册 `subscription-codex` 和 `subscription-cursor` 模型提供方。模型设置中的「订阅接入」页签检测已安装工具、启动官方浏览器授权、读取 CLI 模型并保存模型偏好，保存不依赖登录。`auto` 将模型选择交给工具。Codex 思考档位来自其模型列表；当前 Cursor CLI 不提供独立的思考强度参数。

## 目录

- [使用](#use-this-package)
- [模型体验](#model-experience)
- [限制](#known-limitations-and-deferred-work)

<a id="use-this-package"></a>
## 使用

插件使用受管理的子进程、临时工作目录和 macOS 进程与文件系统隔离。Codex 在 `$DSH_HOME/subscriptions/codex` 保留独立登录；Cursor 使用其 CLI 登录态，该登录态可能与桌面应用不同。令牌和账号标识不会返回浏览器。状态在 `statusCacheMs` 内缓存，相同检测请求合并；手动「重新检测」绕过缓存。打开 API 配置不会触发订阅检测。操作时限和输出上限可在插件行配置。

偏好保存在 `llm-subscription` 设置命名空间的 `codex` 和 `cursor` 下，各有 `model`（默认 `auto`）和 `reasoningEffort`（默认空字符串）。修改模型会更新模型选择器；已有会话保留已选模型路由。授权只在用户点击后运行；关闭应用会终止所管理的 CLI 进程。保存偏好不要求登录成功，也不要求读取到模型列表。

## Model Experience

### CLI 请求投影

#### What the model sees

完整 DSH 请求（包括有序 `messages` 和已声明的 `tools`）序列化为 JSON。图片由附件提供方读取，作为独立 CLI 图片输入。投影要求模型返回包含用户可见文字和 DSH 工具调用的 JSON；在发出任何工具调用前拒绝未声明工具或无效参数，CLI 自带工具不能执行。Agent 循环和工具执行仍由 DSH 管理。Codex 的公开推理摘要通过 DSH 推理流输出。

#### Token effect

每次 CLI 调用包含完整的已组装请求及固定响应格式说明。此适配器无法从 CLI 获得可靠 token 统计，因此不会伪造用量。

#### KV Cache effect

每个请求独立；缓存可用性和淘汰由订阅提供方决定。历史、工具、模型或协议格式说明变化都可能使提供方可复用的前缀失效。

## Known Limitations and Deferred Work

- 订阅隔离当前仅支持 macOS。这些 CLI 传输没有对应控制项，因此拒绝温度、停止序列和显式输出 token 上限；需要这些选项的辅助调用应使用 API 提供方。Cursor 可能需要独立 CLI 登录。模型列表读取失败时保留 `auto`；未知的图片能力保持未知，直到提供方接受或拒绝图片。订阅用量限制和支持的模型由提供方控制。


### 开发备注

<details>
<summary>维护上下文</summary>

暂无。

</details>
