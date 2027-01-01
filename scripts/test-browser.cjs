const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const base=process.env.HEX_TEST_ORIGIN||'http://127.0.0.1:15221/';
const out=process.env.HEX_SCREENSHOTS;
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.HEX_CHROMIUM?{executablePath:process.env.HEX_CHROMIUM}:{})});
 try{
 const page=await browser.newPage({viewport:{width:1440,height:960}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 async function shot(name){if(out){fs.mkdirSync(out,{recursive:true});await page.screenshot({path:path.join(out,name+'.png'),fullPage:true});}}
 await page.goto(base,{waitUntil:'domcontentloaded'});
 await page.getByRole('heading',{name:'Visão geral.'}).waitFor();
 await page.locator('.monitor').filter({hasText:'Nimbo'}).waitFor();
 await shot('overview');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),1440);
 await page.getByRole('textbox',{name:'Buscar monitor'}).fill('Nimbo');
 assert.equal(await page.locator('tbody tr').count(),1);
 await page.getByRole('textbox',{name:'Buscar monitor'}).fill('');
 await page.locator('.monitor').filter({hasText:'Nimbo'}).click();
 await page.getByRole('heading',{name:'Nimbo.'}).waitFor();await shot('detail');
 await page.goto(base+'#/novo');await page.getByRole('heading',{name:'Novo monitor.'}).waitFor();await shot('new');
 await page.goto(base+'#/status');await page.getByText('Portfólio',{exact:true}).waitFor();await shot('status');
 await page.setViewportSize({width:390,height:844});await shot('status-mobile');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
 await page.goto(base+'#/');await page.getByRole('heading',{name:'Visão geral.'}).waitFor();await shot('overview-mobile');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
 await page.getByRole('button',{name:'Menu',exact:true}).click();await page.getByRole('link',{name:'Incidentes',exact:true}).click();
 await page.getByRole('heading',{name:'Incidentes.'}).waitFor();assert.deepEqual(errors,[]);
 console.log('PASS desktop/mobile: real list, search, details, create form, public status, mobile nav; no page errors or horizontal page overflow.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
