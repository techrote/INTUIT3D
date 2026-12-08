#!/usr/bin/env node
/** Exercise the extracted Windows application with its own verified runtimes. */
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {nativePackageEnvironment} from './launch-native.mjs';
const identity=nativePackageEnvironment();
if(process.argv.length!==3)throw Error('Provide a new external browser evidence directory');
const chrome=[process.env.INTUIT3D_BROWSER_EXECUTABLE,
  join(process.env.ProgramFiles||'C:\\Program Files','Google/Chrome/Application/chrome.exe'),
  join(process.env['ProgramFiles(x86)']||'C:\\Program Files (x86)','Google/Chrome/Application/chrome.exe'),
].find(p=>p&&existsSync(p));
if(!chrome)throw Error('Actual Windows Chrome is unavailable; browser qualification not executed');
const child=spawn(identity.node,[join(identity.root,'apps/web/scripts/mechanical-native-browser.mjs')],{
  cwd:identity.root,stdio:'inherit',windowsHide:true,env:{...identity.env,INTUIT3D_BROWSER_EXECUTABLE:chrome,
    INTUIT3D_MECHANICAL_ARTIFACTS:resolve(process.argv[2])}});
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>child.kill(signal));
child.once('error',error=>{console.error(error.message);process.exitCode=2;});
child.once('exit',code=>{process.exitCode=code??2;});
