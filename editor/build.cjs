// Rebuild in place on macOS or Windows. No build tools are loaded by the app.
const fs=require('node:fs')
const path=require('node:path')
const esbuild=require('esbuild')
const notices=fs.readFileSync(path.join(__dirname,'THIRD_PARTY_NOTICES.txt'),'utf8').trim()
esbuild.buildSync({
  // Keep this legacy bundle independent of workspace TypeScript options.
  tsconfigRaw:{compilerOptions:{}},
  absWorkingDir:__dirname,entryPoints:['writing.mjs'],bundle:true,format:'iife',
  platform:'browser',target:'chrome118',minify:true,legalComments:'eof',
  footer:{js:'/*!\n'+notices+'\n*/'},
  outfile:'../extension/writing.js'
})
