import { Project, validOutput } from './core';
export const WORKFLOW='.github/workflows/kiiideploy-pages.yml';
export const MARKER='# Managed by KiiiDeploy; do not edit unless you intend to manage deployment yourself.';
export type DeploymentConfig={project:Project;branch:string;auto:boolean;build:string;output:string;customConfirmed:boolean};
export interface DeploymentProvider { readonly id:string; readonly name:string; workflow(c:DeploymentConfig):string; }
export function generateWorkflow(c:DeploymentConfig):string{
 if(!c.project.static&&!c.customConfirmed)throw Error('This project requires a backend or a confirmed static export. GitHub Pages cannot host servers.');
 if(!validOutput(c.output))throw Error('Output must be a safe relative directory inside the project.');
 if(c.build&&!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,63}$/.test(c.build))throw Error('Enter an npm script name, not a shell command.');
 if(!c.branch||/[\x00-\x1f]/.test(c.branch))throw Error('Invalid branch name.');
 if(c.build&&c.output==='.')throw Error('Choose the generated static build output directory, not the project root.');
 const q=JSON.stringify;
 const rootStatic=!c.build&&c.output==='.';
 const install=c.project.manager==='pnpm'
  ? '      - run: corepack enable\n      - run: pnpm install --frozen-lockfile\n'
  :c.project.manager==='yarn'
   ? '      - run: corepack enable\n      - run: yarn install --frozen-lockfile\n'
   : '      - run: '+(c.project.locked?'npm ci':'npm install')+'\n';
 const runner=c.project.manager==='pnpm'?'pnpm run':c.project.manager==='yarn'?'yarn run':'npm run';
 const flagSep=c.project.manager==='pnpm'||c.project.manager==='yarn'?' ':' -- ';
 const suffix=c.project.base==='vite'?flagSep+'--base="${BASE_PATH%/}/"':c.project.base==='angular'?flagSep+'--base-href="${BASE_PATH%/}/"':c.project.base==='astro'?flagSep+'--base="${BASE_PATH%/}/"':'';
 const compile=c.build?('      - uses: actions/setup-node@v4\n        with:\n          node-version: "22"\n'+install+'      - name: Build static site\n        run: '+runner+' '+c.build+suffix+'\n        env:\n          BASE_PATH: ${{ steps.pages.outputs.base_path }}\n'):'';
 const copy=rootStatic?'      - name: Collect tracked static files\n        run: |\n          mkdir -p "$RUNNER_TEMP/kiiideploy-site"\n          git archive HEAD | tar -x -C "$RUNNER_TEMP/kiiideploy-site"\n          rm -rf "$RUNNER_TEMP/kiiideploy-site/.github"\n          test -f "$RUNNER_TEMP/kiiideploy-site/index.html"\n':'      - name: Verify static output\n        run: test -f '+q(c.output+'/index.html')+'\n';
 return MARKER+'\nname: KiiiDeploy Pages\non:\n  workflow_dispatch:\n'+(c.auto?'  push:\n    branches: ['+q(c.branch)+']\n':'')+
'permissions:\n  contents: read\n  pages: write\n  id-token: write\nconcurrency:\n  group: pages\n  cancel-in-progress: false\njobs:\n  build:\n    runs-on: ubuntu-latest\n    timeout-minutes: 15\n    steps:\n      - uses: actions/checkout@v4\n        with:\n          persist-credentials: false\n      - uses: actions/configure-pages@v5\n        id: pages\n'+compile+copy+
'      - uses: actions/upload-pages-artifact@v3\n        with:\n          path: '+(rootStatic?'${{ runner.temp }}/kiiideploy-site':q(c.output))+'\n  deploy:\n    needs: build\n    runs-on: ubuntu-latest\n    timeout-minutes: 10\n    environment:\n      name: github-pages\n      url: ${{ steps.deployment.outputs.page_url }}\n    steps:\n      - uses: actions/deploy-pages@v4\n        id: deployment\n';
}
export class GitHubPagesProvider implements DeploymentProvider{readonly id='github-pages';readonly name='GitHub Pages';workflow(c:DeploymentConfig){return generateWorkflow(c);}}
