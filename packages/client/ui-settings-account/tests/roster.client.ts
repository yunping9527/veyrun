/** Explicit test composition for the retained upstream account plugins; Veyrun does not enable them. */
import { ClientRoster, webApp } from '@deepseek-ai/dsh-client-test-runtime/src/assembly/index.ts'

/** Account package integration fixture with the disabled upstream plugins mounted explicitly. */
export const accountRoster = ClientRoster.of([...webApp.rows, {
  name: '@deepseek-ai/dsh-client-ui-settings-account',
  immediately: false,
  inject: [
    '@deepseek-ai/dsh-api-remotes', '@deepseek-ai/dsh-client-locale', '@deepseek-ai/dsh-client-ui-chat',
    '@deepseek-ai/dsh-client-ui-layout', '@deepseek-ai/dsh-client-ui-settings', '@deepseek-ai/dsh-client-ui-theme',
    '@deepseek-ai/dsh-client-ui-responsive',
  ],
}, {
  name: '@deepseek-ai/dsh-client-ui-account-notifications',
  immediately: false,
  inject: [
    '@deepseek-ai/dsh-api-remotes', '@deepseek-ai/dsh-client-locale', '@deepseek-ai/dsh-client-ui-settings-account',
  ],
}])
