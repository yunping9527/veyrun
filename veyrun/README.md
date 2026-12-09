# VMDSH on DeepSeek Harness

English | [中文](README.zh.md)

VMDSH's implementation uses the official DeepSeek Harness source recorded in [upstream.json](upstream.json). The Desktop and Web applications retain DSH's interface, themes, conversation rendering, settings and native agent runtime. The previous OpenCode source prototype is retired.

VMDSH opens the workspace directly without a DeepSeek account. The sidebar keeps the standard Settings button; configure API providers or automatically detected Ollama/LM Studio models in Models. Models settings separates API connections from Codex/Cursor subscriptions; subscription tools default to `auto` and can save preferences before login. Product account menus, balance notices and account-billed models are disabled in both Desktop and Web. Existing credentials and sessions are retained.

## Development

Use the Node.js version accepted by the root manifest and its pinned pnpm version, then run:

```sh
pnpm install --frozen-lockfile
pnpm run veyrun:desktop
# Or the shared Web application:
pnpm run veyrun:web
```

The launchers build development artifacts without creating an installer. After a successful build, add `--skip-build` to reuse artifacts. VMDSH stores development data under `.local/veyrun/`; it does not adopt the installed DSH application's profile. `VEYRUN_HOME` explicitly selects another data directory. Release installers are built on remote CI; use the development preview on this Mac.

To choose a separate context-compaction model for both task modes, save `{"provider":"subscription-cursor","model":"grok-4.7-high"}` in ignored `.local/veyrun/compaction.json`, then restart the development preview. The model must be available in the installed Cursor CLI and its login must be ready. `VEYRUN_COMPACTION_PROVIDER` and `VEYRUN_COMPACTION_MODEL` override this file as a pair; set both empty to follow the conversation model. No route is selected by default. This leaves the task model unchanged and sends checkpoint history to the selected provider. See the [subscription reference](../packages/llm/llm-subscription/README.md) for summary budgets and failure behavior.

To supervise autonomous work with a stronger model, save `{"provider":"subscription-cursor","model":"grok-4.7-high"}` in ignored `.local/veyrun/supervisor.json`, then restart. `VEYRUN_SUPERVISOR_PROVIDER` and `VEYRUN_SUPERVISOR_MODEL` override this file as a pair; both empty disable independent supervision. This is separate from compaction and never changes the execution model. Cursor must be logged in and advertise the model. Review uses task instructions and actual guest results, may redirect unfinished work and controls completion; see the [VM supervision reference](../packages/computer-use/veyrun-vm/README.md#understand-the-implementation) for evidence, limits and failure behavior. Standard mode does not make supervision calls.

## Virtual machine tasks

Select a managed virtual machine in the sidebar, then start a conversation in standard or autonomous mode. Both modes have root shell, terminal, browser, desktop accessibility and screenshot/input capabilities inside that guest. Settings manages guest hardware and prepared-image creation. Host folders and permission selection are disabled. Guest tasks use VMDSH Desktop/Web; the upstream SDK profile retains DSH's host tools. See the [VM service reference](../packages/computer-use/veyrun-vm/README.md) for task recovery, deployment prerequisites and limitations.

Development can reuse existing Veyrun VM data through `VEYRUN_VM_DATA_DIR` or ignored `.local/veyrun/vm-runtime.json`. Never run two backends against the same data directory. The runtime adopts an existing QEMU process without copying its disk. The original application and its data remain available until replacement acceptance; the [implementation plan](plan.md) records the remaining release work.

The repository's upstream code keeps its MIT license. Original code under this directory follows [Veyrun's noncommercial license](LICENSE).

## Remote control

Conversation rows show blue **Standard** and purple **Autonomous** labels. Remote control uses the pinned official Agents Anywhere bridge; follow its [setup guide](../integrations/agents-anywhere/README.md) to build and install it through Desktop's plugin manager. Each installation connects its own account. Credentials, Connector state and device history are excluded from the repository.

## Branding and installers

Set `VEYRUN_PRODUCT_NAME` to customize the interface and desktop product name; `VEYRUN_ARTIFACT_NAME` controls the lowercase installer filename prefix. Defaults are `VMDSH` and `vmdsh`. Renaming leaves profile identity and data locations unchanged. Development previews use the same macOS Dock artwork as release packaging. Source and development previews use Electron; release installers use remote CI. The upstream DSH packaging workflows require their own runner/signing infrastructure and are not the former Veyrun preview release pipeline. This source fork does not yet have an accepted standalone installer with bundled guest images and QEMU. Preserve the previous `.local/data` while development points at it.

Installed VMDSH uses its own `VMDSH` application-data directory rather than the upstream DSH home. An optional `runtime.json` there can point `homeDirectory`, `desktopDirectory`, `vmDataDirectory` and `vmWorkspaceDirectory` at existing absolute paths; explicit launcher environment variables take precedence. This file stays outside the installer and repository. The installer runtime can reuse existing QEMU and VM data; it is not yet an accepted self-contained distribution for a fresh machine.
