// Used by the Playwright suite in e2e/, whose stack.ts sets the same ports. The .invalid parent keeps a run away from the real Nation.
export const environment = {
  production: false,
  test: false,
  gatewayAddress: window.location.protocol + '//' + window.location.hostname + ':5100/api',
  couchAddress: window.location.protocol + '//' + window.location.hostname + ':2250',
  centerAddress: 'center.invalid/db',
  centerProtocol: 'https',
  parentProtocol: 'https',
  upgradeAddress: window.location.origin + '/upgrade',
  syncAddress: window.location.protocol + '//localhost:5984'
};
