---
description: "为模型设置检测本地模型服务。"
kind: "package-reference"
---

# @deepseek-ai/dsh-llm-local

[English](README.md) | 中文

## 概述

模型设置检测 Host 电脑上的 Ollama 和 LM Studio。远程访问 Web 应用时，Host 指运行 DSH 的电脑。检测只读取已安装的模型列表，不启动推理、不安装软件、不下载模型权重。手动地址仅接受 HTTP(S) 本地回环接口。

## 目录

- [使用](#use-this-package)
- [模型体验](#model-experience)
- [限制](#known-limitations-and-deferred-work)

<a id="use-this-package"></a>
## 使用

插件配置控制默认地址、探测超时、缓存时间、响应大小上限、模型数量上限和缺少元数据时的令牌限制。同一地址的并发检测共享请求；显式刷新绕过已完成结果的缓存。插件释放时取消进行中的探测。无法连接的服务显示为不可用，空列表保持为空。

Ollama 检测从可选元数据中读取配置的 `num_ctx` 和图片能力，不把模型架构的最大上下文当作实际运行配置。兼容 OpenAI 的服务可以在模型列表中报告上下文、输出限制和输入类型。缺少元数据时使用配置的保守限制与文本输入。保存时先重新验证已安装的选中模型。对于 Ollama，创建并核验固定的 `veyrun/` 别名，复用已有权重、保留原模型，将 `num_ctx` 设置为不小于 `ollamaContextWindow`（默认 16,384）。通过 `llm-pi-ai` 保存核验后的上下文、最多占其一半且不超过 8,192 的输出额度，以及报告的图片能力；提供方默认值可在编辑模型行时保留这些限制。准备结果未确认时拒绝写入设置。其他本地服务保留报告的容量或回退限制。授权使用占位请求头，不存储真实凭据。

对于报告思考能力并包含 `enable_thinking` 开关的 Ollama 模板，保存明确的开启或关闭设置。`ollamaThinking` 默认为 false，避免依赖服务端默认模式，导致非思考微调模型把全部输出留在思考通道。保存的 pi-ai 模型提供关闭和开启（`high`）两档；向 Ollama 发送 `reasoning_effort: "none"` 或 `"high"`。未检测到开关的模板和其他本地服务保持原有行为。已有本地配置需重新保存以采用此设置.

## Model Experience

### Local inference configuration

#### What the model sees

`localModels.scan` 检测不增加消息或工具。选中的路由使用现有 [pi-ai 适配器](../llm-pi-ai/README.zh.md)。

#### Token effect

检测结果或回退容量定义保存模型的上下文和输出限制。检测本身不发送模型请求。

#### KV Cache effect

检测不修改推理状态或模型缓存。保存 Ollama 选项会创建配置别名，不复制或下载权重；下次推理按配置分配上下文。应用别名不会出现在检测选项中。

## Known Limitations and Deferred Work

- 默认检测端口 11434 的 Ollama 和端口 1234 的 LM Studio。其他兼容服务需要手动填写本地 API 基础地址。模型出现在列表中代表可以发现，不代表已验证推理或工具支持。仅当服务明确报告图片能力时开启图片输入。模型页面保留检测结果，并提供手动刷新。


### 开发备注

<details>
<summary>维护上下文</summary>

暂无。

</details>
