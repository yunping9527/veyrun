# Agents Anywhere integration

English | [中文](README.zh.md)

This directory vendors the official DSH bridge and its Python Connector at the revision in [UPSTREAM.json](UPSTREAM.json). The upstream runtime behavior is unchanged; local source edits only normalize trailing blank lines. Its source is distributed under the included Apache-2.0 [LICENSE](LICENSE), with upstream notices retained. Build changes use npm with a committed dependency lock and permit the required uv and esbuild install scripts. The unused koffi install script remains blocked.

The npm release currently targets older Cordis/React versions. This source revision declares and builds against the same DSH 0.2.3-alpha.4 baseline as VMDSH. Do not disable the host's compatibility checks.

From the VMDSH checkout, after installing its normal dependencies and building development artifacts, close the development desktop and run `npm run veyrun:remote`. This builds the bridge and prints its local package address. Open VMDSH → **Plugins** → **Add plugin**, paste that address, install and enable the plugin. Restart VMDSH, open **Remote control** above Settings, and connect Agents Anywhere Cloud or your own server. Desktop exclusively owns its reserved profile; external CLI profile mutations are rejected. For a separately configured Web profile, install the same address with the supported `dsh plugin --profile web add` command.

The plugin prepares Python and Connector dependencies when connecting a device. Accounts, device credentials and transferred history stay in the plugin's local data directories and selected Agents Anywhere backend; they are excluded from Git. Work on remote sessions continues in VMDSH using the session's existing VM binding and model settings. Mobile messages and server-side synchronization require a signed-in remote connection and must be verified with the user's account.
