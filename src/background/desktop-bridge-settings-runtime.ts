import { assertManagerPage } from './request-access';
import type { DesktopBridgeClient } from './desktop-bridge-client';
import type { CommandHandlers } from './command-router';
import type { ExtensionRequest } from '../runtime/messages';

type DesktopBridgeSettingsRequest = Extract<ExtensionRequest, {
  type: 'DESKTOP_BRIDGE_STATE' | 'DESKTOP_BRIDGE_PAIR' | 'DESKTOP_BRIDGE_CHECK' | 'DESKTOP_BRIDGE_DISCONNECT';
}>;

export function createDesktopBridgeSettingsRuntime(deps: { desktopBridge: DesktopBridgeClient }) {
  const handlers: CommandHandlers<DesktopBridgeSettingsRequest> = {
    'DESKTOP_BRIDGE_STATE': async (_request, sender) => {
      assertManagerPage(sender);
      return deps.desktopBridge.state();
    },
    'DESKTOP_BRIDGE_PAIR': async (request, sender) => {
      assertManagerPage(sender);
      return deps.desktopBridge.pair({ port: request.port, token: request.token });
    },
    'DESKTOP_BRIDGE_CHECK': async (_request, sender) => {
      assertManagerPage(sender);
      return deps.desktopBridge.check();
    },
    'DESKTOP_BRIDGE_DISCONNECT': async (_request, sender) => {
      assertManagerPage(sender);
      await deps.desktopBridge.disconnect();
      return deps.desktopBridge.state();
    }
  };
  return { handlers };
}
