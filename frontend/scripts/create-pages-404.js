import { copyFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const indexFile = fileURLToPath(new URL('../dist/index.html', import.meta.url))
const fallbackFile = fileURLToPath(new URL('../dist/404.html', import.meta.url))

copyFileSync(indexFile, fallbackFile)
