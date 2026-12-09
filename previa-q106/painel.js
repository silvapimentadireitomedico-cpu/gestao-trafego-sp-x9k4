/**
 * Painel de orçamento v2 (04/12/2026), visual "premiação" aprovado pelo William.
 * Lê os MESMOS dados de sempre: data/data.json (o servidor grava a cada 30 min) e data/data-fechamento-AAAA-MM.json
 * (mês anterior). A coleta não muda. Desde 04/12/2026 a RAIZ do site serve esta v2 (o index.html da raiz aponta para
 * v2/painel.js) e /v2/ continua abrindo igual: a constante BASE acerta o caminho dos dados nos dois.
 *
 * Regras mantidas do script.js da raiz (não mudar uma sem mudar a outra enquanto as duas versões existirem):
 *  - Gastando = gasto ÷ dias passados; Pode = (orçamento − gasto) ÷ dias restantes (inclui hoje), é o TETO por dia;
 *    Pode + / Cortar = Pode − Gastando, é o ajuste real (destaque visual). Diferença menor que 5% do ideal = "Em linha".
 *  - Estourou o orçamento: vira "Cortar para recuperar".
 *  - Cores: no ritmo até +5 pontos sobre o ritmo do mês; atenção de +5 a +15; estourou acima de +15 ou a partir de 100%.
 *  - "nao-mapeado" (gasto sem produto) entra no total geral, sem linha própria.
 *  - Produto encerrado conta só até o mês do encerramento. Produto com semOrcamento só aparece se gastou.
 *  - Dólar: PTAX do Banco Central gravada pelo servidor no data.json; sem ela, busca no BCB; sem os dois, 5,20.
 */
(function () {
  'use strict';

  // ORÇAMENTOS ATÉ NOVEMBRO/2026 (fonte antiga: clientes/silva-pimenta/_contexto/orcamento.md; cópia do PRODUTOS do ../script.js).
  // Ficam para o "mês anterior" e o histórico continuarem com a meta que valia na época.
  const PRODUTOS_ATE_2026_11 = [
    // Silva Pimenta
    { id: 'aux-moradia',    escritorio: 'silva',     nome: 'Auxílio Moradia', orcamento: 22252.40, plats: ['meta', 'google'] },
    { id: 'fies',           escritorio: 'silva',     nome: 'FIES',            orcamento: 26157.60, plats: ['meta', 'google'] },
    { id: 'fies-suspensao', escritorio: 'silva',     nome: 'FIES Suspensão',  orcamento:  1840.65, plats: ['meta', 'google'] },
    { id: 'direito-medico', escritorio: 'silva',     nome: 'Direito Médico',  orcamento: 15000.00, plats: ['meta', 'google'] },
    { id: 'inss',           escritorio: 'silva',     nome: 'INSS',            orcamento:  3103.86, plats: ['meta'] },
    { id: 'provab',         escritorio: 'silva',     nome: 'PROVAB',          orcamento:   232.00, plats: ['meta'] },
    // Magalhães Gomes
    { id: 'seguro',         escritorio: 'magalhaes', nome: 'Seguro',          orcamento: 20534.15, plats: ['google'] },
    { id: 'livre-ir',       escritorio: 'magalhaes', nome: 'Livre IR',        orcamento: 15000.00, plats: ['meta', 'google'], encerrado: true, encerradoEm: '2026-05-26' },
    { id: 'seg-vida',       escritorio: 'magalhaes', nome: 'Seguro de Vida',  orcamento:  3000.00, plats: ['meta', 'google'] },
    // 09/10/2026: funil 14 ERRO MÉDICO (lado do paciente, MG). R$ 15 mil/mês POR FORA dos R$ 95 mil: teto de mídia SP+MG R$ 110 mil.
    { id: 'erro-medico',    escritorio: 'magalhaes', nome: 'Erro Médico',     orcamento: 15000.00, plats: ['meta', 'google'] }
  ];

  // ORÇAMENTOS DESDE DEZEMBRO/2026 (Q106, reunião de marketing de 09/12/2026). Fonte única: FATOS do SP, id verba.mensal
  // (clientes/silva-pimenta/_contexto/FATOS.md): R$ 126 mil = Seguro 32 + FIES 35 + Auxílio 32 + Direito Médico 15 + Paciente 12.
  // Só os produtos reais. FIES soma a Suspensão e Seguro soma o Seguro de Vida (ids). O resto (INSS, PROVAB, Mais Médicos,
  // YouTube, gasto sem produto) não tem linha: aparece como "fora do teto", fora do total do teto, sem sumir.
  const PRODUTOS_DESDE_2026_12 = [
    { id: 'aux-moradia',    escritorio: 'silva',     nome: 'Auxílio Moradia', orcamento: 32000, plats: ['meta', 'google'] },
    { id: 'fies',           escritorio: 'silva',     nome: 'FIES',            orcamento: 35000, plats: ['meta', 'google'], ids: ['fies', 'fies-suspensao'], inclui: { 'fies-suspensao': 'Suspensão' } },
    { id: 'direito-medico', escritorio: 'silva',     nome: 'Direito Médico',  orcamento: 15000, plats: ['meta', 'google'] },
    { id: 'seguro',         escritorio: 'magalhaes', nome: 'Seguro',          orcamento: 32000, plats: ['meta', 'google'], ids: ['seguro', 'seg-vida'], inclui: { 'seg-vida': 'Vida' } },
    { id: 'erro-medico',    escritorio: 'magalhaes', nome: 'Paciente',        orcamento: 12000, plats: ['meta', 'google'] }
  ];
  const NOMES_FORA = { inss: 'INSS', provab: 'PROVAB', 'livre-ir': 'Livre IR', 'mais-medicos': 'Mais Médicos', 'fies-suspensao': 'FIES Suspensão',
    'seg-vida': 'Seguro de Vida', youtube: 'YouTube', 'nao-mapeado': 'sem produto' };
  function configDoMes(ano, mes /* 0-indexed */) {
    const novo = ano > 2026 || (ano === 2026 && mes >= 11);
    return novo ? { lista: PRODUTOS_DESDE_2026_12, foraNoTotal: false } : { lista: PRODUTOS_ATE_2026_11, foraNoTotal: true };
  }
  let PRODUTOS = PRODUTOS_ATE_2026_11;
  let FORA_NO_TOTAL = true;
  const idsDe = (p) => p.ids || [p.id];
  // soma os campos de todos os ids do produto (FIES + Suspensão, Seguro + Vida)
  function gastoDoProduto(p, gastos) {
    const out = { meta: 0, google: 0, leads_novos: 0, ganhos: 0, valor_ganhos: 0, orcamento_diario: 0, orcamento_diario_google: 0, orcamento_diario_meta: 0, partes: {} };
    idsDe(p).forEach((id) => {
      const g = (gastos || {})[id]; if (!g) return;
      Object.keys(out).forEach((k) => { if (k !== 'partes') out[k] += Number(g[k]) || 0; });
      out.partes[id] = (Number(g.meta) || 0) + (Number(g.google) || 0);
    });
    return out;
  }
  const produtoDoId = (id) => PRODUTOS.find((x) => idsDe(x).includes(id));

  const REFRESH_MS = 5 * 60 * 1000;
  const FALLBACK_USD_BRL = 5.20;
  const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const TV = /[?&]tv=1/.test(location.search);
  // aberto em /v2/ os dados ficam um nível acima; aberto na raiz (produção desde 04/12/2026), na mesma pasta
  const BASE = /\/(v2|previa-q106)\/(index\.html)?$/.test(location.pathname) ? '../' : '';
  // 04/12/2026: orçamento ausente, zero ou negativo conta como 'sem orçamento' (antes dava NaN na barra e no total)
  const semOrc = (p) => !!p.semOrcamento || !(Number(p.orcamento) > 0);

  // ---------- regras (iguais às do ../script.js)
  function produtoAtivoNoMes(p, ano, mes /* 0-indexed */) {
    if (!p.encerrado || !p.encerradoEm) return true;
    const [anoE, mesE] = p.encerradoEm.split('-').map(Number);
    if (ano < anoE) return true;
    if (ano === anoE && mes <= mesE - 1) return true;
    return false;
  }
  function totalOrcamentoNoMes(ano, mes) {
    return PRODUTOS.filter((p) => produtoAtivoNoMes(p, ano, mes) && !semOrc(p)).reduce((s, p) => s + Number(p.orcamento), 0);
  }
  function statusDoConsumo(percAtual, percTempo) {
    const dif = percAtual - percTempo;
    if (percAtual >= 100) return 'alert';
    if (dif > 15) return 'alert';
    if (dif > 5) return 'warn';
    return 'ok';
  }
  function projecao(gasto, diasPassados, diasMes) { return diasPassados ? (gasto / diasPassados) * diasMes : 0; }
  function diariaDisponivel(orcamento, gasto, diasRestantes) {
    if (diasRestantes <= 0) return { valor: 0, estourou: gasto > orcamento, dif: orcamento - gasto };
    const restante = orcamento - gasto;
    return { valor: restante / diasRestantes, estourou: restante < 0, dif: restante };
  }

  // ---------- formatação (painel de TV: reais inteiros)
  const brl = (v) => 'R$ ' + Math.round(v || 0).toLocaleString('pt-BR');
  const pct = (v) => (v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const $ = (id) => document.getElementById(id);
  const plural = (n, um, varios) => Number(n).toLocaleString('pt-BR') + ' ' + (n === 1 ? um : varios);

  // ---------- período
  let modo = /[?&]mes=anterior/.test(location.search) ? 'anterior' : 'corrente';
  function periodo(m) {
    const hoje = new Date();
    if (m === 'anterior') {
      const ult = new Date(hoje.getFullYear(), hoje.getMonth(), 0);
      const mes = ult.getMonth(), ano = ult.getFullYear(), diasMes = ult.getDate();
      return { modo: m, diaAtual: diasMes, diasMes, mes, ano, arquivo: BASE + 'data/data-fechamento-' + ano + '-' + String(mes + 1).padStart(2, '0') + '.json' };
    }
    return { modo: m, diaAtual: hoje.getDate(), diasMes: new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate(),
      mes: hoje.getMonth(), ano: hoje.getFullYear(), arquivo: BASE + 'data/data.json' };
  }

  async function lerJSON(url) {
    const res = await fetch(url + '?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ao buscar ' + url.replace('../', ''));
    return res.json();
  }

  let cacheFechAnt = null;
  async function fechamentoAnterior() {
    if (cacheFechAnt) return cacheFechAnt;
    try { cacheFechAnt = await lerJSON(periodo('anterior').arquivo); } catch (e) { cacheFechAnt = { gastos: {} }; }
    return cacheFechAnt;
  }

  async function taxaUSD(dados) {
    if (dados && Number(dados.taxa_usd) > 0) return { taxa: Number(dados.taxa_usd), fonte: dados.fonte_usd || 'BCB' };
    const hoje = new Date();
    for (let i = 0; i < 5; i++) {
      const d = new Date(hoje); d.setDate(d.getDate() - i);
      const mm = String(d.getMonth() + 1).padStart(2, '0'), dd = String(d.getDate()).padStart(2, '0');
      const url = "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarDia(dataCotacao=@dataCotacao)?@dataCotacao='" +
        mm + '-' + dd + '-' + d.getFullYear() + "'&$format=json";
      try { const j = await (await fetch(url)).json(); if (j.value && j.value.length) return { taxa: j.value[0].cotacaoVenda, fonte: 'BCB ' + dd + '/' + mm }; } catch (e) {}
    }
    return { taxa: FALLBACK_USD_BRL, fonte: 'fallback' };
  }

  // ---------- guarda de confiabilidade (igual à do painel da raiz)
  function detectarProblemas(dados, idsAtivos, m) {
    const problemas = [];
    if (m !== 'corrente') return problemas;
    const ts = dados && dados.atualizadoEm ? new Date(dados.atualizadoEm).getTime() : NaN;
    if (isFinite(ts)) {
      const horas = (Date.now() - ts) / 3600000;
      if (horas > 6) problemas.push('Dados de ' + new Date(ts).toLocaleString('pt-BR') + ' (há ' + Math.round(horas) + 'h). A coleta automática pode estar travada.');
    }
    if (dados && dados.fontes) {
      const labels = { google: 'Google Ads', meta: 'Meta Ads', pipedrive: 'Pipedrive' };
      Object.entries(dados.fontes).forEach(([f, st]) => {
        if (st !== 'ok') problemas.push('Leitura do ' + (labels[f] || f) + ' falhou na última coleta. Número defasado (mostrando o último valor bom).');
      });
    }
    const gS = [], mS = [];
    Object.entries((dados && dados.gastos) || {}).forEach(([id, g]) => {
      if (!idsAtivos.has(id)) return;
      const prod = produtoDoId(id);
      const nome = prod ? prod.nome : id;
      if ((g.orcamento_diario_google || 0) > 0 && (g.google || 0) === 0) gS.push(nome);
      if ((g.orcamento_diario_meta || 0) > 0 && (g.meta || 0) === 0) mS.push(nome);
    });
    if (gS.length) problemas.push('Google em R$ 0 com orçamento ativo (' + gS.join(', ') + '). Leitura do Google Ads provavelmente falhou (não é gasto zero real).');
    if (mS.length) problemas.push('Meta em R$ 0 com orçamento ativo (' + mS.join(', ') + '). Leitura do Meta provavelmente falhou.');
    return problemas;
  }
  const ICONE_ALERTA = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4"/><path d="M12 17.5v.01"/></svg>';
  function mostrarAlertas(problemas) {
    const el = $('alerta');
    if (!problemas.length) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.innerHTML = ICONE_ALERTA + '<span>' + problemas.map(esc).join(' · ') + ' <u>Não otimize por estes números até a coleta voltar.</u></span>';
  }

  // ---------- cálculo de cada produto (as 3 métricas do painel da raiz)
  function calcularProduto(p, g, per) {
    const meta = g.meta || 0, google = g.google || 0, gasto = meta + google;
    const base = { p, gasto, meta, google, leads: g.leads_novos || 0, ganhos: g.ganhos || 0, valorGanhos: g.valor_ganhos || 0,
      orcDiario: Number(g.orcamento_diario) || 0, partes: g.partes || {} };
    if (semOrc(p)) return Object.assign(base, { tipo: 'semOrcamento' });
    if (p.encerrado) return Object.assign(base, { tipo: 'encerrado' });
    const perc = (gasto / p.orcamento) * 100;
    const ritmo = (per.diaAtual / per.diasMes) * 100;
    const status = statusDoConsumo(perc, ritmo);
    // mês fechado não tem dia restante: sem 'Pode' nem ajuste (antes calculava como se faltasse 1 dia; 04/12/2026)
    const diasRestantes = per.modo === 'anterior' ? 0 : per.diasMes - per.diaAtual + 1; // inclui hoje
    const diaria = diariaDisponivel(p.orcamento, gasto, diasRestantes);
    const gastoPorDia = per.diaAtual > 0 ? gasto / per.diaAtual : 0;
    const gastoIdeal = p.orcamento / per.diasMes;
    const gastoRatio = gastoIdeal > 0 ? gastoPorDia / gastoIdeal : 0;
    const gastandoCls = gastoRatio > 1.15 ? 'alert' : (gastoRatio > 1.05 ? 'warn' : '');
    let pode, ajTipo, ajValor;
    if (per.modo === 'anterior') {
      pode = null; ajTipo = 'fechado'; ajValor = 0;
    } else if (diaria.estourou) {
      const cortar = Math.abs(diaria.dif) / diasRestantes;
      pode = -cortar; ajTipo = 'estourou'; ajValor = cortar + gastoPorDia;
    } else {
      pode = diaria.valor;
      const delta = diaria.valor - gastoPorDia;
      if (Math.abs(delta) < gastoIdeal * 0.05) { ajTipo = 'linha'; ajValor = 0; }
      else if (delta > 0) { ajTipo = 'sobe'; ajValor = delta; }
      else { ajTipo = 'corta'; ajValor = Math.abs(delta); }
    }
    const orcRatio = gastoIdeal > 0 ? base.orcDiario / gastoIdeal : 0;
    const orcCls = base.orcDiario === 0 ? '' : (orcRatio > 1.15 ? 'alert' : (orcRatio > 1.05 ? 'warn' : ''));
    return Object.assign(base, { tipo: 'normal', perc, ritmo, status, diasRestantes, gastoPorDia, gastandoCls, pode, ajTipo, ajValor,
      saldo: p.orcamento - gasto, orcCls });
  }

  function badgeComparativo(c, fechAnt) {
    if (!fechAnt || !fechAnt.gastos) return '';
    const hoje = new Date();
    const diasMesAnt = fechAnt.diasMes || new Date(hoje.getFullYear(), hoje.getMonth(), 0).getDate();
    const ant = gastoDoProduto(c.p, fechAnt.gastos);
    const proRata = (((ant.meta || 0) + (ant.google || 0)) / diasMesAnt) * hoje.getDate();
    if (proRata < 1) return '';
    const delta = ((c.gasto - proRata) / proRata) * 100;
    let cls = 'flat', seta = '~';
    if (delta > 5) { cls = 'up'; seta = '▲'; } else if (delta < -5) { cls = 'down'; seta = '▼'; }
    const mesAnt = MESES[(hoje.getMonth() + 11) % 12].slice(0, 3).toLowerCase();
    return '<span class="delta ' + cls + '" title="Mesmo dia do mês passado (pro-rata): ' + brl(proRata) + '">' + seta + ' ' +
      Math.abs(delta).toFixed(0) + '% vs ' + mesAnt + '</span>';
  }

  function htmlLinha(c, per, fechAnt) {
    const p = c.p;
    const inclui = p.inclui ? Object.entries(p.inclui).filter(([id]) => (c.partes || {})[id] > 0.5)
      .map(([id, rot]) => '<br>inclui ' + rot + ' ' + brl(c.partes[id])).join('') : '';
    const sub = plural(c.leads, 'lead', 'leads') + ' · ' + plural(c.ganhos, 'contrato', 'contratos') + inclui;
    const badge = per.modo === 'corrente' && c.tipo === 'normal' ? badgeComparativo(c, fechAnt) : '';
    const nome = '<div class="nome"><b>' + esc(p.nome) + '</b><span>' + sub + '</span></div>';
    if (c.tipo === 'semOrcamento' || c.tipo === 'encerrado') {
      const etiqueta = c.tipo === 'encerrado'
        ? '<span class="etiqueta">ENCERRADO ' + (p.encerradoEm ? p.encerradoEm.split('-').reverse().join('/') : '') + '</span>'
        : '<span class="etiqueta warn">SEM ORÇAMENTO</span>';
      const txt = c.tipo === 'encerrado' ? 'gasto final · orçamento ' + brl(p.orcamento) + ' cancelado, sai do total mensal'
        : 'orçamento mensal ainda não definido · o gasto já entra no total';
      return '<div class="linha apagada">' + nome + '<div class="meio"><div class="valores"><span><b>' + brl(c.gasto) + '</b> <span class="de">' +
        (c.tipo === 'encerrado' ? 'gasto final' : 'gasto no mês') + '</span></span>' + etiqueta + '</div><span class="ritmo">' + txt + '</span></div>' +
        '<div class="ajuste"><b class="c-neutro">' + brl(c.gasto) + '</b><span class="c-neutro">NO MÊS</span></div></div>';
    }
    const cor = c.status; // ok | warn | alert
    const barra = '<div class="barra"><i class="bg-' + cor + '" style="width:' + Math.min(c.perc, 100).toFixed(1) + '%"></i>' +
      '<s style="left:' + Math.min(c.ritmo, 100).toFixed(1) + '%"></s></div>';
    let ritmoTxt, ajB, ajS, ajCls;
    if (per.modo === 'anterior') {
      ritmoTxt = 'média ' + brl(c.gastoPorDia) + '/dia · orçamento ' + brl(p.orcamento / per.diasMes) + '/dia';
      if (c.saldo >= 0) { ajB = brl(c.saldo); ajS = 'SOBROU'; ajCls = 'c-sobe'; }
      else { ajB = brl(-c.saldo); ajS = 'PASSOU DO ORÇAMENTO'; ajCls = 'c-alert'; }
    } else {
      ritmoTxt = 'gastando <span class="' + c.gastandoCls + '">' + brl(c.gastoPorDia) + '/dia</span> · ' +
        (c.ajTipo === 'estourou' ? '<span class="alert">orçamento estourado</span>' : 'pode ' + brl(c.pode) + '/dia') +
        (c.orcDiario > 0 ? ' · <span class="' + c.orcCls + '" title="Soma dos orçamentos diários das campanhas ativas">ativo ' + brl(c.orcDiario) + '/dia</span>' : '');
      if (c.ajTipo === 'estourou') { ajB = '−' + brl(c.ajValor) + '/dia'; ajS = 'CORTAR P/ RECUPERAR'; ajCls = 'c-alert'; }
      else if (c.ajTipo === 'sobe') { ajB = '+' + brl(c.ajValor) + '/dia'; ajS = 'PODE SUBIR'; ajCls = 'c-sobe'; }
      else if (c.ajTipo === 'corta') { ajB = '−' + brl(c.ajValor) + '/dia'; ajS = 'CORTAR'; ajCls = 'c-alert'; }
      else { ajB = 'Em linha'; ajS = 'AJUSTE'; ajCls = 'c-neutro'; }
    }
    return '<div class="linha' + (c.ajTipo === 'estourou' && per.modo === 'corrente' ? ' estourou' : '') + '" data-id="' + p.id + '">' + nome +
      '<div class="meio"><div class="valores"><span><b>' + brl(c.gasto) + '</b> <span class="de">de ' + brl(p.orcamento) + '</span></span>' +
      '<span class="dir">' + badge + '<span class="pct c-' + cor + '">' + pct(c.perc) + '</span></span></div>' + barra + '<span class="ritmo">' + ritmoTxt + '</span></div>' +
      '<div class="ajuste"><b class="' + ajCls + '">' + ajB + '</b><span class="' + ajCls + '">' + ajS + '</span></div></div>';
  }

  function htmlPodio(calcs) {
    const rank = calcs.filter((c) => c.ganhos > 0).sort((a, b) => (b.ganhos - a.ganhos) || (b.valorGanhos - a.valorGanhos)).slice(0, 3);
    if (!rank.length) return '<div class="podio-vazio">Nenhum contrato fechado ainda neste mês.</div>';
    const coluna = (c, lugar) => {
      if (!c) return '<div class="c l' + lugar + ' sem"><span class="nm">&nbsp;</span><span class="vl">&nbsp;</span><div class="col"><b>0</b><small>' + lugar + 'º LUGAR</small></div></div>';
      return '<div class="c l' + lugar + '"><span class="nm">' + esc(c.p.nome) + '</span><span class="vl">' + brl(c.valorGanhos) + ' · ' +
        plural(c.leads, 'lead', 'leads') + '</span><div class="col" title="' + plural(c.ganhos, 'contrato', 'contratos') + '"><b>' + c.ganhos +
        '</b><small>' + lugar + 'º LUGAR</small></div></div>';
    };
    return coluna(rank[1], 2) + coluna(rank[0], 1) + coluna(rank[2], 3);
  }

  function destaques(calcs, tot, per, fechAnt, naoMapeado) {
    const out = [];
    const normais = calcs.filter((c) => c.tipo === 'normal');
    if (per.modo === 'corrente') {
      normais.filter((c) => c.ajTipo === 'estourou').sort((a, b) => b.ajValor - a.ajValor)
        .forEach((c) => out.push(['alert', c.p.nome + ' estourou o orçamento: cortar ' + brl(c.ajValor) + ' por dia para recuperar']));
      normais.filter((c) => c.ajTipo === 'corta').sort((a, b) => b.ajValor - a.ajValor).slice(0, 2)
        .forEach((c) => out.push(['alert', c.p.nome + ' acima do ritmo: cortar ' + brl(c.ajValor) + ' por dia']));
      normais.filter((c) => c.ajTipo === 'sobe').sort((a, b) => b.ajValor - a.ajValor).slice(0, 2)
        .forEach((c) => out.push(['sobe', c.p.nome + ' pode subir ' + brl(c.ajValor) + ' por dia']));
      if (!normais.some((c) => c.ajTipo === 'estourou' || c.ajTipo === 'corta')) out.push(['sobe', 'Nenhum produto acima do ritmo do mês']);
    } else {
      normais.filter((c) => c.saldo < 0).forEach((c) => out.push(['alert', c.p.nome + ' passou ' + brl(-c.saldo) + ' do orçamento']));
    }
    const lider = calcs.filter((c) => c.ganhos > 0).sort((a, b) => (b.ganhos - a.ganhos) || (b.valorGanhos - a.valorGanhos))[0];
    if (lider) out.push(['', lider.p.nome + ' lidera: ' + plural(lider.leads, 'lead', 'leads') + ' e ' + plural(lider.ganhos, 'contrato', 'contratos')]);
    const leads = calcs.reduce((s, c) => s + c.leads, 0), ganhos = calcs.reduce((s, c) => s + c.ganhos, 0), valor = calcs.reduce((s, c) => s + c.valorGanhos, 0);
    if (leads || ganhos) out.push(['', plural(leads, 'lead', 'leads') + ' e ' + plural(ganhos, 'contrato', 'contratos') + (valor ? ' (' + brl(valor) + ')' : '') + ' no mês']);
    if (per.modo === 'corrente') {
      out.push([tot.proj > tot.orcamento * 1.05 ? 'alert' : '', 'Projeção do mês ' + brl(tot.proj) + (tot.proj > tot.orcamento ? ', acima do orçamento de ' + brl(tot.orcamento) : '')]);
      if (fechAnt && fechAnt.gastos) {
        const hoje = new Date();
        const diasMesAnt = fechAnt.diasMes || new Date(hoje.getFullYear(), hoje.getMonth(), 0).getDate();
        const totAnt = Object.values(fechAnt.gastos).reduce((s, g) => s + (g.meta || 0) + (g.google || 0), 0);
        const proRata = (totAnt / diasMesAnt) * hoje.getDate();
        if (proRata >= 1) {
          const d = ((tot.gasto - proRata) / proRata) * 100;
          const mesAnt = MESES[(hoje.getMonth() + 11) % 12].toLowerCase();
          out.push(['', Math.abs(d) <= 5 ? 'Gasto no mesmo ritmo de ' + mesAnt : 'Gasto ' + Math.abs(d).toFixed(0) + '% ' + (d > 0 ? 'acima' : 'abaixo') + ' de ' + mesAnt + ' no mesmo dia']);
        }
      }
    } else {
      out.push(['', 'Fechou em ' + brl(tot.gasto) + ' de ' + brl(tot.orcamento) + ' (' + pct(tot.perc) + ')']);
    }
    calcs.filter((c) => c.tipo === 'semOrcamento' && c.gasto > 0).forEach((c) => out.push(['alert', c.p.nome + ' gastou ' + brl(c.gasto) + ' sem orçamento definido']));
    if (naoMapeado > 0.5) out.push(['alert', brl(naoMapeado) + ' em campanhas sem produto (entra só no total)']);
    return out;
  }

  function montarFita(itens) {
    const fita = $('fita');
    const um = itens.map(([cls, t]) => '<span class="' + cls + '">' + esc(t) + '</span>').join('');
    fita.classList.remove('corre');
    fita.innerHTML = um;
    requestAnimationFrame(() => {
      const janela = fita.parentElement;
      if (document.documentElement.classList.contains('fluido') || fita.scrollWidth <= janela.clientWidth) return;
      const larg = fita.scrollWidth;
      fita.innerHTML = um + itens.map(([cls, t]) => '<span class="copia ' + cls + '" aria-hidden="true">' + esc(t) + '</span>').join('');
      fita.style.setProperty('--dur', Math.max(20, Math.round(larg / 70)) + 's');
      fita.classList.add('corre');
    });
  }

  // ---------- render principal
  let carregando = false;
  async function carregar() {
    if (carregando) return;
    carregando = true;
    try { let m; do { m = modo; await render(); } while (m !== modo); } finally { carregando = false; } // clique no alternador durante a carga
  }

  async function render() {
    const per = periodo(modo);
    let dados, erro = null;
    try { dados = await lerJSON(per.arquivo); } catch (e) { erro = e.message; dados = { gastos: {}, atualizadoEm: null }; }
    const gastos = dados.gastos || {};
    const fechAnt = per.modo === 'corrente' ? await fechamentoAnterior() : null;
    const { taxa, fonte } = await taxaUSD(dados);

    const cfg = configDoMes(per.ano, per.mes);
    PRODUTOS = cfg.lista; FORA_NO_TOTAL = cfg.foraNoTotal;
    const ativos = PRODUTOS.filter((p) => produtoAtivoNoMes(p, per.ano, per.mes));
    const idsAtivos = new Set([].concat.apply([], ativos.map(idsDe)));
    // Meta x Google: todo o dinheiro do mês. Total do teto: só os produtos da lista (desde 12/2026); o resto vira "fora do teto".
    let totalMeta = 0, totalGoogle = 0, gastoTeto = 0, gastoFora = 0;
    const foraItens = [];
    Object.entries(gastos).forEach(([id, g]) => {
      const v = (g.meta || 0) + (g.google || 0);
      totalMeta += g.meta || 0; totalGoogle += g.google || 0;
      if (idsAtivos.has(id)) gastoTeto += v;
      else { gastoFora += v; if (v > 0.5) foraItens.push(NOMES_FORA[id] || id); }
    });
    // até 11/2026 o painel somava o gasto sem produto no total (regra antiga): o mês anterior continua igual
    const gastoTotal = FORA_NO_TOTAL ? gastoTeto + gastoFora : gastoTeto;
    const orcTotal = totalOrcamentoNoMes(per.ano, per.mes);
    const percTotal = orcTotal > 0 ? (gastoTotal / orcTotal) * 100 : 0;
    const ritmo = (per.diaAtual / per.diasMes) * 100;
    const statusTotal = statusDoConsumo(percTotal, ritmo);
    const proj = projecao(gastoTotal, per.diaAtual, per.diasMes);
    const diasRestantes = per.diasMes - per.diaAtual + 1;
    const diaria = diariaDisponivel(orcTotal, gastoTotal, diasRestantes);
    const diariaIdeal = orcTotal / per.diasMes;

    // cabeçalho
    const nomeMes = MESES[per.mes];
    $('periodo').textContent = per.modo === 'anterior' ? nomeMes + ' de ' + per.ano + ' · mês fechado' : nomeMes + ' de ' + per.ano + ' · dia ' + per.diaAtual + ' de ' + per.diasMes;
    const vivo = $('vivo');
    if (erro) { $('atualizado').textContent = 'SEM DADOS'; vivo.classList.add('velho'); }
    else if (dados.atualizadoEm) {
      const d = new Date(dados.atualizadoEm);
      const hhmm = String(d.getHours()).padStart(2, '0') + 'h' + String(d.getMinutes()).padStart(2, '0');
      const velho = per.modo === 'corrente' && (Date.now() - d.getTime()) > 6 * 3600000;
      const mesmoDia = d.toDateString() === new Date().toDateString();
      $('atualizado').textContent = (per.modo === 'anterior' ? 'FECHADO ' : 'ATUALIZADO ') + (mesmoDia ? '' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ') + hhmm;
      vivo.classList.toggle('velho', velho);
    }
    $('btnCorrente').classList.toggle('on', per.modo === 'corrente');
    $('btnAnterior').classList.toggle('on', per.modo === 'anterior');

    // faixa do total
    $('totalGasto').textContent = brl(gastoTotal);
    $('totalDe').innerHTML = 'investidos<br>de ' + brl(orcTotal);
    const fill = $('totalFill');
    fill.style.width = Math.min(percTotal, 100) + '%';
    fill.className = 'bg-' + statusTotal;
    $('totalRitmo').style.left = Math.min(ritmo, 100) + '%';
    $('totalLegenda').textContent = per.modo === 'anterior'
      ? pct(percTotal).toUpperCase() + ' DO ORÇAMENTO USADO NO MÊS'
      : pct(percTotal) + ' USADO · RITMO DO MÊS ' + pct(ritmo) + ' (TRAÇO BRANCO)' +
        (!FORA_NO_TOTAL && gastoFora > 0.5 ? ' · ' + brl(gastoFora).toUpperCase() + ' FORA DO TETO' : '');
    const numProj = $('proj').parentElement, numPode = $('podeDia').parentElement;
    numProj.className = 'num'; numPode.className = 'num';
    if (per.modo === 'anterior') {
      $('projRot').textContent = 'MÉDIA POR DIA';
      $('proj').textContent = brl(gastoTotal / per.diasMes);
      $('projSub').textContent = 'orçamento ' + brl(diariaIdeal) + '/dia';
      const saldo = orcTotal - gastoTotal;
      $('podeRot').textContent = saldo >= 0 ? 'SOBROU NO MÊS' : 'PASSOU DO ORÇAMENTO';
      $('podeDia').textContent = brl(Math.abs(saldo));
      $('podeSub').textContent = '';
      if (saldo < 0) numPode.classList.add('alert');
    } else {
      $('projRot').textContent = 'PROJEÇÃO DO MÊS';
      $('proj').textContent = brl(proj);
      $('projSub').textContent = percTotal > 100 ? 'estouro de ' + brl(gastoTotal - orcTotal) : '';
      if (percTotal > 100 || proj > orcTotal * 1.05) numProj.classList.add('alert');
      $('podeRot').textContent = 'PODE GASTAR POR DIA';
      if (diaria.estourou) {
        $('podeDia').textContent = 'Estourou';
        $('podeSub').textContent = brl(Math.abs(diaria.dif)) + ' acima · sem orçamento p/ ' + diasRestantes + 'd';
        numPode.classList.add('alert');
      } else {
        $('podeDia').textContent = brl(diaria.valor);
        $('podeSub').textContent = diasRestantes + ' dias restantes · ideal ' + brl(diariaIdeal) + '/dia';
        if (diaria.valor / diariaIdeal < 0.85) numPode.classList.add('warn');
      }
    }
    const pMeta = gastoTotal ? (totalMeta / gastoTotal) * 100 : 50;
    $('splitMeta').style.width = pMeta + '%';
    $('splitGoogle').style.width = (100 - pMeta) + '%';
    $('splitMeta').textContent = pMeta >= 14 ? 'Meta ' + Math.round(pMeta) + '%' : '';
    $('splitGoogle').textContent = (100 - pMeta) >= 14 ? 'Google ' + Math.round(100 - pMeta) + '%' : '';
    $('splitTxt').textContent = brl(totalMeta) + ' no Meta · ' + brl(totalGoogle) + ' no Google · dólar ' +
      taxa.toLocaleString('pt-BR', { minimumFractionDigits: 4 }) + ' (' + fonte + ')';

    // colunas
    const calcs = [];
    ['silva', 'magalhaes'].forEach((esc_) => {
      const lista = [];
      ativos.filter((p) => p.escritorio === esc_).forEach((p) => {
        const g = gastoDoProduto(p, gastos);
        if (semOrc(p) && !((g.meta || 0) + (g.google || 0))) return; // sem orçamento só aparece se gastou
        lista.push(calcularProduto(p, g, per));
      });
      const ordem = (c) => (c.tipo === 'normal' ? 0 : 1);
      lista.sort((a, b) => (ordem(a) - ordem(b)) || (b.gasto - a.gasto));
      calcs.push.apply(calcs, lista);
      const sufixo = esc_ === 'silva' ? 'Silva' : 'Magalhaes';
      const gastoEsc = lista.reduce((s, c) => s + c.gasto, 0);
      const orcEsc = lista.filter((c) => c.tipo === 'normal').reduce((s, c) => s + c.p.orcamento, 0);
      $('sub' + sufixo).textContent = brl(gastoEsc).toUpperCase() + ' DE ' + brl(orcEsc);
      $('lista' + sufixo).innerHTML = lista.length ? lista.map((c) => htmlLinha(c, per, fechAnt)).join('') : '<div class="vazio">Sem produto ativo neste mês.</div>';
    });

    // pódio
    $('podioTit').textContent = 'PÓDIO DE ' + nomeMes.toUpperCase() + ' · QUEM MAIS TROUXE CONTRATO';
    $('podio').innerHTML = htmlPodio(calcs);

    // destaques
    const naoMap = gastos['nao-mapeado'] ? (gastos['nao-mapeado'].meta || 0) + (gastos['nao-mapeado'].google || 0) : 0;
    let itens = destaques(calcs, { gasto: gastoTotal, orcamento: orcTotal, proj, perc: percTotal }, per, fechAnt, FORA_NO_TOTAL ? naoMap : 0);
    if (!FORA_NO_TOTAL && gastoFora > 0.5) itens.push(['', brl(gastoFora) + ' fora do teto (' + foraItens.join(', ') + '), fora do total']);
    if (erro) itens = [['alert', 'Erro ao carregar os dados (' + erro + ')']];
    montarFita(itens);

    mostrarAlertas(erro ? ['Não consegui carregar o arquivo de dados (' + erro + ').'] : detectarProblemas(dados, idsAtivos, per.modo));
    escala();
    window.__painel = { gastoTotal, gastoFora, foraItens, totalMeta, totalGoogle, orcTotal, calcs: calcs.map((c) => ({ id: c.p.id, gasto: c.gasto, ajTipo: c.ajTipo, ajValor: c.ajValor, pode: c.pode, gastoPorDia: c.gastoPorDia })) };
  }

  // ---------- escala: TV e computador num palco fixo; celular em página normal
  function escala() {
    const html = document.documentElement, palco = $('palco');
    const W = innerWidth, H = innerHeight;
    const fluido = matchMedia('(max-width: 899px)').matches;
    html.classList.toggle('fluido', fluido);
    if (fluido) return;
    const s = Math.min(W / 1600, H / 1000);
    palco.style.width = (W / s) + 'px';
    palco.style.height = (H / s) + 'px';
    palco.style.transform = 'scale(' + s + ')';
  }
  let ultLarg = 0;
  addEventListener('resize', () => {
    escala();
    if (Math.abs(innerWidth - ultLarg) > 50) { ultLarg = innerWidth; const f = $('fita'); if (f.textContent) carregar(); }
  });

  // ---------- alternador mês corrente / mês anterior
  function setModo(m) { if (m === modo) return; modo = m; $('btnCorrente').classList.toggle('on', m === 'corrente'); $('btnAnterior').classList.toggle('on', m === 'anterior'); carregar(); }
  $('btnCorrente').addEventListener('click', () => setModo('corrente'));
  $('btnAnterior').addEventListener('click', () => setModo('anterior'));

  // ---------- TV: o hub manda {tv:'visible'|'hidden'} quando o painel está num iframe
  window.__tvVisivel = true;
  let ultRefresh = Date.now();
  addEventListener('message', (e) => {
    if (!(e && e.data && e.data.tv)) return;
    window.__tvVisivel = e.data.tv === 'visible';
    if (window.__tvVisivel && Date.now() - ultRefresh > REFRESH_MS) { ultRefresh = Date.now(); carregar(); }
  });

  window.__PAINEL_TESTE__ = { calcularProduto, periodo, totalOrcamentoNoMes, PRODUTOS }; // usado por v2/teste-painel-v2.js
  ultLarg = innerWidth;
  escala();
  carregar();
  setInterval(() => { if (window.__tvVisivel !== false) { ultRefresh = Date.now(); carregar(); } }, REFRESH_MS);
  if (TV) setTimeout(() => location.reload(), 60 * 60 * 1000); // TV pega código novo de hora em hora
})();
