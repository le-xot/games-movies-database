import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import svgLoader from 'vite-svg-loader'

const backendTarget = process.env.VITE_BACKEND_TARGET ?? 'http://localhost:3000'

export default defineConfig(() => {
  return {
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    plugins: [vue(), svgLoader(), tailwindcss()],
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
                name: 'reka-core',
                test: /node_modules\/reka-ui\//,
                minShareCount: 4,
                maxModuleSize: 6000,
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
                test: /\/src\/pages\/(?:anime|cartoon|games|movie|series)\/composables\//,
                priority: 15,
              },
              {
                name: 'app-shared',
                test: /\/src\/(?:stores\/|router\/router-paths\.ts|lib\/(?:api|genre-keys|storage-keys|record-vocabulary)\.ts|utils\/|components\/dialog\/composables\/|components\/palette\/constants\/)/,
                minShareCount: 2,
                priority: 10,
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
