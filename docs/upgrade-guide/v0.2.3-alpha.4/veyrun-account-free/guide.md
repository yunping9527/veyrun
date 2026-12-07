---
kind: upgrade-guide
description: "Veyrun Desktop and Web use provider API keys instead of DeepSeek product account login."
---

# Veyrun starts without a product account

English | [中文](guide.zh.md)

## Change

Veyrun Desktop opens the workspace directly. Desktop and Web no longer offer DeepSeek product account login, account-billed model routes, balance notices or account-linked telemetry. Existing credentials and sessions remain on disk. Local Host authentication remains enabled.

## Migration

1. Open Settings → Models and configure the provider API key you want to use. Existing API keys continue to work.
2. Restart the application and confirm the workspace opens without a login screen. Use the Settings button at the bottom of the sidebar to manage models.
