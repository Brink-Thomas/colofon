// After the build: the start page, and the small file that updates an installed Colofon.
import { readFileSync, writeFileSync } from 'node:fs'
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const shell = +/SHELL_API: u32 = (\d+)/.exec(readFileSync('src-tauri/src/main.rs', 'utf8'))[1]
writeFileSync('dist/index.html', readFileSync('boot.html', 'utf8').replace('__VERSION__', version))
writeFileSync('Colofon.colofon-update', JSON.stringify({ format: 'colofon-update', version, shell, html: readFileSync('dist/app.html', 'utf8') }))
console.log('update file', version, 'for shell', shell)
