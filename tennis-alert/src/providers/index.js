import { createApiTennisProvider } from './apiTennis.js';
import { createMockProvider } from './mock.js';

export function createProvider(config) {
  if (config.provider === 'mock') return createMockProvider();
  return createApiTennisProvider({
    apiKey: config.apiTennisKey,
    timezone: config.apiTennisTimezone,
  });
}
