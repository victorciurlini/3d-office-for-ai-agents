// precos.mjs — V1-172 (#490): preço de tabela da API e custo ESTIMADO do uso (puro, sem rede).
// A tabela é server/precos.json (US$ por milhão de tokens, com data e link oficial), atualizada a cada release.
// <ESCRITORIO_DIR ou ~/.escritorio-agentes>/precos.json sobrepõe por modelo: { "modelos": { "<id>": { entrada, saida,
// cacheLeitura, escrita5m, escrita1h, acima100k?: {os mesmos 5}, fast?: {os mesmos 5} } } }. A entrada do usuário
// substitui a do modelo inteira (sem acima100k, o preço base vale para tudo). Arquivo inválido é ignorado e informado.
// Não coberto: lote (Batch), inferência só nos EUA (1,1x) e preços de provedores de nuvem.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const CAMPOS = ['entrada', 'saida', 'cacheLeitura', 'escrita5m', 'escrita1h']
const objeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const precoValido = (p) => objeto(p) && CAMPOS.every((c) => Number.isFinite(p[c]) && p[c] >= 0)
const modeloValido = (m) => precoValido(m) && ['acima100k', 'fast'].every((k) => m[k] === undefined || precoValido(m[k]))
const lerBase = () => JSON.parse(readFileSync(new URL('./precos.json', import.meta.url), 'utf8'))

export function carregarPrecos(dados = process.env.ESCRITORIO_DIR || join(homedir(), '.escritorio-agentes')) {
  const base = lerBase()
  const tabela = { data: base.data, fonte: base.fonte, personalizado: false, invalido: false, modelos: base.modelos }
  let texto
  try { texto = readFileSync(join(dados, 'precos.json'), 'utf8') } catch (e) {
    if (e.code !== 'ENOENT') tabela.invalido = true
    return tabela
  }
  try {
    const u = JSON.parse(texto.replace(/^\uFEFF/, '')) // o Bloco de Notas grava BOM
    const lista = objeto(u) && objeto(u.modelos) ? Object.entries(u.modelos) : null
    if (!lista || !lista.every(([, m]) => modeloValido(m))) tabela.invalido = true
    else if (lista.length) { tabela.personalizado = true; tabela.modelos = { ...base.modelos, ...Object.fromEntries(lista) } }
  } catch { tabela.invalido = true }
  return tabela
}

// id do transcript -> chave da tabela. Estrito: só tira o que é sabidamente enfeite ([1m], provedor, versão do
// Bedrock e data de 8 dígitos) e exige igualdade; nada de "parecido com". Sem chave = sem preço.
export function casarModelo(id, tabela) {
  if (typeof id !== 'string') return null
  const tem = (k) => (Object.hasOwn(tabela.modelos, k) ? k : null)
  if (tem(id)) return id // id escrito à mão na sobreposição vale como está
  const limpo = id
    .replace(/\[1m\]$/, '')
    .replace(/^(?:(?:us|eu|apac|au|jp|global)\.)?anthropic\./, '')
    .replace(/^(?:anthropic|bedrock|vertex_ai)\//, '')
    .replace(/-v\d+(?::\d+)?$/, '')
  return tem(limpo) || tem(limpo.replace(/[-@]20\d{6}$/, ''))
}

// US$ de um item de consumo, ou null quando não há preço (modelo fora da tabela ou velocidade sem preço)
export function custoDoItem(item, tabela) {
  const chave = casarModelo(item.modelo, tabela)
  if (!chave) return null
  const m = tabela.modelos[chave]
  let p = null
  if (item.speed === 'fast') p = m.fast || null
  else if (item.speed == null || item.speed === 'standard') p = (item.acima100k && m.acima100k) || m
  if (!p) return null
  const n = (c) => item[c] || 0
  // escrita sem prazo informado: preço de 5 min, o padrão da API
  return (n('entrada') * p.entrada + n('saida') * p.saida + n('cacheLeitura') * p.cacheLeitura
    + (n('escrita5m') + n('escritaSemPrazo')) * p.escrita5m + n('escrita1h') * p.escrita1h) / 1e6
}

// soma { usd, semPreco }: usd null quando nada tem preço; semPreco = respostas sem preço
const somar = (custos) => custos.reduce((s, c) => ({ usd: c.usd == null ? s.usd : (s.usd || 0) + c.usd, semPreco: s.semPreco + c.semPreco }), { usd: null, semPreco: 0 })

// acrescenta `custo` a cada item de consumo, tarefa e parte do resumo, e `precos` à resposta de GET /api/uso/tarefas.
// Recebe todas as tarefas e corta em `teto` só depois: `comPreco` (tarefas com algum preço) e `comPrecoParcial`
// (dessas, as que têm resposta sem preço) de cada parte do resumo valem para todas.
export function comCusto(resposta, tabela, teto = Infinity) {
  const item = (i) => {
    const usd = custoDoItem(i, tabela)
    return { ...i, custo: { usd, semPreco: usd == null ? i.respostas || 0 : 0 } }
  }
  const parte = (o) => {
    const consumo = (o.consumo || []).map(item)
    return { ...o, consumo, custo: somar(consumo.map((i) => i.custo)) }
  }
  // #491: o dia leva os números somados e o custo; o consumo dele não vai para a resposta
  const dia = ({ dia, consumo }) => {
    const itens = (consumo || []).map(item)
    const soma = Object.fromEntries(['respostas', ...CAMPOS, 'escritaSemPrazo'].map((c) => [c, itens.reduce((s, i) => s + (i[c] || 0), 0)]))
    return { dia, ...soma, custo: somar(itens.map((i) => i.custo)) }
  }
  const resumo = resposta.resumo || {}
  const tarefas = (resposta.tarefas || []).map(parte)
  const doTipo = { gestao: (t) => t.tipo === 'gestao', naoAtribuido: (t) => t.tipo === 'nao-atribuido', tarefas: (t) => t.tipo !== 'gestao' && t.tipo !== 'nao-atribuido' }
  const contar = (k) => {
    const com = tarefas.filter((t) => doTipo[k]?.(t) && t.custo.usd != null)
    return { comPreco: com.length, comPrecoParcial: com.filter((t) => t.custo.semPreco > 0).length }
  }
  return {
    ...resposta,
    tarefas: tarefas.slice(0, teto),
    ...(resposta.dias ? { dias: resposta.dias.map(dia) } : {}),
    cortado: !!resposta.cortado || tarefas.length > teto,
    resumo: Object.fromEntries(Object.entries(resumo).map(([k, v]) => [k, { ...parte(v), ...contar(k) }])),
    precos: { data: tabela.data, fonte: tabela.fonte, personalizado: tabela.personalizado, ...(tabela.invalido ? { invalido: true } : {}) },
  }
}
