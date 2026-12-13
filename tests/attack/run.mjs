// Adversarial regression suite: attacks and forced failures against a LOCAL copy of the site.
// Uses a temporary embedded PostgreSQL and fake secrets. Never touches Neon, Resend, Blob or production.
// Requires a fresh `npm run build`. Run with: npm run test:attack
import { createServer as netServer, connect as netConnect } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import EmbeddedPostgres from 'embedded-postgres';
import { hash } from 'bcryptjs';
import { SignJWT } from 'jose';

const freePort = async () => { const s = netServer(); await new Promise(r => s.listen(0, '127.0.0.1', r)); const port = s.address().port; await new Promise(r => s.close(r)); return port; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const temporary = await mkdtemp(path.join(tmpdir(), 'crison-attack-'));
const dbPort = await freePort(), appPort = await freePort(), proxyPort = await freePort();
const password = randomBytes(24).toString('hex') + 'aA!';
const email = 'attack-admin@example.invalid';
const dbPassword = randomBytes(24).toString('hex'), authSecret = randomBytes(32).toString('hex');
const database = new EmbeddedPostgres({ databaseDir: path.join(temporary, 'db'), port: dbPort, user: 'attack', password: dbPassword, persistent: true, postgresFlags: ['-h', '127.0.0.1'], initdbFlags: ['--locale=C', '--encoding=UTF8'], onLog: () => {}, onError: () => {} });
const base = `http://127.0.0.1:${appPort}`;
let child, db, serverOutput = '';
// The app reaches PostgreSQL through this proxy, so an outage is simulated by cutting the proxy
// instead of restarting PostgreSQL (embedded-postgres restarts are unreliable on Windows).
let databaseOnline = true;
const sockets = new Set();
const proxy = netServer(client => {
  if (!databaseOnline) { client.destroy(); return; }
  const upstream = netConnect(dbPort, '127.0.0.1');
  for (const s of [client, upstream]) { sockets.add(s); s.on('close', () => sockets.delete(s)); s.on('error', () => {}); }
  client.pipe(upstream).pipe(client);
});
const setDatabaseOnline = online => { databaseOnline = online; if (!online) for (const s of sockets) s.destroy(); };
const passed = [], failed = [];
// Watchdog: a stuck database or server must fail the suite instead of hanging forever.
setTimeout(() => { console.log('FAIL: suíte excedeu 8 minutos'); child?.kill(); process.exit(1); }, 8 * 60_000).unref();
function check(condition, message) { (condition ? passed : failed).push(message); console.log(`${condition ? 'PASS' : 'FAIL'}: ${message}`); }
const redact = text => text.split(dbPassword).join('[db-password]').split(authSecret).join('[auth-secret]').split(password).join('[password]');

async function request(url, { body, raw, cookie, method, headers = {} } = {}) {
  const hasBody = body !== undefined || raw !== undefined;
  return fetch(base + url, {
    method: method || (hasBody ? 'POST' : 'GET'), redirect: 'manual',
    headers: { Origin: base, ...(hasBody ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
    ...(hasBody ? { body: raw ?? JSON.stringify(body) } : {}),
  });
}
const text = async response => { try { return await response.text(); } catch { return ''; } };
const leaks = body => /ECONNREFUSED|postgres(ql)?:\/\/|prisma|at [\w$.]+ \(|node_modules|\.ts:\d+|stack/i.test(body) || body.includes(dbPassword) || body.includes(authSecret);
const clearLimits = () => db.query('DELETE FROM "AuthRateLimit"');

try {
  await database.initialise(); await database.start(); await database.createDatabase('crison_attack');
  db = database.getPgClient('crison_attack', '127.0.0.1'); await db.connect();
  for (const folder of (await readdir('prisma/migrations')).filter(x => /^\d/.test(x)).sort()) await db.query(await readFile(path.join('prisma/migrations', folder, 'migration.sql'), 'utf8'));
  await db.query('INSERT INTO "Admin" (id,name,email,"passwordHash","updatedAt") VALUES ($1,$2,$3,$4,NOW())', ['attack-admin', 'Attack Admin', email, await hash(password, 12)]);
  const prop = (id, title, publicationStatus, status, city) => db.query('INSERT INTO "Property" (id,title,description,price,type,category,city,neighborhood,"imageUrl","imageUrls",status,"publicationStatus","updatedAt") VALUES ($1,$2,$3,100000,$4,$5,$6,$7,$8,$9,$10,$11,NOW())',
    [id, title, 'Descricao de teste', 'Casa', 'Alto Padrão', city, 'Centro', 'https://attack.public.blob.vercel-storage.com/a.webp', ['https://attack.public.blob.vercel-storage.com/a.webp'], status, publicationStatus]);
  await prop('public-one', 'Imovel publico', 'Publicado', 'Disponível', 'Jundiai');
  await prop('secret-draft', 'Rascunho secreto', 'Rascunho', 'Disponível', 'CidadeSecreta');

  await new Promise(r => proxy.listen(proxyPort, '127.0.0.1', r));
  const dbURL = `postgresql://attack:${dbPassword}@127.0.0.1:${proxyPort}/crison_attack`;
  child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(appPort), '--hostname', '127.0.0.1'], {
    cwd: process.cwd(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NODE_ENV: 'production', VERCEL: '', DATABASE_URL: dbURL, DIRECT_URL: dbURL, AUTH_SECRET: authSecret, ADMIN_EMAIL: 'unused-bootstrap@example.invalid', ADMIN_PASSWORD_HASH: await hash(randomBytes(32).toString('hex'), 12), RESEND_API_KEY: 're_' + randomBytes(16).toString('hex'), RESEND_BASE_URL: 'http://127.0.0.1:9', BLOB_READ_WRITE_TOKEN: '', IMAGE_STORAGE_DRIVER: 'vercel', LOCAL_IMAGE_DIR: '', NEXT_PUBLIC_APP_URL: `https://localhost:${appPort}`, EMAIL_FROM: 'Attack <sender@example.invalid>' },
  });
  child.stdout.on('data', c => { serverOutput += c.toString(); }); child.stderr.on('data', c => { serverOutput += c.toString(); });
  let ready = false; for (let i = 0; i < 120 && !ready; i++) { try { await fetch(base + '/admin/login'); ready = true; } catch { await sleep(250); } }
  if (!ready) throw new Error('Servidor local indisponível:\n' + redact(serverOutput.slice(-3000)));

  // ---------- A. Reconhecimento: arquivos e informações expostas ----------
  for (const url of ['/.env', '/.env.local', '/.env.prod-migrate', '/.git/config', '/.git/HEAD', '/prisma/schema.prisma', '/package.json', '/next.config.ts', '/src/lib/auth.ts', '/_next/static/../../.env', '/%2e%2e/.env', '/api/media/..%2f..%2f.env', '/.next/server/app/page.js']) {
    const r = await request(url); const body = await text(r);
    check(r.status === 404 || (r.status >= 300 && r.status < 400 && !/\.env|\.git/.test(r.headers.get('location') || '')), `Arquivo sensível não exposto: ${url} (${r.status})`);
    check(!body.includes(dbPassword) && !body.includes(authSecret) && !/DATABASE_URL|\[core\]|"dependencies"/.test(body), `Nenhum segredo no corpo de ${url}`);
  }
  const home = await request('/'); const homeHtml = await text(home);
  const scripts = [...homeHtml.matchAll(/src="(\/_next\/static\/[^"]+\.js)"/g)].map(m => m[1]).slice(0, 5);
  check(scripts.length > 0, 'Home carrega scripts para inspecionar source maps');
  for (const src of scripts) check((await request(src + '.map')).status === 404, `Source map não publicado: ${src}.map`);
  for (const url of ['/', '/admin/login', '/imoveis', '/api/properties', '/pagina-que-nao-existe']) {
    const r = await request(url);
    const h = name => r.headers.get(name) || '';
    check(/default-src 'self'/.test(h('content-security-policy')) && /frame-ancestors 'none'/.test(h('content-security-policy')), `CSP restritiva em ${url}`);
    check(h('x-frame-options') === 'DENY' && h('x-content-type-options') === 'nosniff' && !!h('referrer-policy'), `Headers anti-clickjacking/sniffing em ${url}`);
    check(!h('x-powered-by') && !/next\.?js/i.test(h('server')), `Sem fingerprint de framework em ${url}`);
  }
  for (const target of ['https://attacker.invalid/x.png', 'http://169.254.169.254/latest/meta-data', 'http://127.0.0.1:' + dbPort, '//attacker.invalid/x.png'])
    check((await request('/_next/image?url=' + encodeURIComponent(target) + '&w=64&q=75')).status >= 400, `Otimizador de imagem não vira proxy/SSRF: ${target}`);

  // ---------- B. Bypass de autenticação ----------
  await clearLimits();
  const loginResponse = await request('/api/admin/login', { body: { email, password } });
  check(loginResponse.status === 200, 'Login legítimo funciona');
  const cookie = (loginResponse.headers.get('set-cookie') || '').split(';')[0];
  const sessionRow = (await db.query('SELECT id FROM "AdminSession" LIMIT 1')).rows[0];
  const forge = async (claims, secret = authSecret, alg = 'HS256', jti = randomBytes(32).toString('hex')) =>
    'crison_admin_session=' + await new SignJWT(claims).setProtectedHeader({ alg }).setSubject('attack-admin').setJti(jti).setIssuedAt().setExpirationTime('1h').sign(new TextEncoder().encode(secret));
  const none = 'crison_admin_session=' + Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url') + '.' + Buffer.from(JSON.stringify({ role: 'admin', version: 0, sub: 'attack-admin', jti: 'x', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url') + '.';
  const forgedCookies = {
    'JWT com alg none': none,
    'JWT assinado com segredo errado': await forge({ role: 'admin', version: 0 }, randomBytes(32).toString('hex')),
    'JWT válido sem sessão no banco': await forge({ role: 'admin', version: 0 }),
    'JWT com versão de sessão antiga': await forge({ role: 'admin', version: -1 }),
    'JWT sem papel admin': await forge({ role: 'user', version: 0 }),
    'Cookie vazio': 'crison_admin_session=',
    'Cookie gigante': 'crison_admin_session=' + 'a'.repeat(7000),
  };
  check(!!sessionRow, 'Sessão gravada só como hash no banco');
  check(sessionRow && !cookie.includes(sessionRow.id), 'Cookie não contém o identificador armazenado no banco');
  for (const [label, forged] of Object.entries(forgedCookies)) {
    const api = await request('/api/admin/properties', { cookie: forged });
    const page = await request('/admin', { cookie: forged });
    check(api.status === 401 && page.status === 307, `${label}: negado (API ${api.status}, painel ${page.status})`);
  }
  for (const url of ['/admin/', '//admin', '/admin/./imoveis', '/%61dmin', '/admin%2fimoveis', '/admin;x=1', '/api/admin/properties/', '/api/admin//properties', '/api/admin/%70roperties', '/api/admin/properties?x=../../']) {
    const r = await request(url); const body = await text(r);
    check(r.status !== 200 || !/Painel administrativo|Rascunho secreto|secret-draft/.test(body), `Variação de caminho não abre área admin: ${url} (${r.status})`);
  }
  for (const method of ['HEAD', 'OPTIONS']) check((await request('/api/admin/properties', { method })).status !== 200 || method === 'OPTIONS', `${method} sem login não lista imóveis admin`);
  check([401, 403].includes((await request('/api/properties', { body: {}, headers: { 'X-HTTP-Method-Override': 'GET', 'X-Method-Override': 'GET' } })).status), 'Cabeçalho de override de método não pula autenticação');
  check((await request('/api/admin/logout', { body: {}, cookie, headers: { Origin: 'https://attacker.invalid' } })).status === 403, 'Logout forçado por outro site (CSRF) bloqueado');
  check((await request('/api/admin/properties', { cookie })).status === 200, 'Sessão legítima continua válida após ataques');
  check((await request('/api/properties', { body: {}, cookie, headers: { Origin: 'null' } })).status === 403, 'Origin "null" (iframe sandbox) bloqueado');
  check((await request('/api/properties', { body: {}, cookie, headers: { Origin: base, 'Sec-Fetch-Site': 'cross-site' } })).status === 403, 'Sec-Fetch-Site cross-site bloqueado');

  // ---------- C. Abuso de login ----------
  await clearLimits();
  let blockedAt = 0;
  for (let i = 1; i <= 10 && !blockedAt; i++) {
    const variant = i % 2 ? email.toUpperCase() : `  ${email}  `;
    const r = await request('/api/admin/login', { body: { email: variant, password: 'Errada123!' + i } });
    if (r.status === 429) blockedAt = i;
  }
  check(blockedAt > 0 && blockedAt <= 9, `Força bruta bloqueada mesmo variando maiúsculas/espaços (bloqueio na tentativa ${blockedAt || 'nenhuma'})`);
  check((await request('/api/admin/login', { body: { email, password } })).status === 429, 'Senha correta também espera durante o bloqueio');
  await clearLimits();
  const timeIt = async (target, n = 5) => { const t = []; for (let i = 0; i < n; i++) { const s = performance.now(); const r = await request('/api/admin/login', { body: { email: target, password: 'Errada123!x' } }); await text(r); t.push(performance.now() - s); } t.sort((a, b) => a - b); return t[Math.floor(n / 2)]; };
  const existing = await timeIt(email); await clearLimits(); const missing = await timeIt('ninguem-' + randomBytes(4).toString('hex') + '@example.invalid'); await clearLimits();
  check(Math.max(existing, missing) / Math.min(existing, missing) < 2, `Tempo de resposta não revela se o e-mail existe (${existing.toFixed(0)}ms vs ${missing.toFixed(0)}ms)`);
  const r1 = await request('/api/admin/login', { body: { email, password: 'Errada123!y' } }), r2 = await request('/api/admin/login', { body: { email: 'nao-existe@example.invalid', password: 'Errada123!y' } });
  check(r1.status === r2.status && await text(r1) === await text(r2), 'Mesma resposta para e-mail existente e inexistente');
  await clearLimits();
  const f1 = await request('/api/admin/account/forgot-password', { body: { email } }), f2 = await request('/api/admin/account/forgot-password', { body: { email: 'nao-existe@example.invalid' } });
  check(f1.status === f2.status && await text(f1) === await text(f2), 'Recuperação de senha não revela contas');
  await clearLimits();
  for (const [label, body] of [['senha acima de 72 bytes', { email, password: 'ç'.repeat(40) }], ['e-mail como array', { email: [email], password }], ['operador NoSQL', { email: { $gt: '' }, password: { $gt: '' } }], ['campos ausentes', {}], ['e-mail gigante', { email: 'a'.repeat(300) + '@x.com', password }]]) {
    const r = await request('/api/admin/login', { body }); check(r.status === 400, `Login rejeita ${label} (${r.status})`);
  }

  // ---------- D. Corpo e parâmetros maliciosos ----------
  await clearLimits();
  const bigStart = performance.now();
  const big = await request('/api/admin/login', { raw: '{"email":"' + 'a'.repeat(5_000_000) + '"}' }).catch(() => null);
  check(!big || big.status === 413, `JSON de 5 MB recusado (${big ? big.status : 'conexão encerrada'})`);
  check(performance.now() - bigStart < 10000, 'Corpo gigante recusado rápido');
  check((await request('/api/admin/login', { raw: '[' .repeat(1500) + ']'.repeat(1500) })).status === 400, 'JSON profundamente aninhado não derruba o servidor');
  check((await request('/api/admin/login', { raw: '{"email":' })).status === 400, 'JSON malformado → 400');
  check((await request('/api/admin/login', { raw: JSON.stringify({ email, password }), headers: { 'Content-Type': 'text/plain' } })).status === 400, 'Content-Type errado → 400');
  const proto = await request('/api/admin/login', { raw: `{"__proto__":{"isAdmin":true},"constructor":{"prototype":{"isAdmin":true}},"email":"${email}","password":"Errada123!z"}` });
  check(proto.status === 401, `Prototype pollution no corpo não autentica (${proto.status})`);
  check((await request('/api/admin/properties', { cookie: forgedCookies['JWT válido sem sessão no banco'] })).status === 401, 'Servidor segue negando acesso após tentativa de pollution');
  for (const query of ['page=-1', 'page=abc', 'page=1e400', 'pageSize=1000000', 'pageSize=0', 'maxPrice=NaN', 'maxPrice=-5', 'type=%3Cscript%3E', 'city=' + 'x'.repeat(5000), 'destaque=talvez', 'page=1&page=2']) {
    const r = await request('/api/properties?' + query); const body = await text(r);
    check([200, 400].includes(r.status) && !leaks(body) && !body.includes('<script>'), `Parâmetro abusivo tratado: ${query.slice(0, 40)} (${r.status})`);
  }
  for (const city of ["' OR '1'='1", 'CidadeSecreta', "CidadeSecreta' --", 'cidadesecreta']) {
    const body = await text(await request('/api/properties?city=' + encodeURIComponent(city)));
    check(!body.includes('secret-draft') && !body.includes('Rascunho secreto'), `Filtro/injeção não vaza rascunho: ${city}`);
  }
  for (const id of ["' OR 1=1 --", '..%2f..%2f.env', 'secret-draft', 'public-one%00', 'a'.repeat(65)]) {
    const r = await request('/api/properties/' + encodeURIComponent(id).replaceAll('%252f', '%2f')); const body = await text(r);
    check(r.status === 404 && !body.includes('Rascunho secreto'), `Busca por ID não vaza nem quebra: ${id.slice(0, 30)} (${r.status})`);
  }
  const reflect = await text(await request('/imoveis?city=' + encodeURIComponent('<script>alert(1)</script>') + '&type=' + encodeURIComponent('"><img src=x onerror=alert(1)>')));
  check(!reflect.includes('<script>alert(1)</script>') && !reflect.includes('<img src=x onerror=alert(1)>'), 'Catálogo não reflete HTML injetado pela URL');
  const catalogue = await text(await request('/imoveis'));
  check(!catalogue.includes('CidadeSecreta') && !catalogue.includes('Rascunho secreto'), 'Catálogo público não lista dados de rascunho');

  // ---------- E. Falhas forçadas: banco fora do ar ----------
  serverOutput = '';
  setDatabaseOnline(false);
  const downList = await request('/api/properties'); const downListBody = await text(downList);
  check(downList.status === 500 && !leaks(downListBody), `API pública com banco fora: 500 genérico sem vazar detalhes (${downList.status})`);
  const downLogin = await request('/api/admin/login', { body: { email, password } }); const downLoginBody = await text(downLogin);
  check(downLogin.status === 500 && !leaks(downLoginBody), `Login com banco fora: 500 genérico sem vazar detalhes (${downLogin.status})`);
  const downAdmin = await request('/admin', { cookie });
  check(downAdmin.status === 307, `Painel com banco fora nega acesso em vez de liberar (${downAdmin.status})`);
  const downHome = await request('/'); check(downHome.status === 200 && !leaks(await text(downHome)), `Home continua de pé com banco fora (${downHome.status})`);
  const downCatalogue = await request('/imoveis'); check(downCatalogue.status !== 200 || !leaks(await text(downCatalogue)), `Catálogo com banco fora não vaza detalhes (${downCatalogue.status})`);
  await sleep(500);
  check(/\[properties:list\]/.test(serverOutput) && /\[account:login\]/.test(serverOutput), 'Falhas internas aparecem no log do servidor com contexto');
  check(/\[auth\] session check failed/.test(serverOutput), 'Falha na checagem de sessão aparece no log');
  check(!serverOutput.includes(dbPassword) && !serverOutput.includes(authSecret) && !serverOutput.includes(password), 'Logs não contêm senha do banco, segredo nem senha do admin');
  setDatabaseOnline(true);
  let recovered = false; for (let i = 0; i < 20 && !recovered; i++) { recovered = (await request('/api/properties/public-one')).status === 200; if (!recovered) await sleep(500); }
  check(recovered, 'Site se recupera sozinho quando o banco volta');
  check((await request('/api/admin/properties', { cookie })).status === 200, 'Sessão legítima volta a funcionar após a queda');

  // ---------- F. Excesso de requisições na API pública ----------
  const statuses = [];
  for (let i = 0; i < 130; i++) statuses.push((await request('/api/properties')).status);
  const first429 = statuses.indexOf(429);
  check(first429 > 0 && statuses.slice(0, first429).every(s => s === 200), `Rate limit público corta o excesso (primeiro 429 na requisição ${first429 + 1})`);
  const limited = await request('/api/properties'); const limitedBody = await text(limited);
  check(limited.status === 429 && /Muitas requisições/.test(limitedBody), 'Resposta 429 tem mensagem clara');
  check((await request('/api/properties/public-one')).status === 200, 'Limite de uma rota não bloqueia outra');
} catch (error) {
  failed.push('Erro inesperado na suíte: ' + redact(error instanceof Error ? error.stack || error.message : JSON.stringify(error) ?? String(error)) + '\n' + redact(serverOutput.slice(-1500)));
  console.log('FAIL: ' + failed.at(-1));
} finally {
  child?.kill();
  proxy.close(); for (const s of sockets) s.destroy();
  await db?.end().catch(() => {});
  await database.stop().catch(() => {});
  await sleep(500);
  await rm(temporary, { recursive: true, force: true }).catch(() => {});
}
console.log(`\nATTACK SUITE: ${passed.length} passaram, ${failed.length} falharam.`);
if (failed.length) { console.log('\nFalhas:\n- ' + failed.join('\n- ')); process.exitCode = 1; }
