const {test,expect}=require('@playwright/test');
const origins={car:'https://norimono-cost.com',clip:'https://clipmade-site.pages.dev',sugu:'https://sugutsucool.pages.dev',factory:'https://factory-career-site.pages.dev',okazu:'https://okazu-yoridori-midori.pages.dev'};
async function open(page,url){
 const origin=new URL(url).origin;
 await page.route('**/*',async route=>{
  const r=route.request(),u=new URL(r.url());
  if(!['http:','https:'].includes(u.protocol))return route.continue();
  if(u.origin!==origin||!['GET','HEAD'].includes(r.method())||/\/api\/|analytics|tracker|ga4\.js/i.test(u.pathname))return route.abort();
  return route.continue({headers:{...r.headers(),'x-qa-traffic':'1'}});
 });
 const response=await page.goto(url,{waitUntil:'domcontentloaded'});
 expect(response.status()).toBe(200);
}
test('vehicle homepage discovery and interactive fuel calculator',async({page})=>{
 await open(page,origins.car+'/');
 await expect(page.locator('[data-growth-links] a')).toHaveCount(4);
 await page.locator('[data-growth-links] a[href="/cars/jeep-renegade"]').click();
 await expect(page.locator('[data-growth-pilot]')).toBeVisible();
 const distance=page.locator('[data-pilot-distance]');
 await distance.fill('20000');
 await expect(page.locator('[data-pilot-annual]').first()).toHaveText('251,748円');
});
test('ClipMade tutorials use available screenshot files and clean application links',async({request})=>{
 for(const [path,marker] of [['/','home'],['/youtube-shorts-pc','shorts'],['/video-cutting-windows','cut']]){
  const r=await request.get(origins.clip+path,{headers:{'x-qa-traffic':'1'},maxRedirects:0});
  expect(r.status()).toBe(200);
  const h=await r.text();expect(h).toContain('data-growth-tutorial="'+marker+'"');expect(h).toContain('href="/beta#apply"');
 }
 for(const file of ['timeline-ja.webp','text-ja.webp','export-ja.webp']){
  const r=await request.get(origins.clip+'/assets/beta11/'+file);expect(r.status()).toBe(200);expect(r.headers()['content-type']).toContain('image/');
 }
});
test('SuguTsucool presets and actual local image compression',async({page})=>{
 await open(page,origins.sugu+'/');
 await expect(page.locator('[data-growth-shortcuts] a')).toHaveCount(5);
 await page.locator('[data-growth-shortcuts] a[href="/image/compress/"]').click();
 await expect(page.locator('#compress-presets')).toBeVisible();
 await page.locator('#compress-presets [data-kb="1024"]').click();
 await expect(page.locator('#targetKb')).toHaveValue('1024');
 expect(await page.locator('#targetKb').evaluate(e=>e.checkValidity())).toBeTruthy();
 await page.locator('#compress-presets [data-kb="100"]').click();
 await expect(page.locator('#targetKb')).toHaveValue('100');
 const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=320;c.height=240;const x=c.getContext('2d');x.fillStyle='#147ad6';x.fillRect(0,0,320,240);return c.toDataURL('image/png').split(',')[1]});
 await page.locator('#file').setInputFiles({name:'qa.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
 await page.locator('#run').click();
 await expect(page.locator('#status')).toContainText('完了しました');
 await expect(page.locator('#result')).toHaveClass(/show/);
});
test('factory calculator computes current and alternate annual income',async({page})=>{
 await open(page,origins.factory+'/tools/salary-compare');
 await page.locator('#salaryExample').click();
 await page.locator('#calc').click();
 for(const [id,expected] of [['annual','4,880,000円'],['salaryDayOnly','4,400,000円'],['salaryHalf','4,430,000円'],['salaryFixed','3,980,000円'],['salaryBaseGap','75,000円']])await expect(page.locator('#'+id)).toHaveText(expected);
 await page.locator('#reset').click();
 await expect(page.locator('#result')).not.toHaveClass(/active/);
});
test('Okazu support information and privacy links',async({request})=>{
 for(const [path,marker] of [['/guide/','data-growth-support="1"'],['/articles/privacy-account','data-growth-support="1"'],['/editorial-policy/','広告と個人情報について']]){
  let r,h;
  for(let attempt=0;attempt<10;attempt++){
   r=await request.get(origins.okazu+path,{headers:{'x-qa-traffic':'1'},maxRedirects:0});h=await r.text();
   if(r.status()===200&&h.includes(marker))break;
   await new Promise(resolve=>setTimeout(resolve,5000));
  }
  expect(r.status()).toBe(200);expect(h).toContain(marker);
 }
});
