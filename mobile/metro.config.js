const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');

const config = getDefaultConfig(__dirname);

// Expo 58's whatwg-url-minimum ESM entry is malformed in the published
// package. Keep package exports enabled for React Native and redirect only
// this dependency to its complete CommonJS build.
const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'whatwg-url-minimum') {
    return context.resolveRequest(
      context,
      path.join(__dirname, 'node_modules/whatwg-url-minimum/dist/whatwg-url-minimum.js'),
      platform,
    );
  }

  return defaultResolveRequest
    ? defaultResolveRequest(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
