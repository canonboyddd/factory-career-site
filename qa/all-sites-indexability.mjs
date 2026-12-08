import fs from 'node:fs/promises';
const sites=[
 ['norimono','https://norimono-cost.com'],
 ['clipmade','https://clipmade-site.pages.dev'],
 ['factory','https://factory-career-site.pages.dev'],
 ['sugutsucool','https://sugutsucool.pages.dev'],
 ['okazu','https://okazu-yoridori-midori.pages.dev']
];
const outDir=process.env.AUDIT_DIR||'seo-audit-output';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const attr=(tag,key)=>{const m=tag.match(new RegExp('\\b'+key+'\\s*=\\s*(?:"([^"]*)"|\\x27([^\\x27]*)\\x27|([^\\s>]+))','i'));return m?(m[1]??m[2]??m[3]??''):''};
const unescape=s=>s.replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>');
const locs=xml=>[...xml.matchAll(/<loc(?:\s[^>]*)?>([\s\S]*?)<\/loc>/gi)].map(m=>unescape(m[1].trim()));
const same=(u,base)=>{try{const x=new URL(u);return x.origin===base&&!x.username&&!x.password}catch{return false}};
const opts={redirect:'manual',headers:{'user-agent':'Mozilla/5.0 Canon-site-indexability-QA/1.0','accept':'text/html,application/xml,text/plain,*/*'}};
async function get(url){
 for(let i=0;i<3;i++){
  try{
   const r=await fetch(url,{...opts,signal:AbortSignal.timeout(18000)});
   if([429,503].includes(r.status)&&i<2){await r.body?.cancel();await sleep(1500*(i+1));continue}
   return r;
  }catch(e){if(i===2)throw e;await sleep(750*(i+1))}
 }
}
async function readHead(r){
 if(!r.body)return '';
 const reader=r.body.getReader(),decoder=new TextDecoder();let html='',bytes=0;
 try{while(bytes<262144){const {done,value}=await reader.read();if(done)break;bytes+=value.length;html+=decoder.decode(value,{stream:true});if(/<\/head\s*>/i.test(html))break}return html.split(/<\/head\s*>/i)[0]}
 finally{await reader.cancel().catch(()=>{})}
}
async function pooled(items,fn,limit=6){let i=0;await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{while(i<items.length){const k=i++;await fn(items[k])}}))}
async function audit(name,base){
 const problems=[],warnings=[],maps=[],seenMaps=new Set(),urls=new Set(),titles=new Map();
 const issue=(type,url,details={})=>problems.push({type,url,...details});
 const warn=(type,url,details={})=>warnings.push({type,url,...details});
 const robot=await get(base+'/robots.txt');const robotText=await robot.text();
 if(robot.status!==200)issue('robots_http',base+'/robots.txt',{status:robot.status});
 const declared=[...robotText.matchAll(/^\s*Sitemap:\s*(\S+)/gmi)].map(m=>m[1]);
 if(!declared.length)issue('no_declared_sitemap',base+'/robots.txt');
 // Parse XML sitemap indexes, XML URL lists, RSS/Atom feeds and plain text sitemaps.
 async function sitemap(url){
  if(seenMaps.has(url))return;seenMaps.add(url);
  if(!same(url,base)){issue('off_origin_sitemap',url);return}
  try{
   const r=await get(url);const xml=await r.text();if(r.status!==200){issue('sitemap_http',url,{status:r.status,location:r.headers.get('location')});return}
   if(/<sitemapindex\b/i.test(xml)){const list=locs(xml);maps.push({url,kind:'index',count:list.length});if(!list.length)issue('empty_sitemap',url);for(const x of list)await sitemap(x);return}
   let list=locs(xml),kind='xml';
   if(/<rss\b/i.test(xml)){kind='rss';list=[...xml.matchAll(/<item\b[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?<\/item>/gi)].map(m=>unescape(m[1].trim()))}
   else if(/<feed\b/i.test(xml)){kind='atom';list=[...xml.matchAll(/<entry\b[\s\S]*?<\/entry>/gi)].flatMap(([entry])=>[...entry.matchAll(/<link\b[^>]*>/gi)].filter(([tag])=>!attr(tag,'rel')||attr(tag,'rel')==='alternate').map(([tag])=>unescape(attr(tag,'href'))))}
   else if(!/<urlset\b/i.test(xml)&&!list.length){kind='text';list=xml.split(/\r?\n/).map(s=>s.trim()).filter(s=>/^https?:\/\//i.test(s))}
   maps.push({url,kind,count:list.length});if(!list.length)issue('empty_sitemap',url);
   const local=new Set();
   for(const u of list){if(!same(u,base)){issue('off_origin_url',u,{sitemap:url});continue}if(local.has(u))warn('duplicate_in_sitemap',u,{sitemap:url});local.add(u);urls.add(u)}
  }catch(e){issue('sitemap_fetch_error',url,{error:String(e)})}
 }
 for(const url of declared)await sitemap(url);
 if(!urls.size)issue('no_urls',base);
 let checked=0;
 await pooled([...urls],async url=>{
  try{
   const r=await get(url),type=r.headers.get('content-type')||'',xrobots=r.headers.get('x-robots-tag')||'';
   if(r.status!==200){issue(r.status>=300&&r.status<400?'redirect_in_sitemap':'non_200',url,{status:r.status,location:r.headers.get('location')});await r.body?.cancel();return}
   if(!/text\/html|application\/xhtml/i.test(type)){issue('non_html',url,{type});await r.body?.cancel();return}
   const html=await readHead(r);
   const canonical=[...html.matchAll(/<link\b[^>]*>/gi)].map(m=>m[0]).filter(t=>attr(t,'rel').toLowerCase().split(/\s+/).includes('canonical')).map(t=>unescape(attr(t,'href')));
   const robots=[...html.matchAll(/<meta\b[^>]*>/gi)].map(m=>m[0]).filter(t=>['robots','googlebot'].includes(attr(t,'name').toLowerCase())).map(t=>attr(t,'content'));
   if(/\b(?:noindex|none)\b/i.test([xrobots,...robots].join(',')))issue('noindex_in_sitemap',url,{xrobots,robots});
   if(canonical.length!==1)issue(canonical.length?'multiple_canonical':'missing_canonical',url,{canonical});
   else if(canonical[0]!==url)issue('canonical_mismatch',url,{canonical:canonical[0]});
   const title=(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]||'').trim();
   if(!title)issue('missing_title',url);else{const arr=titles.get(title)||[];arr.push(url);titles.set(title,arr)}
  }catch(e){issue('page_fetch_error',url,{error:String(e)})}
  finally{checked++;if(checked%500===0)console.log(name+' checked '+checked+'/'+urls.size)}
 },6);
 for(const [title,list] of titles)if(list.length>1)warn('duplicate_title',list[0],{title,urls:list});
 const report={name,base,checkedAt:new Date().toISOString(),declared,maps,uniqueUrls:urls.size,checked,problems,warnings};
 await fs.writeFile(outDir+'/'+name+'.json',JSON.stringify(report,null,2));
 console.log('SEO_AUDIT '+JSON.stringify({name,uniqueUrls:urls.size,checked,problems:problems.length,warnings:warnings.length,byType:problems.reduce((a,p)=>(a[p.type]=(a[p.type]||0)+1,a),{})}));
 return report;
}
await fs.mkdir(outDir,{recursive:true});
const selected=process.argv.slice(2);const reports=[];
for(const [name,base] of sites.filter(([name])=>!selected.length||selected.includes(name))){
 try{reports.push(await audit(name,base))}
 catch(e){const r={name,base,checked:0,uniqueUrls:0,problems:[{type:'audit_failed',error:String(e)}],warnings:[]};reports.push(r);await fs.writeFile(outDir+'/'+name+'.json',JSON.stringify(r,null,2));console.error(name,e)}
}
await fs.writeFile(outDir+'/summary.json',JSON.stringify(reports.map(({name,uniqueUrls,checked,problems,warnings})=>({name,uniqueUrls,checked,problems:problems.length,warnings:warnings.length})),null,2));
if(reports.some(r=>r.problems.length))process.exitCode=1;
