// V1-175 (#493): quanto tempo cada card ficou em cada coluna do quadro (docs/CONTRACT-v2.md, 2.14).
// Guarda em uso/colunas.json só a chave do card (id do item no Project ou hash do id local), as colunas e as horas; nunca título nem texto.
// Tudo passa por consentido() e pela geração: depois de "apagar", uma busca que estava em andamento não grava nada.
import fsReal from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const VERSAO = 1
const NOME_MAX = 60
const CONTADAS = ['backlog', 'todo', 'in_progress', 'review'] // Done não acumula
const FIXAS = new Set([...CONTADAS, 'done'])

export const chaveLocal = (quadro, cardKey) => 'local:' + crypto.createHash('sha256').update(quadro + '\u0000' + cardKey).digest('hex').slice(0, 24)

// evento: [instante, de, para]; `para` null = saiu do quadro. Fora do formato vira null.
const nome = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, NOME_MAX) : null)
const evento = (e) => (Array.isArray(e) && Number.isFinite(e[0]) && e[0] > 0 ? [e[0], nome(e[1]), nome(e[2])] : null)

// Em ordem (a ordem de chegada desempata) e sem repetidos.
export function normalizar(eventos) {
  const vistos = new Set()
  return (Array.isArray(eventos) ? eventos : []).map(evento).filter(Boolean).sort((a, b) => a[0] - b[0])
    .filter((e) => { const k = JSON.stringify(e); return !vistos.has(k) && !!vistos.add(k) })
}

// Retenção: o que passou do limite sai; a coluna em que o card estava no limite continua, contada a partir dele.
export function podar(eventos, limite) {
  const velhos = eventos.filter((e) => e[0] < limite)
  if (!velhos.length) return { eventos, cortado: false }
  const ultimo = velhos[velhos.length - 1], novos = eventos.filter((e) => e[0] >= limite)
  return { eventos: ultimo[2] === null || (!novos.length && ultimo[2] === 'done') ? novos : [[limite, null, ultimo[2]], ...novos], cortado: true }
}

// Pura. slugDe(nome) -> 'backlog' | 'todo' | 'in_progress' | 'review' | 'done' | outra coisa (vira "outra", com o nome).
// -> { tempos: [{ coluna, nome?, ms }], atual: { coluna, nome? } | null }. O tempo antes do primeiro evento não é conhecido e não entra.
export function temposPorColuna(eventos, agora, slugDe = (n) => n) {
  const lista = normalizar(eventos), soma = new Map()
  const coluna = (n) => { const s = slugDe(n); return FIXAS.has(s) ? { coluna: s } : { coluna: 'outra', nome: n } }
  lista.forEach((e, i) => {
    if (e[2] === null) return
    const c = coluna(e[2])
    if (c.coluna === 'done') return
    const fim = i + 1 < lista.length ? lista[i + 1][0] : agora
    const k = c.coluna + '|' + (c.nome || '')
    if (!soma.has(k)) soma.set(k, { ...c, ms: 0 })
    soma.get(k).ms += Math.max(0, Math.min(fim, agora) - Math.min(e[0], agora)) // relógio adiantado nunca dá tempo negativo
  })
  const ultimo = lista[lista.length - 1]
  const ordem = (c) => { const i = CONTADAS.indexOf(c.coluna); return i < 0 ? CONTADAS.length : i }
  return { tempos: [...soma.values()].sort((a, b) => ordem(a) - ordem(b)), atual: ultimo && ultimo[2] !== null ? coluna(ultimo[2]) : null }
}

// Pura. O que mudou de coluna num PUT do quadro local. ultimaDe(key) = última coluna no histórico (undefined = sem histórico).
// `base` (key -> coluna) é o que ESTA aba tinha do servidor: só conta o que ela mesma mudou, senão uma aba atrasada, que manda o
// quadro inteiro, geraria trocas falsas. Navegador antigo não manda `base`: compara com o quadro anterior.
export function trocasDoQuadro(anterior, novo, base, ultimaDe) {
  const colunas = (l) => new Map(l.map((c) => [c.key, c.column]))
  const antes = colunas(anterior), depois = colunas(novo), daAba = base ? new Map(Object.entries(base)) : antes
  const conhecida = (k) => { const u = ultimaDe(k); return u === undefined ? antes.get(k) ?? null : u }
  const trocas = []
  for (const [key, para] of depois) {
    const de = conhecida(key)
    if (daAba.get(key) !== para && de !== para) trocas.push({ key, de: de ?? daAba.get(key) ?? null, para })
  }
  for (const key of daAba.keys()) if (!depois.has(key) && ultimaDe(key)) trocas.push({ key, de: ultimaDe(key), para: null })
  return trocas
}

// dir: a pasta uso/. consentido(): vale agora? gravar(arquivo, texto): escrita atômica 0600 na pasta 0700. corte(ms): limite da retenção.
export function criarColunas({ dir, consentido, gravar, corte, agora = () => Date.now(), fs = fsReal }) {
  const arq = path.join(dir, 'colunas.json')
  let cards = null // Map(chave -> { c: coluna do card na busca (só GitHub), e: eventos, k: 1 se a retenção cortou })
  let soLeitura = false, geracao = 0, fila = Promise.resolve()

  function carregar() {
    if (cards) return
    cards = new Map(); soLeitura = false
    let lido = null
    try { lido = JSON.parse(fs.readFileSync(arq, 'utf8')) } catch {} // ausente ou corrompido: recomeça
    if (lido && lido.versao > VERSAO) { soLeitura = true; return } // formato mais novo não é sobrescrito
    if (!lido || lido.versao !== VERSAO || !lido.cards || typeof lido.cards !== 'object') return
    for (const [k, v] of Object.entries(lido.cards)) {
      if (!/^(?:gh|local):[A-Za-z0-9_=-]{1,200}$/.test(k) || !v || typeof v !== 'object' || !Array.isArray(v.e)) continue
      cards.set(k, { ...(typeof v.c === 'string' ? { c: v.c.slice(0, 2 * NOME_MAX) } : {}), e: normalizar(v.e), ...(v.k ? { k: 1 } : {}) })
    }
  }
  function salvar() {
    if (soLeitura || !consentido()) return
    try { gravar(arq, JSON.stringify({ versao: VERSAO, cards: Object.fromEntries(cards) })) } catch {} // fica na memória e vai na próxima gravação
  }
  function aplicarRetencao() {
    const limite = corte(agora())
    let mudou = false
    for (const [k, v] of cards) {
      if (!v.e.length || v.e[0][0] >= limite) continue
      const p = podar(v.e, limite)
      v.e = p.eventos; v.k = 1; mudou = true
      if (!v.e.length && k.startsWith('local:')) cards.delete(k)
    }
    return mudou
  }

  // PUT /api/board/local: grava só as trocas, na hora em que chegaram.
  function registrarLocal(quadro, anterior, novo, base) {
    if (!consentido()) return
    carregar()
    const ultima = (key) => { const v = cards.get(chaveLocal(quadro, key)); return v && v.e.length ? v.e[v.e.length - 1][2] : undefined }
    const trocas = trocasDoQuadro(anterior, novo, base, ultima)
    if (!trocas.length) return
    for (const { key, de, para } of trocas) {
      const k = chaveLocal(quadro, key)
      if (!cards.has(k)) cards.set(k, { e: [] })
      const { e } = cards.get(k)
      e.push([Math.max(agora(), e.length ? e[e.length - 1][0] : 0), de, para]) // relógio que voltou não troca a ordem
    }
    aplicarRetencao()
    salvar()
  }

  // alvos: [{ id, chave, coluna?, busca?, slugDe }]; busca presente = GitHub. buscar(lista) -> Map(chave -> eventos | null).
  async function atender(alvos, buscar) {
    const minha = geracao
    const vale = () => consentido() && geracao === minha
    if (!vale()) return null
    carregar()
    const falhou = new Set()
    const faltam = [...new Map(alvos.filter((a) => a.busca && cards.get(a.chave)?.c !== a.coluna).map((a) => [a.chave, a])).values()]
    if (faltam.length) {
      let r = null
      try { r = await buscar(faltam.map((a) => ({ chave: a.chave, ...a.busca }))) } catch {}
      if (!vale()) return null // apagado no meio: nada do que chegou é guardado
      for (const a of faltam) {
        const eventos = r && r.get(a.chave)
        if (eventos) cards.set(a.chave, { c: a.coluna, e: normalizar(eventos) })
        else falhou.add(a.chave)
      }
    }
    if (aplicarRetencao() || faltam.length > falhou.size) salvar()
    const t = agora()
    return alvos.map((a) => {
      if (a.semDado || falhou.has(a.chave)) return { id: a.id, situacao: 'sem-dado' }
      const v = a.chave ? cards.get(a.chave) : null
      if (!v || !v.e.length) return { id: a.id, situacao: 'sem-historico' }
      return { id: a.id, situacao: 'ok', desde: !a.busca || v.k ? new Date(v.e[0][0]).toISOString() : null, ...temposPorColuna(v.e, t, a.slugDe) }
    })
  }
  // uma consulta por vez: a segunda aproveita o que a primeira guardou
  function consultar(alvos, buscar) {
    const p = fila.then(() => atender(alvos, buscar))
    fila = p.catch(() => {})
    return p
  }
  // "apagar histórico": a pasta é removida por uso.mjs; aqui sai a memória e o que estava em voo perde o direito de gravar
  function esquecer() { geracao++; cards = null }

  return { registrarLocal, consultar, esquecer }
}
