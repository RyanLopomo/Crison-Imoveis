import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import EmbeddedPostgres from 'embedded-postgres';
import { hash } from 'bcryptjs';
import sharp from 'sharp';
import { chromium } from 'playwright';

const freePort=async()=>{const s=createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));return port;};
const temporary=await mkdtemp(path.join(tmpdir(),'crison-catalogue-'));
const dbPort=await freePort(),appPort=await freePort(),base=`http://localhost:${appPort}`;
const password=randomBytes(24).toString('hex')+'Aa!',dbPassword=randomBytes(24).toString('hex'),authSecret=randomBytes(48).toString('hex'),email='catalogue@example.invalid';
const database=new EmbeddedPostgres({databaseDir:path.join(temporary,'db'),port:dbPort,user:'catalogue',password:dbPassword,persistent:true,postgresFlags:['-h','127.0.0.1'],initdbFlags:['--locale=C','--encoding=UTF8'],onLog:()=>{},onError:()=>{}});
const passed=[],failures=[],browserErrors=[];let db,child,browser,cookie,env;let output='';
function check(condition,name){assert.ok(condition,name);passed.push(name);console.log('PASS:',name);}
async function start(){child=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-p',String(appPort),'--hostname','127.0.0.1'],{env,stdio:['ignore','pipe','pipe'],windowsHide:true});child.stdout.on('data',c=>{output+=c;});child.stderr.on('data',c=>{output+=c;});for(let i=0;i<120;i++){try{if((await fetch(base+'/admin/login')).ok)return;}catch{}await new Promise(r=>setTimeout(r,250));}throw new Error('Servidor de teste indisponível');}
async function stop(){if(child&&child.exitCode===null){const exited=new Promise(r=>child.once('exit',r));child.kill();await exited;}child=undefined;}
async function request(route,body,method='GET',auth=true,origin=base){return fetch(base+route,{method,headers:{...(auth&&cookie?{Cookie:cookie}:{}),...(method!=='GET'?{Origin:origin}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'manual',signal:AbortSignal.timeout(20000)});}
async function create(data){const r=await request('/api/properties',data,'POST');const result=await r.json();assert.equal(r.status,201,JSON.stringify(result));return result;}
async function change(id,data){const r=await request('/api/properties/'+id,data,'PATCH');assert.equal(r.status,200,await r.clone().text());return r.json();}
async function homeIds(){const html=await(await request('/')).text();return [...html.matchAll(/<article[^>]*data-property-id="([^"]+)"/g)].map(match=>match[1]);}
async function clearLimits(){await db.query('DELETE FROM "AuthRateLimit"');}
async function importCommand(args){return new Promise(resolve=>{const c=spawn(process.execPath,['node_modules/tsx/dist/cli.mjs','scripts/import-properties.ts',...args],{env,stdio:['ignore','pipe','pipe'],windowsHide:true});let text='';c.stdout.on('data',v=>{text+=v;});c.stderr.on('data',v=>{text+=v;});c.once('exit',code=>resolve({code,text}));});}

try{
 await database.initialise();await database.start();await database.createDatabase('catalogue');db=database.getPgClient('catalogue','127.0.0.1');await db.connect();
 const migrations=(await readdir('prisma/migrations')).filter(x=>/^\d/.test(x)).sort();const last=migrations.find(x=>x.endsWith('_property_publication'));
 for(const folder of migrations.filter(x=>x!==last))await db.query(await readFile(path.join('prisma/migrations',folder,'migration.sql'),'utf8'));
 const legacyImage='https://catalogue.public.blob.vercel-storage.com/legacy.webp';
 for(const [id,status] of [['legacy-available','Disponível'],['legacy-sold','Vendido'],['legacy-reserved','Reservado']])await db.query('INSERT INTO "Property" (id,title,description,price,type,category,city,neighborhood,"imageUrl","imageUrls",status,"updatedAt") VALUES ($1,$1,\'Legado isolado\',100,\'Casa\',\'Alto Padrão\',\'Legado\',\'Teste\',$2,ARRAY[$2],$3,NOW())',[id,legacyImage,status]);
 await db.query(await readFile(path.join('prisma/migrations',last,'migration.sql'),'utf8'));
 const legacy=await db.query('SELECT id,"publicationStatus" FROM "Property" ORDER BY id');
 check(legacy.rows.find(r=>r.id==='legacy-available').publicationStatus==='Publicado','Migration preserva visibilidade de disponível existente');
 check(legacy.rows.filter(r=>r.id!=='legacy-available').every(r=>r.publicationStatus==='Despublicado'),'Migration mantém indisponíveis antigos fora do site');
 check(legacy.rowCount===3,'Migration não remove registros existentes');
 await db.query('INSERT INTO "Admin" (id,name,email,"passwordHash","updatedAt") VALUES ($1,$2,$3,$4,NOW())',['catalogue-admin','Admin isolado',email,await hash(password,12)]);
 const url=`postgresql://catalogue:${dbPassword}@127.0.0.1:${dbPort}/catalogue`;
 env={...process.env,NODE_ENV:'production',VERCEL:'',DATABASE_URL:url,DIRECT_URL:url,AUTH_SECRET:authSecret,ADMIN_EMAIL:'unused@example.invalid',ADMIN_PASSWORD_HASH:await hash(randomBytes(24).toString('hex'),12),IMAGE_STORAGE_DRIVER:'local',LOCAL_IMAGE_DIR:path.join(temporary,'uploads'),BLOB_READ_WRITE_TOKEN:'',RESEND_API_KEY:'',EMAIL_FROM:'',NEXT_PUBLIC_APP_URL:base};await start();
 const login=await request('/api/admin/login',{email,password},'POST',false);assert.equal(login.status,200);cookie=login.headers.get('set-cookie').split(';')[0];
 const emptyHome=await(await request('/')).text();check((await homeIds()).length===0&&emptyHome.includes('Não há imóveis em destaque'),'Home vazia sem fallback comercial fictício');
 for(const title of ['Casa Alto Padrão em Jundiaí','Apartamento Médio Padrão','Terreno para Investimento'])check(!emptyHome.includes(title),'Demonstração não é exibida: '+title);
 const image=await sharp({create:{width:320,height:240,channels:3,background:'#d6a84f'}}).png().toBuffer();const upload=new FormData();upload.set('file',new File([image],'catalogue.png',{type:'image/png'}));
 const uploadResponse=await fetch(base+'/api/admin/upload',{method:'POST',headers:{Origin:base,Cookie:cookie},body:upload});assert.equal(uploadResponse.status,200);const imageUrl=(await uploadResponse.json()).url;
 const property={title:'Imóvel de integração isolado',description:'Descrição real do registro de teste isolado.',price:300000,type:'Casa',category:'Alto Padrão',city:'Cidade pública',neighborhood:'Bairro de teste',imageUrl,imageUrls:[imageUrl],status:'Disponível',featured:false};
 const draft=await create({...property,title:'Rascunho privado isolado',city:'Cidade privada do rascunho',featured:true});
 check(draft.publicationStatus==='Rascunho','Novo cadastro sem publicação explícita entra como rascunho');
 check((await request('/api/properties/'+draft.id,undefined,'GET',false)).status===404,'Rascunho não é acessível por identificador público');
 const published=await create({...property,publicationStatus:'Publicado'});
 check((await request('/api/properties/'+published.id,undefined,'GET',false)).ok,'Publicação explícita aparece na consulta pública');
 check(!(await homeIds()).includes(published.id),'Publicado sem destaque fica fora da home');
 await change(published.id,{featured:true});check((await homeIds()).includes(published.id),'Marcar destaque atualiza a home imediatamente');
 const titleUpdated=await change(published.id,{title:'Título atualizado sem perder estado'});
 check(titleUpdated.featured&&titleUpdated.publicationStatus==='Publicado'&&titleUpdated.imageUrls[0]===imageUrl,'Edição parcial preserva destaque, publicação e fotos');
 for(const status of ['Reservado','Vendido','Alugado']){
  await change(published.id,{status});check((await request('/api/properties/'+published.id,undefined,'GET',false)).status===404&&!(await homeIds()).includes(published.id),status+' excluído de API e destaques');
 }
 await change(published.id,{publicationStatus:'Despublicado'});
 check((await request('/api/properties/'+published.id,{publicationStatus:'Publicado'},'PATCH')).status===400,'Publicação de indisponível é rejeitada com segurança');
 await change(published.id,{status:'Disponível',publicationStatus:'Publicado'});
 check((await homeIds()).includes(published.id),'Voltar a disponível e publicar restaura visibilidade');
 await change(published.id,{publicationStatus:'Despublicado'});check(!(await homeIds()).includes(published.id),'Despublicar remove imediatamente da home aquecida');
 await change(published.id,{publicationStatus:'Publicado'});await change(published.id,{featured:false});check(!(await homeIds()).includes(published.id),'Remover destaque não exige apagar imóvel');
 const highlighted=[];
 for(let i=0;i<4;i++)highlighted.push(await create({...property,title:'Destaque isolado '+i,publicationStatus:'Publicado',featured:true}));
 await db.query('UPDATE "Property" SET "updatedAt"=$1 WHERE id=ANY($2::text[])',[new Date(Date.now()-60000).toISOString(),highlighted.map(row=>row.id)]);
 const expected=highlighted.map(row=>row.id).sort();check(JSON.stringify(await homeIds())===JSON.stringify(expected.slice(0,3)),'Home limita três cards e desempata deterministicamente pelo ID');
 const allFeatured=await request('/api/properties?destaque=1',undefined,'GET',false);check(Number(allFeatured.headers.get('X-Total-Count'))===4,'Catálogo oferece todos os destaques além dos três da home');
 const publicPage=await request('/api/properties',undefined,'GET',false);check(publicPage.headers.get('cache-control').includes('no-store'),'API pública não serve cache CDN obsoleto');
 const forced=await(await request('/api/properties?status=Vendido&publicationStatus=Rascunho',undefined,'GET',false)).json();check(forced.every(row=>row.status==='Disponível'&&row.publicationStatus==='Publicado'),'Parâmetros não conseguem contornar visibilidade pública');
 check((await request('/api/properties?page=-1',undefined,'GET',false)).status===400,'Paginação inválida tem erro identificável');
 check((await request('/api/properties/'+published.id,{publicationStatus:'Inexistente'},'PATCH')).status===400,'Estado de publicação desconhecido rejeitado');
 check((await request('/api/properties/'+published.id,{adminId:'attacker'},'PATCH')).status===400,'Mass assignment continua bloqueado');
 check((await request('/api/properties/'+published.id,{publicationStatus:'Despublicado'},'PATCH',false)).status===401,'Publicação exige autorização no backend');
 check((await request('/api/properties/'+published.id,{featured:true},'PATCH',true,'https://attacker.invalid')).status===403,'Destaque exige Origin válido');
 await clearLimits();

 browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'msedge'}:{})});const context=await browser.newContext({viewport:{width:1440,height:1000}});
 await context.route('**/*',route=>['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname)?route.continue():route.abort());const page=await context.newPage();page.on('pageerror',e=>browserErrors.push(e.message));
 await page.goto(base+'/admin/login');await page.locator('[name=email]').fill(email);await page.locator('[name=password]').fill(password);await page.getByRole('button',{name:'Entrar',exact:true}).click();await page.waitForURL(base+'/admin');
 await page.goto(base+'/admin/novo-imovel');await page.getByPlaceholder('Título do imóvel').fill('Imóvel integrado pela interface');await page.getByPlaceholder('Descrição').fill('Descrição preservada na integração.');await page.getByPlaceholder('Preço').fill('250000');await page.getByPlaceholder('Cidade').fill('Cidade UI');await page.getByPlaceholder('Bairro').fill('Bairro UI');
 await page.locator('input[type=file]').setInputFiles({name:'ui.png',mimeType:'image/png',buffer:image});await page.locator('[data-upload-status=ready]').waitFor();check(!(await page.getByRole('button',{name:'Salvar rascunho',exact:true}).isDisabled()),'Foto pendente não bloqueia o botão de salvar');await page.getByRole('checkbox',{name:'Imóvel em destaque',exact:true}).check();
 await page.getByRole('button',{name:'Salvar rascunho',exact:true}).click();await page.waitForURL(/\/admin\/imoveis\?salvo=/);await page.getByRole('status').filter({hasText:'cadastrado com sucesso'}).waitFor();
 const ui=(await db.query('SELECT * FROM "Property" WHERE title=$1',['Imóvel integrado pela interface'])).rows[0];let row=page.locator(`[data-admin-property-id="${ui.id}"]`);
 check(ui.publicationStatus==='Rascunho'&&await row.count()===1,'Salvar rascunho persiste e redireciona à listagem confirmada');check(ui.imageUrls.length===1&&ui.imageUrl===ui.imageUrls[0],'Salvar envia automaticamente a foto pendente');
 await row.getByRole('button',{name:'Publicar imóvel',exact:true}).click();await row.getByText('Visível no site',{exact:true}).waitFor();
 check((await request('/api/properties/'+ui.id,undefined,'GET',false)).ok,'Publicar pela listagem integra o catálogo público');
 check((await homeIds()).includes(ui.id),'Destaque publicado pela interface entra na home');
 await row.getByRole('button',{name:'Editar imóvel',exact:true}).click();await page.getByRole('combobox',{name:'Disponibilidade',exact:true}).selectOption('Reservado');await page.getByRole('button',{name:'Atualizar imóvel',exact:true}).click();await page.getByRole('status').filter({hasText:'atualizado com sucesso'}).waitFor();
 check((await request('/api/properties/'+ui.id,undefined,'GET',false)).status===404,'Atualizar disponibilidade pelo formulário retira imóvel reservado do site');
 await page.getByRole('combobox',{name:'Filtrar imóveis cadastrados',exact:true}).selectOption('Reservados');await row.waitFor();check(await row.getByText('Reservado',{exact:true}).count()===1,'Filtro administrativo encontra reservados');
 await row.getByRole('button',{name:'Editar imóvel',exact:true}).click();await page.getByRole('combobox',{name:'Disponibilidade',exact:true}).selectOption('Disponível');await page.getByRole('button',{name:'Atualizar imóvel',exact:true}).click();await page.getByRole('status').filter({hasText:'atualizado com sucesso'}).waitFor();
 await page.getByRole('combobox',{name:'Filtrar imóveis cadastrados',exact:true}).selectOption('Todos');await row.waitFor();await row.getByRole('button',{name:'Despublicar imóvel',exact:true}).click();await row.getByText('Despublicado',{exact:true}).waitFor();
 check((await request('/api/properties/'+ui.id,undefined,'GET',false)).status===404,'Ação de despublicar retira registro da API pública');
 await page.getByRole('combobox',{name:'Filtrar imóveis cadastrados',exact:true}).selectOption('Despublicados');await row.waitFor();check(true,'Filtro administrativo encontra despublicados');
 await row.getByRole('button',{name:'Publicar imóvel',exact:true}).click();await page.getByRole('combobox',{name:'Filtrar imóveis cadastrados',exact:true}).selectOption('Todos');await row.waitFor();await row.getByRole('button',{name:'Remover destaque',exact:true}).click();await row.getByRole('button',{name:'Marcar destaque',exact:true}).waitFor();
 check(!(await homeIds()).includes(ui.id),'Remover destaque pela interface atualiza a home');
 await row.getByRole('button',{name:'Editar imóvel',exact:true}).click();await page.getByPlaceholder('Descrição').fill('Dados preservados após falha.');
 await page.route('**/api/properties/'+ui.id,route=>route.request().method()==='PATCH'?route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Falha controlada de persistência.'})}):route.continue());
 await page.getByRole('button',{name:'Atualizar imóvel',exact:true}).click();await page.getByRole('alert').filter({hasText:'Falha controlada'}).waitFor();
 check(await page.getByPlaceholder('Descrição').inputValue()==='Dados preservados após falha.'&&await page.locator('[data-upload-status=done]').count()===1,'Falha da API preserva texto e galeria sem sucesso fictício');
 await page.unroute('**/api/properties/'+ui.id);await page.getByRole('button',{name:'Atualizar imóvel',exact:true}).click();await page.getByRole('status').filter({hasText:'atualizado com sucesso'}).waitFor();
 check((await db.query('SELECT description,featured,"publicationStatus" FROM "Property" WHERE id=$1',[ui.id])).rows[0].description==='Dados preservados após falha.','Nova tentativa confirma persistência real');
 await mkdir('.local/evidence',{recursive:true});await page.screenshot({path:'.local/evidence/integration-admin-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Listagem administrativa responsiva no celular');await page.screenshot({path:'.local/evidence/integration-admin-mobile.png',fullPage:true});await page.setViewportSize({width:1440,height:1000});
 await page.goto(base);await page.locator('#imoveis').scrollIntoViewIfNeeded();await page.locator('#imoveis article').first().waitFor();check(await page.locator('#imoveis article').count()===3,'Seção original mantém três cards renderizados');
 const contact=await page.locator('#imoveis article a').first().getAttribute('href');check(decodeURIComponent(contact).includes(expected[0]),'Contato usa título e identificador reais do banco');
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('#imoveis article')).every(element=>Number(getComputedStyle(element).opacity)>.99));
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('#imoveis article img')).every(image=>image.complete&&image.naturalWidth>0));
 await page.locator('#imoveis').screenshot({path:'.local/evidence/integration-home.png'});
 await page.goto(base+'/imoveis');check(await page.getByRole('option',{name:'Cidade privada do rascunho',exact:true}).count()===0,'Filtros públicos não revelam cidades de rascunhos');
 await page.goto(base+'/imoveis?city=Cidade%20UI&maxPrice=260000');check(await page.locator(`[data-property-id="${ui.id}"]`).count()===1,'Filtros públicos consultam os imóveis reais do banco');
 await page.locator('article').first().scrollIntoViewIfNeeded();
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('article')).every(element=>Number(getComputedStyle(element).opacity)>.99));
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('article img')).every(image=>image.complete&&image.naturalWidth>0));
 await page.screenshot({path:'.local/evidence/integration-catalogue.png',fullPage:true});
 await page.goto(base+'/imoveis?city=Nenhuma%20cidade');check(await page.getByText('Nenhum imóvel disponível para os filtros selecionados.',{exact:false}).count()===1,'Estado vazio público explícito sem fallback fictício');
 await context.close();await browser.close();browser=undefined;await clearLimits();

 await db.query('INSERT INTO "Property" (id,title,description,price,type,category,city,neighborhood,"imageUrl","imageUrls",status,"publicationStatus","updatedAt") SELECT \'catalogue-bulk-\'||i,\'Registro isolado \'||i,\'Paginação isolada\',100000+i,CASE WHEN i%2=0 THEN \'Apartamento\' ELSE \'Casa\' END,\'Alto Padrão\',\'Cidade de paginação\',\'Teste\',$1,ARRAY[$1],CASE WHEN i%4=0 THEN \'Vendido\' ELSE \'Disponível\' END,CASE WHEN i%3=0 THEN \'Rascunho\' ELSE \'Publicado\' END,NOW() FROM generate_series(1,240) AS i',[imageUrl]);
 const sqlTotal=(await db.query('SELECT COUNT(*)::int AS total FROM "Property"')).rows[0].total;const adminIds=new Set();let adminPages=1;
 for(let p=1;p<=adminPages;p++){const r=await request(`/api/admin/properties?page=${p}&pageSize=100`);assert.equal(r.status,200);adminPages=Number(r.headers.get('X-Total-Pages'));for(const item of await r.json())adminIds.add(item.id);}
 check(sqlTotal>200&&adminIds.size===sqlTotal,'Paginação administrativa alcança todos os registros acima de 200');
 const sqlPublic=(await db.query('SELECT COUNT(*)::int AS total FROM "Property" WHERE status=\'Disponível\' AND "publicationStatus"=\'Publicado\'')).rows[0].total;const publicIds=new Set();let publicPages=1;
 for(let p=1;p<=publicPages;p++){const r=await request(`/api/properties?page=${p}&pageSize=100`,undefined,'GET',false);publicPages=Number(r.headers.get('X-Total-Pages'));for(const item of await r.json()){assert.equal(item.publicationStatus,'Publicado');assert.equal(item.status,'Disponível');publicIds.add(item.id);}}
 check(sqlPublic>100&&publicIds.size===sqlPublic,'Paginação pública alcança disponíveis publicados acima de 100 sem vazar privados');
 const filters={Publicados:'"publicationStatus"=\'Publicado\'',Rascunhos:'"publicationStatus"=\'Rascunho\'',Reservados:'status=\'Reservado\'',Vendidos:'status=\'Vendido\'',Despublicados:'"publicationStatus"=\'Despublicado\'',Alugados:'status=\'Alugado\''};
 for(const [filter,where] of Object.entries(filters)){const expectedCount=(await db.query('SELECT COUNT(*)::int AS total FROM "Property" WHERE '+where)).rows[0].total;const r=await request('/api/admin/properties?filtro='+encodeURIComponent(filter));check(Number(r.headers.get('X-Total-Count'))===expectedCount,'Filtro '+filter+' corresponde ao PostgreSQL');}
 const dashboard=await(await request('/admin')).text();check(new RegExp('data-count="total"[^>]*>'+sqlTotal+'<').test(dashboard)&&new RegExp('data-count="visible"[^>]*>'+sqlPublic+'<').test(dashboard),'Contadores do dashboard correspondem à base e à visibilidade pública');
 const manifest=path.join(temporary,'approved.json');await writeFile(manifest,JSON.stringify([{id:'import-catalogue-approved',data:{...property,publicationStatus:'Rascunho'}}]));
 check((await importCommand(['--file',manifest])).code===0,'Importação valida arquivo sem gravar por padrão');
 check((await db.query('SELECT id FROM "Property" WHERE id=$1',['import-catalogue-approved'])).rowCount===0,'Dry run não cria registros');
 check((await importCommand(['--file',manifest,'--apply'])).code===1,'Importação sem confirmação do responsável é bloqueada');
 check((await importCommand(['--file',manifest,'--apply','--approved'])).code===0,'Importação autorizada funciona apenas no banco isolado de teste');
 await db.query('UPDATE "Property" SET title=$1 WHERE id=$2',['Alteração manual preservada','import-catalogue-approved']);await importCommand(['--file',manifest,'--apply','--approved']);
 const imported=(await db.query('SELECT title,"publicationStatus" FROM "Property" WHERE id=$1',['import-catalogue-approved'])).rows;
 check(imported.length===1&&imported[0].title==='Alteração manual preservada'&&imported[0].publicationStatus==='Rascunho','Importação idempotente não sobrescreve edições nem publica automaticamente');
 await stop();await start();check((await request('/api/properties/'+ui.id,undefined,'GET',false)).ok,'Publicação e galeria persistem após reiniciar a aplicação');
 check((await request('/api/properties/'+draft.id,undefined,'GET',false)).status===404,'Rascunho permanece privado após reinício');
 check(browserErrors.length===0,'Integração sem erros JavaScript não tratados');console.log(`CATALOGUE REGRESSION: ${passed.length} verificações passaram.`);
}catch(error){failures.push(error instanceof Error?error.message:String(error));console.error('CATALOGUE REGRESSION FAILED:',failures[0]);}
finally{if(browser)await browser.close().catch(()=>{});await stop();if(db)await db.end().catch(()=>{});await database.stop().catch(()=>{});await mkdir('.local/evidence',{recursive:true});await writeFile('.local/evidence/catalogue-results.json',JSON.stringify({date:'2026-11-27',passed,failures,browserErrors,scope:'Banco, mídia e contas exclusivamente temporários; nenhuma importação real ou deploy remoto'},null,2));await writeFile('.local/evidence/catalogue-server.log',[password,dbPassword,authSecret].reduce((s,secret)=>s.split(secret).join('[redacted]'),output));const resolved=path.resolve(temporary);if(resolved.startsWith(path.resolve(tmpdir())+path.sep)&&path.basename(resolved).startsWith('crison-catalogue-'))await rm(resolved,{recursive:true,force:true,maxRetries:20,retryDelay:250});}
process.exit(failures.length?1:0);
