---
description: "Loopback model service discovery for Models settings."
kind: "package-reference"
---

# @deepseek-ai/dsh-llm-local

English | [中文](README.zh.md)

## Summary

Models settings detects Ollama and LM Studio on the Host computer. In a remotely opened Web application, the Host is the computer running DSH. Detection reads installed model listings without starting inference, installing software or downloading weights. Manual addresses accept HTTP(S) loopback endpoints only.

## Table of Contents

- [Use this package](#use-this-package)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

<a id="use-this-package"></a>
## Use this package

The plugin configuration owns default endpoints, probe timeout, cache duration, maximum response size, maximum model count and fallback token limits. Concurrent scans for the same endpoint share a request; explicit refresh bypasses completed cached results. Disposing the plugin cancels outstanding probes. Unreachable services remain unavailable and empty listings remain empty.

Ollama discovery reads configured `num_ctx` and vision capabilities from optional model metadata. It does not treat a model's architectural maximum as its configured runtime context. OpenAI-compatible services may report context, output limits and input modalities in their model listings. Missing metadata uses configured conservative limits and text input. Saving first revalidates the selected installed model. For Ollama it creates and verifies a deterministic `veyrun/` alias that reuses existing weights, preserves the source model and sets `num_ctx` to at least `ollamaContextWindow` (default 16,384). It saves the verified context, an output allowance up to half that context (capped at 8,192), and reported image capabilities through `llm-pi-ai`; provider defaults preserve these limits if a model row is edited. Unconfirmed preparation refuses the settings write. Other local services keep their reported or fallback limits. Authorization uses a placeholder header, never a real credential.

Ollama templates that report thinking capability and expose `enable_thinking` are saved with an explicit on/off setting. `ollamaThinking` defaults to false, avoiding an implicit server default that can leave non-thinking fine-tunes entirely in the reasoning channel. The saved pi-ai model offers off and on (`high`); Ollama receives `reasoning_effort: "none"` or `"high"`. Templates without a detected toggle and other local services keep their existing behavior. Re-save existing local selections to adopt the setting.

## Model Experience

### Local inference configuration

#### What the model sees

`localModels.scan` contributes no messages or tools. The selected route uses the existing [pi-ai adapter](../llm-pi-ai/README.md).

#### Token effect

Detected or fallback capacities define the saved model's context and output limits. Discovery itself sends no model request.

#### KV Cache effect

Discovery does not modify inference state or model caches. Saving an Ollama selection creates a configuration alias without copying or downloading weights; the next inference allocates the configured context. Application aliases are omitted from discovery choices.

## Known Limitations and Deferred Work

- Default discovery probes Ollama on port 11434 and LM Studio on port 1234. Other compatible services require a manual local API base. Listing a model confirms availability, not successful inference or tool support. Vision support is enabled only when reported by the service. The Models page keeps detection results while open and provides explicit refresh.


### Dev Note

<details>
<summary>Maintainer context</summary>

None.

</details>
