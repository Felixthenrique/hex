import { parseArgs } from 'node:util';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openLocalDatabase } from './database.mjs';
import { startLocalRuntime, validateHosts } from './server.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const {values}=parseArgs({options:{hosts:{type:'string'},port:{type:'string'},'data-dir':{type:'string'},help:{type:'boolean',short:'h'}}});
if(values.help){console.log('Hex local: npm run local -- --hosts meusite.dev,api.meusite.dev [--port 15221] [--data-dir .hex-local]');process.exit(0);}
if(!existsSync(resolve(root,'frontend/dist/index.html'))){console.error('Compile a interface primeiro com npm run build.');process.exit(1);}
process.umask(0o077);
const dir=resolve(values['data-dir']??resolve(root,'.hex-local')),config=resolve(dir,'settings.json');
let settings={};if(existsSync(config))settings=JSON.parse(readFileSync(config,'utf8'));
const hosts=validateHosts(values.hosts??process.env.HEX_ALLOWED_HOSTS??(Array.isArray(settings.hosts)?settings.hosts.join(','):''));
const port=Number(values.port??settings.port??15221);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Use uma porta TCP entre 1024 e 65535.');
mkdirSync(dir,{recursive:true,mode:0o700});
const db=openLocalDatabase(resolve(dir,'hex.sqlite'));
let running;
try { running=await startLocalRuntime({db,hosts,port,webhook:process.env.HEX_DISCORD_WEBHOOK}); }
catch(error){db.close();throw error;}
writeFileSync(config,JSON.stringify({hosts,port},null,2)+'\n',{mode:0o600});
console.log('Hex local: '+running.url+'\nSQLite: '+resolve(dir,'hex.sqlite')+'\nChecagens automáticas ativas enquanto este processo estiver aberto. Ctrl+C para encerrar.');
let closing=false;
async function shutdown(){if(closing)return;closing=true;await running.close();db.close();process.exit(0);}
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
