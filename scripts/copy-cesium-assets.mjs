// Copies CesiumJS static assets into public/cesium so they're served in dev
// and included in the build. Runs via the predev/prebuild npm scripts.
import { cpSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const src = join('node_modules', 'cesium', 'Build', 'Cesium')
const dest = join('public', 'cesium')

mkdirSync(dest, { recursive: true })
for (const dir of ['Workers', 'ThirdParty', 'Assets', 'Widgets']) {
  cpSync(join(src, dir), join(dest, dir), { recursive: true })
}
console.log('Cesium assets copied to public/cesium')
