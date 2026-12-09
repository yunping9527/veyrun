---
description: "Local Codex and Cursor CLI subscriptions for DSH model calls."
kind: "package-reference"
---

# @deepseek-ai/dsh-llm-subscription

English | [中文](README.zh.md)

## Summary

Registers `subscription-codex` and `subscription-cursor` as model providers. The **Subscriptions** tab in Models settings detects installed tools, starts their official browser authorization, lists CLI models and saves model preferences independently of login. `auto` delegates model selection to the tool. Codex reasoning levels follow its model listing; this Cursor CLI exposes no separate reasoning-effort flag.

## Table of Contents

- [Use this package](#use-this-package)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

<a id="use-this-package"></a>
## Use this package

The plugin uses managed subprocesses, temporary workspaces and macOS process/filesystem isolation. Codex keeps its own login under `$DSH_HOME/subscriptions/codex`; Cursor uses its CLI login, which can differ from the desktop app's login. Tokens and account identifiers are never returned to the browser. Status checks are cached for `statusCacheMs` and coalesced; explicit Refresh bypasses that cache. Opening API settings does not start status checks. Operation deadlines and output limits are configurable in the plugin row.

Preferences live in the `llm-subscription` settings namespace at `codex` and `cursor`, each with `model` (default `auto`) and `reasoningEffort` (default empty). Changing a model takes effect in the model picker; existing sessions retain their selected model route. Authorization runs only after a user gesture; closing the application aborts owned CLI processes. Saving preferences never requires an account or a successful model listing.

`contextWindow` declares the local combined context budget for compaction and model-switch checks on all subscription routes, including `auto`. The VMDSH application configures 131,072 tokens; standalone mounts must set this field to enable capacity-dependent compaction. CLI model listings do not report reliable context capacity, so this configurable budget is not a discovered or guaranteed backend window and does not change the CLI's actual capacity. Set it to a budget supported by the selected subscription models; provider context-overflow failures remain explicit.

Context compaction can use a subscription independently of the execution model. Set `summarizationProvider: subscription-cursor` and an advertised `summarizationModel` in the preset's `compaction-basic` config. This sends the selected conversation history and its retained images to Cursor. The checkpoint request exposes no tools and rejects returned tool calls. A failed, empty or oversized checkpoint cannot replace the selected history; there is no automatic fallback to a different provider.

Independent VM supervision uses auxiliary purpose `vm-supervision`. Its task-verdict JSON is encoded inside the subscription response's `text` field; executable tools are removed and tool requests are rejected. The [VM plugin](../../computer-use/veyrun-vm/README.md#understand-the-implementation) owns evidence validation, deadlines and continuation. The selected subscription model can differ from the executor and compactor; no unsupported CLI output-token controls are sent.

## Model Experience

### CLI request projection

#### What the model sees

The complete DSH request, including ordered `messages` and declared `tools`, is serialized as JSON. Images are read from the attachment provider and supplied as separate CLI image inputs. The projection requests a JSON response with user-visible text and DSH tool calls. It refuses undeclared tools or malformed arguments before emitting any tool call; CLI-owned tools cannot execute. DSH continues to own the agent loop and tool execution. Public Codex reasoning summaries are emitted through DSH reasoning chunks.

#### Token effect

Each CLI call includes the complete assembled request and a fixed response-format instruction. The CLI reports no reliable token accounting through this adapter, so the adapter does not invent usage values. Only `purpose: compaction` accepts `maxTokens`: it becomes a summary-length instruction and a post-generation check with the shared token-meter estimate, rather than a provider-enforced generation cap. An oversized result returns `max-tokens` without checkpoint content. CLI byte and time limits still bound the request. This estimate is not exact model tokenization and does not bound provider reasoning tokens.

#### KV Cache effect

Each request is independent; cache availability and eviction belong to the subscription provider. Changes to history, tools, model or protocol-format instructions can invalidate a provider's reusable prefix.

## Known Limitations and Deferred Work

- Subscription isolation currently supports macOS only. Temperature, stop sequences and ordinary explicit output token limits are rejected because these CLI transports expose no matching controls; compaction uses the estimated checkpoint budget described above. Auxiliary consumers requiring exact generation controls need an API provider. Cursor may require its own CLI sign-in. Model-list failures retain `auto`; unknown image capability remains unknown until the provider accepts or rejects an image. Subscription usage limits and supported models are controlled by the provider.


### Dev Note

<details>
<summary>Maintainer context</summary>

None.

</details>
