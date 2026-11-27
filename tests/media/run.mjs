import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import EmbeddedPostgres from 'embedded-postgres';
import { hash } from 'bcryptjs';
import sharp from 'sharp';
import { chromium } from 'playwright';

const freePort = async () => { const server = createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); const port = server.address().port; await new Promise(resolve => server.close(resolve)); return port; };
const temporary = await mkdtemp(path.join(tmpdir(), 'crison-media-'));
const evidenceDir = path.resolve('.local/evidence');
await mkdir(evidenceDir, { recursive: true });
const dbPort = await freePort(); const appPort = await freePort();
const base = `http://localhost:${appPort}`;
const password = randomBytes(20).toString('hex') + 'Aa!';
const dbPassword = randomBytes(24).toString('hex');
const authSecret = randomBytes(48).toString('hex');
const email = 'media-test@example.invalid';
const checks = []; const failures = []; const browserErrors = [];
const database = new EmbeddedPostgres({ databaseDir: path.join(temporary, 'db'), port: dbPort, user: 'media', password: dbPassword, persistent: true, postgresFlags: ['-h', '127.0.0.1'], initdbFlags: ['--locale=C', '--encoding=UTF8'], onLog: () => {}, onError: () => {} });
let db, child, browser, cookie, env;
let serverOutput = '';
function check(value, name) { assert.ok(value, name); checks.push(name); console.log('PASS:', name); }
async function startApp() {
  child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(appPort), '--hostname', '127.0.0.1'], { cwd: process.cwd(), env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  child.stdout.on('data', chunk => { serverOutput += chunk; }); child.stderr.on('data', chunk => { serverOutput += chunk; });
  let ready = false;
  for (let attempt = 0; attempt < 120; attempt++) { try { const r = await fetch(base + '/admin/login', { signal: AbortSignal.timeout(1000) }); if (r.ok) { ready = true; break; } } catch {} await new Promise(resolve => setTimeout(resolve, 250)); }
  assert.ok(ready, 'Production test server unavailable');
}
async function stopApp() { if (child && child.exitCode === null) { const exited = new Promise(resolve => child.once('exit', resolve)); child.kill(); await exited; } child = undefined; }
async function request(route, { method = 'GET', body, auth = true, origin = base, headers = {} } = {}) {
  return fetch(base + route, { method, headers: { ...(auth && cookie ? { Cookie: cookie } : {}), ...(method !== 'GET' ? { Origin: origin } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}), redirect: 'manual', signal: AbortSignal.timeout(20000) });
}
async function upload(buffer, name, type, options = {}) {
  const form = new FormData(); form.set('file', new File([buffer], name, { type }));
  return fetch(base + '/api/admin/upload', { method: 'POST', headers: { Origin: options.origin || base, ...(options.auth === false ? {} : { Cookie: cookie }) }, body: form, signal: AbortSignal.timeout(25000) });
}
const fixture = async (format, color = '#d6a84f', width = 320, height = 240) => sharp({ create: { width, height, channels: 3, background: color } }).toFormat(format).toBuffer();

try {
  await database.initialise(); await database.start(); await database.createDatabase('crison_media');
  db = database.getPgClient('crison_media', '127.0.0.1'); await db.connect();
  for (const migration of (await readdir('prisma/migrations')).filter(name => /^\d/.test(name)).sort()) await db.query(await readFile(path.join('prisma/migrations', migration, 'migration.sql'), 'utf8'));
  await db.query('INSERT INTO "Admin" (id,name,email,"passwordHash","updatedAt") VALUES ($1,$2,$3,$4,NOW())', ['media-admin', 'Administrador de teste', email, await hash(password, 12)]);
  env = { ...process.env, NODE_ENV: 'production', VERCEL: '', DATABASE_URL: `postgresql://media:${dbPassword}@127.0.0.1:${dbPort}/crison_media`, DIRECT_URL: `postgresql://media:${dbPassword}@127.0.0.1:${dbPort}/crison_media`, AUTH_SECRET: authSecret, ADMIN_EMAIL: 'unused@example.invalid', ADMIN_PASSWORD_HASH: await hash(randomBytes(24).toString('hex'), 12), IMAGE_STORAGE_DRIVER: 'local', LOCAL_IMAGE_DIR: path.join(temporary, 'uploads'), BLOB_READ_WRITE_TOKEN: '', RESEND_API_KEY: '', EMAIL_FROM: '', NEXT_PUBLIC_APP_URL: base };
  await startApp();
  const login = await request('/api/admin/login', { method: 'POST', body: { email, password }, auth: false });
  check(login.status === 200, 'Login oculto pela API com conta isolada'); cookie = login.headers.get('set-cookie').split(';')[0];
  const png = await fixture('png'); const jpg = await fixture('jpeg'); const webp = await fixture('webp'); const avif = await fixture('avif');
  const urls = [];
  for (const [name, mime, bytes] of [['foto.jpg', 'image/jpeg', jpg], ['foto.jpeg', 'image/jpeg', jpg], ['foto.sala (1).png', 'image/png', png], ['foto.webp', 'image/webp', webp], ['foto.avif', 'image/avif', avif], ['clipboard.png', '', png]]) {
    const response = await upload(bytes, name, mime); const data = await response.json();
    check(response.status === 200 && data.contentType === 'image/webp', `Upload real ${name} convertido para WebP`);
    const stored = await request(data.url, { auth: false }); const metadata = await sharp(Buffer.from(await stored.arrayBuffer())).metadata();
    check(stored.status === 200 && metadata.format === 'webp' && !metadata.exif && !metadata.xmp, `${name}: leitura pública e remoção de metadados`); urls.push(data.url);
  }
  const oriented = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: '#7f9a7f' } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const largeResponse = await upload(oriented, 'grande.jpg', 'image/jpeg'); const largeData = await largeResponse.json();
  check(largeResponse.ok && largeData.width === 1920 && largeData.height === 2560, 'Foto grande redimensionada proporcionalmente e orientação EXIF corrigida');
  const largeMeta = await sharp(Buffer.from(await (await request(largeData.url)).arrayBuffer())).metadata();
  check(!largeMeta.exif && !largeMeta.orientation, 'EXIF e orientação removidos da saída');
  const bad = [
    [Buffer.alloc(0), 'vazia.png', 'image/png', 400],
    [Buffer.from('not an image'), 'corrompida.jpg', 'image/jpeg', 400],
    [png, 'falsa.jpg', 'image/jpeg', 400],
    [png, 'tipo.png', 'image/jpeg', 400],
    [png.subarray(0, 35), 'truncada.png', 'image/png', 400],
    [Buffer.from('<svg onload="alert(1)"/>'), 'vetor.svg', 'image/svg+xml', 400],
    [png, 'evil.html.png', 'image/png', 400],
    [png, '../foto.png', 'image/png', 400],
    [Buffer.from('heic'), 'iphone.heic', 'image/heic', 400],
    [Buffer.from('BMimage'), 'foto.bmp', 'image/bmp', 400],
    [Buffer.alloc(4 * 1024 * 1024 + 1), 'grande.png', 'image/png', 413],
  ];
  for (const [bytes, name, type, expected] of bad) { const response = await upload(bytes, name, type); check(response.status === expected, `Rejeição segura: ${name} (${expected})`); }
  const hugePixels = await fixture('png', '#ffffff', 6500, 6500);
  check((await upload(hugePixels, 'pixels.png', 'image/png')).status === 400, 'Limite de resolução protege contra decompression bomb');
  check((await upload(png, 'public.png', 'image/png', { auth: false })).status === 401, 'Upload sem autorização bloqueado');
  check((await upload(png, 'csrf.png', 'image/png', { origin: 'https://attacker.invalid' })).status === 403, 'Origem externa bloqueada');
  check((await request('/api/admin/upload', { method: 'POST', body: {} })).status === 400, 'Content-Type incorreto rejeitado');
  check((await request('/api/media/..%2f.env', { auth: false })).status >= 400, 'Traversal na leitura pública rejeitado');
  const property = { title: 'Imóvel isolado de regressão', description: 'Descrição preservada nos testes de upload.', price: 500000, type: 'Casa', category: 'Alto Padrão', city: 'Jundiaí', neighborhood: 'Teste', imageUrl: urls[0], imageUrls: urls.slice(0, 3), featured: false, publicationStatus: 'Publicado', status: 'Disponível' };
  let response = await request('/api/properties', { method: 'POST', body: property }); const created = await response.json();
  check(response.status === 201 && created.imageUrls.length === 3, 'Cadastrar imóvel com galeria persistente');
  for (const [change, name] of [[{ imageUrls: [urls[0], urls[0]] }, 'URLs duplicadas'], [{ imageUrls: Array.from({ length: 21 }, (_, i) => urls[i % urls.length]) }, 'Quantidade acima de 20'], [{ imageUrl: urls[1] }, 'Capa fora da primeira posição'], [{ imageUrl: 'https://attacker.invalid/a.jpg', imageUrls: ['https://attacker.invalid/a.jpg'] }, 'Host externo']]) check((await request('/api/properties', { method: 'POST', body: { ...property, ...change } })).status === 400, name + ' rejeitado no backend');
  const edited = { ...property, imageUrl: urls[3], imageUrls: [urls[3], urls[1], urls[0]] };
  response = await request('/api/properties/' + created.id, { method: 'PATCH', body: edited });
  check(response.ok && JSON.stringify((await response.json()).imageUrls) === JSON.stringify(edited.imageUrls), 'Editar, remover, reordenar e trocar capa preserva fotos selecionadas');
  const legacyId = 'legacy-media-test'; const legacyUrl = 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c';
  await db.query('INSERT INTO "Property" (id,title,description,price,type,category,city,neighborhood,"imageUrl","imageUrls","updatedAt") VALUES ($1,$2,$3,1,$4,$5,$6,$7,$8,ARRAY[$8],NOW())', [legacyId, 'Legado isolado', 'Teste', 'Casa', 'Alto Padrão', 'Teste', 'Teste', legacyUrl]);
  check((await request('/api/properties/' + legacyId, { method: 'PATCH', body: { ...property, imageUrl: legacyUrl, imageUrls: [legacyUrl] } })).ok, 'Edição preserva imagem legada sem reencodar nem abrir novos hosts');

  browser = await chromium.launch({ headless: true, ...(process.platform === 'win32' ? { channel: 'msedge' } : {}) });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
  await context.route('**/*', route => ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort());
  const page = await context.newPage(); page.on('pageerror', error => browserErrors.push(error.message));
  await page.goto(base + '/admin/login');
  const input = page.locator('input[name="password"]');
  await input.fill(password);
  check(await input.getAttribute('type') === 'password', 'Senha oculta por padrão');
  check(await input.getAttribute('autocomplete') === 'current-password', 'Compatibilidade declarada com autofill/gerenciadores');
  await input.evaluate(element => { element.focus(); element.setSelectionRange(2, 7, 'backward'); });
  for (let i = 0; i < 4; i++) {
    await page.getByRole('button', { name: i % 2 ? 'Ocultar senha' : 'Mostrar senha', exact: true }).click();
    check(await input.inputValue() === password && await input.evaluate(element => document.activeElement === element && element.selectionStart === 2 && element.selectionEnd === 7), `Alternância ${i + 1} preserva valor, foco e cursor`);
  }
  await input.focus(); await page.keyboard.press('Tab');
  check(await page.getByRole('button', { name: 'Mostrar senha', exact: true }).evaluate(element => element === document.activeElement), 'Olho acessível por Tab');
  await page.keyboard.press('Space'); check(await input.getAttribute('type') === 'text', 'Olho acionável por teclado sem enviar formulário');
  await page.getByRole('textbox', { name: 'E-mail', exact: true }).fill(email);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click(); await page.waitForURL(base + '/admin');
  check(true, 'Login com senha visível funciona');
  await context.clearCookies(); await page.goto(base + '/admin/login');
  await page.getByRole('textbox', { name: 'E-mail', exact: true }).fill(email); await input.fill('IncorrectPassword!123');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click(); await page.locator('form [role="alert"]').waitFor();
  const invalidMessage = await page.locator('form [role="alert"]').textContent();
  check(invalidMessage.includes('inválidos'), 'Credenciais incorretas recusadas com mensagem: ' + invalidMessage);
  await input.fill(''); await page.screenshot({ path: path.join(evidenceDir, 'login-desktop.png'), fullPage: true });
  for (const [width, height, name] of [[390, 844, 'mobile'], [768, 1024, 'tablet']]) { await page.setViewportSize({ width, height }); check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Login responsivo ' + name); await page.screenshot({ path: path.join(evidenceDir, `login-${name}.png`), fullPage: true }); }
  await page.setViewportSize({ width: 1440, height: 1100 });
  await input.fill(password); await page.getByRole('button', { name: 'Entrar', exact: true }).click(); await page.waitForURL(base + '/admin');
  check(true, 'Login com senha oculta funciona');
  await page.goto(base + '/admin/novo-imovel');
  await page.getByPlaceholder('Título do imóvel').fill('Formulário preservado'); await page.getByPlaceholder('Descrição').fill('Texto inicial.');
  const files = page.locator('input[type="file"]'); const gallery = page.getByRole('region', { name: 'Fotos do imóvel' });
  await files.setInputFiles([{ name: 'sala.png', mimeType: 'image/png', buffer: png }, { name: 'jardim.jpg', mimeType: 'image/jpeg', buffer: jpg }]);
  await page.locator('[data-upload-status="ready"]').nth(1).waitFor();
  check(await page.locator('[data-upload-status="ready"]').count() === 2, 'Seleção múltipla mostra prévias antes do envio');
  await files.setInputFiles({ name: 'duplicada.png', mimeType: 'image/png', buffer: png }); await page.getByRole('alert').filter({ hasText: 'já foi adicionada' }).waitFor();
  check(await page.locator('[data-upload-status]').count() === 2, 'Duplicidade por conteúdo bloqueada mesmo com outro nome');
  await page.getByRole('button', { name: 'Enviar fotos (2)', exact: true }).click(); await page.locator('[data-upload-status="done"]').nth(1).waitFor();
  check(true, 'Dois uploads reais concluídos independentemente');
  const clipboard = await fixture('png', '#88aadd');
  await page.evaluate(async data => { await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: 'image/png' }) })]); }, clipboard.toString('base64'));
  await page.getByRole('group', { name: 'Adicionar fotos', exact: true }).focus(); await page.keyboard.press(process.platform === 'darwin' ? 'Meta+V' : 'Control+V');
  await page.locator('[data-upload-status="ready"]').waitFor(); check(true, 'Colagem nativa de captura de tela pelo clipboard');
  await page.getByRole('button', { name: 'Enviar fotos (1)', exact: true }).click(); await page.locator('[data-upload-status="done"]').nth(2).waitFor();
  await page.evaluate(async () => { await navigator.clipboard.writeText('Descrição colada normalmente'); });
  await page.getByPlaceholder('Descrição').fill(''); await page.getByPlaceholder('Descrição').focus(); await page.keyboard.press(process.platform === 'darwin' ? 'Meta+V' : 'Control+V');
  check(await page.getByPlaceholder('Descrição').inputValue() === 'Descrição colada normalmente', 'Colagem normal em textarea não é interceptada');
  const dropped = await fixture('png', '#bb7744');
  await page.getByRole('group', { name: 'Adicionar fotos', exact: true }).evaluate((element, data) => { const transfer = new DataTransfer(); transfer.items.add(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], 'arrastada.png', { type: 'image/png' })); element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer })); }, dropped.toString('base64'));
  await page.locator('[data-upload-status="ready"]').waitFor(); check(true, 'Arrastar e soltar arquivos processa DataTransfer');
  await page.getByRole('button', { name: 'Enviar fotos (1)', exact: true }).click(); await page.locator('[data-upload-status="done"]').nth(3).waitFor();
  const fault = await fixture('png', '#447755');
  await files.setInputFiles({ name: 'recuperavel.png', mimeType: 'image/png', buffer: fault }); await page.locator('[data-upload-status="ready"]').waitFor();
  await page.route('**/api/admin/upload', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Armazenamento temporariamente indisponível.' }) }));
  await page.getByRole('button', { name: 'Enviar fotos (1)', exact: true }).click(); await page.locator('[data-upload-status="error"]').waitFor();
  check(await page.locator('[data-upload-status="done"]').count() === 4 && await page.getByPlaceholder('Título do imóvel').inputValue() === 'Formulário preservado', 'Falha isolada do servidor preserva fotos e formulário');
  await page.unroute('**/api/admin/upload'); await page.getByRole('button', { name: 'Tentar novamente recuperavel.png', exact: true }).click(); await page.locator('[data-upload-status="done"]').nth(4).waitFor();
  check(true, 'Nova tentativa envia só o arquivo com falha');
  const cancelled = await fixture('png', '#aa3344');
  await files.setInputFiles({ name: 'cancelar.png', mimeType: 'image/png', buffer: cancelled }); await page.locator('[data-upload-status="ready"]').waitFor();
  let release; const held = new Promise(resolve => { release = resolve; });
  await page.route('**/api/admin/upload', async route => { await held; await route.abort().catch(() => {}); });
  await page.getByRole('button', { name: 'Enviar fotos (1)', exact: true }).click(); await page.getByRole('button', { name: 'Cancelar envio de cancelar.png', exact: true }).click();
  await page.locator('[data-upload-status="error"]').waitFor(); release(); await page.unroute('**/api/admin/upload');
  check((await page.locator('[data-upload-status="error"]').textContent()).includes('cancelado'), 'Cancelamento nativo do XMLHttpRequest encerra envio');
  await page.getByRole('button', { name: 'Tentar novamente cancelar.png', exact: true }).click(); await page.locator('[data-upload-status="done"]').nth(5).waitFor();
  const interrupted = await fixture('png', '#ddcc33');
  await files.setInputFiles({ name: 'rede.png', mimeType: 'image/png', buffer: interrupted }); await page.locator('[data-upload-status="ready"]').waitFor();
  await page.route('**/api/admin/upload', route => route.abort('connectionfailed'));
  await page.getByRole('button', { name: 'Enviar fotos (1)', exact: true }).click(); await page.locator('[data-upload-status="error"]').waitFor();
  check((await page.locator('[data-upload-status="error"]').textContent()).includes('conectar'), 'Conexão interrompida mostra ação de recuperação');
  await page.unroute('**/api/admin/upload'); await page.getByRole('button', { name: 'Tentar novamente rede.png', exact: true }).click(); await page.locator('[data-upload-status="done"]').nth(6).waitFor();
  // Additional failures use isolated files, removed afterwards to keep the gallery fixture stable.
  await files.setInputFiles({ name: 'corrompida-ui.png', mimeType: 'image/png', buffer: Buffer.from('invalid image') });
  await page.locator('[data-upload-status="ready"]').waitFor(); await page.getByRole('button', { name: 'Enviar fotos (1)', exact: true }).click(); await page.locator('[data-upload-status="error"]').waitFor();
  check(await page.locator('[data-upload-status="done"]').count() === 7, 'Arquivo corrompido não invalida uploads concluídos');
  await page.getByRole('button', { name: 'Remover corrompida-ui.png', exact: true }).click();
  const multiClipboard = await Promise.all([fixture('png', '#123456'), fixture('png', '#654321')]);
  await page.getByRole('group', { name: 'Adicionar fotos', exact: true }).evaluate((element, data) => {
    const transfer = new DataTransfer(); data.forEach((image, index) => transfer.items.add(new File([Uint8Array.from(atob(image), character => character.charCodeAt(0))], `clipboard-${index}.png`, { type: 'image/png' })));
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer }));
  }, multiClipboard.map(buffer => buffer.toString('base64')));
  await page.locator('[data-upload-status="ready"]').nth(1).waitFor();
  check(true, 'Múltiplas imagens no ClipboardEvent são aceitas');
  await page.getByRole('button', { name: 'Enviar fotos (2)', exact: true }).click(); await page.locator('[data-upload-status="done"]').nth(8).waitFor();
  for (let index = 0; index < 2; index++) await page.getByRole('button', { name: `Remover clipboard-${index}.png`, exact: true }).click();
  const slow = await fixture('png', '#9a7b66');
  await files.setInputFiles({ name: 'lenta.png', mimeType: 'image/png', buffer: slow }); await page.locator('[data-upload-status="ready"]').waitFor();
  await page.route('**/api/admin/upload', async route => { await new Promise(resolve => setTimeout(resolve, 2000)); await route.continue(); });
  await page.getByRole('button', { name: 'Enviar fotos (1)', exact: true }).click(); await page.locator('[data-upload-status="uploading"]').waitFor();
  check(await page.getByRole('button', { name: 'Publicar imóvel', exact: true }).isDisabled(), 'Latência simulada mantém progresso e impede salvar enquanto envia');
  await page.locator('[data-upload-status="done"]').nth(7).waitFor(); await page.unroute('**/api/admin/upload'); await page.getByRole('button', { name: 'Remover lenta.png', exact: true }).click();
  const expiredImage = await fixture('png', '#889966');
  const browserToken = (await context.cookies()).find(item => item.name === 'crison_admin_session').value;
  const sessionId = JSON.parse(Buffer.from(browserToken.split('.')[1], 'base64url').toString()).jti;
  await db.query('UPDATE "AdminSession" SET "expiresAt"=NOW()-INTERVAL \'1 second\' WHERE id=$1', [createHash('sha256').update(sessionId).digest('hex')]);
  await files.setInputFiles({ name: 'sessao.png', mimeType: 'image/png', buffer: expiredImage }); await page.locator('[data-upload-status="ready"]').waitFor();
  await page.getByRole('button', { name: 'Enviar fotos (1)', exact: true }).click(); await page.locator('[data-upload-status="error"]').waitFor();
  check((await page.locator('[data-upload-status="error"]').textContent()).includes('sessão expirou') && await page.getByPlaceholder('Título do imóvel').inputValue() === 'Formulário preservado', 'Sessão expirada apresenta recuperação sem perder formulário');
  const renewed = await context.request.post(base + '/api/admin/login', { headers: { Origin: base }, data: { email, password } }); check(renewed.ok(), 'Nova sessão criada sem alterar credenciais');
  await page.getByRole('button', { name: 'Tentar novamente sessao.png', exact: true }).click(); await page.locator('[data-upload-status="done"]').nth(7).waitFor(); await page.getByRole('button', { name: 'Remover sessao.png', exact: true }).click();
  const timed = await fixture('png', '#aaff66');
  await files.setInputFiles({ name: 'timeout.png', mimeType: 'image/png', buffer: timed }); await page.locator('[data-upload-status="ready"]').waitFor();
  let releaseTimeout; const waitingForTimeout = new Promise(resolve => { releaseTimeout = resolve; });
  await page.route('**/api/admin/upload', async route => { await waitingForTimeout; await route.abort().catch(() => {}); });
  await page.getByRole('button', { name: 'Enviar fotos (1)', exact: true }).click();
  console.log('Verificando timeout real de 60 segundos do XMLHttpRequest...');
  await page.locator('[data-upload-status="error"]').waitFor({ timeout: 70000 }); releaseTimeout(); await page.unroute('**/api/admin/upload');
  check((await page.locator('[data-upload-status="error"]').textContent()).includes('tempo limite'), 'Timeout real de 60 segundos encerra carregamento e permite recuperação');
  await page.getByRole('button', { name: 'Tentar novamente timeout.png', exact: true }).click(); await page.locator('[data-upload-status="done"]').nth(7).waitFor(); await page.getByRole('button', { name: 'Remover timeout.png', exact: true }).click();
  await page.getByRole('button', { name: 'Usar jardim.jpg como principal', exact: true }).click();
  check((await page.locator('[data-upload-status]').first().textContent()).includes('jardim.jpg'), 'Selecionar principal reordena galeria');
  await page.getByRole('button', { name: 'Mover jardim.jpg depois', exact: true }).click();
  check((await page.locator('[data-upload-status]').nth(1).textContent()).includes('jardim.jpg'), 'Ordenação por botões funciona por teclado e toque');
  await gallery.screenshot({ path: path.join(evidenceDir, 'upload-desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Uploader responsivo sem rolagem horizontal no smartphone');
  await gallery.screenshot({ path: path.join(evidenceDir, 'upload-mobile.png') });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.getByPlaceholder('Preço').fill('250000'); await page.getByPlaceholder('Cidade').fill('Jundiaí'); await page.getByPlaceholder('Bairro').fill('Teste');
  await page.getByRole('button', { name: 'Publicar imóvel', exact: true }).click(); await page.getByRole('status').filter({ hasText: 'cadastrado com sucesso' }).waitFor();
  check(true, 'Cadastro completo pela interface persiste galeria e dados');
  await page.goto(base + '/admin/imoveis');
  const row = page.locator('div.grid').filter({ has: page.getByRole('heading', { name: 'Formulário preservado', exact: true }) }).last();
  await row.getByRole('button', { name: 'Editar imóvel', exact: true }).click(); await page.locator('[data-upload-status="done"]').nth(6).waitFor();
  check(await page.locator('[data-upload-status="done"]').count() === 7, 'Edição carrega todas as imagens existentes');
  await files.setInputFiles({ name: 'reforma.webp', mimeType: 'image/webp', buffer: await fixture('webp', '#bbaa88') });
  await page.locator('[data-upload-status="ready"]').waitFor(); await page.getByRole('button', { name: 'Enviar fotos (1)', exact: true }).click(); await page.locator('[data-upload-status="done"]').nth(7).waitFor();
  check(await page.locator('[data-upload-status="done"]').count() === 8, 'Adicionar foto durante edição preserva as sete fotos existentes');
  await page.getByRole('button', { name: 'Remover Foto 7', exact: true }).click();
  await page.getByRole('button', { name: 'Atualizar imóvel', exact: true }).click(); await page.getByRole('status').filter({ hasText: 'atualizado com sucesso' }).waitFor();
  check((await db.query('SELECT "imageUrls" FROM "Property" WHERE title=$1', ['Formulário preservado'])).rows[0].imageUrls.length === 7, 'Remoção individual salva sem apagar fotos restantes');
  await page.goto(base + '/imoveis'); await page.getByRole('heading', { name: 'Formulário preservado', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Próxima foto de Formulário preservado', exact: true }).click();
  check(await page.getByAltText('Formulário preservado — foto 2').count() === 1, 'Galeria pública permite ver fotos além da capa');
  const optimized = await request('/_next/image?url=' + encodeURIComponent(urls[0]) + '&w=128&q=75', { auth: false });
  check(optimized.status === 200 && (await sharp(Buffer.from(await optimized.arrayBuffer())).metadata()).width === 128, 'Next Image gera e serve variante otimizada/thumbnail');
  await page.reload(); check(await page.getByRole('heading', { name: 'Formulário preservado', exact: true }).count() === 1, 'Página pública mantém imóvel após atualizar');
  await context.close(); await browser.close(); browser = undefined;
  check((await request('/api/admin/logout', { method: 'POST' })).ok, 'Encerrar sessão administrativa de teste');
  const nextLogin = await request('/api/admin/login', { method: 'POST', body: { email, password }, auth: false });
  check(nextLogin.ok, 'Entrar em uma nova sessão administrativa'); cookie = nextLogin.headers.get('set-cookie').split(';')[0];
  const afterNewSession = await request('/api/admin/properties');
  check((await afterNewSession.json()).some(item => item.title === 'Formulário preservado' && item.imageUrls.length === 7), 'Nova sessão mantém a galeria cadastrada e editada');
  await stopApp(); await startApp();
  const persisted = await request('/api/properties/' + created.id, { auth: false });
  check(persisted.ok && JSON.stringify((await persisted.json()).imageUrls) === JSON.stringify(edited.imageUrls), 'Galeria persiste depois de reiniciar a aplicação');
  check((await request(urls[0], { auth: false })).ok, 'Arquivo local persiste depois de reiniciar a aplicação');
  check((await request('/api/admin/properties')).ok, 'Sessão persistente continua válida após reinício');
  await db.query('UPDATE "AdminSession" SET "expiresAt" = NOW() - INTERVAL \'1 second\'');
  check((await upload(png, 'expirada.png', 'image/png')).status === 401, 'Sessão expirada não consegue enviar arquivos');
  check(browserErrors.length === 0, 'Navegador sem erros JavaScript não tratados');
  console.log(`MEDIA REGRESSION: ${checks.length} verificações passaram.`);
} catch (error) {
  failures.push(error instanceof Error ? error.message : String(error));
  console.error('MEDIA REGRESSION FAILED:', failures[0]);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  await stopApp();
  if (db) await db.end().catch(() => {});
  await database.stop().catch(() => {});
  await writeFile(path.join(evidenceDir, 'media-results.json'), JSON.stringify({ date: '2026-11-27', passed: checks, failures, browserErrors, boundaries: ['PostgreSQL e armazenamento locais reais; sem dados reais', 'Falhas de rede/servidor injetadas apenas no navegador de teste', 'Arraste via DataTransfer; clipboard por evento nativo do navegador', 'Gerenciadores externos, iPhone físico e Vercel Blob remoto não testados'] }, null, 2));
  const sanitized = [password, dbPassword, authSecret].reduce((text, secret) => text.split(secret).join('[redacted]'), serverOutput);
  await writeFile(path.join(evidenceDir, 'media-server.log'), sanitized);
  const resolved = path.resolve(temporary);
  if (resolved.startsWith(path.resolve(tmpdir()) + path.sep) && path.basename(resolved).startsWith('crison-media-')) await rm(resolved, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
// embedded-postgres uses a beforeExit hook that otherwise resets exitCode to zero.
process.exit(failures.length ? 1 : 0);
