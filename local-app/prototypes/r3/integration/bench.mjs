import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const path = name => fileURLToPath(new URL(name, import.meta.url))
const run = (file,args,input) => execFileSync(process.execPath,[path(file),...args],{input,encoding:'utf8'})
const mode = process.argv[2]
if (!['control','live'].includes(mode)) throw Error('select control or live')
const output = run('predict.mjs',[mode])
if (output !== run('predict.mjs',[mode])) throw Error('non-repeatable predictions')
process.stdout.write(run('score.mjs',[],output))
