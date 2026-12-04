// Uso: node tests/test.js   (sobe um servidor estático, abre o app com os exemplos e checa o essencial)
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const root = path.resolve(__dirname, '..'); const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Type', types[path.extname(f)] || 'text/plain'); r.end(fs.readFileSync(f)); });
let fails = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALHA') + ' ' + m); if (!c) fails++; };
(async () => {
  await new Promise(r => srv.listen(0, r)); const base = 'http://localhost:' + srv.address().port;
  const b = await chromium.launch(); const errs = []; const pg = await b.newPage({ viewport: { width: 1440, height: 900 } });
  pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => { if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)|ERR_|404/.test(m.text())) errs.push(m.text()); });
  await pg.goto(base + '/app/'); await pg.waitForSelector('#nav button[data-v="tasks"]', { timeout: 5000 });
  ok(/exemplo/i.test(await pg.textContent('#metaLine')) || /catálogo v/.test(await pg.textContent('#metaLine')), 'carrega dados (exemplos)');
  for (const v of ['tasks', 'graph', 'catalog', 'assistant', 'caixa', 'settings']) { await pg.click(`#nav button[data-v="${v}"]`); await pg.waitForTimeout(300); ok(await pg.locator(`.view[data-v="${v}"]`).isVisible(), 'aba ' + v); }
  await pg.click('#nav button[data-v="tasks"]'); await pg.click('#tvProject');
  const n0 = await pg.locator('.trow').count(); await pg.fill('#tq', 'domínio'); const n1 = await pg.locator('.trow').count(); await pg.click('#tqClear'); const n2 = await pg.locator('.trow').count();
  ok(n1 < n0 && n2 === n0, `busca de tarefas e Limpar (${n0}->${n1}->${n2})`);
  await pg.click('#nav button[data-v="graph"]'); await pg.fill('#q', 'site'); ok(await pg.locator('#qRes .res').count() > 0, 'busca no mapa'); await pg.click('#qClear'); ok((await pg.inputValue('#q')) === '', 'Limpar busca do mapa');
  await pg.click('#nav button[data-v="assistant"]'); await pg.fill('#chatIn', 'site'); await pg.click('#chatForm button[type=submit]'); await pg.waitForTimeout(400); ok(await pg.locator('.msg').count() >= 2, 'assistente local responde');
  // importação: troca os dados por um catálogo mínimo
  const cat = JSON.parse(fs.readFileSync(path.join(root, 'examples/catalog.example.json'), 'utf8')); cat.meta.nome = 'Importado'; cat.meta.versao = '9.9';
  await pg.click('#nav button[data-v="settings"]');
  await pg.setInputFiles('#sDataImp', [{ name: 'catalog.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(cat)) }, { name: 'tasks.json', mimeType: 'application/json', buffer: fs.readFileSync(path.join(root, 'examples/tasks.example.json')) }]);
  await pg.waitForSelector('#nav button[data-v="tasks"]'); await pg.waitForTimeout(500);
  ok(/9\.9/.test(await pg.textContent('#metaLine')), 'importação aplica o catálogo'); 
  await pg.click('#nav button[data-v="settings"]'); await pg.click('#sDataClear'); await pg.waitForSelector('#nav button[data-v="tasks"]'); await pg.waitForTimeout(400);
  ok(!/9\.9/.test(await pg.textContent('#metaLine')), 'Voltar aos arquivos data/ remove a importação');
  await pg.setViewportSize({ width: 390, height: 800 }); ok(!(await pg.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'sem rolagem horizontal no celular');
  // sem dados e sem servidor de dados -> overlay
  const p2 = await b.newPage(); await p2.route('**/*.json', r => r.fulfill({ status: 404, body: '' })); await p2.goto(base + '/app/'); await p2.waitForTimeout(600); ok(await p2.locator('#boot').isVisible(), 'sem dados mostra tela de importação');
  // Google Drive (mock): login e API simulados, nada sai para a rede real
  const p3 = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p3.route('https://accounts.google.com/gsi/client', r => r.fulfill({ contentType: 'text/javascript', body: 'window.google={accounts:{oauth2:{initTokenClient:c=>({requestAccessToken:()=>c.callback({access_token:"tok"})}),revoke:()=>{}}}};' }));
  const files = { root: [{ id: 'f1', name: '01 - Pessoal', mimeType: 'application/vnd.google-apps.folder' }, { id: 'n0', name: 'Home.md', mimeType: 'text/markdown' }], f1: [{ id: 'n1', name: 'Metas.md', mimeType: 'text/markdown' }, { id: 'n2', name: 'Privado.md', mimeType: 'text/markdown' }] };
  const texts = { n0: '# Home\n\nPorta de entrada. Veja [[Metas]].', n1: '---\nstatus: ativo\nobjetivo: Metas do ano\n---\n# Metas', n2: '---\nsens: confidencial\n---\nsegredo' };
  let auth = []; await p3.route('https://www.googleapis.com/drive/v3/files**', r => { const u = new URL(r.request().url()); auth.push(r.request().headers().authorization); const m = u.pathname.match(/files\/(\w+)$/); if (m) return r.fulfill({ contentType: 'text/plain', body: texts[m[1]] || '' }); const q = u.searchParams.get('q'); const id = q.match(/'(\w+)' in parents/)[1]; r.fulfill({ contentType: 'application/json', body: JSON.stringify({ files: files[id === 'ROOT123456789012345' ? 'root' : id] || [] }) }); });
  await p3.goto(base + '/app/'); await p3.waitForSelector('#nav button[data-v="settings"]'); await p3.click('#nav button[data-v="settings"]');
  ok(await p3.locator('#sGSync').isDisabled(), 'Sincronizar começa desabilitado');
  await p3.fill('#sClientId', 'x.apps.googleusercontent.com'); await p3.click('#sGConnect'); await p3.waitForTimeout(300); ok(!(await p3.locator('#sGSync').isDisabled()), 'conectar habilita sincronizar');
  await p3.fill('#sFolder', 'https://drive.google.com/drive/folders/ROOT123456789012345'); await p3.click('#sGSync');
  await p3.waitForLoadState('load'); await p3.waitForSelector('#nav button[data-v="tasks"]'); await p3.waitForTimeout(700);
  const imp = await p3.evaluate(() => JSON.parse(localStorage.getItem('c2os.data.v1')));
  const nm = n => imp.catalog.nodes.find(x => x.label === n);
  ok(imp.catalog.nodes.length === 5 && imp.catalog.links.length === 5, 'catálogo do Drive: 5 itens e 5 ligações (' + imp.catalog.nodes.length + '/' + imp.catalog.links.length + ')');
  ok(nm('Privado') && nm('Privado').sens === 'confidencial' && nm('Privado').objective === '', 'confidencial sem descrição');
  ok(nm('Metas').objective === 'Metas do ano' && auth.every(a => a === 'Bearer tok'), 'frontmatter lido e token enviado só ao Drive');
  ok(!JSON.stringify(await p3.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).includes('"tok"') && !(await p3.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).includes('tok"'), 'token não é gravado no navegador');
  ok(errs.length === 0, 'sem erros de console' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
