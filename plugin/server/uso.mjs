// V1-170 (#488): uso de tokens lido dos transcripts do Claude Code, só números e identificadores (docs/CONTRACT-v2.md).
// Três partes: extração por lista de permitidos (pura), coletor incremental (fs injetável) e o controle do worker_thread.
// Sem consentimento (<dados>/uso/consentimento.json) nenhuma chamada de fs toca a pasta do Claude.
import fsReal from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { acharRegras } from './segredos.mjs'
import { branchCardNumber } from './github-sync.mjs'
import { criarColunas } from './colunas.mjs'

export const VERSAO = 1
export const RETENCAO_MESES = 12
const DANIFICADO_DIAS = 30 // o conjunto danificado não pode esticar muito a retenção de 12 meses
const TOPO_100K = 100000
const LINHA_MAX = 16 * 1024 * 1024
const META_MAX = 256 * 1024
const INICIO_IMPRESSAO = 4096
const REGISTRO = 48 // hash 12 | grupo u32 | instante f64 | 6 x u32
export const CAMPOS_TOKENS = Object.freeze(['entrada', 'saida', 'cacheLeitura', 'escrita5m', 'escrita1h', 'escritaSemPrazo'])
export const TETO_LINHAS = 5000
const PADRAO_LINHAS = 2000
const PAUSA_MAX_MS = 5 * 60 * 1000 // intervalo maior que isto não conta como tempo ativo (#489)
const TIPOS_DE_GESTAO = new Set(['po', 'product-owner', 'gp', 'gerente', 'gerente-de-projeto', 'project-manager'])

// ---------- o que a tela mostra antes do consentimento (#490); tem de bater com PRIVACY.md / PRIVACIDADE.md ----------
const item = (codigo, pt, en, campos) => Object.freeze({ codigo, pt, en, ...(campos ? { campos: Object.freeze(campos) } : {}) })
export const INVENTARIO = Object.freeze({
  le: Object.freeze([
    item('uso.le.transcripts', 'Os transcripts do Claude Code de todos os projetos (projects/*/*.jsonl e os dos sub-agentes), na pasta do Claude. O arquivo passa pela memória, mas só os campos listados são extraídos.', 'The Claude Code transcripts of every project (projects/*/*.jsonl and the sub-agent ones), in the Claude folder. The file passes through memory, but only the listed fields are extracted.'),
    item('uso.le.meta', 'O .meta.json de cada sub-agente: o tipo, o agente pai e a descrição, usada só para achar o número do card e descartada em seguida.', "Each sub-agent's .meta.json: the type, the parent agent and the description, used only to find the card number and then discarded."),
    item('uso.le.colunas', 'As trocas de coluna dos cards que o painel mostra: no GitHub Project, a linha do tempo da issue ou do PR (só a hora e o nome da coluna); no quadro local, o quadro que o navegador grava.', 'The column changes of the cards shown in the panel: on a GitHub Project, the timeline of the issue or PR (only the time and the column name); on the local board, the board that the browser saves.'),
  ]),
  guarda: Object.freeze([
    item('uso.guarda.quando', 'Dia, primeiro e último instante de cada grupo.', 'Day, first and last instant of each group.', ['dia', 'primeiro', 'ultimo']),
    item('uso.guarda.quem', 'Ids de sessão e de agente, se é sub-agente, tipo do agente e agente pai.', 'Session and agent ids, whether it is a sub-agent, agent type and parent agent.', ['sessao', 'agente', 'sub', 'tipo', 'agentePai']),
    item('uso.guarda.projeto', 'Nome da pasta do projeto (sem o caminho), um identificador dela e a branch.', 'Name of the project folder (without the path), an identifier for it and the branch.', ['projeto', 'projetoId', 'branch']),
    item('uso.guarda.modelo', 'Modelo, velocidade e a marca de pedido com prompt acima de 100 mil tokens.', 'Model, speed and the mark for requests with a prompt above 100 thousand tokens.', ['modelo', 'speed', 'acima100k']),
    item('uso.guarda.tokens', 'Número de respostas e de tokens: entrada, saída, leitura de cache e escrita de cache (5 min, 1 h e sem prazo informado).', 'Number of responses and tokens: input, output, cache read and cache write (5 min, 1 h and no duration given).', ['respostas', ...CAMPOS_TOKENS]),
    item('uso.guarda.card', 'Número do card, e de onde veio: o nome da branch ou a descrição do sub-agente.', 'Card number and where it came from: the branch name or the sub-agent description.', ['cardBranch', 'cardDescricao', 'card', 'cardOrigem']),
    item('uso.guarda.colunas', 'Trocas de coluna de cada card: identificador do card, hora, coluna de origem e de destino, e a coluna atual. Nunca o título nem o texto do card.', 'Column changes of each card: card identifier, time, source and destination column, and the current column. Never the card title or text.', ['cards', 'c', 'e', 'k']),
    item('uso.guarda.controle', 'Controle da leitura: identificadores embaralhados (com sal local) de respostas e de arquivos, o instante e os números de tokens de cada resposta, até onde cada arquivo foi lido, a data do consentimento e se o aviso das colunas já foi visto. Papel, vínculo com card e título são cruzados só na hora da consulta e não vão para uso/.', 'Reading bookkeeping: salted hashes of responses and files, the instant and token numbers of each response, how far each file was read, the consent date and whether the notice about columns was already seen. Role, card link and title are only combined at query time and are not written to uso/.', ['versao', 'sal', 'geracao', 'bytesIds', 'proximoGrupo', 'primeiraCarga', 'ultimaLeitura', 'grupos', 'agentes', 'arquivos', 'n', 'lido', 'tamanho', 'mudado', 'inicio', 'inicioLen', 'meta', 'proj', 'consentido', 'em', 'colunas']),
  ]),
  onde: item('uso.onde', 'Na pasta uso/ de ~/.escritorio-agentes/ (ou de ESCRITORIO_DIR), só nesta máquina.', 'In the uso/ folder of ~/.escritorio-agentes/ (or of ESCRITORIO_DIR), on this machine only.'),
  retencao: item('uso.retencao', 'Por 12 meses; o que for mais antigo é apagado.', 'For 12 months; anything older is deleted.'),
  apagar: item('uso.apagar', 'Apagar o histórico remove a pasta uso/ e retira o consentimento.', 'Deleting the history removes the uso/ folder and revokes the consent.'),
  danificado: item('uso.danificado', 'Se o histórico ficar ilegível, o arquivo danificado e os identificadores dele ficam guardados em uso/ (só o conjunto mais recente, por 30 dias) antes de recomeçar; apagar o remove junto.', 'If the history becomes unreadable, the damaged file and its identifiers are kept in uso/ (only the latest set, for 30 days) before starting over; deleting removes it too.'),
  nunca: item('uso.nunca', 'Nunca: texto de conversa, descrição de agente, comando, caminho de arquivo ou credencial.', 'Never: conversation text, agent description, command, file path or credential.'),
})

// ---------- validação por campo: fora do formato vira null ("sem dado") ----------
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const limpo = (v) => !acharRegras(v, 'segredo').length && !acharRegras(v, 'pessoal').length
const valido = (v, re) => (typeof v === 'string' && re.test(v) && limpo(v) ? v : null)
export const vSessao = (v) => valido(v, UUID)
export const vAgente = (v) => valido(v, /^[A-Za-z0-9_-]{1,64}$/)
export const vModelo = (v) => valido(v, /^(?=.{0,80}$)(?=.*claude)[a-z0-9][a-z0-9.:@[\]-]*$/)
export const vTipo = (v) => valido(v, /^[A-Za-z0-9][A-Za-z0-9_:.-]{0,63}$/)
export const vVelocidade = (v) => (v === 'standard' || v === 'fast' ? v : null)
export const vBranch = (v) => (typeof v === 'string' && !v.includes('..') ? valido(v, /^[\p{L}\p{N}_][\p{L}\p{N}._/#+-]{0,99}$/u) : null)
const vNumero = (v) => (Number.isFinite(v) && v > 0 ? Math.min(Math.floor(v), 1e9) : 0)

// ---------- número do card ----------
const unico = (achados) => { const s = new Set(achados); return s.size === 1 ? [...s][0] : null }
export function cardDaBranch(b) {
  const m = typeof b === 'string' ? /^card\/([1-9]\d{0,5})(?:-.*)?$/.exec(b) : null
  return m ? Number(m[1]) : null
}
export function cardDaDescricao(d) {
  if (typeof d !== 'string') return null
  const re = /(?<![\p{L}\p{N}_#./-])(?:#|card[ \t]+)([1-9]\d{0,5})(?![\p{L}\p{N}_]|[.,/-]\p{N})/giu
  return unico([...d.matchAll(re)].map((m) => Number(m[1])))
}
export function resolverCard(cardBranch, cardDescricao) {
  if (cardBranch !== null && cardDescricao !== null) return cardBranch === cardDescricao ? { card: cardBranch, cardOrigem: 'branch' } : { card: null, cardOrigem: null }
  if (cardBranch !== null) return { card: cardBranch, cardOrigem: 'branch' }
  return cardDescricao !== null ? { card: cardDescricao, cardOrigem: 'descricao' } : { card: null, cardOrigem: null }
}

// ---------- projeto: nome da pasta e caminho normalizado (o caminho nunca é gravado, só o hash) ----------
const CASA = /^(?:\/root|(?:\/mnt)?\/[a-z]\/Users\/[^/]+|[a-z]:\/Users\/[^/]+|\/(?:home|Users)\/[^/]+|\/\/wsl[^/]*\/[^/]+\/(?:root|home\/[^/]+)|\/\/[^/]+\/(?:[^/]+\/)?Users\/[^/]+)$/i
export function caminhoDoProjeto(cwd, casa = os.homedir()) {
  if (typeof cwd !== 'string' || !cwd || cwd.length > 4096 || !/^(?:[A-Za-z]:|[\\/])/.test(cwd)) return null
  // `\\?\C:\x`, `\\?\UNC\servidor\x` e `/cygdrive/c/x` são outras grafias do mesmo caminho
  let p = cwd.replace(/\\/g, '/').replace(/^\/\/[?.]\/(?:UNC\/|(?=[a-z]:))/i, (m) => (/unc/i.test(m) ? '//' : '')).replace(/^\/cygdrive(?=\/[a-z](?:\/|$))/i, '').replace(/(?<=.)\/+$/, '')
  const w = p.indexOf('/.claude/worktrees/')
  if (w >= 0) p = p.slice(0, w) || '/'
  const windows = /^(?:[a-z]:|\/\/)/i.test(p)
  const chave = windows ? p.toLowerCase() : p
  const c = String(casa || '').replace(/\\/g, '/').replace(/\/+$/, '')
  const ehCasa = CASA.test(p) || (!!c && (windows ? c.toLowerCase() : c) === chave)
  const base = p.slice(p.lastIndexOf('/') + 1) || p
  const nome = ehCasa ? '~' : (base.length <= 100 && !/[\u0000-\u001f]/.test(base) && limpo(base) ? base : null)
  return { chave, caminho: p, nome, ehCasa }
}

export function diaLocal(ms) {
  const d = new Date(ms), p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
export function corte(agora) {
  const d = new Date(agora)
  d.setMonth(d.getMonth() - RETENCAO_MESES)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

// Uma linha do transcript -> só os campos permitidos, ou null (sem uso, <synthetic>, inválida).
export function extrair(texto) {
  let o
  try { o = JSON.parse(texto) } catch { return null }
  const m = o && o.type === 'assistant' ? o.message : null
  const u = m && typeof m === 'object' ? m.usage : null
  if (!u || typeof u !== 'object' || m.model === '<synthetic>') return null
  const ts = typeof o.timestamp === 'string' && o.timestamp.length <= 40 ? Date.parse(o.timestamp) : NaN
  if (!Number.isFinite(ts)) return null
  const e = u.cache_creation && typeof u.cache_creation === 'object' ? u.cache_creation : {}
  const e5 = vNumero(e.ephemeral_5m_input_tokens), e1 = vNumero(e.ephemeral_1h_input_tokens)
  const valores = [vNumero(u.input_tokens), vNumero(u.output_tokens), vNumero(u.cache_read_input_tokens), e5, e1, Math.max(0, vNumero(u.cache_creation_input_tokens) - e5 - e1)]
  if (!valores.some((v) => v > 0)) return null
  // Chave de dedupe: message.id + requestId; sem um deles, o outro; sem os dois, o uuid da linha (a cópia de fork/retomada o mantém);
  // sem uuid, instante + modelo + números.
  const txt = (v) => (typeof v === 'string' && v && v.length <= 200 ? v : '')
  const mid = txt(m.id), rid = txt(o.requestId)
  const chave = mid || rid ? `${mid}\u0000${rid}` : txt(o.uuid) ? 'u' + o.uuid : `t${ts}|${vModelo(m.model)}|${valores.join(',')}`
  return { ts, valores, chave, modelo: vModelo(m.model), speed: vVelocidade(u.speed), branch: vBranch(o.gitBranch), cwd: o.cwd, agenteNaLinha: o.isSidechain === true ? vAgente(o.agentId) : null, sidechain: o.isSidechain === true }
}

// ---------- disco ----------
export const pastaUso = (dados) => path.join(dados, 'uso')
export function temConsentimento(dir, fs = fsReal) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'consentimento.json'), 'utf8')).consentido === true } catch { return false }
}
// gravados pela thread principal: o worker não os apaga na faxina, senão some um arquivo que está sendo gravado agora (#493)
const TMP_DO_SERVIDOR = new Set(['consentimento.json.tmp', 'colunas.json.tmp'])
function gravarAtomico(fs, arq, texto) {
  const tmp = arq + '.tmp'
  const fd = fs.openSync(tmp, 'w', 0o600)
  try { fs.writeSync(fd, texto); fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
  fs.renameSync(tmp, arq)
}
function criarPasta(fs, dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (process.platform !== 'win32') { try { fs.chmodSync(dir, 0o700) } catch {} }
}
// #493: `colunas: true` = a pessoa já sabe que as trocas de coluna são guardadas (leu na permissão ou viu o aviso do painel).
export function gravarConsentimento(dir, fs = fsReal) {
  criarPasta(fs, dir)
  gravarAtomico(fs, path.join(dir, 'consentimento.json'), JSON.stringify({ versao: VERSAO, consentido: true, em: new Date().toISOString(), colunas: true }))
}
function lerConsentimento(dir, fs = fsReal) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'consentimento.json'), 'utf8')) } catch { return null }
}

// ---------- coletor ----------
const chaveGrupo = (g) => JSON.stringify([g.dia, g.sessao, g.agente, g.sub, g.projetoId, g.branch, g.modelo, g.speed, g.acima100k])
const estadoNovo = () => ({ versao: VERSAO, sal: crypto.randomBytes(16).toString('hex'), geracao: 0, bytesIds: 0, proximoGrupo: 1, primeiraCarga: false, ultimaLeitura: null, grupos: [], agentes: {}, arquivos: {} })
const erroUso = (tipo) => Object.assign(new Error(tipo), { tipoUso: tipo })

export function criarColetor({ claudeDir, dir, fs = fsReal, agora = () => Date.now(), casa = os.homedir(), bloco = 1024 * 1024, checkpointBytes = 32 * 1024 * 1024, pausar = async () => {}, aoProgresso = () => {} }) {
  let est = null // estado em memória
  let porN = new Map(), porChave = new Map()
  let ids = null // { mapa, buf, n, sujos }: só durante a leitura
  let cacheInstantes = null // { chave, porGrupo }: a consulta de tarefas não relê o log a cada filtro
  const arqEstado = path.join(dir, 'estado.json')
  const arqIds = (g) => path.join(dir, `ids-${g}.bin`)
  const hash = (s, len) => crypto.createHash('sha256').update(est.sal).update('\u0000').update(s).digest('hex').slice(0, len)

  function esquecer() { est = null; porN = new Map(); porChave = new Map(); ids = null; cacheInstantes = null }

  function carregar() {
    if (est) return
    let texto = null
    try { texto = fs.readFileSync(arqEstado, 'utf8') } catch (e) { if (e.code !== 'ENOENT') throw erroUso('leitura') }
    let lido = null
    if (texto !== null) {
      try { lido = JSON.parse(texto) } catch {}
      if (lido && lido.versao > VERSAO) throw erroUso('versao') // não sobrescreve formato mais novo
      const ok = lido && lido.versao === VERSAO && typeof lido.sal === 'string' && Array.isArray(lido.grupos) && lido.grupos.every((g) => g && typeof g === 'object') && lido.agentes && lido.arquivos
      if (!ok) { lido = null; guardarDanificado() } // recomeça do zero sem sobrescrever o que havia
    }
    est = lido || estadoNovo()
    porN = new Map(est.grupos.map((g) => [g.n, g]))
    porChave = new Map(est.grupos.map((g) => [chaveGrupo(g), g]))
  }

  // ---- conjunto danificado (estado ilegível + os ids dele): fica só o mais recente, por 30 dias; "apagar" leva junto ----
  const DANIFICADO = /^(?:estado-danificado-(\d+)\.json|ids-danificado-(\d+)-\d+\.bin)$/
  const danificados = () => entradas(dir).map((e) => ({ nome: e.name, m: DANIFICADO.exec(e.name) })).filter((e) => e.m).map((e) => ({ nome: e.nome, n: Number(e.m[1] ?? e.m[2]), estado: e.m[1] !== undefined }))
  const remover = (nome) => { try { fs.unlinkSync(path.join(dir, nome)) } catch {} }
  function guardarDanificado() {
    // n só avança quando o estado do conjunto já foi renomeado: uma queda no meio completa o mesmo conjunto
    const n = 1 + Math.max(0, ...danificados().filter((d) => d.estado).map((d) => d.n))
    try {
      // os ids primeiro e o estado por último: se algo falhar, o estado ilegível continua ali e nada é sobrescrito
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const g = /^ids-(\d+)\.bin$/.exec(e.name)
        if (g) fs.renameSync(path.join(dir, e.name), path.join(dir, `ids-danificado-${n}-${g[1]}.bin`))
      }
      fs.renameSync(arqEstado, path.join(dir, `estado-danificado-${n}.json`))
    } catch { throw erroUso('gravacao') }
    const t = new Date(agora())
    for (const d of danificados()) {
      if (d.n !== n) remover(d.nome)
      else { try { fs.utimesSync(path.join(dir, d.nome), t, t) } catch {} } // os 30 dias contam de agora
    }
  }
  function vencerDanificado(limite) {
    const todos = danificados()
    if (todos.length && todos.every((d) => !(info(path.join(dir, d.nome))?.mtimeMs >= limite))) for (const d of todos) remover(d.nome)
  }

  // ---- ids vistos: registros de 48 bytes; o log só vale até est.bytesIds (o resto é de uma gravação interrompida) ----
  function carregarIds() {
    if (ids) return
    let log = Buffer.alloc(0)
    try { log = fs.readFileSync(arqIds(est.geracao)) } catch {}
    const total = Math.floor(Math.min(log.length, est.bytesIds) / REGISTRO)
    est.bytesIds = total * REGISTRO
    ids = { mapa: new Map(), buf: Buffer.alloc(Math.max(1024, total + 1024) * REGISTRO), n: 0, sujos: new Set() }
    for (let i = 0; i < total; i++) {
      const k = log.toString('latin1', i * REGISTRO, i * REGISTRO + 12)
      let j = ids.mapa.get(k)
      if (j === undefined) { j = ids.n++; ids.mapa.set(k, j) }
      log.copy(ids.buf, j * REGISTRO, i * REGISTRO, (i + 1) * REGISTRO)
    }
  }
  function novoRegistro(k) {
    if ((ids.n + 1) * REGISTRO > ids.buf.length) { const b = Buffer.alloc(ids.buf.length * 2); ids.buf.copy(b); ids.buf = b }
    const j = ids.n++
    ids.mapa.set(k, j)
    ids.buf.write(k, j * REGISTRO, 12, 'latin1')
    return j
  }

  function somar(g, valores, sinal) {
    g.respostas += sinal
    CAMPOS_TOKENS.forEach((c, i) => { g[c] += sinal * valores[i] })
  }
  function grupoDe(d) {
    const k = chaveGrupo(d)
    let g = porChave.get(k)
    if (!g) {
      g = { n: est.proximoGrupo++, ...d, respostas: 0, ...Object.fromEntries(CAMPOS_TOKENS.map((c) => [c, 0])), primeiro: null, ultimo: null, cardBranch: cardDaBranch(d.branch), cardDescricao: null, card: null, cardOrigem: null }
      porChave.set(k, g); porN.set(g.n, g)
    }
    return g
  }
  function tirarGrupoVazio(g) {
    if (g.respostas <= 0) { porN.delete(g.n); porChave.delete(chaveGrupo(g)) }
  }

  // Resposta repetida: os números são o maior de cada campo; a atribuição é a menor de (sub depois do principal, sessão, agente,
  // instante, chave do grupo), o que não depende da ordem em que os arquivos são lidos.
  const ordem = (g, ts) => [g.sub ? 1 : 0, g.sessao || '~', g.agente || '', ts, chaveGrupo({ ...g, acima100k: false })]
  const antes = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false }

  function contar(linha, dims) {
    const k = Buffer.from(hash(linha.chave, 24), 'hex').toString('latin1')
    let j = ids.mapa.get(k)
    const velho = j === undefined ? null : porN.get(ids.buf.readUInt32LE(j * REGISTRO + 12))
    if (j !== undefined && !velho) return // grupo já saiu pela retenção
    let valores = linha.valores, ts = linha.ts, d = dims
    if (velho) {
      const o = j * REGISTRO
      const vals = CAMPOS_TOKENS.map((_, i) => ids.buf.readUInt32LE(o + 24 + i * 4))
      const tsVelho = ids.buf.readDoubleLE(o + 16)
      valores = vals.map((v, i) => Math.max(v, linha.valores[i]))
      // o total da escrita de cache pode chegar antes do detalhe por prazo: não somar o mesmo duas vezes
      const total = Math.max(vals[3] + vals[4] + vals[5], linha.valores[3] + linha.valores[4] + linha.valores[5])
      valores[5] = Math.max(0, total - valores[3] - valores[4])
      if (!antes(ordem(dims, linha.ts), ordem(velho, tsVelho))) { d = velho; ts = tsVelho }
      somar(velho, vals, -1)
    }
    const prompt = valores[0] + valores[2] + valores[3] + valores[4] + valores[5]
    const g = grupoDe({ dia: diaLocal(ts), sessao: d.sessao, agente: d.agente, sub: d.sub, projetoId: d.projetoId, projeto: d.projeto, branch: d.branch, modelo: d.modelo, speed: d.speed, acima100k: prompt > TOPO_100K })
    somar(g, valores, 1)
    const iso = new Date(ts).toISOString()
    if (!g.primeiro || iso < g.primeiro) g.primeiro = iso
    if (!g.ultimo || iso > g.ultimo) g.ultimo = iso
    if (velho && velho !== g) tirarGrupoVazio(velho)
    if (j === undefined) j = novoRegistro(k)
    const o = j * REGISTRO
    const reg = Buffer.alloc(REGISTRO - 12)
    reg.writeUInt32LE(g.n, 0); reg.writeDoubleLE(ts, 4)
    valores.forEach((v, i) => reg.writeUInt32LE(v, 12 + i * 4))
    if (reg.equals(ids.buf.subarray(o + 12, o + REGISTRO))) return
    reg.copy(ids.buf, o + 12)
    ids.sujos.add(j)
  }

  // ---- gravação: primeiro os ids (fsync), depois estado.json por rename, que é o ponto de confirmação ----
  function confirmar(compactar) {
    if (!temConsentimento(dir, fs)) throw erroUso('sem-consentimento')
    for (const g of porN.values()) {
      g.cardDescricao = g.sub ? (est.agentes[`${g.sessao}|${g.agente}`]?.cardDescricao ?? null) : null
      Object.assign(g, resolverCard(g.cardBranch, g.cardDescricao))
    }
    est.grupos = [...porN.values()]
    try {
      criarPasta(fs, dir)
      if (ids && (compactar || est.bytesIds + ids.sujos.size * REGISTRO > ids.n * REGISTRO * 2 + 1024 * 1024)) {
        const vivos = Buffer.alloc(ids.n * REGISTRO)
        let n = 0
        const mapa = new Map()
        for (const [k, j] of ids.mapa) {
          if (!porN.has(ids.buf.readUInt32LE(j * REGISTRO + 12))) continue
          ids.buf.copy(vivos, n * REGISTRO, j * REGISTRO, (j + 1) * REGISTRO)
          mapa.set(k, n++)
        }
        const fd = fs.openSync(arqIds(est.geracao + 1), 'w', 0o600)
        try { if (n) fs.writeSync(fd, vivos, 0, n * REGISTRO, 0); fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
        est.geracao++; est.bytesIds = n * REGISTRO
        ids.buf = Buffer.alloc(Math.max(1024, n + 1024) * REGISTRO); vivos.copy(ids.buf, 0, 0, n * REGISTRO)
        ids.mapa = mapa; ids.n = n; ids.sujos.clear()
      } else if (ids && ids.sujos.size) {
        const novos = Buffer.alloc(ids.sujos.size * REGISTRO)
        let n = 0
        for (const j of ids.sujos) ids.buf.copy(novos, n++ * REGISTRO, j * REGISTRO, (j + 1) * REGISTRO)
        const arq = arqIds(est.geracao)
        const fd = fs.openSync(arq, fs.existsSync(arq) ? 'r+' : 'w', 0o600)
        try { fs.writeSync(fd, novos, 0, novos.length, est.bytesIds); fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
        est.bytesIds += novos.length
        ids.sujos.clear()
      }
      gravarAtomico(fs, arqEstado, JSON.stringify(est))
      // sobras de compactação ou de gravação interrompida
      for (const e of entradas(dir)) if ((/^ids-\d+\.bin$/.test(e.name) && e.name !== `ids-${est.geracao}.bin`) || (e.name.endsWith('.tmp') && !TMP_DO_SERVIDOR.has(e.name))) { try { fs.unlinkSync(path.join(dir, e.name)) } catch {} }
    } catch { throw erroUso('gravacao') }
  }

  // ---- listagem: só lstat/readdir; link simbólico e junção não são seguidos ----
  function entradas(p) {
    try { return fs.readdirSync(p, { withFileTypes: true }) } catch { return [] }
  }
  function info(p) {
    try { const s = fs.lstatSync(p); return s.isSymbolicLink() ? null : s } catch { return null }
  }
  function listar() {
    const raiz = path.join(claudeDir, 'projects')
    const principais = [], subs = []
    const arquivo = (lista, abs, sessao, agente) => {
      const s = info(abs)
      if (s && s.isFile()) lista.push({ abs, rel: path.relative(raiz, abs).split(path.sep).join('/'), tamanho: s.size, mudado: s.mtimeMs, sessao: vSessao(sessao), agente: agente === null ? null : vAgente(agente), sub: agente !== null })
    }
    const descer = (p, sessao, nivel) => {
      for (const e of entradas(p)) {
        const abs = path.join(p, e.name)
        if (e.isDirectory()) { if (nivel < 3) descer(abs, sessao, nivel + 1) }
        else if (e.isFile() && /^agent-.+\.jsonl$/.test(e.name)) arquivo(subs, abs, sessao, e.name.slice(6, -6))
      }
    }
    for (const proj of entradas(raiz)) {
      if (!proj.isDirectory()) continue
      const base = path.join(raiz, proj.name)
      for (const e of entradas(base)) {
        if (e.isFile() && e.name.endsWith('.jsonl')) arquivo(principais, path.join(base, e.name), e.name.slice(0, -6), null)
        else if (e.isDirectory()) {
          const pasta = path.join(base, e.name, 'subagents')
          if (info(pasta)?.isDirectory()) descer(pasta, e.name, 0)
        }
      }
    }
    const porRel = (a, b) => (a.rel < b.rel ? -1 : 1)
    return [...principais.sort(porRel), ...subs.sort(porRel)]
  }

  // .meta.json novo ou alterado: atualiza a tabela de agentes; o card entra em todos os grupos do agente sem recontar tokens.
  // A descrição vira só o número aqui mesmo e não sai desta função.
  function lerMeta(a) {
    const abs = a.abs.replace(/\.jsonl$/, '.meta.json')
    const s = info(abs)
    if (!s || !s.isFile() || s.size > META_MAX) return null
    return { carimbo: `${s.mtimeMs}:${s.size}`, abs }
  }
  function aplicarMeta(a, meta) {
    let o
    try { o = JSON.parse(fs.readFileSync(meta.abs, 'utf8')) } catch { return false } // tenta de novo na próxima
    if (!o || typeof o !== 'object') return false
    est.agentes[`${a.sessao}|${a.agente}`] = { sessao: a.sessao, agente: a.agente, tipo: vTipo(o.agentType), agentePai: vAgente(o.parentAgentId), cardDescricao: cardDaDescricao(o.description) }
    return true
  }

  function impressao(fd, len) {
    const b = Buffer.alloc(len)
    const n = fs.readSync(fd, b, 0, len, 0)
    return hash(b.subarray(0, n).toString('latin1'), 24)
  }

  function projetoDaLinha(cwd, arq, memo) {
    if (typeof cwd !== 'string') return { projetoId: null, projeto: null }
    const chave = `${arq.proj || ''}\u0000${cwd}`
    let r = memo.get(chave)
    if (r) return r
    const p = caminhoDoProjeto(cwd, casa)
    if (!p) return { projetoId: null, projeto: null }
    r = { projetoId: hash(p.chave, 16), projeto: p.nome }
    if (!arq.proj) { if (!p.ehCasa) arq.proj = r.projetoId }
    else {
      // `cd` para uma subpasta continua sendo o projeto em que o arquivo começou
      for (let c = p.caminho; c.includes('/'); c = c.slice(0, c.lastIndexOf('/'))) {
        const q = caminhoDoProjeto(c, casa)
        if (q && hash(q.chave, 16) === arq.proj) { r = { projetoId: arq.proj, projeto: q.nome }; break }
      }
    }
    if (memo.size < 1000) memo.set(chave, r)
    return r
  }

  async function lerArquivo(a, ch, limite, prog) {
    const fd = fs.openSync(a.abs, 'r')
    try {
      let arq = est.arquivos[ch]
      if (arq && (a.tamanho < arq.lido || (arq.inicioLen && impressao(fd, arq.inicioLen) !== arq.inicio))) arq = null // truncado ou reescrito
      if (!arq) arq = { lido: 0, tamanho: 0, mudado: 0, inicio: '', inicioLen: 0 }
      est.arquivos[ch] = arq
      prog.bytes.lidos += arq.lido
      const memo = new Map()
      const carimbar = () => {
        const len = Math.min(INICIO_IMPRESSAO, arq.lido)
        if (len !== arq.inicioLen) { arq.inicio = len ? impressao(fd, len) : ''; arq.inicioLen = len }
      }
      let pos = arq.lido, sobra = [], tamSobra = 0, pulando = false
      while (pos < a.tamanho) {
        const b = Buffer.allocUnsafe(Math.min(bloco, a.tamanho - pos))
        const n = fs.readSync(fd, b, 0, b.length, pos)
        if (n <= 0) break
        let ini = 0
        for (let nl; (nl = b.indexOf(10, ini)) >= 0 && nl < n; ini = nl + 1) {
          if (!pulando && tamSobra + nl - ini <= LINHA_MAX) {
            const l = tamSobra ? Buffer.concat([...sobra, b.subarray(ini, nl)]) : b.subarray(ini, nl)
            // filtro barato por bytes antes do JSON.parse
            if (l.includes('"usage"') && l.includes('"assistant"')) {
              const x = extrair(l.toString('utf8'))
              if (x && x.ts >= limite) {
                const sub = a.sub || x.sidechain
                contar(x, { sessao: a.sessao, agente: a.sub ? a.agente : x.agenteNaLinha, sub, ...projetoDaLinha(x.cwd, arq, memo), branch: x.branch, modelo: x.modelo, speed: x.speed })
              }
            }
          }
          sobra = []; tamSobra = 0; pulando = false
          arq.lido = pos + nl + 1
        }
        if (ini < n) {
          if (!pulando && tamSobra + n - ini <= LINHA_MAX) { sobra.push(Buffer.from(b.subarray(ini, n))); tamSobra += n - ini }
          else { pulando = true; sobra = []; tamSobra = 0 }
        }
        pos += n
        prog.bytes.lidos += n
        prog.desdeConfirmacao += n
        if (prog.desdeConfirmacao >= checkpointBytes) { carimbar(); confirmar(false); prog.desdeConfirmacao = 0 }
        aoProgresso(prog)
        await pausar()
      }
      carimbar()
      arq.tamanho = a.tamanho; arq.mudado = a.mudado // só agora: interrompido no meio, o arquivo é aberto de novo
    } finally { fs.closeSync(fd) }
  }

  async function ler() {
    if (!temConsentimento(dir, fs)) return { consentido: false }
    try {
      carregar()
      const limite = corte(agora())
      vencerDanificado(agora() - DANIFICADO_DIAS * 86400000)
      const arquivos = listar().filter((a) => a.mudado >= limite)
      const vistos = new Set()
      const prog = { arquivos: { lidos: 0, total: arquivos.length }, bytes: { lidos: 0, total: arquivos.reduce((s, a) => s + a.tamanho, 0) }, desdeConfirmacao: 0 }
      const pendentes = []
      let metaMudou = false
      for (const a of arquivos) {
        const ch = hash(a.rel, 24)
        vistos.add(ch)
        const arq = est.arquivos[ch]
        const meta = a.sub ? lerMeta(a) : null
        if (meta && meta.carimbo !== arq?.meta) pendentes.push({ a, ch, meta, abrir: !arq || arq.tamanho !== a.tamanho || arq.mudado !== a.mudado })
        else if (!arq || arq.tamanho !== a.tamanho || arq.mudado !== a.mudado) pendentes.push({ a, ch, meta: null, abrir: true })
        else { prog.arquivos.lidos++; prog.bytes.lidos += a.tamanho }
      }
      const diaCorte = diaLocal(limite)
      let vencidos = 0
      for (const g of [...porN.values()]) if (g.dia < diaCorte) { porN.delete(g.n); porChave.delete(chaveGrupo(g)); vencidos++ }
      aoProgresso(prog)
      if (pendentes.some((p) => p.abrir) || vencidos) carregarIds()
      for (const p of pendentes) {
        if (p.meta && aplicarMeta(p.a, p.meta)) metaMudou = true
        if (p.abrir) {
          try { await lerArquivo(p.a, p.ch, limite, prog) } catch (e) { if (e.tipoUso) throw e /* arquivo que não abre: pula */ }
        } else prog.bytes.lidos += p.a.tamanho
        if (p.meta && est.arquivos[p.ch]) est.arquivos[p.ch].meta = p.meta.carimbo
        prog.arquivos.lidos++
        aoProgresso(prog)
        await pausar()
      }
      // Transcript apagado pelo Claude: o agregado e os ids ficam; só o controle do arquivo sai.
      let sumiram = 0
      for (const ch of Object.keys(est.arquivos)) if (!vistos.has(ch)) { delete est.arquivos[ch]; sumiram++ }
      const primeira = !est.primeiraCarga
      est.primeiraCarga = true
      est.ultimaLeitura = new Date(agora()).toISOString()
      if (pendentes.length || vencidos || sumiram || metaMudou || primeira) {
        const usados = new Set([...porN.values()].filter((g) => g.sub).map((g) => `${g.sessao}|${g.agente}`))
        const temArquivo = new Set(arquivos.filter((a) => a.sub).map((a) => `${a.sessao}|${a.agente}`))
        for (const k of Object.keys(est.agentes)) if (!usados.has(k) && !temArquivo.has(k)) delete est.agentes[k]
        confirmar(vencidos > 0)
      }
      ids = null
      return { consentido: true, progresso: { arquivos: prog.arquivos, bytes: prog.bytes }, ultimaLeitura: est.ultimaLeitura }
    } catch (e) {
      esquecer() // a memória pode estar à frente do disco: recarrega na próxima
      throw e.tipoUso ? e : erroUso('leitura')
    }
  }

  function resumo(q = {}) {
    if (!temConsentimento(dir, fs)) return resumir([], {}, q, agora())
    carregar()
    return resumir([...porN.values()], est.agentes, q, agora())
  }

  // Instantes por grupo, dos registros de 48 bytes. Só leitura: não toca est nem ids (o registro posterior da mesma chave substitui).
  function instantes() {
    const porGrupo = new Map()
    const juntar = (buf, o) => {
      const n = buf.readUInt32LE(o + 12)
      if (!porN.has(n)) return
      let l = porGrupo.get(n)
      if (!l) porGrupo.set(n, l = [])
      l.push(buf.readDoubleLE(o + 16))
    }
    if (ids) { // leitura em curso: a memória está à frente do disco, como o agregado
      for (let j = 0; j < ids.n; j++) juntar(ids.buf, j * REGISTRO)
      return porGrupo
    }
    const chave = `${est.geracao}:${est.bytesIds}:${est.ultimaLeitura}`
    if (cacheInstantes?.chave === chave) return cacheInstantes.porGrupo
    let log = Buffer.alloc(0)
    try { log = fs.readFileSync(arqIds(est.geracao)) } catch {}
    const ultimos = new Map()
    for (let o = 0; o + REGISTRO <= Math.min(log.length, est.bytesIds); o += REGISTRO) ultimos.set(log.toString('latin1', o, o + 12), o)
    for (const o of ultimos.values()) juntar(log, o)
    cacheInstantes = { chave, porGrupo }
    return porGrupo
  }

  // O id do projeto é calculado aqui porque o sal só existe aqui; o caminho não vai para a resposta nem para o disco.
  const idsDosCaminhos = (caminhos) => caminhos.map((c) => caminhoDoProjeto(c, casa)).filter(Boolean).map((p) => hash(p.chave, 16))
  function projetosDe(caminhos) { // #493
    if (!temConsentimento(dir, fs)) return []
    carregar()
    return idsDosCaminhos(caminhos)
  }
  function tarefas(q = {}, contexto = {}) {
    if (!temConsentimento(dir, fs)) return montarTarefas(new Map(), [], {}, {}, q, agora())
    carregar()
    const quadros = (contexto.quadros || []).map(({ caminhos, ...quadro }) => ({ ...quadro, projetos: idsDosCaminhos(caminhos) }))
    return montarTarefas(instantes(), [...porN.values()], est.agentes, { ...contexto, quadros }, q, agora())
  }

  return { ler, resumo, tarefas, projetosDe, carregar, esquecer, primeiraCarga: () => !!est?.primeiraCarga, ultimaLeitura: () => est?.ultimaLeitura ?? null }
}

// ---------- resumo (período, filtro por projeto e agrupamento, com teto de linhas) ----------
export const DIMENSOES = Object.freeze({
  dia: ['dia'], sessao: ['sessao'], agente: ['sessao', 'agente', 'sub', 'tipo', 'agentePai'], projeto: ['projetoId', 'projeto'],
  branch: ['branch'], modelo: ['modelo'], speed: ['speed'], acima100k: ['acima100k'], card: ['card', 'cardOrigem'],
})
export function resumir(grupos, agentes, { de = null, ate = null, projeto = null, por = null, limite = PADRAO_LINHAS } = {}, agora = Date.now()) {
  const piso = diaLocal(corte(agora))
  const dims = (por && por.length ? por : Object.keys(DIMENSOES)).filter((d) => Object.hasOwn(DIMENSOES, d))
  const campos = [...new Set(dims.flatMap((d) => DIMENSOES[d])), ...(por && por.length ? [] : ['cardBranch', 'cardDescricao'])]
  const zeros = () => ({ respostas: 0, ...Object.fromEntries(CAMPOS_TOKENS.map((c) => [c, 0])) })
  const totais = zeros(), linhas = new Map(), projetos = new Map()
  for (const g of grupos) {
    if (g.dia < piso) continue
    if (g.projetoId) projetos.set(g.projetoId, g.projeto)
    if ((de && g.dia < de) || (ate && g.dia > ate) || (projeto && g.projetoId !== projeto)) continue
    const ag = g.sub ? agentes[`${g.sessao}|${g.agente}`] : null
    const v = { ...g, tipo: g.sub ? (ag?.tipo ?? null) : 'principal', agentePai: ag?.agentePai ?? null }
    const k = JSON.stringify(campos.map((c) => v[c] ?? null))
    let l = linhas.get(k)
    if (!l) { l = { ...Object.fromEntries(campos.map((c) => [c, v[c] ?? null])), ...zeros(), primeiro: g.primeiro, ultimo: g.ultimo }; linhas.set(k, l) }
    for (const c of ['respostas', ...CAMPOS_TOKENS]) { l[c] += g[c]; totais[c] += g[c] }
    if (g.primeiro < l.primeiro) l.primeiro = g.primeiro
    if (g.ultimo > l.ultimo) l.ultimo = g.ultimo
  }
  const teto = Math.min(TETO_LINHAS, Math.max(1, Math.floor(Number(limite)) || PADRAO_LINHAS))
  const todas = [...linhas.values()].sort((a, b) => (a.ultimo < b.ultimo ? 1 : a.ultimo > b.ultimo ? -1 : b.saida - a.saida))
  return { por: dims, totais, projetos: [...projetos].map(([id, nome]) => ({ id, nome })), linhas: todas.slice(0, teto), totalLinhas: todas.length, cortado: todas.length > teto }
}

// ---------- tarefas (#489): atribuição, papéis e tempos calculados na consulta; nada disto é gravado ----------
const ehGestao = (tipo) => !!tipo && TIPOS_DE_GESTAO.has(tipo.toLowerCase().split(':').pop().replace(/^office-/, ''))
const proprio = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : null)
const NUMEROS = ['respostas', ...CAMPOS_TOKENS]
const semTokens = () => Object.fromEntries(NUMEROS.map((c) => [c, 0]))
const somarEm = (destino, v) => { for (const c of NUMEROS) destino[c] += v[c] }
function somarConsumo(mapa, v) {
  const k = JSON.stringify([v.papel, v.modelo, v.speed, v.acima100k])
  let c = mapa.get(k)
  if (!c) mapa.set(k, c = { papel: v.papel, modelo: v.modelo, speed: v.speed, acima100k: v.acima100k, ...semTokens() })
  somarEm(c, v)
}
// Projeto -> quadro conhecido. Duas chaves do escritório no mesmo projeto se somam; o quadro com GitHub Project vence.
function quadrosPorProjeto(quadros = []) {
  const mapa = new Map()
  for (const q of [...quadros].sort((a, b) => Number(b.github) - Number(a.github))) {
    for (const id of new Set(q.projetos)) {
      let p = mapa.get(id)
      if (!p) mapa.set(id, p = { github: false, cards: new Map(), vinculos: new Map(), multiplos: new Set() })
      p.github ||= q.github
      for (const c of q.cards) if (!p.cards.has(c.numero)) p.cards.set(c.numero, c)
      for (const [sid, n] of Object.entries(q.vinculos)) if (!p.vinculos.has(sid)) { p.vinculos.set(sid, n); if (q.multiplos?.[sid]) p.multiplos.add(sid) }
    }
  }
  return mapa
}
function tarefaDoGrupo(g, ag, quadro, papelSessao, titulos) {
  let daBranch = g.cardBranch
  if (daBranch === null) { const n = branchCardNumber(g.branch); if (n !== null && quadro?.cards.has(n)) daBranch = n }
  const daDescricao = g.sub ? (ag?.cardDescricao ?? g.cardDescricao) : null
  const base = { projetoId: g.projetoId, card: null, titulo: null, branch: null, sessao: null, estado: null }
  const nova = (tipo, sufixo, extra) => ({ id: `${g.projetoId || '-'}:${sufixo}`, tipo, ...base, ...extra })
  if (daBranch !== null && daDescricao !== null && daBranch !== daDescricao) return nova('nao-atribuido', 'nao-atribuido')
  const card = daBranch ?? daDescricao ?? quadro?.vinculos.get(g.sessao) ?? null
  if (card !== null) {
    const c = quadro?.cards.get(card)
    // #559: sessão com vários cards e sem pista de branch nem de descrição: vai ao vinculado mais recente, marcado como estimativa
    const estimativa = daBranch === null && daDescricao === null && quadro.multiplos.has(g.sessao)
    return nova('card', `card:${card}`, { card, titulo: c?.titulo ?? null, estado: c?.coluna ?? null, ...(estimativa ? { estimativa } : {}) })
  }
  if (papelSessao || (g.sub && ehGestao(ag?.tipo))) return nova('gestao', 'gestao')
  if (quadro?.github) return nova('nao-atribuido', 'nao-atribuido')
  if (g.branch && g.branch !== 'HEAD') return nova('branch', `branch:${g.branch}`, { branch: g.branch })
  return nova('sessao', `sessao:${g.sessao}`, { sessao: g.sessao, titulo: proprio(titulos, g.sessao) })
}
function tempoAtivo(instantes) {
  instantes.sort((a, b) => a - b)
  let total = 0
  for (let i = 1; i < instantes.length; i++) if (instantes[i] - instantes[i - 1] <= PAUSA_MAX_MS) total += instantes[i] - instantes[i - 1]
  return total
}

// Teto de linhas de uma resposta; a rota de tarefas usa o mesmo para cortar depois do custo (#490).
export const tetoDeLinhas = (limite) => Math.min(TETO_LINHAS, Math.max(1, Math.floor(Number(limite)) || PADRAO_LINHAS))

// registros: Map(número do grupo -> instantes). contexto: { quadros: [{ projetos, github, cards, vinculos }], papeis, titulos }.
export function montarTarefas(registros, grupos, agentes, contexto = {}, { de = null, ate = null, projeto = null, papel = null, modelo = null, card = null, estado = null, tarefa = null, limite = PADRAO_LINHAS } = {}, agora = Date.now()) {
  const piso = diaLocal(corte(agora))
  const porProjeto = quadrosPorProjeto(contexto.quadros)
  const tarefas = new Map(), totais = semTokens(), dias = new Map() // #491: consumo por dia, com os mesmos filtros e sem o corte
  const opcoes = { projetos: new Map(), papeis: new Set(), modelos: new Set(), cards: new Map(), estados: new Set() }
  const escolhido = (filtro, nulo, valor) => filtro === null || (filtro === nulo ? valor === null : valor === filtro)
  for (const g of grupos) {
    if (g.dia < piso || (de && g.dia < de) || (ate && g.dia > ate)) continue
    const ag = g.sub ? agentes[`${g.sessao}|${g.agente}`] : null
    const papelSessao = proprio(contexto.papeis, g.sessao)
    const t = tarefaDoGrupo(g, ag, porProjeto.get(g.projetoId), papelSessao, contexto.titulos)
    const seuPapel = g.sub ? (ag?.tipo ?? null) : (papelSessao ?? 'principal')
    if (g.projetoId) opcoes.projetos.set(g.projetoId, g.projeto)
    opcoes.papeis.add(seuPapel); opcoes.modelos.add(g.modelo); opcoes.estados.add(t.estado)
    if (t.card !== null) opcoes.cards.set(t.id, { projetoId: t.projetoId, card: t.card, titulo: t.titulo })
    if ((projeto && g.projetoId !== projeto) || !escolhido(papel, 'sem-papel', seuPapel) || !escolhido(modelo, 'sem-modelo', g.modelo) || !escolhido(estado, 'sem-estado', t.estado)) continue
    if (card !== null && !(card === 'gestao' || card === 'nao-atribuido' ? t.tipo === card : t.card === Number(card))) continue
    if (tarefa !== null && t.id !== tarefa) continue // #491: só igualdade
    let a = tarefas.get(t.id)
    if (!a) tarefas.set(t.id, a = { ...t, projeto: null, papeis: new Set(), modelos: new Set(), sessoes: new Set(), agentes: new Set(), ...semTokens(), consumo: new Map(), primeiro: g.primeiro, ultimo: g.ultimo, instantes: [] })
    a.projeto ??= g.projeto
    if (t.estimativa) a.estimativa = true // basta um grupo estimado para a linha inteira ser estimativa
    a.papeis.add(seuPapel); a.modelos.add(g.modelo); a.sessoes.add(g.sessao); a.agentes.add(`${g.sessao}|${g.agente}|${g.sub}`)
    somarEm(a, g); somarEm(totais, g)
    somarConsumo(a.consumo, { ...g, papel: seuPapel })
    let d = dias.get(g.dia)
    if (!d) dias.set(g.dia, d = new Map())
    somarConsumo(d, { ...g, papel: seuPapel })
    if (g.primeiro < a.primeiro) a.primeiro = g.primeiro
    if (g.ultimo > a.ultimo) a.ultimo = g.ultimo
    for (const ts of registros.get(g.n) || []) a.instantes.push(ts)
  }
  const parte = () => ({ n: 0, comAtivo: 0, ativoMs: 0, comCorrido: 0, corridoMs: 0, ...semTokens(), consumo: new Map() })
  const resumo = { tarefas: parte(), gestao: parte(), naoAtribuido: parte() }
  const todas = [...tarefas.values()].map(({ instantes, sessoes, agentes: quem, papeis, modelos, consumo, ...t }) => {
    const completos = instantes.length >= t.respostas
    const ativo = completos ? tempoAtivo(instantes) : null // também ordena os instantes
    // os do grupo ficam velhos quando uma resposta passa a outra sessão: com todos os instantes, valem eles
    if (completos && instantes.length) { t.primeiro = new Date(instantes[0]).toISOString(); t.ultimo = new Date(instantes[instantes.length - 1]).toISOString() }
    const ativoMs = t.respostas < 2 ? null : ativo
    const corridoMs = t.respostas < 2 ? null : Date.parse(t.ultimo) - Date.parse(t.primeiro)
    const r = resumo[t.tipo === 'gestao' ? 'gestao' : t.tipo === 'nao-atribuido' ? 'naoAtribuido' : 'tarefas']
    r.n++
    if (ativoMs !== null) { r.comAtivo++; r.ativoMs += ativoMs }
    if (corridoMs !== null) { r.comCorrido++; r.corridoMs += corridoMs }
    somarEm(r, t)
    for (const c of consumo.values()) somarConsumo(r.consumo, c)
    return { ...t, papeis: [...papeis], modelos: [...modelos], sessoes: sessoes.size, agentes: quem.size, consumo: [...consumo.values()], corridoMs, ativoMs }
  }).sort((a, b) => (a.ultimo < b.ultimo ? 1 : a.ultimo > b.ultimo ? -1 : b.saida - a.saida))
  for (const r of Object.values(resumo)) r.consumo = [...r.consumo.values()]
  const teto = limite === Infinity ? limite : tetoDeLinhas(limite) // Infinity: a rota corta depois do custo
  return {
    de, ate, tarefas: todas.slice(0, teto), totais, resumo,
    dias: [...dias].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([dia, consumo]) => ({ dia, consumo: [...consumo.values()] })),
    opcoes: { projetos: [...opcoes.projetos].map(([id, nome]) => ({ id, nome })), papeis: [...opcoes.papeis], modelos: [...opcoes.modelos], cards: [...opcoes.cards.values()], estados: [...opcoes.estados] },
    totalTarefas: todas.length, cortado: todas.length > teto,
  }
}

// ---------- controle na thread principal: nada pesado aqui ----------
export function criarUso({ dados, claudeDir, casa, intervaloMs = 180000 }) {
  const dir = pastaUso(dados)
  let consentido = temConsentimento(dir)
  let avisoColunas = consentido && lerConsentimento(dir)?.colunas !== true // #493: consentiu antes de as colunas existirem
  let worker = null, lendo = false, apagando = null, falha = null, ultimoFim = 0, seq = 0
  let primeiraCarga = false, ultimaLeitura = null
  let progresso = { arquivos: { lidos: 0, total: 0 }, bytes: { lidos: 0, total: 0 } }
  const pedidos = new Map()
  const colunas = criarColunas({ dir, corte, consentido: () => consentido && !apagando, gravar: (arq, texto) => { criarPasta(fsReal, dir); gravarAtomico(fsReal, arq, texto) } }) // #493

  function caiu(w) {
    if (worker !== w) return
    worker = null
    if (lendo) { lendo = false; falha = 'leitura' }
    ultimoFim = Date.now() // nova tentativa só depois do intervalo: sem laço
    for (const [, p] of pedidos) p(null)
    pedidos.clear()
  }
  function garantirWorker() {
    if (worker) return worker
    let w
    try { w = new Worker(new URL(import.meta.url), { workerData: { escUso: true, dir, claudeDir, casa } }) } catch { falha = 'leitura'; return null }
    worker = w
    w.on('message', (m) => {
      if (worker !== w) return
      if ('primeiraCarga' in m) { primeiraCarga = m.primeiraCarga; ultimaLeitura = m.ultimaLeitura }
      if (m.progresso) progresso = m.progresso
      if (m.tipo === 'fim') { lendo = false; falha = m.falha || null; ultimoFim = Date.now() }
      if (['resumo', 'tarefas', 'projetos'].includes(m.tipo)) { pedidos.get(m.id)?.(m.r); pedidos.delete(m.id) }
    })
    w.on('error', () => caiu(w)) // o detalhe do erro não vai a log nem à rota
    w.on('exit', () => caiu(w))
    w.unref() // não segura o encerramento do servidor
    return w
  }
  function ler() {
    if (!consentido || apagando || lendo) return
    const w = garantirWorker()
    if (!w) return
    lendo = true
    w.postMessage({ tipo: 'ler' })
  }

  // Consulta no worker, com prazo de 10 s (null); sem consentimento, a resposta vazia sai daqui, no mesmo formato.
  function consultar(tipo, vazio, dados) {
    const w = consentido && !apagando ? garantirWorker() : null
    if (!w) return Promise.resolve(vazio())
    return new Promise((res) => {
      const id = ++seq
      const t = setTimeout(() => { pedidos.delete(id); res(null) }, 10000)
      pedidos.set(id, (r) => { clearTimeout(t); res(r) })
      w.postMessage({ tipo, id, ...dados })
    })
  }

  return {
    iniciar: ler,
    tick(ativo) { if (ativo && Date.now() - ultimoFim >= intervaloMs) ler() },
    async consentir() {
      if (apagando) await apagando
      try { gravarConsentimento(dir) } catch { falha = 'gravacao'; return false }
      consentido = true; falha = null; avisoColunas = false
      ler()
      return true
    },
    // Para o worker antes de remover: depois disso nada regrava.
    apagar() {
      if (!apagando) {
        consentido = avisoColunas = false
        colunas.esquecer()
        apagando = (async () => {
          const w = worker
          worker = null
          for (const [, p] of pedidos) p(null)
          pedidos.clear()
          if (w) await w.terminate()
          lendo = false; falha = null; primeiraCarga = false; ultimaLeitura = null; ultimoFim = 0
          progresso = { arquivos: { lidos: 0, total: 0 }, bytes: { lidos: 0, total: 0 } }
          try {
            // o consentimento sai primeiro: se o resto falhar, continua revogado
            fsReal.rmSync(path.join(dir, 'consentimento.json'), { force: true, maxRetries: 5, retryDelay: 100 })
            fsReal.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
            return true
          } catch { falha = 'apagar'; return false }
        })().finally(() => { apagando = null })
      }
      return apagando
    },
    // #493: o aviso das colunas apareceu no painel: não aparece de novo. Só completa um consentimento que existe; nunca cria um.
    avisoVisto() {
      if (!consentido || apagando || !avisoColunas) return true
      const c = lerConsentimento(dir)
      if (!c || c.consentido !== true) return true
      try { gravarAtomico(fsReal, path.join(dir, 'consentimento.json'), JSON.stringify({ ...c, colunas: true })) } catch { return false }
      avisoColunas = false
      return true
    },
    estado() {
      return { consentido, avisoColunas, lendo, parcial: consentido && !primeiraCarga, progresso, ultimaLeitura, falha, inventario: INVENTARIO }
    },
    resumo: (q) => consultar('resumo', () => resumir([], {}, q), { q }),
    tarefas: (q, contexto) => consultar('tarefas', () => montarTarefas(new Map(), [], {}, {}, q), { q, contexto }),
    registrarColunasLocais: colunas.registrarLocal, // #493: PUT /api/board/local
    // #493: ids = [{ id, projetoId, card }]; quadros = [{ caminhos, github, alvo(numero) }]. -> { consentido, colunas } ou null (falha do worker)
    async colunas(ids, quadros, buscar) {
      const nada = { consentido: false, colunas: [] }
      if (!consentido || apagando) return nada
      const projetos = await consultar('projetos', () => [], { quadros: quadros.map((q) => q.caminhos) })
      if (!consentido || apagando) return nada
      if (!projetos) return null
      const doProjeto = (p) => quadros.filter((q, i) => projetos[i]?.includes(p)).sort((a, b) => Number(b.github) - Number(a.github))
      const alvos = ids.map(({ id, projetoId, card }) => {
        const qs = doProjeto(projetoId)
        const achado = qs.filter((q) => q.github === qs[0].github).map((q) => q.alvo(card)).find(Boolean)
        return { id, chave: null, ...achado }
      })
      const r = await colunas.consultar(alvos, buscar)
      return r ? { consentido: true, colunas: r } : nada
    },
  }
}

// ---------- worker ----------
if (!isMainThread && workerData?.escUso) {
  let trabalhado = Date.now(), avisado = 0
  const situacao = () => ({ primeiraCarga: coletor.primeiraCarga(), ultimaLeitura: coletor.ultimaLeitura() })
  const coletor = criarColetor({
    claudeDir: workerData.claudeDir, dir: workerData.dir, casa: workerData.casa,
    // cede a vez entre blocos (o worker responde ao resumo) e dorme para não ocupar um núcleo inteiro
    pausar: () => new Promise((r) => {
      if (Date.now() - trabalhado < 30) return setImmediate(r)
      setTimeout(() => { trabalhado = Date.now(); r() }, 15)
    }),
    aoProgresso: (p) => {
      if (Date.now() - avisado < 100) return
      avisado = Date.now()
      parentPort.postMessage({ tipo: 'progresso', progresso: { arquivos: p.arquivos, bytes: p.bytes }, ...situacao() })
    },
  })
  try { if (temConsentimento(workerData.dir)) { coletor.carregar(); parentPort.postMessage({ tipo: 'carregado', ...situacao() }) } } catch {}
  parentPort.on('message', async (m) => {
    if (m.tipo === 'resumo' || m.tipo === 'tarefas' || m.tipo === 'projetos') {
      let r = null
      try { r = m.tipo === 'resumo' ? coletor.resumo(m.q) : m.tipo === 'projetos' ? m.quadros.map(coletor.projetosDe) : coletor.tarefas(m.q, m.contexto) } catch {}
      return parentPort.postMessage({ tipo: m.tipo, id: m.id, r })
    }
    if (m.tipo !== 'ler') return
    try {
      const r = await coletor.ler()
      parentPort.postMessage({ tipo: 'fim', progresso: r.progresso, ...situacao() })
    } catch (e) {
      parentPort.postMessage({ tipo: 'fim', falha: e.tipoUso || 'leitura' })
    }
  })
}
