// A failed explicit navigation does not create an unresolved form submission or
// command. Keep it failed (never successful) and let the agent repair/retry it.
// Clicks, key presses, commands and actions with a verification contract retain
// the durable unknown-outcome barrier because they may have changed real data.
export const recoverableNavigation=action=>action?.action==='browser'&&
  ['open','search'].includes(action.op)&&!action.verifyAfter;
