// Teste do painel de orçamento v2 (04/12/2026). Roda sem servidor: o Playwright serve os arquivos desta pasta do repo.
//   NODE_PATH=<node_modules com playwright> node v2/teste-painel-v2.js        (na raiz do repo)
// Regressões cobertas:
//   1. produto com orçamento ausente ou zero dava NaN na barra, no percentual e no total do mês;
//   2. no mês anterior (fechado) o "Pode" era calculado como se faltasse 1 dia;
//   3. a raiz do site (produção desde 04/12/2026) e /v2/ leem o MESMO data/data.json e mostram o mesmo total.
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const RAIZ = path.resolve(__dirname, '..');
const TIPOS = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.mp4': 'video/mp4' };

let falhas = 0;
const ok = (nome, cond, extra) => { if (!cond) falhas++; console.log((cond ? 'ok    ' : 'FALHOU ') + nome + (extra ? ' (' + extra + ')' : '')); };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 } });
  await ctx.route('http://painel.teste/**', (route) => {
    let rel = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\/+/, '');
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    const arq = path.join(RAIZ, rel);
    if (!arq.startsWith(RAIZ) || !fs.existsSync(arq)) return route.fulfill({ status: 404, body: 'nao achei ' + rel });
    route.fulfill({ status: 200, body: fs.readFileSync(arq), headers: { 'content-type': TIPOS[path.extname(arq)] || 'application/octet-stream' } });
  });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|olinda\.bcb\.gov\.br/, (r) => r.abort());

  const abrir = async (url) => {
    const p = await ctx.newPage();
    const erros = [];
    p.on('pageerror', (e) => erros.push(e.message));
    await p.goto(url, { waitUntil: 'load' });
    await p.waitForFunction(() => window.__painel || document.getElementById('atualizado')?.textContent === 'SEM DADOS', null, { timeout: 15000 }).catch(() => {});
    return { p, erros };
  };

  // --- /v2/ (prévia) e regras de cálculo
  const { p: v2, erros: e2 } = await abrir('http://painel.teste/v2/');
  const r = await v2.evaluate(() => {
    const T = window.__PAINEL_TESTE__;
    if (!T) return { semGancho: true };
    const hoje = new Date();
    const corr = T.periodo('corrente'), ant = T.periodo('anterior');
    const sem = T.calcularProduto({ id: 'teste-zero', escritorio: 'silva', nome: 'Teste', orcamento: 0, plats: ['meta'] }, { meta: 150, google: 0 }, corr);
    const semCampo = T.calcularProduto({ id: 'teste-vazio', escritorio: 'silva', nome: 'Teste', plats: ['meta'] }, { meta: 150, google: 0 }, corr);
    const totAntes = T.totalOrcamentoNoMes(hoje.getFullYear(), hoje.getMonth());
    T.PRODUTOS.push({ id: 'teste-vazio', escritorio: 'silva', nome: 'Teste', plats: ['meta'] });
    const totDepois = T.totalOrcamentoNoMes(hoje.getFullYear(), hoje.getMonth());
    T.PRODUTOS.pop();
    const p0 = T.PRODUTOS.find((p) => p.id === 'fies');
    const fechado = T.calcularProduto(p0, { meta: p0.orcamento * 0.5, google: 0 }, ant);
    return { sem: { tipo: sem.tipo, perc: sem.perc }, semCampo: { tipo: semCampo.tipo }, totAntes, totDepois,
      fechado: { pode: fechado.pode, diasRestantes: fechado.diasRestantes, ajTipo: fechado.ajTipo, saldo: fechado.saldo, orc: p0.orcamento },
      gastoTotal: window.__painel && window.__painel.gastoTotal, atualizado: document.getElementById('atualizado').textContent };
  });
  if (r.semGancho) { ok('v2 expõe window.__PAINEL_TESTE__', false); await b.close(); process.exit(1); }
  ok('orçamento 0 vira "sem orçamento" (sem NaN)', r.sem.tipo === 'semOrcamento', JSON.stringify(r.sem));
  ok('orçamento ausente vira "sem orçamento"', r.semCampo.tipo === 'semOrcamento');
  ok('total do mês não vira NaN com produto sem orçamento', Number.isFinite(r.totDepois) && r.totDepois === r.totAntes, r.totAntes + ' / ' + r.totDepois);
  ok('mês fechado não calcula "Pode" (nem 1 dia restante)', r.fechado.pode === null && r.fechado.diasRestantes === 0 && r.fechado.ajTipo === 'fechado', JSON.stringify(r.fechado));
  ok('mês fechado mantém o saldo (sobrou/passou)', Math.abs(r.fechado.saldo - r.fechado.orc * 0.5) < 0.01);
  ok('/v2/ lê o data.json', r.gastoTotal > 0 && r.atualizado !== 'SEM DADOS', 'gasto ' + Math.round(r.gastoTotal || 0));
  ok('/v2/ sem erro de JavaScript', !e2.length, e2.join(' | '));

  // --- raiz (produção): mesmo painel, mesmo total
  const { p: raiz, erros: er } = await abrir('http://painel.teste/');
  const rr = await raiz.evaluate(() => ({ v2: !!window.__PAINEL_TESTE__, gastoTotal: window.__painel && window.__painel.gastoTotal,
    atualizado: (document.getElementById('atualizado') || {}).textContent, logo: (document.querySelector('.marca img') || {}).naturalWidth }));
  ok('raiz serve a v2', rr.v2);
  ok('raiz lê o mesmo data.json que /v2/', rr.gastoTotal > 0 && Math.abs(rr.gastoTotal - r.gastoTotal) < 0.01, Math.round(rr.gastoTotal || 0) + ' x ' + Math.round(r.gastoTotal || 0));
  ok('raiz carrega o logo', rr.logo > 0);
  ok('raiz sem erro de JavaScript', !er.length, er.join(' | '));
  for (const id of ['btnAnterior', 'btnCorrente']) { if (await raiz.$('#' + id)) { await raiz.click('#' + id); await raiz.waitForTimeout(700); } }
  ok('alternador de mês sem erro', !er.length, er.join(' | '));
  await b.close();
  console.log(falhas ? `\n${falhas} falha(s)` : '\ntodos passaram');
  process.exit(falhas ? 1 : 0);
})();
