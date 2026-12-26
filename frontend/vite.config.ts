import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'

const backendTarget = process.env.VITE_BACKEND_TARGET ?? 'http://localhost:3000'
const rootPkg = JSON.parse(
  readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'),
) as { version?: string }
const frontendPkg = JSON.parse(
  readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf8'),
) as { version?: string }
const appVersion = rootPkg.version ?? frontendPkg.version ?? '0.0.0'

function rejectCircularChunks(): Plugin {
  return {
    name: 'reject-circular-chunks',
    generateBundle(_options, bundle) {
      const graph = new Map<string, string[]>()
      for (const [fileName, output] of Object.entries(bundle)) {
        if (output.type === 'chunk') {
          graph.set(fileName, output.imports)
        }
      }

      const visited = new Set<string>()
      const stack = new Set<string>()
      const cycles: string[][] = []

      const dfs = (node: string, path: string[]) => {
        visited.add(node)
        stack.add(node)
        for (const dep of graph.get(node) ?? []) {
          if (stack.has(dep)) {
            cycles.push([...path.slice(path.indexOf(dep)), dep])
          } else if (!visited.has(dep) && graph.has(dep)) {
            dfs(dep, [...path, dep])
          }
        }
        stack.delete(node)
      }

      for (const node of graph.keys()) {
        if (!visited.has(node)) {
          dfs(node, [node])
        }
      }

      if (cycles.length > 0) {
        const formatted = cycles.map((cycle) => cycle.join(' -> ')).join('\n  ')
        this.error(`Circular chunk dependencies detected:\n  ${formatted}`)
      }
    },
  }
}

export default defineConfig(() => {
  return {
    ...(process.env.VITE_CACHE_DIR ? { cacheDir: process.env.VITE_CACHE_DIR } : {}),
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
    },
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    plugins: [vue(), tailwindcss(), rejectCircularChunks()],
    build: {
      reportCompressedSize: false,
      rolldownOptions: {
        output: {
          codeSplitting: {
            includeDependenciesRecursively: false,
            groups: [
              {
                name: 'vendor-vue',
                test: /node_modules\/(?:vue|@vue\/[^/]+|vue-router|pinia|@pinia\/[^/]+)\//,
                priority: 30,
              },
              {
                name: 'vendor-vueuse',
                test: /node_modules\/@vueuse\//,
                priority: 25,
              },
              {
                name: 'icons-shared',
                test: /node_modules\/@lucide\/vue\//,
                minShareCount: 2,
                priority: 20,
              },
              {
                name: 'ui-shared',
                test: (id) =>
                  /node_modules\/(?:tailwind-merge|clsx|class-variance-authority)\//.test(id) ||
                  /\/src\/lib\/utils\.ts$/.test(id) ||
                  /\/src\/components\/ui\/(?:button|badge|card|input|label|separator|skeleton)\//.test(
                    id,
                  ),
                minShareCount: 2,
                priority: 15,
              },
              {
                name: 'genre-stores',
                test: /\/src\/pages\/media\/genre-stores\.ts$/,
                priority: 15,
              },
            ],
          },
        },
      },
    },
    clearScreen: false,
    server: {
      host: true,
      proxy: {
        '/api': {
          target: backendTarget,
          changeOrigin: true,
        },
        '/ws': {
          ws: true,
          rewriteWsOrigin: true,
          target: backendTarget,
          changeOrigin: true,
        },
      },
    },
  }
})
