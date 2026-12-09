# Computer use

English | [中文](computer-use.zh.md)

Computer use lets a model observe and operate the local desktop through a configured provider. The shared DSH capability is called **computer use**; **Cua Driver** names the upstream implementation.

[Computer Use](../../packages/experimental/cua-bundle/README.md) is an optional experimental bundle for macOS and Windows.

Both native providers use the [shared CUA library](../../packages/experimental/cua/README.md#use-this-package) to check configured and saved application grants. When a decision is needed, the library asks the user through User Questions.

The CUA provider owns `ctx.cuaAccess` for system-permission status, explicit system requests, and application revocation. Its [permission page](../../packages/experimental/cua/README.md) projects these controls; app/window operations enforce the provider's consent policy before dispatch.

| Permission type | Meaning |
|---|---|
| `CuaApplicationId`, `CuaApplicationGrant` | A platform-provided application identity and its displayed saved decision. |
| `CuaSystemPermission` | Accessibility or Screen Recording, selected by the human. |
| `CuaPermissionProcess`, `CuaSystemPermissionState` | Native access observations tagged `darwin` or `windows`, with the helper’s name and path when available. macOS includes permission checks, numeric helper and parent PIDs, and responsible-application metadata when available (falling back to the helper’s own bundle); Windows includes desktop lock, capture availability and elevation status, and omits the helper PID. |
| `CuaApplicationState` | Saved grants, refused applications, and whether persistence is available. Session-only grants remain internal to the provider. System observations and application icons are queried separately so the page can display each result as it arrives. |

The [shared object API](../../packages/experimental/cua/README.md) uses `connectCua` to select an application, then `app.getWindows()` and `app.getWindow(windowId)` to select a window for screenshots and pointer input. Accessibility operations use element IDs from the latest tree for that application handle. Providers declare keyboard scopes and application-level accessibility in `getCapabilities()`.

## Managed virtual machines

[VMDSH virtual machines](../../packages/computer-use/veyrun-vm/README.md) provide guest root tools and switchable execution policy. `SupervisionDecision` classifies independent task reviews as complete, continue, account assistance or blocked; its evidence refers to supplied guest result sequence numbers. `SupervisionEvent` records the exact request, validated verdict or failure outside the executor transcript. The [package reference](../../packages/computer-use/veyrun-vm/README.md#understand-the-implementation) owns routing, recovery and completion semantics.

## Serve Computer Use to another harness

[Computer use MCP server](../../packages/experimental/cua-mcp/README.md) is a shipped optional bundle that composes the standalone `cua-mcp` profile; a profile manifest that selects it alone is the whole setup. `dsh --profile cua-mcp` serves `cua_get_api_reference`, `cua_run_code`, and `cua_reset` to one MCP client such as Codex or Claude Code; each connection owns one Agent whose programs retain application and window objects, and consent is granted unattended or forwarded to the client as an elicitation. The profile runs no model turn and records no root tool calls in its Session.

## Choose a provider

Mount [`dsh-computer-use`](../../packages/computer-use/computer-use/README.md) and one provider in the same composition. The Computer Use bundle selects the native provider for the host platform. Custom compositions can also mount a provider directly.

| Provider | Runtime |
|---|---|
| [macOS CUA](../../packages/experimental/cua-macos/README.md) | Swift helper using macOS Accessibility |
| [Windows CUA](../../packages/experimental/cua-windows/README.md) | .NET helper using Windows UI Automation |
| [Cua Driver MCP](../../packages/experimental/computer-use-cua-driver-mcp/README.md) | An already installed `cua-driver` executable connected through MCP |
| [Cua Driver native](../../packages/experimental/computer-use-cua-driver-native/README.md) | The platform-native runtime installed with the npm dependency |

The two Cua Driver providers are public experimental npm packages. Mount one explicitly to expose its upstream tool catalog. The shared service registers only a name and rejects any second provider, including another instance with the same name. It has no common desktop-operation methods or model-controlled selector.

## Lifetime and desktop sharing

A provider retains its registration while it shuts down its tools and owned resources. Startup failure releases the attempted registration. The MCP provider keeps its registration during reconnects.

One registered provider does not reserve a desktop for a Session. Callers coordinate complete observe, act, and verify workflows across Sessions and separate DSH processes. A cancelled call cannot undo input that the desktop already received.

## Results and platform requirements

Tools use the normal execution pipeline and Session log. Image-capable model routes with an attachment store receive durable screenshots; unsupported image routes receive the existing MCP image diagnostic. Provider READMEs own installation, permission, and platform limitations.

The [decision record](../../.agents/notes/implemented/architecture/2026-09-12-computer-use-provider-registration.md) explains the registration-only service and the two Cua Driver integrations.

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxcomputeruse--computeruseregistry"></a>

### `ctx.computerUse` — `ComputerUseRegistry`

Owns one optional provider registration in the shared computer-use service.

```ts cordis-catalog
/**
 * Reserve the sole provider slot until the contribution is disposed.
 * A second registration fails even when it repeats the current name. Providers
 * must stop their tools and await owned work before releasing this registration.
 * @param name - provider-owned name used in registration diagnostics.
 * @returns the effect disposer for this exact registration.
 */
register(name: ComputerUseProviderName): () => Promise<void>
```

Source: [`packages/computer-use/computer-use/src/index.ts`](../../packages/computer-use/computer-use/src/index.ts)

<a id="ctxcuaaccess--cuaaccess"></a>

### `ctx.cuaAccess` — `CuaAccess`

Browser controls for provider-owned native permission and application decisions.

```ts cordis-catalog
/** Read the provider policy independently of native permissions.
 * @returns The applied setting and whether the active profile can edit it. Null means unsupported.
 */
@Remote systemInputConfiguration(): { blocked: boolean | null; writable: boolean }

/** Save the input policy and reload the provider with its corresponding tool schema.
 * @param blocked Whether to prohibit explicit system input.
 * @returns Completion after profile persistence and provider reconciliation.
 */
@Remote async setSystemInputBlocked(blocked: boolean): Promise<void>

/** Read PTC execution state separately from native permission checks.
 * @returns Whether the shared runtime retains memory and has an editable profile entry.
 */
@Remote ptcConfiguration(): { persistent: boolean; writable: boolean }

/** Persist in-memory PTC execution through the existing profile editor and Loader lifecycle.
 * @returns Completion after the shared runtime reload; already-persistent runtimes are left intact.
 */
@Remote async enablePersistentPtc(): Promise<void>

/**
 * Read current saved decisions without waiting for native discovery, system checks, or icons.
 * @returns Current grants, refusals, and durable-storage availability.
 */
@Remote applications(): Promise<CuaApplicationState>

/**
 * Inspect system privileges independently of application decisions and icons.
 * @returns Platform-tagged access observations and native process metadata.
 */
@Remote async systemStatus(): Promise<CuaSystemPermissionState>

/**
 * Load presentation icons separately from application decisions.
 * @returns Optional native PNG icons keyed by saved icon target or executable path; applications without either are skipped.
 */
@Remote async applicationIcons(): Promise<Record<string, string>>

/**
 * Request the selected system privilege through the native provider.
 * @param permission macOS privilege to request.
 * @param locale Current Client language for provider-owned permission UI.
 * @returns Current permission observations; requesting does not establish consent.
 */
@Remote async requestPermission(permission: CuaSystemPermission, locale: string): Promise<CuaSystemPermissionState>

/**
 * Open the macOS privacy pane selected by the user.
 * @param permission Corresponding system privilege.
 * @param locale Current Client language for provider-owned recovery instructions.
 * @returns Completion after macOS accepted the open request.
 */
@Remote async openSettings(permission: CuaSystemPermission, locale: string): Promise<void>

/**
 * Remove saved and session access and join affected operations.
 * @param id Application identity displayed on the permission page.
 * @returns Completion after persistence and cancellation; dispatched input cannot be undone.
 */
@Remote revoke(id: CuaApplicationId): Promise<void>

/**
 * Clear this application's refusals across sessions so each session may ask for access again.
 * @param id Refused or revoked application displayed on the permission page.
 * @returns Completion after clearing refusals; no permission is granted and no action is replayed.
 */
@Remote async retryApproval(id: CuaApplicationId): Promise<void>
```

Source: [`packages/experimental/cua/src/access.ts`](../../packages/experimental/cua/src/access.ts)

<a id="ctxcuaprograms--cuaprograms"></a>

### `ctx.cuaPrograms` — `CuaPrograms`

Host control over the dedicated `cua_run_code` environments; registered as `ctx.cuaPrograms`.

```ts cordis-catalog
/**
 * Release one Agent's retained program environment with the dedicated runtime's owner release. The program
 * process exits, a program of that Agent that is still running fails as aborted, and the next `cua_run_code`
 * call starts a fresh process that re-creates the `cua` global. The Agent, its application grants and native
 * connection, and the desktop applications themselves are unaffected. Held input is released. The runtime rejects that Agent's
 * programs until the release settles, so the caller holds them back; after a failed release it rejects them
 * until a later release succeeds. Resolves when no environment exists.
 * @param agent - Agent whose `cua_run_code` state owner is released.
 * @returns Completion after the process has exited, its output has drained, and held-input cleanup has settled.
 * @throws When environment or input cleanup fails, reporting both causes if both fail.
 */
release(agent: Agent): Promise<void>

/**
 * Release the Agent's tracked input while retaining its program variables and application grants.
 * Providers without held-input state support retain their existing cancellation behavior.
 * @param agent - Owner of the input to release.
 * @returns Completion after native acknowledgement, or rejection when cleanup is unconfirmed.
 */
releaseInputs(agent: Agent): Promise<void>

/**
 * Request-image target the provider delivered for a stored screenshot when `screenshotTarget` is configured.
 * A host that forwards screenshots outside a model request reads the same request version with it, so the
 * image a caller sees matches the coordinate space the provider mapped.
 * @param image - Durable screenshot attachment from a `cua` result.
 * @returns The fixed target, or undefined when the Agent's model route selects the delivered version.
 */
screenshotRequestTarget(image: ImageAttachmentRef): ImageRequestTarget | undefined
```

Types: [Agent](core.md) · [ImageAttachmentRef](attachment.md) · [ImageRequestTarget](attachment.md)

Source: [`packages/experimental/cua/src/tool-registration.ts`](../../packages/experimental/cua/src/tool-registration.ts)

<a id="ctxveyrunvm--vmservice"></a>

### `ctx.veyrunVM` — `VMService`

Host owns the VM pool; clients receive no host execution primitives.

```ts cordis-catalog
/** List configured VMs and workspace bindings.
 * @returns redacted guest state.
 */
@Remote list(): VMView[]

/** Change one VM conversation's execution policy without replacing its history or Agent.
 * @param sessionId - existing conversation.
 * @param mode - standard or autonomous execution.
 * @returns effective policy and any queued change.
 */
@Remote async setExecutionMode(sessionId: SessionId, mode: VMExecutionMode): Promise<VMExecutionState>

/** Read the effective continuation policy.
 * @param agent - owner.
 * @param fallback - original preset policy.
 * @returns whether autonomous scheduling is enabled.
 */
autonomous(agent: Agent, fallback: boolean): boolean

/** Apply a queued policy after the current operation settles.
 * @param agent - owner at a request or turn boundary.
 * @returns the changed mode, or null.
 */
applyExecutionMode(agent: Agent): VMExecutionMode | null

/** Start one VM or adopt its existing QEMU process.
 * @param id - VM id.
 * @returns updated VMs.
 */
@Remote start(id: string): Promise<VMView[]>

/** Shut down one guest.
 * @param id - VM id.
 * @returns updated VMs.
 */
@Remote stop(id: string): Promise<VMView[]>

/** Change a powered-off VM.
 * @param id - VM id.
 * @param config - CPU, memory, disk and display settings.
 * @returns updated VMs.
 */
@Remote configure(id: string, config: VMConfig): Promise<VMView[]>

/** Create from a prepared image, up to five VMs.
 * @param name - display name.
 * @param kind - debian or kali.
 * @returns updated VMs.
 */
@Remote create(name: string, kind: string): Promise<VMView[]>

/** Browse a guest directory, never a Host path.
 * @param id - VM.
 * @param target - absolute guest path.
 * @param offset - page.
 * @param signal - caller lifetime.
 * @returns guest entries and limits.
 */
@Remote files(id: string, target: string, offset: number, signal: AbortSignal): Promise<VMDirectory>

/** Import one regular file tree without overwriting.
 * @param id - VM.
 * @param target - guest parent.
 * @param tree - relative tree.
 * @param signal - caller lifetime.
 */
@Remote upload(id: string, target: string, tree: VMTransfer, signal: AbortSignal): Promise<void>

/** Export a regular guest file tree.
 * @param id - VM.
 * @param target - guest path.
 * @param signal - caller lifetime.
 * @returns bytes and empty directories.
 */
@Remote download(id: string, target: string, signal: AbortSignal): Promise<VMTransfer>

/** Connect the operator to the guest's live VNC display, independently of queued Agent commands.
 * @param id - configured VM identity; the client cannot choose a socket or host address.
 * @param signal - attachment lifetime; disconnecting closes the VNC connection.
 * @returns base64 RFB chunks, with keyboard and pointer chunks on the uplink.
 */
@Remote({ mode: 'stream' }) desktop(id: string, signal: AbortSignal): RemoteStream<string, string>

/** Capture the foreground desktop.
 * @param id - VM id.
 * @param signal - caller lifetime.
 * @returns JPEG and observed display state.
 */
@Remote frame(id: string, signal: AbortSignal): Promise<VMFrame>

/** Operator keyboard and pointer events inside the VM.
 * @param id - VM id.
 * @param input - guest desktop JSON.
 * @param signal - caller lifetime.
 * @returns guest result.
 */
@Remote input(id: string, input: string, signal: AbortSignal): Promise<VMResult>

/** Resolve an immutable Session binding.
 * @param agent - calling Agent.
 * @returns its VM id, or throws for a host folder.
 */
bound(agent: Agent): string

/** Execute only in the caller's VM.
 * @param agent - calling Agent.
 * @param operation - guest capability.
 * @param input - validated tool arguments.
 * @param signal - cancellation.
 * @returns guest output.
 */
execute(agent: Agent, operation: string, input: Record<string, unknown>, signal: AbortSignal): Promise<VMResult>

/** List interrupted tasks eligible for restart recovery.
 * @returns active task identities.
 */
pending(): SessionId[]

/** Read a durable task checkpoint.
 * @param agent - owner.
 * @returns last state if any.
 */
state(agent: Agent): AutonomyState | null

/** Save task progress independently of conversation compaction.
 * @param agent - owner.
 * @param state - checkpoint.
 */
checkpoint(agent: Agent, state: AutonomyState): void

/** Hash an action with its observed result.
 * @param operation - capability.
 * @param input - action.
 * @param result - observation.
 * @returns stable digest.
 */
signature(operation: string, input: Record<string, unknown>, result: VMResult): string
```

Types: [Agent](core.md) · [RemoteStream](typert.md) · [SessionId](core.md)

Source: [`packages/computer-use/veyrun-vm/src/index.ts`](../../packages/computer-use/veyrun-vm/src/index.ts)
<!-- END GENERATED cordis-surface -->
