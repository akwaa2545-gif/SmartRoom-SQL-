import { execFileSync } from 'node:child_process';
import path from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const DEFAULT_APP_VERSION = 'v1.0.24';

const portableLocalOriginRedirect: Plugin = {
  name: 'portable-local-origin-redirect',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      if (
        request.method !== 'GET' ||
        request.headers.host !== 'localhost:3000' ||
        !request.headers.accept?.includes('text/html')
      ) {
        next();
        return;
      }

      const requestedPath = request.url?.startsWith('/') ? request.url : '/';
      response.writeHead(307, { Location: `http://127.0.0.1:3000${requestedPath}` });
      response.end();
    });
  },
};

const normalizeAppVersion = (value: string) => {
  const normalized = value.trim().replace(/^portable-api-/, '');
  if (!normalized) return null;
  const version = normalized.startsWith('v') ? normalized : `v${normalized}`;
  return /^v[0-9A-Za-z.-]+$/.test(version) ? version : null;
};

const getAppVersion = () => {
  const configuredVersion = process.env.VITE_APP_VERSION;
  const versionFromEnvironment = configuredVersion ? normalizeAppVersion(configuredVersion) : null;
  if (versionFromEnvironment) return versionFromEnvironment;

  try {
    const releaseTag = execFileSync(
      'git',
      ['describe', '--tags', '--match', 'portable-api-v*', '--abbrev=0'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const versionFromGit = normalizeAppVersion(releaseTag);
    if (versionFromGit) return versionFromGit;
  } catch {
    // The deployed build may not have a Git checkout or release tags available.
  }

  return DEFAULT_APP_VERSION;
};

export default defineConfig(({ mode }) => {
    const isPortableLocal = mode === 'portable-local';
    if (isPortableLocal && loadEnv(mode, __dirname).VITE_SMARTROOM_API_URL !== 'http://127.0.0.1:8787') {
      throw new Error('Set VITE_SMARTROOM_API_URL=http://127.0.0.1:8787 in .env.portable-local.local.');
    }

    return {
      define: {
        __SMARTROOM_VERSION__: JSON.stringify(getAppVersion()),
      },
      server: {
        port: 3000,
        host: isPortableLocal ? '127.0.0.1' : '0.0.0.0',
        ...(isPortableLocal && {
          strictPort: true,
          headers: {
            'Content-Security-Policy': "connect-src 'self' http://127.0.0.1:8787 http://127.0.0.1:9099 ws://127.0.0.1:3000",
          },
        }),
      },
      plugins: isPortableLocal ? [portableLocalOriginRedirect, react()] : [react()],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});

