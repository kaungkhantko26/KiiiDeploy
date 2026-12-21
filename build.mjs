import {build} from 'esbuild';
await build({entryPoints:['src/extension.ts'],bundle:true,platform:'node',format:'cjs',target:'node20',external:['vscode'],outfile:'dist/extension.js',sourcemap:false,legalComments:'linked'});
await build({entryPoints:['src/core.ts','src/auth.ts','src/review.ts','src/git.ts','src/github.ts','src/workflow.ts'],bundle:true,platform:'node',format:'cjs',target:'node20',outdir:'dist/test',outExtension:{'.js':'.cjs'},legalComments:'none'});
