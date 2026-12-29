// Escritório de Agentes v2 - servidor local da POC do canal de volta.
// Node puro, sem dependências. Bind só em 127.0.0.1. Estado em memória, por projeto.
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createGithubSync, isSpareCwd } from './github-sync.mjs'
import { criarChecagem, planejar, executar, AtualizarErro, PROXIMOS_PASSOS_MSG, ACOES, fixacaoDe } from './atualizar.mjs'
import { msg, detalhe, expandir } from './mensagens.mjs'
import { ehAvisoAutomatico } from './avisos.mjs'
import { prepararPerfil, gravarPerfil, prepararModelo, gravarModelo, CAMPOS_DE_CAMINHO } from './perfis.mjs'
import { definirIdioma, resolverIdioma, termo } from './idioma.mjs'
import { criarUso, tetoDeLinhas, DIMENSOES as DIMENSOES_DO_USO } from './uso.mjs'
import { comCusto, carregarPrecos } from './precos.mjs'
import { criarAnexos, lerCorpoBinario, imagensDaPergunta, idDeAnexo, AnexoErro } from './anexos.mjs'
import { buildLaunch, resolveClaude, childEnv, EFFORTS_LANCADOR, envHasApiVars, LAUNCH_COOLDOWN_MS, LaunchError, buildKill, killTree, runFile, buildDesktop, validateName, validatePapel, validatePrompt, validateModel, validateEffort } from './launch.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
// #149: fonte única da versão = plugin.json (cópia instalada: ../.claude-plugin; repositório: ../plugin/.claude-plugin).
const VERSION = (() => {
  for (const rel of [['..', '.claude-plugin', 'plugin.json'], ['..', 'plugin', '.claude-plugin', 'plugin.json']]) {
    try { const v = JSON.parse(fs.readFileSync(path.join(HERE, ...rel), 'utf8')).version; if (typeof v === 'string' && v) return v } catch {}
  }
  return '0.0.0-dev'
})()
// V1-20 (#180): de onde o servidor roda, deduzido do caminho (sem expor o caminho na resposta).
function norm(x) { return String(x).replace(/\\/g, '/').toLowerCase() }
// Marketplace deduzido do cache do Claude Code (.claude/plugins/cache/<mkt>/...); null fora do cache.
function marketplaceDe(dir) {
  const m = /\.claude\/plugins\/cache\/([^/]+)\//i.exec(String(dir).replace(/\\/g, '/') + '/')
  return m ? m[1] : null
}
function canalDe(dir) {
  const d = norm(dir), mkt = marketplaceDe(dir)
  if (mkt) return mkt.toLowerCase() === 'escritorio-local' ? 'dev' : 'marketplace' // escritorio-local é o marketplace local de dev
  if (d.includes('dev-mods') || d.includes('.escritorio-agentes/marketplace')) return 'dev'
  if (path.basename(d) === 'server' && fs.existsSync(path.join(dir, '..', 'plugin', '.claude-plugin', 'plugin.json'))) return 'repositorio'
  return 'desconhecido'
}
// Versão que o Claude Code registra (installed_plugins.json, chaves escritorio-agentes@*); null se faltar ou for inválido.
// Escolha: entrada cujo installPath contém a pasta do plugin em uso; senão a chave do marketplace do canal; senão a primeira.
function versaoRegistrada() {
  try {
    const f = process.env.ESCRITORIO_INSTALLED_PLUGINS_FILE || path.join(os.homedir(), '.claude', 'plugins', 'installed_plugins.json')
    const j = JSON.parse(fs.readFileSync(f, 'utf8'))
    const plugins = j && typeof j.plugins === 'object' && j.plugins ? j.plugins : j
    const keys = Object.keys(plugins || {}).filter((x) => x.startsWith('escritorio-agentes@'))
    const lista = (k) => (Array.isArray(plugins[k]) ? plugins[k] : [plugins[k]]).filter((x) => x && typeof x === 'object')
    const ver = (x) => (x && typeof x.version === 'string' && x.version ? x.version : null)
    const pasta = norm(path.dirname(HERE))
    const casa = (x) => typeof x.installPath === 'string' && x.installPath && (norm(x.installPath).replace(/\/+$/, '') === pasta || pasta.startsWith(norm(x.installPath).replace(/\/+$/, '') + '/'))
    for (const k of keys) { const x = lista(k).find(casa); if (x) return ver(x) } // a instalação que casou, mesmo que não seja a 1ª da chave
    const mkt = marketplaceDe(HERE)
    const k = (mkt && keys.find((x) => x.toLowerCase() === ('escritorio-agentes@' + mkt).toLowerCase())) || keys[0]
    return k ? ver(lista(k)[0]) : null
  } catch { return null }
}
// V1-194 (#526): o marketplace em uso está fixado num ref? known_marketplaces.json fica na pasta plugins/ que contém o cache.
function marketplaceFixado() {
  const m = /^(.*[\\/]plugins)[\\/]cache[\\/]/i.exec(HERE)
  return m && canalDe(HERE) === 'marketplace' ? fixacaoDe(path.join(m[1], 'known_marketplaces.json'), marketplaceDe(HERE)) : null
}
const checarVersao = criarChecagem()
let atualizando = false
const HOST = '127.0.0.1'
const DIR = process.env.ESCRITORIO_DIR || path.join(os.homedir(), '.escritorio-agentes')
// V1-73 (#291): idioma do TERMINAL (console.*): ESCRITORIO_LANG > <pasta de dados>/idioma > sistema. O JSON da API é sempre em português, com código.
definirIdioma(resolverIdioma({ env: process.env, dir: DIR }))
// #159: porta configurável. Regra única (igual no plugin e em tools/sync-pos-merge.mjs):
// 1) env ESCRITORIO_PORT, 2) arquivo <pasta de dados>/porta, 3) 37821. Válida = inteiro de 1024 a 65535.
function resolverPorta() {
  const valida = (v) => { const t = String(v ?? '').trim(); const n = /^\d+$/.test(t) ? Number(t) : NaN; return n >= 1024 && n <= 65535 ? n : null }
  const env = process.env.ESCRITORIO_PORT
  if (env !== undefined && String(env).trim() !== '') {
    const n = valida(env)
    if (n !== null) return n
    console.error(termo('term.porta-env-invalida', { valor: String(env).trim().slice(0, 20) }))
  }
  let arq = null
  try { arq = fs.readFileSync(path.join(DIR, 'porta'), 'utf8') } catch { /* sem arquivo: segue o padrão */ }
  if (arq !== null && arq.trim() !== '') {
    const n = valida(arq)
    if (n !== null) return n
    console.error(termo('term.porta-arquivo-invalida', { arquivo: path.join(DIR, 'porta') }))
  }
  return 37821
}
const PORT = resolverPorta()
const TOKEN_FILE = path.join(DIR, 'token')
const ROLES_FILE = process.env.ESCRITORIO_ROLES_FILE || path.join(DIR, 'roles.json') // { [projectKey]: sessionId } do Gerente de Projeto
const SESSION_TITLES_FILE = process.env.ESCRITORIO_SESSION_TITLES_FILE || path.join(DIR, 'session-titles.json') // V1-86 (#317): { [projectKey]: { [sessionId]: nome } } dado pelo usuário (/escritorio nome ou Nova sessão)
const SESSION_ROLES_FILE = process.env.ESCRITORIO_SESSION_ROLES_FILE || path.join(DIR, 'session-roles.json') // V1-47 (#224): { [projectKey]: [sessionId...] } das sessões marcadas como PO
const SESSION_QUEUE_FILE = process.env.ESCRITORIO_SESSION_QUEUE_FILE || path.join(DIR, 'session-queue.json') // V1-91 (#328): fila de pedidos de sessão
const PROFILE_ROLES_FILE = process.env.ESCRITORIO_PROFILE_ROLES_FILE || path.join(DIR, 'profile-roles.json') // H7 (#37): { [chave]: papel } fixado pelo usuário
const AGENT_NAMES_FILE = process.env.ESCRITORIO_AGENT_NAMES_FILE || path.join(DIR, 'agent-names.json') // V1-106 (#349): nomes dados pelo usuário a sub-agentes
const APPEARANCE_FILE = process.env.ESCRITORIO_APPEARANCE_FILE || path.join(DIR, 'appearance.json') // V1-111 (#354): aparência escolhida para os personagens
const CUSTOM_ROLES_FILE = process.env.ESCRITORIO_CUSTOM_ROLES_FILE || path.join(DIR, 'custom-roles.json') // V1-114 (#358): papéis criados pelo usuário
// V1-204 (#549): registro das decisões (sem texto) e pendentes que sobrevivem ao reinício (com texto, só nesta pasta local).
const DECISOES_LOG = process.env.ESCRITORIO_DECISOES_LOG || path.join(DIR, 'decisoes.log')
const PENDING_FILE = process.env.ESCRITORIO_PENDING_FILE || path.join(DIR, 'pending-questions.json')
const DECISOES_LOG_MAX = Number(process.env.ESCRITORIO_DECISOES_LOG_MAX) > 0 ? Number(process.env.ESCRITORIO_DECISOES_LOG_MAX) : 1024 * 1024
const RESTORE_GRACE_MS = (Number(process.env.ESCRITORIO_RESTORE_GRACE_SEG) > 0 ? Number(process.env.ESCRITORIO_RESTORE_GRACE_SEG) : 60) * 1000
// V1-215 (#562): imagens das decisões e perguntas, só nesta máquina (server/anexos.mjs)
const anexos = criarAnexos({ dir: path.join(DIR, 'anexos'), ...(Number(process.env.ESCRITORIO_ANEXOS_TTL_SEG) > 0 ? { ttlMs: Number(process.env.ESCRITORIO_ANEXOS_TTL_SEG) * 1000 } : {}), ...(Number(process.env.ESCRITORIO_ANEXOS_TOTAL_MAX) > 0 ? { totalMax: Number(process.env.ESCRITORIO_ANEXOS_TOTAL_MAX) } : {}) })
const PERSIST_KINDS = ['ask', 'decision', 'waiting']
const PERSIST_MAX = 100
const WAITING_MAX_AGE_MS = 24 * 3600 * 1000
const PRAZO_FOLGA_MS = 5000 // o plugin fecha no prazo dele; o servidor só fecha depois, se ele não o fez
const MAX_BODY = 256 * 1024
const MAX_EVENTS = 500
const SNAPSHOT_EVENTS = 200
// V1-34 (#211): o evento `message` (narração/resposta do agente) tem teto próprio, para o texto não expulsar os demais eventos
// do histórico (MAX_EVENTS e SNAPSHOT_EVENTS valem só para os que NÃO são `message`).
const MAX_MESSAGE_EVENTS = 150
const SNAPSHOT_MESSAGES = 100
const MESSAGE_TEXT_MAX = 2000
const MESSAGE_RACIOCINIO_MAX = 4000 // V1-35 (#212): o raciocínio tem teto próprio
const MAX_AGENTS = 60
const MAX_PROMPTS = 5 // últimos prompts do líder guardados por sessão
const SUB_PROMPT_MAX = 16000, LEADER_PROMPT_MAX = 8000
const minEnv = (name, def) => { const v = process.env[name]; const n = v === undefined || v === '' ? def : Number(v); return Number.isFinite(n) && n >= 0 ? n : def }
const STALE_MS = minEnv('ESCRITORIO_STALE_MIN', 30) * 60000
const TOOL_MAX_MS = minEnv('ESCRITORIO_TOOL_MAX_MIN', 180) * 60000 // V1-23: ferramenta aberta há mais que isso deixa de proteger contra o stale
const AGENT_STALE_MS = minEnv('ESCRITORIO_AGENT_STALE_MIN', 20) * 60000 // sub-agente mudo com a sessão viva; 0 desliga
// V1-53 (#247): sub-agente `esperando` (preso a tarefa em segundo plano dele) não fecha por AGENT_STALE_MS; só acima deste teto (0 desliga o teto)
const ESPERA_MAX_MS = minEnv('ESCRITORIO_ESPERA_MAX_MIN', 120) * 60000
// V1-38 (#215): LT (sessão vinculada a um card) ocioso sem sub-agente/ferramenta/pergunta há mais que isso avisa o GP, uma vez; 0 desliga
const PARADO_MS = Math.round(minEnv('ESCRITORIO_PARADO_SEG', 120) * 1000)
const PARADO_GRUPO_MS = Math.min(60000, Math.round(PARADO_MS / 4)) // LTs que ficam parados nessa janela entram na mesma instrução
const IDLE_EXIT_MS = minEnv('ESCRITORIO_IDLE_EXIT_MIN', 60) * 60000 // 0 desliga

// ---------- token (gerado na 1a execução; nunca vai para log) ----------
// #153 (A2): fora do Windows, pasta 0700 e arquivo 0600, mesmo quando o token já existia (criado antes).
function fixPerms() {
  if (process.platform === 'win32') return
  try { fs.chmodSync(DIR, 0o700) } catch {}
  try { fs.chmodSync(TOKEN_FILE, 0o600) } catch {}
}
function loadToken() {
  try {
    const t = fs.readFileSync(TOKEN_FILE, 'utf8').trim()
    if (t.length >= 32) { fixPerms(); return t }
  } catch {}
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 })
  const t = crypto.randomBytes(32).toString('hex')
  fs.writeFileSync(TOKEN_FILE, t + '\n', { mode: 0o600 })
  fixPerms()
  return t
}
const TOKEN = loadToken()
const TOKEN_BUF = Buffer.from(TOKEN)

function tokenOk(req) {
  const h = String(req.headers.authorization || '')
  if (!h.startsWith('Bearer ')) return false
  const got = Buffer.from(h.slice(7).trim())
  return got.length === TOKEN_BUF.length && crypto.timingSafeEqual(got, TOKEN_BUF)
}

// ---------- Host / Origin (anti DNS-rebinding e CSRF) ----------
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`])
const ORIGINS = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`])
function hostOriginOk(req) {
  if (!HOSTS.has(String(req.headers.host || '').toLowerCase())) return false
  const o = req.headers.origin
  // sem Origin = chamada que não vem de página web (mod, curl): ainda exige token
  if (o !== undefined && !ORIGINS.has(String(o).toLowerCase())) return false
  return true
}

// V1-90 (#327): lançar/descartar uma proposta e "Levar ao app" exigem o clique no navegador: Origin do próprio escritório E
// Sec-Fetch-Site: same-origin (o navegador põe os dois sozinho; o fetch do plugin não os manda). Limite: quem tem o token e forja
// os cabeçalhos passa (ver docs/CONTRACT-v2.md).
function cliqueDoNavegador(req) {
  const o = req.headers.origin
  return o !== undefined && ORIGINS.has(String(o).toLowerCase()) && String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'same-origin'
}

// ---------- tickets de abertura (#269) ----------
// POST /api/abrir (com token) cria um ticket de uso único; GET /abrir/<ticket> (sem token) o troca por um 302 para /office com o
// token só no Location (#token=). Serve a quem não tem navegador acessível ao plugin (WSL, Linux sem desktop). Só em memória.
const TICKET_TTL_MS = Number(process.env.ESCRITORIO_TICKET_TTL_MS) > 0 ? Number(process.env.ESCRITORIO_TICKET_TTL_MS) : 10 * 60 * 1000
const TICKET_MAX = 20
const tickets = new Map() // ticket -> { project, exp } (ordem de inserção = do mais antigo ao mais novo)
function criarTicket(project) {
  const agora = Date.now()
  for (const [t, v] of tickets) if (v.exp <= agora) tickets.delete(t)
  while (tickets.size >= TICKET_MAX) tickets.delete(tickets.keys().next().value)
  const ticket = crypto.randomBytes(16).toString('hex')
  tickets.set(ticket, { project, exp: agora + TICKET_TTL_MS })
  return ticket
}
function usarTicket(ticket) {
  const v = tickets.get(ticket)
  if (!v) return null
  tickets.delete(ticket) // uso único, vencido ou não
  return v.exp > Date.now() ? v : null
}

// ---------- estado em memória ----------
const projects = new Map() // key -> { events, questions:Map, instructions:[], sessions:Map, clients:Set }
function proj(key) {
  let p = projects.get(key)
  if (!p) {
    p = { events: [], questions: new Map(), instructions: [], sessions: new Map(), clients: new Set(), cast: [], castTotal: 0 }
    projects.set(key, p)
  }
  return p
}
const questionIndex = new Map() // id -> { key, q }
const waiters = new Map() // id -> Set<fn> (long-poll)
let seq = 0
const newId = (p) => `${p}${Date.now().toString(36)}${(++seq).toString(36)}${crypto.randomBytes(3).toString('hex')}`

function broadcast(key, type, data) {
  const p = proj(key)
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`
  for (const res of p.clients) {
    try { res.write(msg) } catch {}
  }
}

const MAX_EXPIRES_MS = 24 * 3600 * 1000 // teto do prazo de uma pergunta/permissão (expiresAt)
const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : v)
// V1-34 (#211): normaliza o `message` (defesa: o plugin já corta). Nunca registra o texto em log nem grava em disco.
function sanitizeMessage(d) {
  const text = typeof d.text === 'string' ? d.text : ''
  const kind = d.kind === 'resposta' ? 'resposta' : d.kind === 'raciocinio' ? 'raciocinio' : 'narracao'
  const max = kind === 'raciocinio' ? MESSAGE_RACIOCINIO_MAX : MESSAGE_TEXT_MAX
  return { role: 'assistant', kind, text: text.slice(0, max), ...(d.truncated === true || text.length > max ? { truncated: true } : {}) }
}
// Corta o histórico: no máximo MAX_MESSAGE_EVENTS `message` e MAX_EVENTS dos demais, cada grupo expulsando só os seus mais antigos.
function trimEvents(pr) {
  const ev = pr.events
  let nMsg = 0
  for (const e of ev) if (e.type === 'message') nMsg++
  let dropMsg = Math.max(0, nMsg - MAX_MESSAGE_EVENTS)
  let dropOther = Math.max(0, ev.length - nMsg - MAX_EVENTS)
  if (!dropMsg && !dropOther) return
  pr.events = ev.filter((e) => {
    if (e.type === 'message') { if (dropMsg > 0) { dropMsg--; return false } return true }
    if (dropOther > 0) { dropOther--; return false }
    return true
  })
}
// Snapshot do SSE: os últimos SNAPSHOT_EVENTS eventos comuns mais as últimas SNAPSHOT_MESSAGES mensagens, na ordem original.
function snapshotEvents(pr) {
  let o = SNAPSHOT_EVENTS, m = SNAPSHOT_MESSAGES
  const out = []
  for (let i = pr.events.length - 1; i >= 0; i--) {
    const e = pr.events[i]
    if (e.type === 'message') { if (m > 0) { m--; out.push(e) } } else if (o > 0) { o--; out.push(e) }
    if (o <= 0 && m <= 0) break
  }
  return out.reverse()
}
const validKey = (k) => typeof k === 'string' && /^[a-zA-Z0-9._-]{1,120}$/.test(k)

function publicQuestion(q) {
  return { id: q.id, project: q.project, session: q.session, agentId: q.agentId, kind: q.kind, tool: q.tool, target: q.target, toolUseId: q.toolUseId, title: q.title, questions: q.questions, options: q.options, files: q.files, ...(q.images && q.images.length ? { images: q.images } : {}), status: q.status, answers: q.answers, answeredBy: q.answeredBy, createdAt: q.createdAt, answeredAt: q.answeredAt, expiresAt: q.expiresAt, closedReason: q.closedReason, recommended: q.recommended, context: q.context, allowFreeText: q.allowFreeText, onlyInApp: q.onlyInApp === true, appLink: q.appLink || null, novaSessao: q.novaSessao === true, sessaoTitulo: q.sessaoTitulo || '', ...(q.proposal ? { proposal: publicProposal(q.proposal) } : {}) }
}
// V1-90 (#327): o cartão mostra tudo, inclusive o prompt inteiro e a pasta resolvida pelo servidor.
function publicProposal(p) {
  return { name: p.name, prompt: p.prompt, model: p.model, effort: p.effort, papel: p.papel || null, project: p.project, folder: p.cwd, state: p.state === 'launching' ? 'pending' : p.state, sessionId: p.sessionId, ended: p.ended === true, cleared: p.cleared === true, desktop: p.desktop }
}

// V1-204 (#549): uma linha JSON por publicação, fechamento, restauração e falha do plugin. NUNCA token, pergunta, opções, contexto
// nem resposta. Rotação por tamanho (um arquivo anterior). Falha de escrita não derruba a rota.
function logDecisao(acao, motivo, q, extra = {}) {
  try {
    const line = JSON.stringify({ ts: Date.now(), acao, motivo: motivo || '', id: q.id || '', project: q.project || '', session: q.session || '', kind: q.kind || '', tool: clip(String(q.tool || ''), 60), tentativas: q.tentativas || 0, ...extra }) + '\n'
    fs.mkdirSync(path.dirname(DECISOES_LOG), { recursive: true })
    let size = 0
    try { size = fs.statSync(DECISOES_LOG).size } catch {}
    if (size + line.length > DECISOES_LOG_MAX) fs.renameSync(DECISOES_LOG, DECISOES_LOG + '.1')
    fs.appendFileSync(DECISOES_LOG, line, { mode: 0o600 })
  } catch {}
}
// Só as pendentes (ask, decision, waiting) de sessão não encerrada; sai do arquivo assim que fecha. Sem os arquivos anexados.
function savePending() {
  try {
    const out = []
    const now = Date.now()
    for (const pr of projects.values()) for (const q of pr.questions.values()) {
      if (q.status !== 'pending' || !PERSIST_KINDS.includes(q.kind) || pr.sessions.get(q.session)?.ended) continue
      if (q.expiresAt && q.expiresAt <= now) continue
      const { _restored: _r, _consultada: _c, files: _f, ...rest } = q
      out.push({ ...rest, files: [] })
    }
    out.sort((a, b) => a.createdAt - b.createdAt)
    fs.mkdirSync(path.dirname(PENDING_FILE), { recursive: true })
    const tmp = `${PENDING_FILE}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(out.slice(-PERSIST_MAX)) + '\n', { mode: 0o600 })
    fs.renameSync(tmp, PENDING_FILE) // gravação atômica
  } catch {} // sem disco: as pendentes seguem em memória
}
// Decisão/pergunta com prazo: se o plugin não a fechar (morreu), o servidor fecha um pouco depois.
function armarPrazo(key, q) {
  if (!q.expiresAt || (q.kind !== 'ask' && q.kind !== 'decision')) return
  setTimeout(() => closeQuestion(key, q, 'expired', {}, 'prazo'), Math.max(0, q.expiresAt - Date.now()) + PRAZO_FOLGA_MS).unref()
}
// V1-204 (#549): no arranque, devolve as pendentes. A sessão volta como esboço (para o cartão ter personagem na tela) até o
// plugin mandar o session.start; `ask`/`decision` que ninguém consultar fecham (o plugin que perguntou morreu).
function restaurarPendentes() {
  let lista = []
  try { lista = JSON.parse(fs.readFileSync(PENDING_FILE, 'utf8')) } catch {}
  if (!Array.isArray(lista)) lista = []
  const now = Date.now()
  const restauradas = []
  for (const x of lista.slice(-PERSIST_MAX)) {
    if (!x || typeof x !== 'object' || !/^[A-Za-z0-9]+$/.test(x.id) || !validKey(x.project) || !PERSIST_KINDS.includes(x.kind) || x.status !== 'pending') continue
    if ((x.expiresAt && x.expiresAt <= now) || (x.kind === 'waiting' && now - x.createdAt > WAITING_MAX_AGE_MS)) {
      if (Array.isArray(x.images)) { imagensDaPergunta(x.images, { anexos, project: x.project, dono: x.id }); anexos.soltar(x.id) } // V1-215 (#562): venceu com o servidor fora
      logDecisao('fechamento', 'prazo', x)
      continue
    }
    const q = { ...x, _restored: true }
    if (q.images) q.images = imagensDaPergunta(q.images, { anexos, project: q.project, dono: q.id }) // V1-215 (#562): as imagens voltam junto
    const pr = proj(q.project)
    pr.questions.set(q.id, q)
    questionIndex.set(q.id, { key: q.project, q })
    if (q.session && !pr.sessions.has(q.session)) pr.sessions.set(q.session, { id: q.session, project: q.project, model: null, cwd: null, title: titleOf(q.project, q.session) || null, startedAt: now, lastTs: now, idle: true, stale: false, ended: false, context: null, agents: [], prompts: [], _restored: true, _aviso: true })
    armarPrazo(q.project, q)
    logDecisao('restauracao', '', q)
    restauradas.push(q)
  }
  savePending()
  if (restauradas.length) setTimeout(() => {
    // O `waiting` não é consultado por ninguém: vale a sessão. Voltou (session.start, ou o poll de instruções enquanto o
    // reenvio espera o RESUME_GAP_MS do plugin) ou tem pergunta consultada: o cartão fica. Só o esboço: fecha.
    const voltou = (q) => { const s = proj(q.project).sessions.get(q.session); return !q.session || !s?._restored || s._voltou === true || restauradas.some((o) => o.session === q.session && o._consultada) }
    const orfas = restauradas.filter((q) => (q.kind === 'waiting' ? !voltou(q) : !q._consultada))
    for (const q of orfas) {
      if (!closeQuestion(q.project, q, 'chat', {}, 'reinicio')) continue
      const pr = proj(q.project)
      if (pr.sessions.get(q.session)?._restored && ![...pr.questions.values()].some((o) => o.session === q.session && o.status === 'pending')) {
        pr.sessions.delete(q.session)
        broadcast(q.project, 'session', { session: { id: q.session, forgotten: true } })
      }
    }
  }, RESTORE_GRACE_MS).unref()
}

// V1-215 (#562): a pergunta acabou: os arquivos saem do disco; no histórico fica só a legenda.
function soltarImagens(q) {
  if (!q.images || !q.images.length) return
  anexos.soltar(q.id)
  q.images = q.images.map((x) => (x.id ? { tipo: x.tipo, legenda: x.legenda } : x))
}
// V1-18 (#178): fecha uma pergunta pendente (resposta de quem não passou pelo POST /api/answers) e acorda o long-poll.
// V1-204 (#549): `motivo` (closedReason) diz por que fechou, sem mudar os valores de `answeredBy`.
function closeQuestion(key, q, by, answers, motivo) {
  if (q.status !== 'pending') return false
  q.status = 'answered'; q.answers = answers; q.answeredBy = by; q.answeredAt = Date.now()
  q.closedReason = motivo || (by === 'office' ? 'escritorio' : by === 'superseded' ? 'superseded' : by === 'expired' ? 'prazo' : 'chat')
  soltarImagens(q)
  logDecisao('fechamento', q.closedReason, q)
  if (PERSIST_KINDS.includes(q.kind)) savePending()
  broadcast(key, 'answer', publicQuestion(q))
  for (const f of [...(waiters.get(q.id) || [])]) f()
  return true
}
// `waiting` pendentes da sessão: um novo substitui o anterior ('superseded'); o prompt do usuário ou o fim da sessão fecham ('chat').
function closeWaiting(key, pr, session, by, motivo) {
  let n = 0
  if (!session) return n
  for (const q of pr.questions.values()) if (q.kind === 'waiting' && q.session === session && closeQuestion(key, q, by, {}, motivo)) n++
  return n
}

// ---------- papéis (Gerente de Projeto) ----------
// No máximo 1 Gerente por projeto. Persiste em roles.json; o papel vale para a sessão (id) e sobrevive ao reinício do servidor.
const roles = new Map() // projectKey -> sessionId do Gerente
function loadRoles() {
  try {
    const o = JSON.parse(fs.readFileSync(ROLES_FILE, 'utf8'))
    if (o && typeof o === 'object' && !Array.isArray(o)) for (const [k, v] of Object.entries(o)) if (validKey(k) && typeof v === 'string' && v) roles.set(k, v.slice(0, 80))
  } catch {} // ausente ou corrompido: começa sem Gerente
}
function saveRoles() {
  try {
    fs.mkdirSync(path.dirname(ROLES_FILE), { recursive: true })
    const tmp = `${ROLES_FILE}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(roles), null, 2) + '\n', { mode: 0o600 })
    fs.renameSync(tmp, ROLES_FILE) // gravação atômica
  } catch (e) { console.error(termo('term.roles-nao-gravado', { detalhe: e.message })) }
}
// V1-47 (#224): sessões PO. Vários por projeto; persistem em session-roles.json (o roles.json segue só com o Gerente, formato antigo).
const MAX_PO_SESSIONS = 200 // teto de entradas no total: ao passar, as mais antigas saem
const poRoles = new Map() // projectKey -> Set de sessionId (ordem de inserção = ordem de marcação)
const poTotal = () => { let n = 0; for (const set of poRoles.values()) n += set.size; return n }
function loadSessionRoles() {
  try {
    const o = JSON.parse(fs.readFileSync(SESSION_ROLES_FILE, 'utf8'))
    if (o && typeof o === 'object' && !Array.isArray(o)) for (const [k, v] of Object.entries(o)) {
      if (!validKey(k) || !Array.isArray(v)) continue
      for (const id of v) if (typeof id === 'string' && id && poTotal() < MAX_PO_SESSIONS) { if (!poRoles.has(k)) poRoles.set(k, new Set()); poRoles.get(k).add(id.slice(0, 80)) }
    }
  } catch {} // ausente ou corrompido: começa sem POs
}
function saveSessionRoles() {
  try {
    fs.mkdirSync(path.dirname(SESSION_ROLES_FILE), { recursive: true })
    const tmp = `${SESSION_ROLES_FILE}.${process.pid}.tmp`
    const o = {}
    for (const [k, set] of poRoles) if (set.size) o[k] = [...set]
    fs.writeFileSync(tmp, JSON.stringify(o, null, 2) + '\n', { mode: 0o600 })
    fs.renameSync(tmp, SESSION_ROLES_FILE) // gravação atômica
  } catch (e) { console.error(termo('term.session-roles-nao-gravado', { detalhe: e.message })) }
}
loadRoles()
loadSessionRoles()

// ---------- fila de pedidos de sessão (V1-91, #328) ----------
// O servidor só guarda e responde: nunca digita, submete prompt ou força turno. Os pedidos são entregues à sessão do Gerente no turno
// que o usuário digitar no app (claim) e só viram `executado` quando o plugin informa que o start_session foi aceito.
// Estados: pendente -> entregue -> executado; pendente|entregue -> descartado; pendente -> expirado. Os três últimos são finais.
const FILA_MAX = 200 // teto total: ao passar, saem os finais mais antigos
const FILA_MAX_PENDENTES = 20 // por projeto (conta pendente e entregue)
const FILA_PRAZO_MS = 24 * 3600 * 1000 // sem execução desde a gravação: expira
const FILA_ENTREGUE_MS = 30 * 60 * 1000 // entregue sem resultado há mais que isso: o plugin pode ter morrido, volta a pendente
const FILA_MAX_ENTREGAS = 3
const FILA_FINAIS = new Set(['executado', 'descartado', 'expirado'])
const FILA_ESTADOS = new Set(['pendente', 'entregue', ...FILA_FINAIS])
let fila = [] // ordem de inserção = do mais antigo ao mais novo
// Item lido do disco: campos conferidos de novo com as MESMAS regras do lançador (arquivo editado à mão não passa). Inválido é descartado.
function itemDaFila(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null
  if (typeof x.id !== 'string' || !/^[A-Za-z0-9]{1,60}$/.test(x.id) || !validKey(x.project) || !FILA_ESTADOS.has(x.state) || typeof x.folder !== 'string' || !x.folder) return null
  if (!Number.isFinite(x.createdAt) || !Number.isFinite(x.updatedAt)) return null
  try {
    return {
      id: x.id, project: x.project, session: clip(String(x.session || ''), 80), name: validateName(x.name), prompt: validatePrompt(x.prompt),
      model: validateModel(x.model), effort: validateEffort(x.effort), papel: validatePapel(x.papel), folder: x.folder, context: clip(String(x.context || ''), 1000), state: x.state,
      createdAt: x.createdAt, updatedAt: x.updatedAt, deliveries: Number.isInteger(x.deliveries) && x.deliveries > 0 ? x.deliveries : 0,
      turnId: typeof x.turnId === 'string' && x.turnId ? clip(x.turnId, 120) : null, outcome: typeof x.outcome === 'string' ? clip(x.outcome, 20) : null,
    }
  } catch { return null }
}
function loadFila() {
  try {
    const o = JSON.parse(fs.readFileSync(SESSION_QUEUE_FILE, 'utf8'))
    if (Array.isArray(o)) fila = o.map(itemDaFila).filter(Boolean).slice(-FILA_MAX)
  } catch {} // ausente ou corrompido: começa vazia
}
function saveFila() {
  try {
    fs.mkdirSync(path.dirname(SESSION_QUEUE_FILE), { recursive: true })
    const tmp = `${SESSION_QUEUE_FILE}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(fila, null, 2) + '\n', { mode: 0o600 })
    fs.renameSync(tmp, SESSION_QUEUE_FILE) // gravação atômica
  } catch (e) { console.error(termo('term.session-queue-nao-gravada', { detalhe: e.message })) }
}
const filaDe = (key) => fila.filter((x) => x.project === key)
function publicarFila(keys) {
  saveFila()
  for (const key of new Set(keys)) broadcast(key, 'sessionQueue', { items: filaDe(key) })
}
// Prazos: entregue parado volta a pendente (mantém o turnId, para aceitar um `executado` atrasado em vez de entregar de novo);
// pendente velho ou entregue 3 vezes sem execução expira. Chamada antes de toda leitura/escrita da fila e no tique do ciclo de vida.
function varrerFila(now = Date.now()) {
  const mudou = []
  for (const x of fila) {
    if (x.state === 'entregue' && now - x.updatedAt > FILA_ENTREGUE_MS) { x.state = 'pendente'; x.updatedAt = now; mudou.push(x.project) }
    if (x.state === 'pendente' && (now - x.createdAt >= FILA_PRAZO_MS || x.deliveries >= FILA_MAX_ENTREGAS)) { x.state = 'expirado'; x.updatedAt = now; mudou.push(x.project) }
  }
  if (mudou.length) publicarFila(mudou)
}
loadFila()
// V1-86 (#317): nome da sessão dado pelo usuário. Vence o title do session.start; persiste em session-titles.json (o formato do session-roles.json não muda).
const MAX_SESSION_TITLES = 500 // teto de entradas no total: ao passar, as mais antigas saem
const MAX_TITLE_LEN = 60
const sessionTitles = new Map() // projectKey -> Map(sessionId -> nome), ordem de inserção = ordem de definição
const titlesTotal = () => { let n = 0; for (const m of sessionTitles.values()) n += m.size; return n }
// Saneia: tira controle e quebras, colapsa espaços, corta em 60. Vazio = ''. Não texto = null.
function cleanTitle(v) {
  if (typeof v !== 'string') return null
  return Array.from(v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, MAX_TITLE_LEN).join('').trim()
}
function loadSessionTitles() {
  try {
    const o = JSON.parse(fs.readFileSync(SESSION_TITLES_FILE, 'utf8'))
    if (o && typeof o === 'object' && !Array.isArray(o)) for (const [k, v] of Object.entries(o)) {
      if (!validKey(k) || !v || typeof v !== 'object' || Array.isArray(v)) continue
      for (const [id, t] of Object.entries(v)) {
        const c = cleanTitle(t)
        if (id && id.length <= 80 && c && titlesTotal() < MAX_SESSION_TITLES) { if (!sessionTitles.has(k)) sessionTitles.set(k, new Map()); sessionTitles.get(k).set(id, c) }
      }
    }
  } catch {} // ausente ou corrompido: começa sem nomes
}
function saveSessionTitles() {
  try {
    fs.mkdirSync(path.dirname(SESSION_TITLES_FILE), { recursive: true })
    const tmp = `${SESSION_TITLES_FILE}.${process.pid}.tmp`
    const o = {}
    for (const [k, m] of sessionTitles) if (m.size) o[k] = Object.fromEntries(m)
    fs.writeFileSync(tmp, JSON.stringify(o, null, 2) + '\n', { mode: 0o600 })
    fs.renameSync(tmp, SESSION_TITLES_FILE) // gravação atômica
  } catch (e) { console.error(termo('term.session-titles-nao-gravado', { detalhe: e.message })) }
}
// Define (título vazio = limpa). Devolve o nome vigente ('' = sem nome) e grava em disco.
function setSessionTitle(key, id, title) {
  let m = sessionTitles.get(key)
  if (!title) {
    if (m && m.delete(id)) { if (!m.size) sessionTitles.delete(key); saveSessionTitles() }
    return ''
  }
  if (!m) { m = new Map(); sessionTitles.set(key, m) }
  m.delete(id); m.set(id, title) // reinserir move para o fim (mais recente)
  while (titlesTotal() > MAX_SESSION_TITLES) { // descarta a entrada mais antiga
    const [k, mm] = sessionTitles.entries().next().value
    mm.delete(mm.keys().next().value)
    if (!mm.size) sessionTitles.delete(k)
  }
  saveSessionTitles()
  return title
}
const titleOf = (key, id) => (sessionTitles.get(key) && sessionTitles.get(key).get(id)) || ''
loadSessionTitles()
const isPo = (key, id) => !!(poRoles.get(key) && poRoles.get(key).has(id))
const roleOf = (key, id) => (roles.get(key) === id ? 'manager' : isPo(key, id) ? 'po' : 'lead')
function addPo(key, id) {
  if (!poRoles.has(key)) poRoles.set(key, new Set())
  poRoles.get(key).add(id)
  while (poTotal() > MAX_PO_SESSIONS) { // descarta a entrada mais antiga (primeiro projeto, primeiro id)
    const [k, set] = poRoles.entries().next().value
    set.delete(set.values().next().value)
    if (!set.size) poRoles.delete(k)
  }
}
function delPo(key, id) {
  const set = poRoles.get(key)
  if (!set || !set.delete(id)) return false
  if (!set.size) poRoles.delete(key)
  return true
}
// Promove a manager ou po, ou rebaixa a lead, e grava o roles.json (Gerente) e o session-roles.json (POs). O Gerente anterior do projeto é rebaixado.
// Promover a GP tira o PO; `lead` tira os dois; `po` tira o GP (se for o dele). Vários POs por projeto.
// Devolve as sessões afetadas, a da própria troca primeiro e a rebaixada depois: o chamador as transmite por SSE nessa ordem
// (o escritório recebe a promoção antes e já põe a rebaixada na mesa que a promovida liberou).
function setRole(key, id, role) {
  const pr = projects.get(key)
  const was = roles.get(key)
  const out = []
  const me = pr ? pr.sessions.get(id) : null
  let gpMudou = false, poMudou = false
  if (role === 'manager') {
    if (was === id) return out
    roles.set(key, id); gpMudou = true
    if (delPo(key, id)) poMudou = true
    if (me) out.push(me)
    const prev = was && pr ? pr.sessions.get(was) : null
    if (prev) out.push(prev)
  } else if (role === 'po') {
    if (was !== id && isPo(key, id)) return out
    if (was === id) { roles.delete(key); gpMudou = true }
    addPo(key, id); poMudou = true
    if (me) out.push(me)
  } else {
    if (was === id) { roles.delete(key); gpMudou = true }
    if (delPo(key, id)) poMudou = true
    if (!gpMudou && !poMudou) return out
    if (me) out.push(me)
  }
  if (gpMudou) saveRoles()
  if (poMudou) saveSessionRoles()
  return out
}

// ---------- papéis fixados pelo usuário (H7, #37) ----------
// Chave (profile cru ou subagentType, minúscula) -> papel. Persiste em profile-roles.json (o roles.json já guarda o Gerente de Projeto).
const ACCEPTED_ROLES = ['frontend', 'backend', 'techlead', 'architect', 'research', 'qa', 'devops'] // ids de CONFIG.ROLES, exceto 'manager' e 'po' (papéis de sessão, não de sub-agente)

// ---------- papéis personalizados (V1-114, #358) ----------
// custom-roles.json = { roles: [{ id, label_pt, label_en, sigla, color, zone }] }, um só por servidor. Embutidos (ACCEPTED_ROLES) +
// personalizados são os papéis aceitos; só papelAceito() e papeisAceitos() respondem isso.
const temControle = (s) => /[\u0000-\u001f\u007f-\u009f]/.test(s)
const CUSTOM_ROLE_FIELDS = ['id', 'label_pt', 'label_en', 'sigla', 'color', 'zone']
const CUSTOM_ROLE_ZONES = ['own', 'frontend', 'backend', 'lt', 'research', 'qa', 'devops']
const CUSTOM_ROLE_ID_RE = /^[a-z][a-z0-9-]{1,23}$/
const RESERVED_ROLE_IDS = [...ACCEPTED_ROLES, 'manager', 'po']
const MAX_CUSTOM_ROLES = 12
const MAX_CUSTOM_ROLE_LABEL = 24
const MAX_CUSTOM_ROLES_BODY = 8 * 1024
const MAX_CUSTOM_ROLES_BYTES = 64 * 1024 // arquivo maior que isso é ignorado
let customRoles = new Map() // id -> item
const papelAceito = (r) => typeof r === 'string' && (ACCEPTED_ROLES.includes(r) || customRoles.has(r))
const papeisAceitos = () => [...ACCEPTED_ROLES, ...customRoles.keys()]
// contraste WCAG da cor contra o branco (o texto do crachá na camisa e nas etiquetas)
function contrasteComBranco(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 })
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)
}
// { item } já saneado, ou { codigo: código da mensagem }
function validaPapel(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { codigo: 'geral.papeis-lista' }
  const { id } = o
  if (typeof id !== 'string' || !CUSTOM_ROLE_ID_RE.test(id)) return { codigo: 'geral.papel-id-invalido' }
  if (RESERVED_ROLE_IDS.includes(id) || id in Object.prototype) return { codigo: 'geral.papel-id-reservado' }
  const item = { id }
  for (const campo of ['label_pt', 'label_en']) {
    const t = typeof o[campo] === 'string' && !temControle(o[campo]) ? o[campo].trim() : ''
    if (!t || [...t].length > MAX_CUSTOM_ROLE_LABEL) return { codigo: 'geral.papel-nome-invalido' }
    item[campo] = t
  }
  const sigla = typeof o.sigla === 'string' ? o.sigla.toUpperCase() : ''
  if (!/^\p{L}{2,3}$/u.test(sigla)) return { codigo: 'geral.papel-sigla-invalida' }
  if (typeof o.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(o.color)) return { codigo: 'geral.papel-cor-invalida' }
  if (contrasteComBranco(o.color) < 3) return { codigo: 'geral.papel-cor-contraste' }
  if (!CUSTOM_ROLE_ZONES.includes(o.zone)) return { codigo: 'geral.papel-zona-invalida' }
  return { item: { ...item, sigla, color: o.color.toLowerCase(), zone: o.zone } }
}
// corpo do PUT: a lista inteira. { roles: Map } ou { codigo }
function validaListaDePapeis(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Array.isArray(body.roles)) return { codigo: 'geral.papeis-lista' }
  if (Object.keys(body).some((k) => k !== 'roles')) return { codigo: 'geral.papel-campo-desconhecido' }
  if (body.roles.length > MAX_CUSTOM_ROLES) return { codigo: 'geral.papeis-demais' }
  const roles = new Map()
  for (const o of body.roles) {
    if (o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).some((k) => !CUSTOM_ROLE_FIELDS.includes(k))) return { codigo: 'geral.papel-campo-desconhecido' }
    const r = validaPapel(o)
    if (r.codigo) return r
    if (roles.has(r.item.id)) return { codigo: 'geral.papel-id-repetido' }
    roles.set(r.item.id, r.item)
  }
  return { roles }
}
const customRolesList = () => [...customRoles.values()]
function loadCustomRoles() {
  let o
  try {
    if (fs.statSync(CUSTOM_ROLES_FILE).size > MAX_CUSTOM_ROLES_BYTES) return
    o = JSON.parse(fs.readFileSync(CUSTOM_ROLES_FILE, 'utf8'))
  } catch { return } // ausente ou corrompido: nenhum personalizado
  // fora do try: erro de programação no saneamento tem de aparecer, não virar lista vazia
  for (const e of Array.isArray(o?.roles) ? o.roles : []) {
    const r = validaPapel(e)
    if (r.item && !customRoles.has(r.item.id) && customRoles.size < MAX_CUSTOM_ROLES) customRoles.set(r.item.id, r.item)
  }
}
function saveCustomRoles() {
  fs.mkdirSync(path.dirname(CUSTOM_ROLES_FILE), { recursive: true })
  const tmp = `${CUSTOM_ROLES_FILE}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify({ roles: customRolesList() }, null, 2) + '\n', { mode: 0o600 })
  fs.renameSync(tmp, CUSTOM_ROLES_FILE) // gravação atômica
}
loadCustomRoles() // antes de profile-roles e appearance: os dois validam o papel

const PROFILE_ROLE_KEY_RE = /^[a-z0-9][a-z0-9._:*-]{0,79}$/
const MAX_PROFILE_ROLES = 200
const profileRoles = new Map()
function loadProfileRoles() {
  try {
    const o = JSON.parse(fs.readFileSync(PROFILE_ROLES_FILE, 'utf8'))
    if (o && typeof o === 'object' && !Array.isArray(o)) for (const [k, v] of Object.entries(o)) if (PROFILE_ROLE_KEY_RE.test(k) && papelAceito(v) && profileRoles.size < MAX_PROFILE_ROLES) profileRoles.set(k, v)
  } catch {} // ausente ou corrompido: tabela vazia
}
function saveProfileRoles() {
  fs.mkdirSync(path.dirname(PROFILE_ROLES_FILE), { recursive: true })
  const tmp = `${PROFILE_ROLES_FILE}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(profileRoles), null, 2) + '\n', { mode: 0o600 })
  fs.renameSync(tmp, PROFILE_ROLES_FILE) // gravação atômica
}
loadProfileRoles()
const profileRolesObj = () => Object.fromEntries(profileRoles)

// ---------- nomes de agentes dados pelo usuário (V1-106, #349) ----------
// { [projeto]: { instances: { 'sid/agentId': nome }, profiles: { roleKey: nome } } }. O nome de instância vale enquanto o sub-agente
// vive (descartado no agent.end, no fim da sessão e quando o agente sai da lista); o de perfil permanece. Tudo em Map: chaves como
// __proto__ ou constructor são chaves comuns. O nome do líder NÃO fica aqui: segue em session-titles.json (V1-86).
const MAX_AGENT_INSTANCE_NAMES = 500 // total, somando os projetos
const MAX_AGENT_PROFILE_NAMES = 200
const MAX_AGENT_NAME_LEN = 40
const MAX_AGENT_NAMES_BYTES = 1024 * 1024 // arquivo maior que isso é ignorado
// Carência desde a subida antes de varrer nomes de instância sem sub vivo (o sub morreu sem agent.end com o servidor fora). O plugin
// reenvia os subs vivos quando o servidor volta (resumeSubs): poll de 1 s, mas pode esperar o FAIL_COOLDOWN_MS (30 s), o prazo do
// poll (10 s) e o RESUME_GAP_MS (15 s), cerca de 1 min no pior caso; 5 min dá folga. 0 desliga.
const NOMES_CARENCIA_MS = Math.round(minEnv('ESCRITORIO_AGENT_NAMES_GRACE_SEG', 300) * 1000)
const SUBIU_EM = Date.now()
const agentNames = new Map() // projeto -> { instances: Map, profiles: Map }
const nomesMudados = new Set() // projetos com descarte ainda não transmitido por SSE
// Saneia: controle (C0, DEL, C1) vira espaço; marcas bidi e largura zero somem (o U+200D dos emojis fica); corta em 40 code points.
// Vazio = ''. Não texto = null.
function cleanAgentName(v) {
  if (typeof v !== 'string') return null
  const s = v.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/[\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim()
  const c = Array.from(s).slice(0, MAX_AGENT_NAME_LEN).join('').trim()
  return c.replace(/\u200d/g, '').trim() ? c : ''
}
// 'sid/agentId', cada parte de 1 a 80 caracteres, sem controle. Devolve [sid, agentId] ou null.
function partesDaInstancia(key) {
  const p = typeof key === 'string' && !temControle(key) ? key.split('/') : []
  return p.length === 2 && p.every((x) => x.length >= 1 && x.length <= 80) ? p : null
}
const totalDeNomes = (tabela) => { let n = 0; for (const t of agentNames.values()) n += t[tabela].size; return n }
function nomesDe(key) {
  const t = agentNames.get(key)
  return { instances: Object.fromEntries(t ? t.instances : []), profiles: Object.fromEntries(t ? t.profiles : []) }
}
function tabelaDe(key) {
  let t = agentNames.get(key)
  if (!t) { t = { instances: new Map(), profiles: new Map() }; agentNames.set(key, t) }
  return t
}
function loadAgentNames() {
  try {
    if (fs.statSync(AGENT_NAMES_FILE).size > MAX_AGENT_NAMES_BYTES) return
    const o = JSON.parse(fs.readFileSync(AGENT_NAMES_FILE, 'utf8'))
    const obj = (v) => v && typeof v === 'object' && !Array.isArray(v)
    if (!obj(o)) return
    for (const [k, v] of Object.entries(o)) {
      if (!validKey(k) || !obj(v)) continue
      for (const [chave, nome] of Object.entries(obj(v.instances) ? v.instances : {})) {
        const c = cleanAgentName(nome)
        if (c && partesDaInstancia(chave) && totalDeNomes('instances') < MAX_AGENT_INSTANCE_NAMES) tabelaDe(k).instances.set(chave, c)
      }
      for (const [chave, nome] of Object.entries(obj(v.profiles) ? v.profiles : {})) {
        const c = cleanAgentName(nome)
        if (c && PROFILE_ROLE_KEY_RE.test(chave) && totalDeNomes('profiles') < MAX_AGENT_PROFILE_NAMES) tabelaDe(k).profiles.set(chave, c)
      }
    }
  } catch {} // ausente ou corrompido: começa sem nomes
}
function saveAgentNames() {
  fs.mkdirSync(path.dirname(AGENT_NAMES_FILE), { recursive: true })
  const tmp = `${AGENT_NAMES_FILE}.${process.pid}.tmp`
  const o = []
  for (const [k, t] of agentNames) if (t.instances.size || t.profiles.size) o.push([k, nomesDe(k)])
  fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(o), null, 2) + '\n', { mode: 0o600 })
  fs.renameSync(tmp, AGENT_NAMES_FILE) // gravação atômica
}
// Descarta os nomes de instância do projeto cujas chaves passam no filtro. O SSE sai depois, em flushAgentNames (assim o agent.end
// chega antes ao escritório e o personagem não volta ao nome padrão antes de sair).
function descartarNomes(key, filtro) {
  const t = agentNames.get(key)
  if (!t) return
  let n = 0
  for (const chave of t.instances.keys()) if (filtro(chave)) { t.instances.delete(chave); n++ }
  if (!n) return
  nomesMudados.add(key)
  try { saveAgentNames() } catch (e) { console.error(termo('term.agent-names-nao-gravado', { detalhe: e.message })) }
}
function flushAgentNames() {
  for (const key of nomesMudados) broadcast(key, 'agent-names', nomesDe(key))
  nomesMudados.clear()
  flushAparencia() // V1-111 (#354)
}
// Sub-agente que saiu: perde o nome (#349) e a aparência (V1-111, #354).
function soltarInstancias(key, filtro) {
  descartarNomes(key, filtro)
  descartarAparencia(filtro)
}
// Varredura dos órfãos (chamada pelo lifecycleTick): só depois da carência, para não tirar o nome de quem ainda vai ser reenviado.
function varrerNomesOrfaos(now) {
  if (!(NOMES_CARENCIA_MS > 0) || now - SUBIU_EM < NOMES_CARENCIA_MS) return
  for (const key of agentNames.keys()) descartarNomes(key, (k) => !subVivo(key, ...k.split('/')))
  descartarAparencia((k) => k.includes('/') && !instanciaViva(k)) // V1-111 (#354): o líder fica (a sessão pode ser retomada, como o título do #317)
  flushAgentNames()
}
function subVivo(key, sid, agentId) {
  const s = projects.get(key)?.sessions.get(sid)
  return !!s && s.agents.some((a) => a.agentId === agentId && a.running)
}
loadAgentNames()

// ---------- aparência dos personagens (V1-111, #354) ----------
// { session: { sid | 'sid/agentId': override }, profile: { roleKey: override }, role: { papel: override } }, um só por servidor.
// Override = só campos conhecidos com valor das listas abaixo (cópia de Chars.PALETTE, src/20-characters.js; dev/core-test.mjs confere).
const APPEARANCE_ENUMS = {
  skin: ['#FFDCC2', '#F8CBA8', '#F0BC92', '#E0A878', '#C98C5C', '#A9704A', '#8A5634', '#6B3F25'],
  hair: ['#5B3A24', '#6B4630', '#3E2718', '#2A1B12', '#17120F', '#E6C673', '#CFA650', '#B6492B', '#D2691E', '#8B9099', '#3B82F6', '#EC4899', '#10B981', '#A855F7', '#F97316'],
  hairStyle: ['spiky', 'fringe', 'side_part', 'messy', 'bun', 'short', 'buzz', 'quiff', 'bob', 'ponytail', 'long', 'curly', 'afro'],
  eyes: ['#2B6CE0', '#3FA7D6', '#5B3A22', '#6A4A2A', '#3E8E41', '#7A5CC0', '#6B7280', '#C8892B', '#1F8A8A'],
  sleeve: ['#2F5DA8', '#D14B4B', '#3C8C5A', '#E2A33A', '#7B5BC4', '#4A4F5C', '#E8E2D4', '#2FA3A8'],
  pants: ['#3B5B92', '#2E4A7A', '#4A6FA5', '#B8A27A', '#C9B58A', '#2B2B33', '#3A3A44', '#5B6B3A'],
  shoes: ['#2B2B33', '#C0392B', '#2F6FDE', '#E8E8E8', '#3C8C5A', '#E2A33A'],
  accessory: ['none', 'glasses', 'headphones', 'cap', 'square_glasses', 'sunglasses', 'headset', 'beanie', 'bucket', 'bow'],
  shirt: ['role', '#2F5DA8', '#D14B4B', '#3C8C5A', '#E2A33A', '#7B5BC4', '#4A4F5C', '#E8E2D4', '#2FA3A8'],
  special: ['none', 'dgeison'],
  beard: ['none', 'mustache', 'full'],
  top: ['tee', 'dress_shirt', 'hoodie'],
  bottom: ['pants', 'shorts', 'overalls'],
}
const papelDeAparencia = (r) => r === 'manager' || r === 'po' || papelAceito(r) // ids de CONFIG.ROLES (embutidos e personalizados)
const APPEARANCE_KINDS = ['session', 'profile', 'role']
const MAX_APPEARANCE = 200 // por tabela
const MAX_APPEARANCE_BODY = 4 * 1024
const MAX_APPEARANCE_BYTES = 1024 * 1024 // arquivo maior que isso é ignorado
const appearance = { session: new Map(), profile: new Map(), role: new Map() }
// chave na forma guardada, ou null. session: 'sid' (líder) ou 'sid/agentId' (sub), como no #349.
function chaveDeAparencia(kind, key) {
  if (typeof key !== 'string') return null
  if (kind === 'role') return papelDeAparencia(key) ? key : null
  if (kind === 'profile') { const k = key.trim().toLowerCase(); return PROFILE_ROLE_KEY_RE.test(k) ? k : null }
  const p = temControle(key) ? [] : key.split('/')
  return p.length >= 1 && p.length <= 2 && p.every((x) => x.length >= 1 && x.length <= 80) ? key : null
}
// valor na forma canônica (hex sem diferenciar maiúsculas) ou null
function valorDeAparencia(campo, v) {
  if (!Object.hasOwn(APPEARANCE_ENUMS, campo) || typeof v !== 'string') return null
  const low = v.startsWith('#') ? v.toLowerCase() : null
  return APPEARANCE_ENUMS[campo].find((x) => (low ? x.toLowerCase() === low : x === v)) || null
}
function saneiaAparencia(o) { // do arquivo: descarta o que não valer
  const out = {}
  if (o && typeof o === 'object' && !Array.isArray(o)) for (const [campo, v] of Object.entries(o)) { const c = valorDeAparencia(campo, v); if (c) out[campo] = c }
  return Object.keys(out).length ? out : null
}
const aparenciaObj = () => Object.fromEntries(APPEARANCE_KINDS.map((k) => [k, Object.fromEntries(appearance[k])]))
function loadAppearance() {
  try {
    if (fs.statSync(APPEARANCE_FILE).size > MAX_APPEARANCE_BYTES) return
    const o = JSON.parse(fs.readFileSync(APPEARANCE_FILE, 'utf8'))
    for (const kind of APPEARANCE_KINDS) {
      const t = o?.[kind]
      if (!t || typeof t !== 'object' || Array.isArray(t)) continue
      for (const [k, v] of Object.entries(t)) {
        const chave = chaveDeAparencia(kind, k), a = saneiaAparencia(v)
        if (chave === k && a && appearance[kind].size < MAX_APPEARANCE) appearance[kind].set(k, a)
      }
    }
  } catch {} // ausente ou corrompido: começa vazio
}
function saveAppearance() {
  fs.mkdirSync(path.dirname(APPEARANCE_FILE), { recursive: true })
  const tmp = `${APPEARANCE_FILE}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(aparenciaObj(), null, 2) + '\n', { mode: 0o600 })
  fs.renameSync(tmp, APPEARANCE_FILE) // gravação atômica
}
// como os nomes (#349): o descarte é transmitido depois, por flushAgentNames, para o agent.end chegar antes
let aparenciaMudou = false
const enviarAparencia = () => { for (const k of projects.keys()) broadcast(k, 'appearance', { appearance: aparenciaObj() }) }
function descartarAparencia(filtro) {
  let n = 0
  for (const chave of appearance.session.keys()) if (filtro(chave)) { appearance.session.delete(chave); n++ }
  if (!n) return
  aparenciaMudou = true
  try { saveAppearance() } catch (e) { console.error(termo('term.appearance-nao-gravado', { detalhe: e.message })) }
}
function flushAparencia() {
  if (!aparenciaMudou) return
  aparenciaMudou = false
  enviarAparencia()
}
// sessão (líder) conhecida e aberta, ou sub rodando, em qualquer projeto
function instanciaViva(chave) {
  const [sid, agentId] = chave.split('/')
  for (const [key, pr] of projects) {
    if (agentId === undefined ? pr.sessions.get(sid)?.ended === false : subVivo(key, sid, agentId)) return true
  }
  return false
}
loadAppearance()

// ---------- cota de 5 h e semanal (V1-110, #353) ----------
// Da CONTA, não do projeto: um valor global, só em memória (some ao encerrar). Por janela { percent, resetsAt, readAt, reinicioEm };
// `reinicioEm` (hora do reinício antecipado aceito) é interno e nunca sai daqui. `readAt` = hora da resposta da API que trouxe o número.
const COTA_JANELAS = { five_hour: 5 * 3600 * 1000, seven_day: 7 * 24 * 3600 * 1000 }
const COTA_RESET_MAX = { five_hour: 6 * 3600 * 1000, seven_day: 8 * 24 * 3600 * 1000 } // teto do resetsAt, contado de agora
const COTA_QUEDA = 5 // pontos: queda (ou subida de leitura velha) maior que isto não é arredondamento, é reinício no meio
const cota = { five_hour: null, seven_day: null }
// janela de entrada -> { kind, percent, resetsAt, readAt } ou null
function limparJanelaCota(w, readAt, agora) {
  if (!w || typeof w !== 'object' || typeof w.kind !== 'string' || !Object.hasOwn(COTA_JANELAS, w.kind)) return null // kind objeto lançaria no hasOwn
  if (typeof w.percent !== 'number' || !Number.isFinite(w.percent) || w.percent < 0 || w.percent > 100) return null
  if (typeof readAt !== 'number' || !Number.isFinite(readAt) || readAt <= 0) return null
  const t = typeof w.resetsAt === 'string' ? Date.parse(w.resetsAt) : NaN
  const resetsAt = Number.isFinite(t) && t <= agora + COTA_RESET_MAX[w.kind] ? new Date(t).toISOString() : null
  return { kind: w.kind, percent: Math.round(w.percent * 10) / 10, resetsAt, readAt: Math.min(readAt, agora) }
}
// Fusão pura: devolve o próprio `atual` quando a leitura não muda nada.
function fundirCota(atual, nova, duracao) {
  const { percent, resetsAt, readAt } = nova
  const trocar = () => ({ percent, resetsAt, readAt, reinicioEm: null })
  if (!atual) return trocar()
  if (atual.resetsAt && resetsAt) {
    const d = Date.parse(resetsAt) - Date.parse(atual.resetsAt)
    // resetsAt diferente (mais cedo ou mais tarde: troca de conta, janela reancorada): vale a leitura mais nova, no empate o
    // resetsAt mais tarde; a marca de reinício é zerada. Leitura mais velha é ignorada.
    if (d !== 0) return readAt > atual.readAt || (readAt === atual.readAt && d > 0) ? trocar() : atual
  } else {
    // sem resetsAt de um lado: é a mesma janela, salvo se a guardada já venceu quando a nova foi lida
    const venceu = atual.resetsAt ? readAt >= Date.parse(atual.resetsAt) : readAt - atual.readAt > duracao
    if (venceu) return trocar()
  }
  if (atual.reinicioEm && readAt < atual.reinicioEm) return atual // lida antes do reinício: descartada por inteiro
  const fim = resetsAt || atual.resetsAt
  if (atual.readAt - readAt > 0 && percent - atual.percent > COTA_QUEDA) return atual // mais velha e bem maior: é de antes de um reinício
  if (readAt > atual.readAt && atual.percent - percent > COTA_QUEDA) return { percent, resetsAt: fim, readAt, reinicioEm: readAt }
  const maior = Math.max(atual.percent, percent)
  // o readAt só avança com leitura que confirma ou sobe o valor mostrado
  const lidoEm = percent >= atual.percent ? Math.max(atual.readAt, readAt) : atual.readAt
  if (maior === atual.percent && lidoEm === atual.readAt && fim === atual.resetsAt) return atual
  return { percent: maior, resetsAt: fim, readAt: lidoEm, reinicioEm: atual.reinicioEm }
}
const cotaPublica = () => Object.fromEntries(Object.keys(COTA_JANELAS).map((k) => [k, cota[k] && { percent: cota[k].percent, resetsAt: cota[k].resetsAt, readAt: cota[k].readAt }]))
function receberCota(data) {
  const agora = Date.now()
  let mudou = false
  for (const w of Array.isArray(data?.windows) ? data.windows.slice(0, 8) : []) {
    const nova = limparJanelaCota(w, data.readAt, agora)
    if (!nova) continue
    const depois = fundirCota(cota[nova.kind], nova, COTA_JANELAS[nova.kind])
    if (depois !== cota[nova.kind]) { cota[nova.kind] = depois; mudou = true }
  }
  if (mudou) for (const k of projects.keys()) broadcast(k, 'quota', { quota: cotaPublica() })
}

// ---------- elenco disponível (H8, #38) ----------
// Perfis de agentes (.md) que o plugin leu no session.start. Em memória, por projeto; o plugin reenvia a cada sessão.
const CAST_SOURCES = ['projeto', 'usuario', 'plugin', 'plugin-terceiro'] // V1-102 (#345): perfis de plugins instalados
const MAX_CAST = 100
const MAX_CAST_TOOLS = 40
const MAX_CAST_TOTAL = 10000 // V1-138 (#412): teto do `total` que o plugin informa
// { cast, total }: no máximo MAX_CAST itens; `total` conta todos os válidos e distintos do envio.
function cleanCast(list) {
  const out = []
  if (!Array.isArray(list)) return { cast: out, total: 0 }
  const seen = new Set()
  for (const e of list) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) continue
    const name = typeof e.name === 'string' ? e.name.trim().slice(0, 80) : ''
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(name) || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    if (out.length >= MAX_CAST) continue
    const toolsList = Array.isArray(e.tools) ? e.tools.filter((t) => typeof t === 'string' && t.trim()).slice(0, MAX_CAST_TOOLS).map((t) => t.trim().slice(0, 60)) : []
    const tools = toolsList.length ? toolsList : null // null = tools ausente ou vazia (herda tudo)
    out.push({
      name,
      description: typeof e.description === 'string' ? e.description.trim().slice(0, 400) : '',
      model: typeof e.model === 'string' ? e.model.trim().slice(0, 60) : '',
      effort: typeof e.effort === 'string' ? e.effort.trim().slice(0, 20) : null, // V1-166 (#484): '' = segue a sessão; null = plugin antigo, não informou
      tools,
      source: CAST_SOURCES.includes(e.source) ? e.source : 'plugin',
      role: papelAceito(e.role) ? e.role : null,
    })
  }
  return { cast: out, total: seen.size }
}

// ---------- criar perfil de agente (V1-116, #360) ----------
const MAX_PERFIL_BODY = 64 * 1024 // o arquivo tem teto de 8 KB; a folga é o escape do JSON
const PASTA_DO_USUARIO = process.env.ESCRITORIO_HOME_DIR || os.homedir() // os testes apontam para uma pasta temporária
const ORDEM_DO_CAST = { projeto: 0, usuario: 1, plugin: 2, 'plugin-terceiro': 3 }
// { bases } ou a recusa. A pasta do projeto vem só de launchCwd; projeto que o servidor não conhece é recusado.
function basesDoPerfil(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return { status: 400, codigo: 'geral.corpo-invalido' }
  for (const k of CAMPOS_DE_CAMINHO) if (Object.hasOwn(b, k)) return { status: 400, codigo: 'lancador.pasta-nao-aceita', params: { campo: k } }
  if (!validKey(b.project)) return { status: 400, codigo: 'geral.project-invalido' }
  const cwd = launchCwd(b.project)
  if (!cwd && (b.onde === 'projeto' || !projects.has(b.project))) return { status: 400, codigo: 'lancador.projeto-desconhecido' }
  return { bases: { projeto: cwd, usuario: PASTA_DO_USUARIO } }
}
// { codigo, params } do perfis.mjs -> Msg (um parâmetro também pode ser outra mensagem: o tipo do achado)
const msgDoPerfil = (r) => msg(r.codigo, r.params && Object.fromEntries(Object.entries(r.params).map(([k, v]) => [k, v && typeof v === 'object' ? msg(v.codigo) : v])))
// O perfil recém-criado entra no elenco sem esperar outra sessão, com a mesma limpeza e precedência (projeto > usuário > plugin).
function acrescentarAoElenco(key, entrada) {
  const [novo] = cleanCast([entrada]).cast
  if (!novo) return
  const pr = proj(key)
  const i = pr.cast.findIndex((e) => e.name.toLowerCase() === novo.name.toLowerCase())
  if (i >= 0 && ORDEM_DO_CAST[pr.cast[i].source] < ORDEM_DO_CAST[novo.source]) return
  if (i >= 0) pr.cast = pr.cast.map((e, j) => (j === i ? novo : e))
  else {
    if (pr.cast.length < MAX_CAST) pr.cast = [...pr.cast, novo] // cheio: só conta no total
    pr.castTotal = Math.max(pr.castTotal + 1, pr.cast.length)
  }
  broadcast(key, 'cast', { cast: pr.cast, total: pr.castTotal })
}

// V1-166 (#484): modelo e esforço recém-gravados. O perfil do usuário vale em todos os projetos; o do projeto, só no dele.
function atualizarModeloNoElenco(key, { onde, name, model, effort }) {
  for (const k of onde === 'usuario' ? [...projects.keys()] : [key]) {
    const pr = proj(k)
    if (!pr.cast.some((e) => e.source === onde && e.name === name)) continue
    pr.cast = pr.cast.map((e) => (e.source === onde && e.name === name ? { ...e, model: model.slice(0, 60), effort: effort.slice(0, 20) } : e))
    broadcast(k, 'cast', { cast: pr.cast, total: pr.castTotal })
  }
}

// ---------- sessões ----------
const numOrNull = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
// V1-23 (#188): ferramentas abertas (tool.start sem tool.end de mesmo callId), por sessão (s._tools: chave agentId|callId).
function openToolOf(s, agentId, now) {
  let best = null
  if (!s._tools) return null
  for (const t of s._tools.values()) {
    if ((t.agentId || null) !== (agentId || null) || (TOOL_MAX_MS > 0 && now - t.since > TOOL_MAX_MS)) continue
    if (!best || t.since < best.since) best = t
  }
  return best ? { name: best.name, target: best.target, since: best.since } : null
}
// V1-23: o fim do turno (turn.end) ou um prompt novo do líder significa que as ferramentas dele já devolveram (ex.: Esc não emite tool.end); os subs ficam intactos
function clearLeaderTools(s) { if (s._tools) for (const [k, t] of s._tools) if (!t.agentId) s._tools.delete(k) }
function hasOpenTool(s, now) { return !!s._tools && [...s._tools.values()].some((t) => TOOL_MAX_MS <= 0 || now - t.since <= TOOL_MAX_MS) }
// V1-53 (#247): comandos do líder em segundo plano (session.background); acima de TOOL_MAX_MS o valor é ignorado (teto de segurança).
// V1-131 (#392): o teto conta da última confirmação (`segundoPlanoTs` é renovado a cada `session.background`, inclusive no batimento do plugin).
function segundoPlanoDe(s, now) { return s.segundoPlano > 0 && !(TOOL_MAX_MS > 0 && now - (s.segundoPlanoTs || 0) > TOOL_MAX_MS) ? s.segundoPlano : 0 }
function publicSession(s) {
  const now = Date.now()
  return { id: s.id, launched: launched.has(s.id), ...(launched.get(s.id)?.modelRequested ? { modelRequested: launched.get(s.id).modelRequested } : {}), ...(launched.get(s.id)?.effortRequested ? { effortRequested: launched.get(s.id).effortRequested } : {}), ...(s.effort ? { effort: s.effort } : {}), role: roleOf(s.project, s.id), model: s.model || null, cwd: s.cwd || null, title: s.title || null, ...(typeof s.compactVia === 'string' ? { compactVia: s.compactVia } : {}), startedAt: s.startedAt, lastTs: s.lastTs, idle: s.idle, paradoDesde: s.paradoDesde || null, segundoPlano: segundoPlanoDe(s, now), stale: isStale(s, now), ended: s.ended, context: s.context, tool: openToolOf(s, null, now), agents: s.agents.map(({ _ts, endReason: _er, _cardLog, _cardCands, ...a }) => ({ ...a, ...cardDoAgente(s.project, { _cardLog, _cardCands }), tool: openToolOf(s, a.agentId, now) })), prompts: s.prompts.map((p) => ({ ...p })) }
}
// V1-212 (#559): card do sub-agente, só para exibição (não é vínculo de sessão e nada vai ao GitHub). O do `card-log` dele vence e vale
// mesmo que o quadro em cache ainda não o tenha; o lido da descrição, do branch ou do prompt só vale se existir no quadro, na ordem
// recebida. É resolvido a cada envio: o quadro pode carregar depois do agent.start.
const CARD_FONTES = ['descricao', 'branch', 'prompt']
const CARD_CANDS_MAX = 6
const numeroDeCard = (n) => Number.isInteger(n) && n >= 1 && n <= 999999
function anotarCard(a, d) {
  if (numeroDeCard(d.cardLog)) a._cardLog = d.cardLog
  if (!Array.isArray(d.cardCands)) return
  const novos = d.cardCands.slice(0, CARD_CANDS_MAX * 2).filter((c) => c && numeroDeCard(c.n) && CARD_FONTES.includes(c.fonte)).map((c) => ({ n: c.n, fonte: c.fonte }))
  const todos = [...(a._cardCands || []), ...novos].filter((c, i, l) => l.findIndex((x) => x.n === c.n) === i)
  a._cardCands = todos.sort((x, y) => CARD_FONTES.indexOf(x.fonte) - CARD_FONTES.indexOf(y.fonte)).slice(0, CARD_CANDS_MAX)
}
function cardDoAgente(key, a) {
  if (a._cardLog) return { cardNumber: a._cardLog, cardKey: sync.cardByNumber(key, a._cardLog)?.key || null, cardSource: 'card-log' }
  for (const c of a._cardCands || []) {
    const hit = sync.cardByNumber(key, c.n)
    if (hit) return { cardNumber: c.n, cardKey: hit.key, cardSource: c.fonte }
  }
  return {}
}
function isStale(s, now) { return !s.ended && STALE_MS > 0 && now - s.lastTs > STALE_MS && !hasOpenTool(s, now) }
function broadcastSession(key, s) { broadcast(key, 'session', { session: publicSession(s) }) }

// V1-88 (#319): tentativas de entrega de uma instrução cujo $.prompt.submit foi recusado pelo host (a 3ª falha a marca `failed`)
const INSTRUCAO_TENTATIVAS = 3
function confirmarInstrucao(pr, ev) {
  const d = ev.data || {}
  const ins = pr.instructions.find((x) => x.id === String(d.id || '') && (x.session || x.deliveredTo) === ev.session)
  if (!ins || ins.status !== 'delivered') return
  if (ev.type === 'instruction.accepted') { ins.acceptedAt = ev.ts; broadcast(ev.project, 'instruction', ins); return }
  ins.attempts = (ins.attempts || 0) + 1
  ins.error = clip(String(d.motivo || 'falha ao enviar o prompt à sessão'), 200)
  if (ins.attempts < INSTRUCAO_TENTATIVAS) { ins.status = 'queued'; delete ins.deliveredAt; delete ins.deliveredTo } // o próximo poll tenta de novo
  else ins.status = 'failed'
  broadcast(ev.project, 'instruction', ins)
}
// o prompt `source: instruction` da sessão marca startedAt na instrução entregue dela (casa pelo texto; senão, a mais antiga sem startedAt)
function marcarInstrucaoIniciada(pr, ev) {
  const full = String((ev.data && (ev.data.full || ev.data.text)) || '').trim()
  const abertas = pr.instructions.filter((x) => (x.session || x.deliveredTo) === ev.session && x.status === 'delivered' && !x.startedAt && !x.text.startsWith('/')) // comandos (/compact, /model...) o plugin executa sem prompt
  const ins = abertas.find((x) => x.text.trim() === full) || abertas.find((x) => full && x.text.trim().startsWith(full.slice(0, 200))) || abertas[0]
  if (!ins) return null
  ins.startedAt = ev.ts
  broadcast(ev.project, 'instruction', ins)
  return ins
}

// Aplica um evento ao estado da sessão; devolve a sessão.
const ROLE_RE = /^[a-z0-9_-]{1,24}$/ // V1-114: id de papel personalizado tem dígitos e até 24 caracteres
const ROLE_SOURCES = ['declared', 'profile', 'table', 'heuristic', 'user']
function applyEvent(pr, ev) {
  if (!ev.session) return null
  let s = pr.sessions.get(ev.session)
  if (!s && ev.type === 'papel.falha') return null // V1-214 (#561): é só um aviso; nunca cria sessão nem personagem
  if (!s) {
    s = { id: ev.session, project: ev.project, model: null, cwd: null, title: titleOf(ev.project, ev.session) || null, startedAt: ev.ts, lastTs: ev.ts, idle: false, stale: false, ended: false, context: null, agents: [], prompts: [] }
    pr.sessions.set(ev.session, s)
  }
  const d = ev.data
  const sub = !!ev.agentId // evento de sub-agente não mexe em modelo/ociosidade/contexto da sessão
  s.lastTs = ev.ts
  s.stale = false
  if (ev.agentId) { const ag = s.agents.find((x) => x.agentId === ev.agentId); if (ag) { ag._ts = ev.ts; if (ev.type !== 'agent.wait' && ev.type !== 'message') delete ag.esperando } } // V1-53: evento novo do sub o tira da espera; V1-77 (#299): `message` (só texto) não, o agent.report chega antes do fim da conversa
  if (!sub && typeof d.model === 'string' && d.model) s.model = clip(d.model, 80)
  const ctx = (o) => (o && numOrNull(o.used) !== null && numOrNull(o.max) !== null ? { used: o.used, max: o.max } : null)
  switch (ev.type) {
    case 'session.start':
      s.ended = false; s.idle = true; s.startedAt = ev.ts
      delete s._restored // V1-204 (#549): o plugin voltou
      if (typeof d.cwd === 'string') s.cwd = clip(d.cwd, 400)
      if (typeof d.title === 'string' && !titleOf(s.project, s.id)) s.title = clip(d.title, 120) // o nome do usuário (V1-86) vence o do host
      // V1-30 (#206): por onde a sessão compacta ('session' | 'command' | ''); ausente (plugin antigo) = desconhecido, a UI mantém o comportamento atual
      if (!sub && 'compactVia' in d) { if (d.compactVia === 'session' || d.compactVia === 'command' || d.compactVia === '') s.compactVia = d.compactVia; else delete d.compactVia }
      if (ctx(d.context) || ctx(d)) s.context = ctx(d.context) || ctx(d)
      break
    // V1-30 (#206): o /compact falhou pelo command.run por motivo que não é prazo nem veto (o host recusou ou nada foi compactado): esta sessão não compacta pelo escritório
    case 'command.result': if (!sub && d.command === 'compact' && d.ok === false && d.unsupported === true) s.compactVia = ''; break
    case 'session.end': s.ended = true; if (s._tools) s._tools.clear(); if (!sub) soltarInstancias(s.project, (k) => k.startsWith(s.id + '/')); break
    case 'prompt':
      if (!sub) {
        s.idle = false; clearLeaderTools(s)
        const ins = d.source === 'instruction' ? marcarInstrucaoIniciada(pr, ev) : null // V1-88 (#319): a sessão abriu um turno com a instrução do escritório
        // V1-176 (#494) e V1-204 (#549): turno automático (aviso, ou instrução de parado, handoff e resume); a escrita pela pessoa não é
        s._aviso = d.source === 'sistema' || !!(ins && (ins.auto || ins.kind === 'handoff' || ins.kind === 'resume'))
      }
      s.ended = false
      // O texto completo fica só no estado da sessão (os eventos levam só o resumo).
      if (!sub && typeof d.full === 'string' && d.full) {
        const text = clip(d.full, LEADER_PROMPT_MAX)
        s.prompts.push({ ts: ev.ts, text, source: d.source === 'instruction' || d.source === 'sistema' ? d.source : 'user', truncated: d.promptTruncated === true || d.full.length > LEADER_PROMPT_MAX })
        if (s.prompts.length > MAX_PROMPTS) s.prompts.splice(0, s.prompts.length - MAX_PROMPTS)
      }
      break
    case 'tool.start':
      if (!sub) s.idle = false
      s.ended = false
      if (typeof d.callId === 'string' && d.callId) {
        if (!s._tools) s._tools = new Map()
        if (s._tools.size < 200) s._tools.set((ev.agentId || '') + '|' + d.callId, { agentId: ev.agentId || null, name: clip(String(d.tool || ''), 60), target: clip(String(d.target || ''), 160), since: ev.ts })
      }
      break
    case 'tool.end': if (s._tools && typeof d.callId === 'string') s._tools.delete((ev.agentId || '') + '|' + d.callId); break
    // V1-88 (#319): "entregue ao plugin" (delivered) não prova que a sessão recebeu o prompt. O plugin confirma o $.prompt.submit (accepted) ou
    // avisa a recusa (failed): a instrução volta à fila até INSTRUCAO_TENTATIVAS e então fica `failed`, visível ao usuário (reenviar).
    case 'instruction.accepted': case 'instruction.failed': if (!sub) confirmarInstrucao(pr, ev); break
    case 'turn.end': if (!sub) { s.idle = true; clearLeaderTools(s); if (ctx(d.context) || ctx(d)) s.context = ctx(d.context) || ctx(d) } break
    case 'context': if (!sub && (ctx(d.context) || ctx(d))) s.context = ctx(d.context) || ctx(d); break
    case 'agent.start': {
      const id = clip(String(d.agentId || ev.agentId || ''), 80)
      if (!id) break
      let a = s.agents.find((x) => x.agentId === id)
      if (!a) { a = { agentId: id, subagentType: '', description: '', model: null, running: true }; s.agents.push(a) }
      a.subagentType = clip(String(d.subagentType || ''), 60)
      a.description = clip(String(d.description || ''), 120)
      a.model = typeof d.model === 'string' ? clip(d.model, 80) : a.model
      // H2 (#31): papel declarado pelo plugin. Valor inválido vira null (sem 400); o sanitizado volta ao evento (SSE).
      // H4 (#34): modelo pedido pelo líder (string curta ou null); o efetivo continua em `model`.
      if ('modelRequested' in d) a.modelRequested = d.modelRequested = typeof d.modelRequested === 'string' && d.modelRequested.trim() ? clip(d.modelRequested.trim(), 80) : null
      if ('role' in d) a.role = d.role = typeof d.role === 'string' && ROLE_RE.test(d.role) ? d.role : null
      if ('roleSource' in d) a.roleSource = d.roleSource = ROLE_SOURCES.includes(d.roleSource) ? d.roleSource : null
      if ('profile' in d) a.profile = d.profile = typeof d.profile === 'string' && d.profile.trim() ? clip(d.profile.trim(), 60) : null
      if (typeof d.prompt === 'string' && d.prompt) { a.prompt = clip(d.prompt, SUB_PROMPT_MAX); a.promptTruncated = d.promptTruncated === true || d.prompt.length > SUB_PROMPT_MAX }
      a.running = true; a._ts = ev.ts
      // #559: os candidatos crus não seguem no evento; segue o card resolvido
      anotarCard(a, d); delete d.cardLog; delete d.cardCands
      Object.assign(d, cardDoAgente(s.project, a))
      if (s.agents.length > MAX_AGENTS) {
        const i = s.agents.findIndex((x) => !x.running)
        const [fora] = s.agents.splice(i >= 0 ? i : 0, 1)
        soltarInstancias(s.project, (k) => k === s.id + '/' + fora.agentId)
      }
      break
    }
    // V1-212 (#559): o sub rodou o `card-log` dele, ou o branch da worktree dele apareceu. Só vale para sub-agente conhecido.
    case 'agent.card': {
      const id = clip(String(d.agentId || ev.agentId || ''), 80)
      const a = s.agents.find((x) => x.agentId === id)
      const n = d.number, fonte = d.fonte
      for (const k of Object.keys(d)) if (k !== 'agentId') delete d[k]
      if (!a || !numeroDeCard(n)) break
      anotarCard(a, fonte === 'card-log' ? { cardLog: n } : { cardCands: [{ n, fonte }] })
      Object.assign(d, cardDoAgente(s.project, a))
      break
    }
    // V1-53 (#247): o sub encerrou o turno mas segue preso a tarefa em segundo plano dele: continua vivo, marcado `esperando`
    case 'agent.wait': {
      const id = clip(String(d.agentId || ev.agentId || ''), 80)
      const a = s.agents.find((x) => x.agentId === id)
      if (a && a.running) { a.esperando = true; a._ts = ev.ts }
      break
    }
    case 'session.effort': // V1-57 (#256): effort efetivo da sessão principal (lista fechada; fora dela, ignora)
      if (!sub && typeof d.effort === 'string' && EFFORTS_LANCADOR.includes(d.effort)) s.effort = d.effort
      break
    // V1-53 (#247): quantos comandos próprios do líder rodam em segundo plano (só o número, nunca o texto do comando)
    case 'session.background':
      if (!sub) { const n = Number(d.n); s.segundoPlano = Number.isFinite(n) ? Math.max(0, Math.min(50, Math.trunc(n))) : 0; s.segundoPlanoTs = ev.ts; d.n = s.segundoPlano }
      break
    case 'agent.end': {
      const id = clip(String(d.agentId || ev.agentId || ''), 80)
      const a = s.agents.find((x) => x.agentId === id)
      if (a) { a.running = false; a.endReason = 'end'; delete a.esperando }
      if (s._tools) for (const [k, t] of s._tools) if (t.agentId === id) s._tools.delete(k)
      soltarInstancias(s.project, (k) => k === s.id + '/' + id)
      break
    }
  }
  return s
}

// Fecha sub-agentes que ficaram 'running' (fim perdido): marca running:false e emite agent.end
// sintético (o LiveDriver do escritório remove o sub-agente por ele).
function closeAgents(key, pr, s, pred, reason) {
  let n = 0
  for (const a of s.agents) {
    if (!a.running || !pred(a)) continue
    a.running = false; a.endReason = reason; delete a.esperando; n++
    if (s._tools) for (const [k, t] of s._tools) if (t.agentId === a.agentId) s._tools.delete(k)
    const ev = { id: newId('e'), project: key, session: s.id, type: 'agent.end', ts: Date.now(), agentId: a.agentId, data: { agentId: a.agentId, ok: false, reason } }
    pr.events.push(ev)
    broadcast(key, 'event', ev)
    soltarInstancias(key, (k) => k === s.id + '/' + a.agentId)
  }
  trimEvents(pr)
  if (n) broadcastSession(key, s)
  flushAgentNames()
  return n
}

function forgetSession(key, id) {
  const pr = projects.get(key)
  if (!pr || !pr.sessions.has(id)) return false
  pr.sessions.delete(id)
  if (titleOf(key, id)) setSessionTitle(key, id, '')
  soltarInstancias(key, (k) => k === id || k.startsWith(id + '/')) // o nome do líder é o título, removido acima
  pr.events = pr.events.filter((e) => e.session !== id)
  for (const [qid, q] of pr.questions) if (q.session === id) { pr.questions.delete(qid); soltarImagens(q) }
  savePending() // V1-204 (#549): as pendentes da sessão esquecida saem do arquivo
  broadcast(key, 'session', { session: { id, forgotten: true } })
  flushAgentNames()
  return true
}

// L6 (#145): retomada encadeada. O command.result do /compact (com o instructionId) decide: ok enfileira o `resume` como instrução
// comum para a mesma sessão, UMA vez (um evento repetido não duplica); erro não enfileira nada. O timer do plugin a entrega em ~1 s.
function chainResume(key, pr, ev) {
  const d = ev.data
  const ins = d && typeof d.instructionId === 'string' ? pr.instructions.find((x) => x.id === d.instructionId) : null
  if (!ins || !ins.resume || ins.resumeHandled) return
  ins.resumeHandled = true
  if (d.ok !== true) return
  const next = { id: newId('i'), project: key, session: ev.session || ins.deliveredTo || ins.session, text: ins.resume, kind: 'resume', after: ins.id, status: 'queued', createdAt: Date.now() }
  pr.instructions.push(next)
  broadcast(key, 'instruction', next)
}

// ---------- V1-38 (#215): LT parado ----------
// "LT" = sessão vinculada a um card (/card <N>) que não é o GP nem PO. Parado = ociosa, sem sub-agente vivo, sem ferramenta aberta e sem pergunta/decisão aberta.
// Só marca (selo `paradoDesde`) e avisa o GP uma vez por período parado; nada é arquivado nem encerrado. Sem texto de prompt ou token em log.
// V1-131 (#392): "parado" também é o LT que só espera uma mensagem, então o aviso manda conferir antes de dispensar e lembra que o
// vínculo pode não ter todos os cards do LT (ele pode ter outro em andamento). Tarefa em segundo plano é reconfirmada pelo batimento do plugin.
function paradoElegivel(key, pr, s, now) {
  if (s.ended || !s.idle || roleOf(key, s.id) !== 'lead') return false
  if (s.agents.some((a) => a.running) || hasOpenTool(s, now) || segundoPlanoDe(s, now) > 0) return false
  for (const q of pr.questions.values()) if (q.session === s.id && q.status === 'pending') return false
  return !!sync.cardOfSession(key, s.id)
}
// Marca ou limpa o `paradoDesde` da sessão; devolve true se mudou. `ts` = instante do turn.end quando a chamada vem de um evento.
function refreshParado(key, pr, s, now, ts) {
  if (PARADO_MS <= 0) return false
  const ok = paradoElegivel(key, pr, s, now)
  if (ok && !s.paradoDesde) { s.paradoDesde = ts || now; s._paradoAvisado = false; return true }
  if (!ok && s.paradoDesde) { s.paradoDesde = null; s._paradoAvisado = false; return true }
  return false
}
const hhmm = (ts) => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
// Enfileira UMA instrução para o GP com todos os LTs parados vencidos; a janela de agrupamento começa quando o primeiro vence.
function avisarParados(key, pr, now) {
  const due = [...pr.sessions.values()].filter((s) => s.paradoDesde && !s._paradoAvisado && now - s.paradoDesde >= PARADO_MS)
  if (!due.length) return
  const first = Math.min(...due.map((s) => s.paradoDesde))
  if (now - first < PARADO_MS + PARADO_GRUPO_MS) return
  const gpId = roles.get(key)
  const gp = gpId ? pr.sessions.get(gpId) : null
  for (const s of due) s._paradoAvisado = true // uma vez por período, com ou sem GP vivo
  if (!gp || gp.ended || isStale(gp, now)) return
  const nome = (s) => (s.title ? clip(s.title, 60) : s.id.slice(0, 8))
  // #559: a sessão pode ter vários cards; o aviso cita todos
  const desc = (s) => {
    const ns = (sync.cardOfSession(key, s.id)?.todos || []).map((c) => c.number).filter(Boolean)
    return `${nome(s)}${ns.length > 1 ? ` (cards ${ns.map((n) => '#' + n).join(', ')})` : ns.length ? ` (card #${ns[0]})` : ''}`
  }
  due.sort((a, b) => a.paradoDesde - b.paradoDesde)
  const text = due.length === 1
    ? `📋 Escritório: o LT ${desc(due[0])} está parado sem sub-agente desde ${hhmm(due[0].paradoDesde)}. Antes de agir, confira o que ele espera: fila de testes, QA, merge de outro card ou uma resposta sua. O aviso cita os cards vinculados à sessão, e o LT pode ter outro em andamento. Só dispense-o se nada mais faltar.`
    : `📋 Escritório: ${due.length} LTs estão parados sem sub-agente: ${due.map((s) => `${desc(s)} desde ${hhmm(s.paradoDesde)}`).join('; ')}. Antes de agir, confira o que cada um espera: fila de testes, QA, merge de outro card ou uma resposta sua. O aviso cita os cards vinculados a cada LT, e o LT pode ter outro em andamento. Só dispense-os se nada mais faltar.`
  const ins = { id: newId('i'), project: key, session: gp.id, text: clip(text, 8000), status: 'queued', createdAt: now, auto: true }
  pr.instructions.push(ins)
  broadcast(key, 'instruction', ins)
}

// ---------- uso de tokens (V1-170, #488): server/uso.mjs lê os transcripts num worker, só com consentimento ----------
const uso = criarUso({
  dados: DIR,
  claudeDir: process.env.CLAUDE_CONFIG_DIR || path.join(process.env.ESCRITORIO_HOME_DIR || os.homedir(), '.claude'),
  casa: os.homedir(),
  intervaloMs: minEnv('ESCRITORIO_USO_INTERVALO_SEG', 180) * 1000,
})
// { q } ou null se algum parâmetro estiver fora do formato
function consultaDoUso(sp) {
  const q = {}
  for (const k of ['de', 'ate']) { const v = sp.get(k); if (v !== null) { if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null; q[k] = v } }
  const projeto = sp.get('projeto'); if (projeto !== null) { if (!/^[0-9a-f]{16}$/.test(projeto)) return null; q.projeto = projeto }
  const por = sp.get('por'); if (por !== null) { q.por = por.split(','); if (!q.por.every((d) => Object.hasOwn(DIMENSOES_DO_USO, d))) return null }
  const limite = sp.get('limite'); if (limite !== null) { if (!/^[1-9]\d{0,5}$/.test(limite)) return null; q.limite = Number(limite) }
  return { q }
}

// #489: GET /api/uso/tarefas. { q } ou null se algum parâmetro estiver fora do formato.
const FILTROS_DE_TAREFAS = {
  de: /^\d{4}-\d{2}-\d{2}$/, ate: /^\d{4}-\d{2}-\d{2}$/, projeto: /^[0-9a-f]{16}$/,
  papel: /^[A-Za-z0-9][A-Za-z0-9_:.-]{0,63}$/, modelo: /^[a-z0-9][a-z0-9.:@[\]-]{0,79}$/,
  card: /^([1-9]\d{0,5}|gestao|nao-atribuido)$/, estado: /^(backlog|todo|in_progress|review|done|other|sem-estado)$/, limite: /^[1-9]\d{0,5}$/,
  // #491: o id exato de uma tarefa (só comparação de igualdade, nunca caminho nem regex)
  tarefa: /^(?:[0-9a-f]{16}|-):(?:card:[1-9]\d{0,5}|branch:[\p{L}\p{N}_][\p{L}\p{N}._/#+-]{0,99}|sessao:[A-Za-z0-9-]{1,64}|gestao|nao-atribuido)$/u,
}
function consultaDasTarefas(sp) {
  const q = {}
  for (const [k, re] of Object.entries(FILTROS_DE_TAREFAS)) { const v = sp.get(k); if (v !== null) { if (!re.test(v)) return null; q[k] = v } }
  return { q }
}
// O que só a thread principal sabe: quadros em cache, papéis atuais e nomes de sessão (o do usuário vence o do host).
function contextoDasTarefas() {
  const papeis = {}, titulos = {}
  for (const set of poRoles.values()) for (const id of set) papeis[id] = 'po'
  for (const id of roles.values()) papeis[id] = 'manager'
  for (const pr of projects.values()) for (const s of pr.sessions.values()) if (s.title) titulos[s.id] = s.title
  for (const m of sessionTitles.values()) for (const [id, t] of m) titulos[id] = t
  return { quadros: sync.quadrosConhecidos(), papeis, titulos }
}

// ---------- ciclo de vida: stale e auto-encerramento ----------
let idleSince = Date.now()
function lifecycleTick() {
  const now = Date.now()
  varrerFila(now) // V1-91 (#328)
  varrerNomesOrfaos(now) // V1-106 (#349)
  let live = false, viewers = 0
  for (const [key, pr] of projects) {
    viewers += pr.clients.size
    for (const s of pr.sessions.values()) {
      const st = isStale(s, now)
      if (st !== s.stale) { s.stale = st; broadcastSession(key, s) }
      // V1-53: sub `esperando` só fecha acima de ESPERA_MAX_MS; os demais seguem AGENT_STALE_MS
      if ((AGENT_STALE_MS > 0 || ESPERA_MAX_MS > 0) && !s.ended && !s.stale) closeAgents(key, pr, s, (a) => { const lim = a.esperando ? ESPERA_MAX_MS : AGENT_STALE_MS; return lim > 0 && now - (a._ts || s.startedAt) > lim && !openToolOf(s, a.agentId, now) }, 'stale')
      if (!s.ended && !s.stale) live = true
      if (refreshParado(key, pr, s, now)) broadcastSession(key, s)
    }
    avisarParados(key, pr, now)
  }
  uso.tick(live || viewers > 0) // releitura de tempos em tempos; não conta como atividade
  if (live || viewers > 0) idleSince = now
  else if (IDLE_EXIT_MS > 0 && now - idleSince >= IDLE_EXIT_MS) process.exit(0)
}
const tickMs = Math.max(50, Math.min(10000, NOMES_CARENCIA_MS / 4 || 10000, (IDLE_EXIT_MS > 0 || STALE_MS > 0 || PARADO_MS > 0 ? Math.min(IDLE_EXIT_MS || Infinity, STALE_MS || Infinity, PARADO_MS || Infinity) : 10000) / 4))
setInterval(lifecycleTick, tickMs).unref()

// ---------- GitHub Projects (quadro Kanban): ver server/github-sync.mjs ----------
const sync = createGithubSync({
  dir: DIR,
  broadcast,
  aoGravarLocal: uso.registrarColunasLocais, // #493
  projectInfo(key) {
    const pr = projects.get(key)
    if (!pr) return { cwds: [], viewers: 0, liveSessions: 0, sessions: [] }
    const now = Date.now()
    const ss = [...pr.sessions.values()].filter((s) => !s.ended)
    return { cwds: ss.map((s) => s.cwd).filter((c) => c && !isSpareCwd(c)), viewers: pr.clients.size, liveSessions: ss.filter((s) => !isStale(s, now)).length, sessions: [...pr.sessions.values()].map((s) => ({ id: s.id, ended: !!s.ended, stale: isStale(s, now) })) }
  },
})

// ---------- lançador de sessões (L1, #124) ----------
// Só a rota POST /api/sessions/launch cria sessão (um clique humano no escritório). Sem agendamento, retry ou evento que dispare.
const LAUNCH_DRYRUN = process.env.ESCRITORIO_LAUNCH_DRYRUN === '1'
// #151 (D3): o lançador (Nova sessão / Forçar encerramento) só existe no Windows. ESCRITORIO_LAUNCH=0 desliga e =1 liga (só para teste); em dry-run (testes) a capacidade é true.
const LAUNCH_CAP = process.env.ESCRITORIO_LAUNCH === '0' ? false : process.env.ESCRITORIO_LAUNCH === '1' ? true : (process.platform === 'win32' || LAUNCH_DRYRUN)
const launched = new Map() // sessionId lançada pelo escritório -> { pid, project, name, at } (para o L3: encerrar à força)
const lancadas = new Map() // V1-90 (#327): sessionId lançada -> { project, cwd, ended, desktop, proposalId }; sobrevive ao fim da sessão ("Levar ao app")
const DRYRUN_FAKE_PID = 4194300 // só para o dry-run calcular `taskkill /T /F /PID <pid>`; nunca é executado
const lastLaunch = new Map() // projeto -> epoch ms do último lançamento (limite de 1 a cada 5 s)
const isDir = (d) => { try { return fs.statSync(d).isDirectory() } catch { return false } }

// Único caminho de lançamento (rota "Nova sessão" e clique numa proposta). Devolve { status, body, headers? }; só abre terminal com status 200.
// V1-214 (#561): sessão pedida com papel que não apareceu no prazo: linha no feed (o escritório nunca assume LT em silêncio).
const PAPEL_PRAZO_MS = minEnv('ESCRITORIO_PAPEL_PRAZO_SEG', 60) * 1000
function avisarPapelNaoChegou(key, id, nome, papel) {
  const L = lancadas.get(id)
  if (!L || L.chegou) return
  const pr = proj(key)
  const ev = { id: newId('e'), project: key, session: id, type: 'papel.falha', ts: Date.now(), agentId: null, data: { motivo: 'nao-chegou', nome, papel } }
  pr.events.push(ev)
  trimEvents(pr)
  broadcast(key, 'event', ev)
}
// O papel nasce no lançamento (pelo --session-id). Se a sessão chegar sob outra chave de projeto, ele acompanha; só na 1a chegada.
function chegouLancada(key, id) {
  const L = lancadas.get(id)
  if (!L || !L.papel || L.chegou) return []
  L.chegou = true
  return L.papel === 'po' && L.project !== key ? setRole(key, id, 'po') : []
}

async function lancarSessao({ project, cwd, name, prompt, model, effort, papel }) {
  const erro = (status, error, headers) => ({ status, body: { error }, headers })
  if (!cwd) return erro(400, msg('lancador.projeto-desconhecido'))
  let plan
  try { papel = validatePapel(papel); plan = buildLaunch({ cwd, name, prompt, claudeBin: resolveClaude(process.env), model, effort }) } catch (e) {
    if (e instanceof LaunchError) return erro(e.code, e.msg)
    throw e
  }
  if (!LAUNCH_CAP) return erro(501, msg('lancador.so-windows'))
  const now = Date.now()
  const last = lastLaunch.get(project) || 0
  if (now - last < LAUNCH_COOLDOWN_MS) {
    const wait = Math.ceil((LAUNCH_COOLDOWN_MS - (now - last)) / 1000)
    return erro(429, msg('lancador.aguarde', { s: wait }), { 'retry-after': String(wait) })
  }
  const env = childEnv(process.env, { effort: plan.effort }) // sem ANTHROPIC_API_KEY nem ANTHROPIC_AUTH_TOKEN (e sem CLAUDE_CODE_EFFORT_LEVEL se houve effort)
  const pedido = { ...(plan.model ? { modelRequested: plan.model } : {}), ...(plan.effort ? { effortRequested: plan.effort } : {}) }
  lastLaunch.set(project, now)
  if (plan.name) { const t = cleanTitle(plan.name); if (t) setSessionTitle(project, plan.sessionId, t) } // V1-86: o nome do lançador já nasce como título (também em dry-run: é só um arquivo de nomes)
  if (papel === 'po') setRole(project, plan.sessionId, 'po') // V1-214: antes de a janela abrir, como o título
  const registrar = (pid) => {
    launched.set(plan.sessionId, { pid, project, name: plan.name, at: now, ...pedido })
    lancadas.set(plan.sessionId, { project, cwd, ended: false, desktop: null, proposalId: null, papel, chegou: false })
    if (papel) setTimeout(() => avisarPapelNaoChegou(project, plan.sessionId, plan.name, papel), PAPEL_PRAZO_MS).unref()
  }
  const semTerminal = (detalhe) => { lastLaunch.delete(project); setSessionTitle(project, plan.sessionId, ''); if (papel === 'po') setRole(project, plan.sessionId, 'lead'); return erro(500, msg('lancador.terminal-falhou', { detalhe })) }
  if (LAUNCH_DRYRUN) {
    if (process.env.ESCRITORIO_LAUNCH_DRYRUN_FALHA === '1') return semTerminal('dry-run') // só para teste: o terminal que não abre
    registrar(DRYRUN_FAKE_PID) // PID falso: o kill em dry-run só calcula o comando
    return { status: 200, body: { sessionId: plan.sessionId, pid: 0, dryRun: { file: plan.file, args: plan.args, cwd: plan.cwd, envHasApiKey: envHasApiVars(env), envHasEffortLevel: Object.keys(env).some((k) => k.toUpperCase() === 'CLAUDE_CODE_EFFORT_LEVEL'), ...pedido, ...(papel ? { papel } : {}) } } }
  }
  const child = spawn(plan.file, plan.args, { cwd: plan.cwd, env, detached: true, windowsHide: false, windowsVerbatimArguments: true, stdio: 'ignore' })
  const spawned = await new Promise((resolve) => { child.once('spawn', () => resolve(null)); child.once('error', (e) => resolve(e)) })
  if (spawned) return semTerminal(spawned.message)
  child.unref()
  registrar(child.pid)
  return { status: 200, body: { sessionId: plan.sessionId, pid: child.pid } }
}

// ---------- propostas de sessão (V1-90, #327) ----------
const PROPOSTA_PRAZO_PADRAO_MS = 900 * 1000, PROPOSTA_PRAZO_MAX_MS = 1200 * 1000
function acharProposta(id) {
  const ent = questionIndex.get(String(id || ''))
  return ent && ent.q.kind === 'session' ? ent : null
}
// Prazo vencido fecha a proposta: depois disso o clique leva 409.
function vencerProposta(ent) {
  const q = ent.q
  if (q.proposal.state !== 'pending' || !q.expiresAt || q.expiresAt > Date.now()) return
  q.proposal.state = 'expired'
  closeQuestion(ent.key, q, 'expired', { outcome: 'expired' }, 'prazo')
}
// POST /api/questions com kind 'session': valida com as MESMAS regras do lançador e resolve a pasta aqui (nunca vem do cliente).
function criarProposta(res, b) {
  const d = b.proposal && typeof b.proposal === 'object' && !Array.isArray(b.proposal) ? b.proposal : {}
  let name, prompt, model, effort, papel
  try { name = validateName(d.name); prompt = validatePrompt(d.prompt); model = validateModel(d.model); effort = validateEffort(d.effort); papel = validatePapel(d.papel) } catch (e) {
    if (e instanceof LaunchError) return send(res, e.code, { error: e.msg })
    throw e
  }
  const project = d.project === undefined || d.project === null || d.project === '' ? b.project : d.project
  if (!validKey(project)) return send(res, 400, { error: msg('geral.project-invalido') })
  if (!LAUNCH_CAP) return send(res, 501, { error: msg('lancador.so-windows') })
  const cwd = launchCwd(project)
  if (!cwd) return send(res, 400, { error: msg('lancador.projeto-desconhecido') })
  const now = Date.now()
  const x = b.expiresAt
  if (x !== undefined && x !== null && (typeof x !== 'number' || !Number.isFinite(x) || x <= now)) return send(res, 400, { error: msg('pergunta.expires-invalido') })
  const expiresAt = Math.round(Math.min(typeof x === 'number' ? x : now + PROPOSTA_PRAZO_PADRAO_MS, now + PROPOSTA_PRAZO_MAX_MS))
  const pr = proj(b.project)
  const q = {
    id: newId('q'), project: b.project, session: clip(String(b.session || ''), 80), agentId: clip(String(b.agentId || ''), 80) || null, kind: 'session',
    tool: clip(String(b.tool || 'ProporSessao'), 60), target: '', toolUseId: clip(String(b.toolUseId || ''), 80), files: [], title: '', questions: [],
    recommended: null, context: typeof b.context === 'string' ? clip(b.context, 1000) : '', allowFreeText: false,
    status: 'pending', answers: null, answeredBy: null, createdAt: now, answeredAt: null, expiresAt,
    proposal: { name, prompt, model, effort, papel, project, cwd, state: 'pending', sessionId: null, ended: false, desktop: null },
  }
  pr.questions.set(q.id, q)
  questionIndex.set(q.id, { key: b.project, q })
  setTimeout(() => vencerProposta({ key: b.project, q }), expiresAt - now + 20).unref()
  logDecisao('publicacao', '', q)
  broadcast(b.project, 'question', publicQuestion(q))
  return send(res, 200, { ok: true, id: q.id, viewers: pr.clients.size })
}
// Estado da sessão lançada (fim no terminal e "Levar ao app") refletido no cartão da proposta: republica como `question`.
function refletirNaProposta(id) {
  const L = lancadas.get(id)
  const ent = L && L.proposalId ? acharProposta(L.proposalId) : null
  if (!ent) return
  ent.q.proposal.ended = L.ended
  ent.q.proposal.cleared = L.cleared === true
  ent.q.proposal.desktop = L.desktop
  broadcast(ent.key, 'question', publicQuestion(ent.q))
}
function marcarFimLancada(id, ended) {
  const L = lancadas.get(id)
  if (!L || (L.ended === ended && !L.cleared)) return
  L.ended = ended
  L.cleared = false
  refletirNaProposta(id)
}
// /clear no terminal lançado: o processo segue com outro id; o /exit seguinte não encerra esta conversa. O cartão avisa.
function marcarTrocaDeId(id) {
  const L = lancadas.get(id)
  if (!L || L.cleared) return
  L.cleared = true
  refletirNaProposta(id)
}
function marcarDesktop(id, estado) {
  const L = lancadas.get(id)
  if (!L) return
  L.desktop = estado
  refletirNaProposta(id)
}
// Janela própria (terminal de verdade, sem redirecionar) e espera o código de saída; no prazo devolve -1 e não mata a janela.
const DESKTOP_PRAZO_MS = minEnv('ESCRITORIO_DESKTOP_PRAZO_SEG', 60) * 1000
function abrirNoApp(plan) {
  return new Promise((resolve) => {
    let child
    try { child = spawn(plan.file, plan.args, { cwd: plan.cwd, env: childEnv(process.env), detached: true, windowsHide: false, windowsVerbatimArguments: true, stdio: 'ignore' }) } catch { return resolve(-1) }
    const t = setTimeout(() => { try { child.unref() } catch {} resolve(-1) }, DESKTOP_PRAZO_MS)
    child.once('error', () => { clearTimeout(t); resolve(-1) })
    child.once('exit', (code) => { clearTimeout(t); resolve(code === null ? -1 : code) })
  })
}
// Pastas conhecidas de um projeto: cwds das sessões vivas (mais recentes primeiro) e o cwds.json que o servidor persiste. Nunca um caminho vindo do cliente.
function knownCwds(key) {
  const out = []
  const pr = projects.get(key)
  if (pr) for (const s of [...pr.sessions.values()].sort((a, b) => b.lastTs - a.lastTs)) if (!s.ended && s.cwd && !isSpareCwd(s.cwd)) out.push(s.cwd)
  try {
    const j = JSON.parse(fs.readFileSync(path.join(DIR, 'cwds.json'), 'utf8'))
    if (j && Array.isArray(j[key])) for (const c of j[key]) if (typeof c === 'string' && c && !isSpareCwd(c)) out.push(c)
  } catch {}
  return out
}
// L3 (#126): encerrar a sessão lançada. Só vale para sessões do Map `launched` (as que o próprio escritório abriu).
const ENDED_REASON = 'killed'
function markEnded(key, id, reason) {
  const pr = projects.get(key)
  const s = pr ? pr.sessions.get(id) : null
  if (pr) pr.instructions = pr.instructions.filter((x) => !(x.session === id && x.status === 'queued')) // o /exit pendente não tem mais destino
  if (!s) return false
  if (!s.ended) {
    const ev = { id: newId('e'), project: key, session: id, type: 'session.end', ts: Date.now(), agentId: null, data: { reason } }
    applyEvent(pr, ev)
    pr.events.push(ev)
    trimEvents(pr)
    broadcast(key, 'event', ev)
    closeAgents(key, pr, s, () => true, reason)
    flushAgentNames()
    closeWaiting(key, pr, id, 'chat', 'session.end')
    savePending()
  }
  marcarFimLancada(id, true)
  broadcastSession(key, s)
  return true
}
const launchCwd = (key) => knownCwds(key).find(isDir) || null
function launchProjects() {
  const keys = new Set(projects.keys())
  try { const j = JSON.parse(fs.readFileSync(path.join(DIR, 'cwds.json'), 'utf8')); if (j && typeof j === 'object') for (const k of Object.keys(j)) keys.add(k) } catch {}
  return [...keys].filter((k) => validKey(k) && launchCwd(k)).sort().map((k) => ({ key: k, folder: path.basename(launchCwd(k)) }))
}

// ---------- rotas da fila de pedidos de sessão (V1-91, #328) ----------
// POST /api/session-queue: mesmas validações do lançador; a pasta é resolvida aqui (nunca vem do cliente). Não depende do lançador (Windows).
function gravarNaFila(res, b) {
  for (const k of ['cwd', 'path', 'folder', 'dir']) if (k in b) return send(res, 400, { error: msg('lancador.pasta-nao-aceita', { campo: k }) })
  if (!validKey(b.project)) return send(res, 400, { error: msg('geral.project-invalido') })
  let name, prompt, model, effort, papel
  try { name = validateName(b.name); prompt = validatePrompt(b.prompt); model = validateModel(b.model); effort = validateEffort(b.effort); papel = validatePapel(b.papel) } catch (e) {
    if (e instanceof LaunchError) return send(res, e.code, { error: e.msg })
    throw e
  }
  const alvo = b.targetProject === undefined || b.targetProject === null || b.targetProject === '' ? b.project : b.targetProject
  if (!validKey(alvo)) return send(res, 400, { error: msg('geral.project-invalido') })
  const folder = launchCwd(alvo)
  if (!folder) return send(res, 400, { error: msg('lancador.projeto-desconhecido') })
  varrerFila()
  if (filaDe(b.project).filter((x) => !FILA_FINAIS.has(x.state)).length >= FILA_MAX_PENDENTES) return send(res, 429, { error: msg('sessao.fila-pendentes-demais', { max: FILA_MAX_PENDENTES }) })
  while (fila.length >= FILA_MAX) { // tira o final mais antigo; sem nenhum final, recusa
    const finais = fila.filter((x) => FILA_FINAIS.has(x.state)).sort((a, z) => a.updatedAt - z.updatedAt)
    if (!finais.length) return send(res, 429, { error: msg('sessao.fila-cheia') })
    fila.splice(fila.indexOf(finais[0]), 1)
  }
  const now = Date.now()
  const item = {
    id: newId('f'), project: b.project, session: clip(String(b.session || ''), 80), name, prompt, model, effort, papel, folder,
    context: typeof b.context === 'string' ? clip(b.context, 1000) : '', state: 'pendente', createdAt: now, updatedAt: now, deliveries: 0, turnId: null, outcome: null,
  }
  fila.push(item)
  publicarFila([item.project])
  return send(res, 200, { ok: true, id: item.id, gp: roles.has(item.project) })
}
// Só o Gerente do projeto. Sem await entre a conferência e a marca: dois claims seguidos nunca recebem o mesmo pedido.
function entregarFila(res, b) {
  if (!validKey(b.project)) return send(res, 400, { error: msg('geral.project-invalido') })
  const session = typeof b.session === 'string' ? b.session.slice(0, 80) : ''
  const turnId = typeof b.turnId === 'string' ? b.turnId.slice(0, 120) : ''
  if (!session || !turnId) return send(res, 400, { error: msg('sessao.fila-turno-invalido') })
  if (roles.get(b.project) !== session) return send(res, 403, { error: msg('sessao.fila-so-gerente') })
  varrerFila()
  const now = Date.now()
  const items = filaDe(b.project).filter((x) => x.state === 'pendente' && isDir(x.folder))
  for (const x of items) { x.state = 'entregue'; x.turnId = turnId; x.deliveries += 1; x.updatedAt = now; x.outcome = null }
  if (items.length) publicarFila([b.project])
  return send(res, 200, { items })
}
function resultadoDaFila(res, id, b) {
  if (!['executado', 'recusado', 'nao-tentado'].includes(b.outcome)) return send(res, 400, { error: msg('sessao.fila-resultado-invalido') })
  varrerFila()
  const x = fila.find((i) => i.id === id)
  if (!x) return send(res, 404, { error: msg('sessao.fila-desconhecida') })
  const mesmoTurno = typeof b.turnId === 'string' && b.turnId !== '' && x.turnId === b.turnId
  // `executado` atrasado (o prazo de entrega venceu durante o turno) também vale: a sessão foi aberta, não pode ser entregue de novo.
  const atrasado = b.outcome === 'executado' && (x.state === 'pendente' || x.state === 'expirado')
  if (!mesmoTurno || !(x.state === 'entregue' || atrasado)) return send(res, 409, { error: msg('sessao.fila-nao-entregue') })
  x.outcome = b.outcome
  x.updatedAt = Date.now()
  if (b.outcome === 'executado') x.state = 'executado'
  else { x.state = x.deliveries >= FILA_MAX_ENTREGAS ? 'expirado' : 'pendente'; x.turnId = null }
  publicarFila([x.project])
  return send(res, 200, { ok: true, state: x.state })
}
function descartarDaFila(res, id) {
  varrerFila()
  const x = fila.find((i) => i.id === id)
  if (!x) return send(res, 404, { error: msg('sessao.fila-desconhecida') })
  if (FILA_FINAIS.has(x.state)) return send(res, 409, { error: msg('sessao.fila-final') })
  x.state = 'descartado'
  x.updatedAt = Date.now()
  publicarFila([x.project])
  return send(res, 200, { ok: true })
}

// ---------- helpers HTTP ----------
function send(res, code, obj, extra = {}) {
  const body = JSON.stringify(expandir(obj)) // V1-73 (#291): mensagem do catálogo vira texto + <campo>Code + <campo>Params
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra })
  res.end(body)
}
function readBody(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0, over = false
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      if (size > max) over = true // continua drenando para o cliente receber o 413
      else chunks.push(c)
    })
    req.on('end', () => {
      if (over) { const m = msg('geral.corpo-grande'); return reject(Object.assign(new Error(m.texto), { code: 413, msg: m })) }
      if (!chunks.length) return resolve({})
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) } catch { const m = msg('geral.json-invalido'); reject(Object.assign(new Error(m.texto), { code: 400, msg: m })) }
    })
    req.on('error', reject)
  })
}

let officeCache = null
function loadOffice() {
  for (const rel of ['../dist/escritorio-agentes.html', '../office/escritorio-agentes.html']) {
    try {
      const f = path.join(HERE, rel)
      const st = fs.statSync(f)
      if (!officeCache || officeCache.f !== f || officeCache.mtime !== st.mtimeMs) officeCache = { f, mtime: st.mtimeMs, html: fs.readFileSync(f, 'utf8') }
      return officeCache.html
    } catch {}
  }
  return null
}

let pocHtml = null // #160: null quando poc.html não existe (pacote de distribuição); GET /poc responde 404
function loadPoc() {
  try { pocHtml = fs.readFileSync(path.join(HERE, 'poc.html'), 'utf8') } catch { pocHtml = null }
}
loadPoc()

// ---------- rotas ----------
async function route(req, res) {
  const url = new URL(req.url, `http://${HOST}:${PORT}`)
  const p = url.pathname
  const m = req.method

  if (!hostOriginOk(req)) return send(res, 403, { error: msg('geral.host-recusado') })

  if (m === 'GET' && p === '/api/health') return send(res, 200, { ok: true, name: 'escritorio-agentes', version: VERSION, port: PORT, launch: LAUNCH_CAP })

  if (m === 'GET' && p === '/poc') {
    if (pocHtml === null) return send(res, 404, { error: msg('geral.nao-encontrado') })
    // A página não contém segredo; o token chega pelo fragmento (#token=) e vai só em cabeçalho.
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'" })
    return res.end(pocHtml)
  }

  if (m === 'GET' && p === '/favicon.ico') { res.writeHead(204); return res.end() }

  if (m === 'GET' && p === '/office') {
    // Sem segredo: o token chega pelo fragmento (#token=) e a página o manda só em cabeçalho.
    const html = loadOffice()
    if (html === null) return send(res, 404, { error: msg('geral.office-nao-encontrado') })
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data: blob:; font-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'" })
    return res.end(html)
  }

  if (m === 'GET' && p.startsWith('/abrir/')) {
    const t = p.slice('/abrir/'.length)
    const v = /^[0-9a-f]{32}$/.test(t) ? usarTicket(t) : null
    if (!v) {
      res.writeHead(410, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' })
      return res.end(termo('term.pagina-link-usado'))
    }
    // O token vai só no Location (fragmento: nunca chega ao servidor nem a logs). Nada é registrado em log aqui.
    res.writeHead(302, { location: `/office?project=${encodeURIComponent(v.project)}#token=${TOKEN}`, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' })
    return res.end()
  }

  if (!p.startsWith('/api/')) return send(res, 404, { error: msg('geral.nao-encontrado') })
  if (!tokenOk(req)) return send(res, 401, { error: msg('geral.token-invalido') })

  if (m === 'GET' && p === '/api/versao') {
    const registro = versaoRegistrada()
    return send(res, 200, { versao: VERSION, canal: canalDe(HERE), marketplace: marketplaceDe(HERE), registro, divergente: registro !== null && registro !== VERSION, fixado: marketplaceFixado() })
  }

  // V1-21 (#181): versão nova e atualização (ações de lista fixa; nenhum valor do corpo vira argumento).
  if (m === 'GET' && p === '/api/versao/nova') {
    return send(res, 200, await checarVersao({ atual: VERSION, canal: canalDe(HERE), forcar: url.searchParams.get('forcar') === '1' }))
  }
  if (m === 'POST' && p === '/api/versao/atualizar') {
    const b = await readBody(req)
    let plano
    try { plano = planejar(b && b.acao, { canal: canalDe(HERE), marketplace: marketplaceDe(HERE), fixado: marketplaceFixado(), pastaPlugin: path.dirname(HERE) }) } catch (e) {
      if (e instanceof AtualizarErro) return send(res, e.code, { error: e.msg, acoes: ACOES })
      throw e
    }
    if (atualizando) return send(res, 409, { error: msg('versao.em-andamento') })
    atualizando = true
    try {
      const r = await executar(plano)
      return send(res, 200, r.ok ? { ok: true, acao: b.acao, saida: r.saida, proximosPassos: PROXIMOS_PASSOS_MSG } : { ok: false, acao: b.acao, error: r.erroMsg, saida: r.saida })
    } finally { atualizando = false }
  }

  // --- eventos sessão -> escritório ---
  if (m === 'POST' && p === '/api/abrir') {
    const b = await readBody(req)
    if (!validKey(b.project)) return send(res, 400, { error: msg('geral.project-invalido') })
    return send(res, 200, { ticket: criarTicket(b.project), expiresInMs: TICKET_TTL_MS })
  }

  if (m === 'POST' && p === '/api/events') {
    const b = await readBody(req)
    if (!validKey(b.project)) return send(res, 400, { error: msg('geral.project-invalido') })
    // V1-110 (#353): a cota é da conta: não cria sessão nem projeto, não entra no feed e não mexe em ociosidade.
    if (b.type === 'quota') { receberCota(b.data); return send(res, 200, { ok: true }) }
    const pr = proj(b.project)
    let data = b.data && typeof b.data === 'object' && !Array.isArray(b.data) ? b.data : {}
    if (String(b.type) === 'message') { const { agentId: dAg } = data; data = sanitizeMessage(data); if (typeof dAg === 'string') data.agentId = dAg } // V1-34 (#211)
    const agentId = clip(String(b.agentId || data.agentId || ''), 80) || null
    // V1-176 (#494): plugin antigo manda `user` num aviso automático. Só sem origin (ou 'unclassified'): senão a origem decide.
    if (b.type === 'prompt' && data.source === 'user' && (!data.origin || data.origin === 'unclassified') && ehAvisoAutomatico(data.full || data.text)) data = { ...data, source: 'sistema' }
    const ev = { id: newId('e'), project: b.project, session: clip(String(b.session || ''), 80), type: clip(String(b.type || 'unknown'), 40), ts: numOrNull(b.ts) && b.ts > 0 ? b.ts : Date.now(), agentId, data }
    // V1-22 (#182): evento de sub-agente desconhecido (reinício) ou encerrado por inatividade: reabre com agent.start sintético.
    if (agentId && ev.session && ev.type !== 'agent.start' && ev.type !== 'agent.end' && ev.type !== 'agent.card') { // #559: agent.card não reabre
      const s0 = pr.sessions.get(ev.session)
      const old = s0 && s0.agents.find((x) => x.agentId === agentId)
      // V1-53: fechado por `end` só reabre quando volta a agir (tool.start ou agent.wait); outros eventos tardios não
      const voltou = ev.type === 'tool.start' || ev.type === 'agent.wait'
      if (!(s0 && s0.ended) && (!old || (!old.running && (old.endReason === 'stale' || (voltou && old.endReason === 'end'))))) {
        const sd = { agentId, revived: true, subagentType: old ? old.subagentType : '', description: old ? old.description : '', model: old ? old.model : null }
        for (const k of ['role', 'roleSource', 'profile', 'modelRequested']) if (old && old[k] != null) sd[k] = old[k]
        const sev = { id: newId('e'), project: b.project, session: ev.session, type: 'agent.start', ts: ev.ts, agentId, data: sd }
        const ss = applyEvent(pr, sev)
        pr.events.push(sev)
        broadcast(b.project, 'event', sev)
        if (ss) broadcastSession(b.project, ss)
      }
    }
    const sess = applyEvent(pr, ev)
    const roleChanged = sess && ev.type === 'session.start' && !agentId && (data.role === 'manager' || (data.role === 'po' && roleOf(b.project, sess.id) !== 'manager')) ? setRole(b.project, sess.id, data.role) : []
    if (sess && !agentId && ev.type === 'session.start') roleChanged.push(...chegouLancada(b.project, sess.id)) // V1-214 (#561)
    // Eventos continuam leves: o prompt completo já foi para o estado da sessão.
    if ('full' in data || 'prompt' in data || 'promptTruncated' in data) { const { full: _f, prompt: _p, promptTruncated: _t, ...rest } = data; ev.data = rest }
    pr.events.push(ev)
    trimEvents(pr)
    broadcast(b.project, 'event', ev)
    if (sess && !agentId && ((ev.type === 'prompt' && data.source === 'user') || ev.type === 'session.end')) closeWaiting(b.project, pr, sess.id, 'chat', ev.type === 'prompt' ? 'prompt-do-usuario' : 'session.end') // V1-18: a pessoa respondeu pelo chat (ou a sessão acabou)
    if (sess && !agentId && ev.type === 'session.end') savePending() // V1-204 (#549): pendentes de sessão encerrada saem do arquivo
    if (sess) refreshParado(b.project, pr, sess, Date.now(), ev.type === 'turn.end' && !agentId ? ev.ts : 0) // V1-38 (#215)
    if (sess) broadcastSession(b.project, sess)
    if (sess && ev.type === 'session.start' && !agentId && sess.cwd) sync.noteCwd(b.project, sess.cwd)
    if (sess && ev.type === 'session.start' && !agentId) marcarFimLancada(sess.id, false) // V1-90: reaberta no terminal, volta a não poder ir ao app
    if (sess && !agentId) sync.sessionEvent(b.project, { sessionId: sess.id, type: ev.type, cwd: sess.cwd }) // K7: movimento sugerido/automático
    sync.touch(b.project)
    if (ev.type === 'command.result' && !agentId) chainResume(b.project, pr, ev)
    for (const x of roleChanged) if (x !== sess) broadcastSession(b.project, x) // o Gerente anterior, rebaixado
    // Rede de segurança: fim da sessão principal encerra os sub-agentes que ainda constam como rodando.
    if (sess && ev.type === 'session.end' && !agentId) {
      closeAgents(b.project, pr, sess, () => true, 'session.end')
      // L3 (#126): a sessão lançada acabou: esquece o PID. /clear e resume trocam o id e o processo segue vivo: mantém.
      if (data.reason !== 'clear' && data.reason !== 'resume') { launched.delete(sess.id); marcarFimLancada(sess.id, true) }
      else if (data.reason === 'clear') marcarTrocaDeId(sess.id)
    }
    flushAgentNames() // V1-106: depois do evento, para o agent.end/session.end chegar antes da tabela sem o nome
    return send(res, 200, { ok: true, id: ev.id })
  }

  // --- SSE para o navegador ---
  if (m === 'GET' && p === '/api/stream') {
    const key = url.searchParams.get('project')
    if (!validKey(key)) return send(res, 400, { error: msg('geral.project-invalido') })
    const pr = proj(key)
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' })
    pr.clients.add(res)
    const open = [...pr.questions.values()].filter((q) => q.status === 'pending').map(publicQuestion)
    const snap = { events: snapshotEvents(pr), sessions: [...pr.sessions.values()].map(publicSession), openQuestions: open, questions: [...pr.questions.values()].map(publicQuestion), instructions: pr.instructions.slice(-20), profileRoles: profileRolesObj(), agentNames: nomesDe(key), appearance: aparenciaObj(), customRoles: customRolesList(), quota: cotaPublica(), cast: pr.cast, castTotal: pr.castTotal, launch: LAUNCH_CAP, sessionQueue: (varrerFila(), filaDe(key)) }
    res.write(`event: snapshot\ndata: ${JSON.stringify(snap)}\n\n`)
    res.write(`event: board\ndata: ${JSON.stringify(sync.snapshot(key))}\n\n`)
    res.write(`event: board.suggest\ndata: {"reset":true}\n\n`) // K7: zera e reenvia as sugestões abertas
    for (const sg of sync.pendingSuggestions(key)) res.write(`event: board.suggest\ndata: ${JSON.stringify(sg)}\n\n`) // K7: sugestões ainda abertas
    sync.viewerChanged(key)
    const hb = setInterval(() => { try { res.write(': hb\n\n') } catch {} }, 15000)
    req.on('close', () => { clearInterval(hb); pr.clients.delete(res); sync.viewerChanged(key) })
    return
  }

  // --- imagens (V1-215, #562): corpo binário com limite próprio; o tipo vem do conteúdo; leitura só pelo id gerado aqui ---
  if (m === 'POST' && p === '/api/attachments') {
    const key = url.searchParams.get('project')
    if (!validKey(key)) return send(res, 400, { error: msg('geral.project-invalido') })
    const parte = Number(url.searchParams.get('parte') || 1), partes = Number(url.searchParams.get('partes') || 1)
    try {
      return send(res, 200, { ok: true, ...anexos.receberParte(key, { parte, partes, envio: url.searchParams.get('envio') || '' }, await lerCorpoBinario(req)) })
    } catch (e) {
      if (!(e instanceof AnexoErro)) throw e
      if (res.destroyed) return
      return send(res, e.code, { error: e.msg })
    }
  }
  if (m === 'GET' && p.startsWith('/api/attachments/')) {
    const id = p.slice('/api/attachments/'.length)
    const a = idDeAnexo(id) ? await anexos.ler(id) : null
    if (!a) return send(res, 404, { error: msg('anexo.desconhecido') })
    res.writeHead(200, { 'content-type': a.tipo, 'content-length': a.dados.length, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox", 'cross-origin-resource-policy': 'same-origin', 'referrer-policy': 'no-referrer' })
    return res.end(a.dados)
  }

  // --- perguntas / permissões ---
  if (m === 'POST' && p === '/api/questions') {
    const b = await readBody(req)
    if (!validKey(b.project)) return send(res, 400, { error: msg('geral.project-invalido') })
    if (b.kind === 'session') return criarProposta(res, b) // V1-90 (#327): proposta de sessão
    const kind = ['permission', 'decision', 'waiting'].includes(b.kind) ? b.kind : 'ask'
    if (kind !== 'permission' && !Array.isArray(b.questions)) return send(res, 400, { error: msg('pergunta.questions-lista') })
    // V1-18 (#178): decision exige 2 a 4 opções; waiting aceita 0 a 4 (o excedente é cortado).
    const opts0 = kind !== 'permission' && b.questions[0] && Array.isArray(b.questions[0].options) ? b.questions[0].options : []
    if (kind === 'decision' && (opts0.length < 2 || opts0.length > 4)) return send(res, 400, { error: msg('pergunta.decision-opcoes') })
    const questions = kind === 'permission' ? [] : b.questions.slice(0, 4).map((x, i) => (kind === 'waiting' && i === 0 && x && Array.isArray(x.options) ? { ...x, options: x.options.slice(0, 4) } : x))
    const recommended = Number.isInteger(b.recommended) && b.recommended >= 0 && b.recommended < Math.min(opts0.length, 4) ? b.recommended : null
    // expiresAt (epoch ms, opcional): prazo da permissão. Número finito, no futuro e em até 24 h; senão 400.
    let expiresAt = null
    if (b.expiresAt !== undefined && b.expiresAt !== null) {
      const x = b.expiresAt
      if (typeof x !== 'number' || !Number.isFinite(x) || x <= Date.now() || x > Date.now() + MAX_EXPIRES_MS) return send(res, 400, { error: msg('pergunta.expires-invalido') })
      expiresAt = Math.round(x)
    }
    const pr = proj(b.project)
    // V1-204 (#549): a repetição de um POST que deu certo (resposta perdida) devolve a mesma pergunta.
    const session = clip(String(b.session || ''), 80)
    const clientId = typeof b.clientId === 'string' ? clip(b.clientId, 100) : ''
    const repetida = clientId ? [...pr.questions.values()].find((x) => x.clientId === clientId && x.session === session) : null
    if (repetida) return send(res, 200, { ok: true, id: repetida.id, viewers: pr.clients.size, repeated: true })
    const q = {
      id: newId('q'), project: b.project, session, clientId: clientId || undefined, agentId: clip(String(b.agentId || ''), 80) || null, kind,
      tentativas: Number.isInteger(b.tentativa) && b.tentativa > 0 ? Math.min(b.tentativa, 100) : 1,
      tool: clip(String(b.tool || (kind === 'ask' ? 'AskUserQuestion' : '')), 60), target: clip(String(b.target || ''), 400), toolUseId: clip(String(b.toolUseId || ''), 80),
      files: Array.isArray(b.files) ? b.files.slice(0, 8) : [],
      title: clip(String(b.title || ''), 400),
      questions,
      options: kind === 'permission' ? ['allow', 'deny'] : undefined,
      recommended, context: typeof b.context === 'string' ? clip(b.context, 1000) : '', allowFreeText: b.allowFreeText === true,
      status: 'pending', answers: null, answeredBy: null, createdAt: Date.now(), answeredAt: null, expiresAt,
      onlyInApp: kind === 'permission' && b.onlyInApp === true, // #189: o app só aceita essa permissão aprovada na tela dele
      // V1-25 (#194): só em permissão. appLink só se for link do app (claude://claude.ai/epitaxy/local_...); novaSessao = abrir sessão (cartão próprio, sem aceite pelo escritório)
      appLink: kind === 'permission' && typeof b.appLink === 'string' && /^claude:\/\/claude\.ai\/epitaxy\/local_[0-9a-f-]{1,64}$/i.test(b.appLink) ? b.appLink : null,
      novaSessao: kind === 'permission' && b.novaSessao === true,
      sessaoTitulo: kind === 'permission' && b.novaSessao === true && typeof b.sessaoTitulo === 'string' ? clip(b.sessaoTitulo, 200) : '',
    }
    // V1-176 (#494) e V1-204 (#549): o fim de um turno automático (ou de sessão desconhecida) não toma o lugar da pergunta que a pessoa ainda não respondeu.
    const dona = pr.sessions.get(q.session)
    if (kind === 'waiting' && q.tool === 'fim-de-turno' && (!dona || dona._aviso)) {
      const aberta = [...pr.questions.values()].find((x) => x.kind === 'waiting' && x.session === q.session && x.status === 'pending')
      if (aberta) {
        logDecisao('descarte', dona ? 'turno-automatico' : 'sessao-desconhecida', aberta)
        return send(res, 200, { ok: true, id: aberta.id, viewers: pr.clients.size })
      }
    }
    if (kind === 'waiting') closeWaiting(b.project, pr, q.session, 'superseded') // uma por sessão
    if (kind === 'ask' || kind === 'decision') q.images = imagensDaPergunta(b.images, { anexos, project: b.project, dono: q.id }) // V1-215 (#562)
    pr.questions.set(q.id, q)
    questionIndex.set(q.id, { key: b.project, q })
    logDecisao('publicacao', '', q)
    armarPrazo(b.project, q)
    if (PERSIST_KINDS.includes(kind)) savePending()
    broadcast(b.project, 'question', publicQuestion(q))
    return send(res, 200, { ok: true, id: q.id, viewers: pr.clients.size })
  }

  // V1-204 (#549): falhas de publicação que o plugin guardou enquanto o servidor não respondia. Só códigos curtos, sem texto.
  if (m === 'POST' && p === '/api/decisoes/falhas') {
    const b = await readBody(req)
    if (!validKey(b.project)) return send(res, 400, { error: msg('geral.project-invalido') })
    const codigo = (v) => (typeof v === 'string' && /^[a-z0-9._-]{1,40}$/i.test(v) ? v : '')
    const falhas = Array.isArray(b.falhas) ? b.falhas.slice(0, 50) : []
    for (const x of falhas) {
      if (!x || typeof x !== 'object') continue
      logDecisao('falha', codigo(x.motivo), { project: b.project, session: clip(String(b.session || ''), 80), kind: codigo(x.kind), tool: codigo(x.tool), tentativas: Number.isInteger(x.tentativas) ? x.tentativas : 0 }, Number.isFinite(x.ts) ? { falhaEm: x.ts } : {})
    }
    return send(res, 200, { ok: true })
  }

  const qm = p.match(/^\/api\/questions\/([A-Za-z0-9]+)$/)
  if (m === 'GET' && qm) {
    const ent = questionIndex.get(qm[1])
    if (!ent) return send(res, 404, { error: msg('pergunta.desconhecida') })
    ent.q._consultada = true // V1-204 (#549): o plugin que perguntou está vivo
    const waitS = Math.min(Math.max(Number(url.searchParams.get('wait') || 0), 0), 25)
    if (ent.q.status === 'pending' && waitS > 0) {
      await new Promise((resolve) => {
        const set = waiters.get(ent.q.id) || new Set()
        waiters.set(ent.q.id, set)
        const done = () => { clearTimeout(t); set.delete(done); resolve() }
        const t = setTimeout(done, waitS * 1000)
        set.add(done)
        req.on('close', done)
      })
    }
    return send(res, 200, publicQuestion(ent.q))
  }

  if (m === 'POST' && p === '/api/answers') {
    const b = await readBody(req)
    const ent = questionIndex.get(String(b.id || ''))
    if (!ent) return send(res, 404, { error: msg('pergunta.desconhecida') })
    const q = ent.q
    // V1-90 (#327): proposta de sessão nunca é "respondida": só o clique (lançar/descartar) a fecha.
    if (q.kind === 'session') return send(res, 403, { error: msg('pergunta.proposta-so-escritorio') })
    const source = b.source === 'chat' ? 'chat' : 'office'
    // A 1a resposta vale: qualquer resposta posterior é recusada com 409.
    if (q.status !== 'pending') return send(res, 409, { ok: false, accepted: false, status: q.status, answeredBy: q.answeredBy, answers: q.answers })
    let answers
    if (q.kind === 'permission') {
      const d = source === 'chat' ? 'chat' : b.decision
      if (d !== 'allow' && d !== 'deny' && d !== 'chat') return send(res, 400, { error: msg('pergunta.decision-invalido') })
      // #189: permissão só no app: o escritório não aprova nem nega (defesa em profundidade; o plugin já nem consulta). O chat fecha o cartão.
      if (q.onlyInApp && source === 'office') return send(res, 409, { error: msg('pergunta.aprove-no-app'), onlyInApp: true })
      // V1-55 (#254): vencido o prazo, o plugin já devolveu o diálogo ao app e não consulta mais o escritório: um allow/deny tardio não teria quem o aplicasse.
      if (source === 'office' && q.expiresAt && q.expiresAt <= Date.now()) return send(res, 409, { error: msg('pergunta.prazo-vencido'), onlyInApp: true })
      answers = { decision: d }
    } else {
      if (!b.answers || typeof b.answers !== 'object' || Array.isArray(b.answers)) return send(res, 400, { error: msg('pergunta.answers-objeto') })
      answers = {}
      for (const [k, v] of Object.entries(b.answers).slice(0, 8)) answers[clip(String(k), 400)] = clip(String(v), 2000)
    }
    // waiting respondido no escritório vira uma instrução para a sessão (mesma de POST /api/instructions).
    let ins = null
    if (q.kind === 'waiting' && source === 'office') {
      const text = Object.values(answers).map((v) => String(v).trim()).find(Boolean)
      if (!text) return send(res, 400, { error: msg('pergunta.resposta-vazia') })
      ins = { id: newId('i'), project: ent.key, session: q.session, text: clip(text, 8000), status: 'queued', createdAt: Date.now() }
    }
    closeQuestion(ent.key, q, source, answers, source === 'chat' && b.reason === 'prazo' ? 'prazo' : undefined)
    if (ins) { proj(ent.key).instructions.push(ins); broadcast(ent.key, 'instruction', ins) }
    return send(res, 200, { ok: true, accepted: true, status: q.status, answeredBy: source, ...(ins ? { instructionId: ins.id } : {}) })
  }

  // --- instruções escritório -> sessão ---
  if (m === 'POST' && p === '/api/instructions') {
    const b = await readBody(req)
    if (!validKey(b.project)) return send(res, 400, { error: msg('geral.project-invalido') })
    const text = typeof b.text === 'string' ? b.text.trim() : ''
    if (!text) return send(res, 400, { error: msg('sessao.texto-vazio') })
    const ins = { id: newId('i'), project: b.project, session: clip(String(b.session || ''), 80), text: clip(text, 8000), status: 'queued', createdAt: Date.now() }
    // L6 (#145): kind 'handoff' pede à sessão que escreva o handoff (o plugin devolve o handoff.result); resume só vale num /compact:
    // é a instrução de retomada que o servidor enfileira quando o command.result do compact voltar ok.
    if (b.kind === 'handoff') ins.kind = 'handoff'
    const resume = typeof b.resume === 'string' ? b.resume.trim() : ''
    if (resume && /^\/compact(\s|$)/i.test(text)) ins.resume = clip(resume, 8000)
    proj(b.project).instructions.push(ins)
    broadcast(b.project, 'instruction', ins)
    return send(res, 200, { ok: true, id: ins.id })
  }

  if (m === 'GET' && p === '/api/instructions') {
    const session = url.searchParams.get('session') || ''
    const key = url.searchParams.get('project')
    const out = []
    const keys = validKey(key) ? [key] : [...projects.keys()]
    for (const k of keys) {
      for (const ins of proj(k).instructions) {
        // endereçada a esta sessão, ou sem destino (a 1a sessão do projeto que perguntar pega)
        if (ins.status === 'queued' && (ins.session === session || (!ins.session && session))) {
          ins.status = 'delivered'; ins.deliveredAt = Date.now(); ins.deliveredTo = session
          out.push({ id: ins.id, text: ins.text, ...(ins.kind ? { kind: ins.kind } : {}) })
          broadcast(k, 'instruction', ins)
        }
      }
    }
    const sess = validKey(key) && session ? projects.get(key)?.sessions.get(session) : null
    if (sess?._restored) sess._voltou = true // V1-204 (#549): o plugin da sessão está vivo (não muda o `known`)
    const known = validKey(key) && session ? !!sess && !sess._restored : undefined // V1-204 (#549): o esboço de uma restaurada não conta: o plugin reenvia o session.start
    return send(res, 200, known === undefined ? { instructions: out } : { instructions: out, known, role: roleOf(key, session) }) // V1-16: o plugin percebe o rebaixamento feito pelo painel
  }

  const fm = p.match(/^\/api\/sessions\/([^/]{1,80})\/forget$/)
  if (m === 'POST' && fm) {
    const id = decodeURIComponent(fm[1])
    const body = await readBody(req)
    const key = url.searchParams.get('project') || body.project
    let found = false
    for (const k of validKey(key) ? [key] : [...projects.keys()]) if (projects.has(k) && forgetSession(k, id)) found = true
    return found ? send(res, 200, { ok: true }) : send(res, 404, { error: msg('sessao.desconhecida') })
  }

  const rm = p.match(/^\/api\/sessions\/([^/]{1,80})\/role$/)
  if (m === 'POST' && rm) {
    const id = decodeURIComponent(rm[1])
    const body = await readBody(req)
    const key = url.searchParams.get('project') || body.project
    if (body.role !== 'manager' && body.role !== 'po' && body.role !== 'lead') return send(res, 400, { error: msg('sessao.role-invalido') })
    if (!validKey(key)) return send(res, 400, { error: msg('geral.project-invalido') })
    const s = projects.has(key) ? projects.get(key).sessions.get(id) : null
    if (!s) return send(res, 404, { error: msg('sessao.desconhecida') })
    for (const x of setRole(key, id, body.role)) broadcastSession(key, x)
    return send(res, 200, { ok: true, role: roleOf(key, id), session: publicSession(s) })
  }

  // V1-86 (#317): nome da sessão no escritório. POST { project, title }; title vazio ou null limpa (volta ao padrão).
  const tm = p.match(/^\/api\/sessions\/([^/]{1,80})\/title$/)
  if (m === 'POST' && tm) {
    let id; try { id = decodeURIComponent(tm[1]) } catch { return send(res, 400, { error: msg('sessao.id-invalido') }) }
    const body = await readBody(req)
    const key = url.searchParams.get('project') || (body && body.project)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: msg('geral.corpo-invalido') })
    if (!validKey(key)) return send(res, 400, { error: msg('geral.project-invalido') })
    const limpar = body.title === null || body.title === undefined
    const t = limpar ? '' : cleanTitle(body.title)
    if (t === null) return send(res, 400, { error: msg('sessao.titulo-invalido') })
    const s = projects.has(key) ? projects.get(key).sessions.get(id) : null
    if (!s) return send(res, 404, { error: msg('sessao.desconhecida') })
    const title = setSessionTitle(key, id, t)
    s.title = title || null
    broadcastSession(key, s)
    return send(res, 200, { ok: true, title: title || null, session: publicSession(s) })
  }

  // H7 (#37): papéis fixados pelo usuário. PUT { key, role }: role null/'' remove a entrada.
  if (m === 'GET' && p === '/api/roles') return send(res, 200, { roles: profileRolesObj(), accepted: papeisAceitos() })
  if (m === 'PUT' && p === '/api/roles') {
    const body = await readBody(req)
    const key = typeof body.key === 'string' ? body.key.trim().toLowerCase() : ''
    if (!PROFILE_ROLE_KEY_RE.test(key)) return send(res, 400, { error: msg('geral.key-invalida') })
    const remove = body.role === null || body.role === ''
    if (!remove && !papelAceito(body.role)) return send(res, 400, { error: msg('geral.role-invalido'), accepted: papeisAceitos() })
    if (!remove && !profileRoles.has(key) && profileRoles.size >= MAX_PROFILE_ROLES) return send(res, 400, { error: msg('sessao.tabela-papeis-cheia') })
    const prev = profileRoles.get(key)
    if (remove) profileRoles.delete(key); else profileRoles.set(key, body.role)
    try { saveProfileRoles() } catch (e) {
      if (prev === undefined) profileRoles.delete(key); else profileRoles.set(key, prev)
      return send(res, 500, { error: msg('geral.gravar-profile-roles') })
    }
    for (const k of projects.keys()) broadcast(k, 'profile-roles', { roles: profileRolesObj() })
    return send(res, 200, { ok: true, key, role: remove ? null : body.role, roles: profileRolesObj() })
  }

  // V1-114 (#358): papéis personalizados. PUT { roles } substitui a LISTA INTEIRA; quem sai da lista leva junto os pins e a aparência do papel.
  if (m === 'GET' && p === '/api/custom-roles') return send(res, 200, { roles: customRolesList() })
  if (m === 'PUT' && p === '/api/custom-roles') {
    const v = validaListaDePapeis(await readBody(req, MAX_CUSTOM_ROLES_BODY))
    if (v.codigo) return send(res, 400, { error: msg(v.codigo) })
    const antes = customRoles
    customRoles = v.roles
    try { saveCustomRoles() } catch (e) {
      customRoles = antes
      return send(res, 500, { error: msg('geral.gravar-custom-roles') })
    }
    const apagados = [...antes.keys()].filter((id) => !customRoles.has(id))
    let pins = 0, aparencias = 0
    for (const [k, papel] of profileRoles) if (apagados.includes(papel)) { profileRoles.delete(k); pins++ }
    for (const id of apagados) if (appearance.role.delete(id)) aparencias++
    if (pins) try { saveProfileRoles() } catch (e) { console.error(termo('term.profile-roles-nao-gravado', { detalhe: e.message })) }
    if (aparencias) try { saveAppearance() } catch (e) { console.error(termo('term.appearance-nao-gravado', { detalhe: e.message })) }
    for (const k of projects.keys()) {
      broadcast(k, 'custom-roles', { roles: customRolesList() })
      if (pins) broadcast(k, 'profile-roles', { roles: profileRolesObj() })
    }
    if (aparencias) enviarAparencia()
    return send(res, 200, { ok: true, roles: customRolesList() })
  }

  // V1-106 (#349): nome de sub-agente dado pelo usuário. PUT { project, kind: 'instance'|'profile', key, nome }; nome null remove.
  if (m === 'PUT' && p === '/api/agent-names') {
    const body = await readBody(req)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: msg('geral.corpo-invalido') })
    const { project, kind } = body
    if (!validKey(project)) return send(res, 400, { error: msg('geral.project-invalido') })
    if (kind !== 'instance' && kind !== 'profile') return send(res, 400, { error: msg('sessao.agente-kind-invalido') })
    const porPerfil = kind === 'profile'
    const chave = porPerfil ? (typeof body.key === 'string' ? body.key.trim().toLowerCase() : '') : body.key
    const partes = porPerfil ? null : partesDaInstancia(chave)
    if (porPerfil ? !PROFILE_ROLE_KEY_RE.test(chave) : !partes) return send(res, 400, { error: msg('geral.key-invalida') })
    const nome = body.nome === null ? null : cleanAgentName(body.nome)
    if (body.nome !== null && !nome) return send(res, 400, { error: msg('sessao.agente-nome-invalido') })
    const tabela = porPerfil ? 'profiles' : 'instances'
    const atual = agentNames.get(project)?.[tabela].get(chave)
    let mudou = false
    if (nome === null) {
      if (atual !== undefined) { agentNames.get(project)[tabela].delete(chave); mudou = true }
    } else {
      if (!porPerfil && !subVivo(project, partes[0], partes[1])) return send(res, 404, { error: msg('sessao.agente-desconhecido') })
      const max = porPerfil ? MAX_AGENT_PROFILE_NAMES : MAX_AGENT_INSTANCE_NAMES
      if (atual === undefined && totalDeNomes(tabela) >= max) {
        // instâncias: primeiro saem as sem sub-agente rodando conhecido (ex.: fim perdido antes de um reinício)
        if (!porPerfil) for (const k of [...agentNames.keys()]) descartarNomes(k, (c) => !subVivo(k, ...c.split('/')))
        flushAgentNames()
        if (totalDeNomes(tabela) >= max) return send(res, 400, { error: msg('sessao.agente-tabela-cheia') })
      }
      if (atual !== nome) { tabelaDe(project)[tabela].set(chave, nome); mudou = true }
    }
    if (mudou) {
      try { saveAgentNames() } catch (e) {
        if (atual === undefined) tabelaDe(project)[tabela].delete(chave); else tabelaDe(project)[tabela].set(chave, atual)
        return send(res, 500, { error: msg('geral.gravar-agent-names') })
      }
      broadcast(project, 'agent-names', nomesDe(project))
    }
    return send(res, 200, { ok: true, kind, key: chave, nome, names: nomesDe(project) })
  }

  // V1-111 (#354): aparência dos personagens. PUT { kind, key, appearance }: substitui o override da chave; null ou {} remove.
  if (m === 'GET' && p === '/api/appearance') return send(res, 200, { appearance: aparenciaObj(), accepted: APPEARANCE_ENUMS })
  // V1-113 (#356): "Restaurar todos os padrões". Só perfil e papel; as escolhas de sessão nunca saem por aqui. Uma gravação, um broadcast.
  if (m === 'POST' && p === '/api/appearance/reset') {
    const body = await readBody(req, MAX_APPEARANCE_BODY)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: msg('geral.corpo-invalido') })
    const { kinds } = body
    if (!Array.isArray(kinds) || !kinds.length || !kinds.every((k) => k === 'profile' || k === 'role')) return send(res, 400, { error: msg('geral.aparencia-kind-invalido') })
    const antes = kinds.map((k) => [k, new Map(appearance[k])])
    if (antes.some(([, t]) => t.size)) {
      for (const [k] of antes) appearance[k].clear()
      try { saveAppearance() } catch (e) {
        for (const [k, t] of antes) for (const [chave, v] of t) appearance[k].set(chave, v)
        return send(res, 500, { error: msg('geral.gravar-appearance') })
      }
      enviarAparencia()
    }
    return send(res, 200, { ok: true, appearance: aparenciaObj() })
  }
  if (m === 'PUT' && p === '/api/appearance') {
    const body = await readBody(req, MAX_APPEARANCE_BODY)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: msg('geral.corpo-invalido') })
    const { kind } = body
    if (!APPEARANCE_KINDS.includes(kind)) return send(res, 400, { error: msg('geral.aparencia-kind-invalido') })
    const key = chaveDeAparencia(kind, body.key)
    if (key === null) return send(res, 400, { error: msg('geral.key-invalida') })
    const pedido = body.appearance
    if (pedido !== null && (typeof pedido !== 'object' || Array.isArray(pedido))) return send(res, 400, { error: msg('geral.aparencia-invalida') })
    const novo = {}
    for (const [campo, v] of Object.entries(pedido || {})) {
      const c = valorDeAparencia(campo, v)
      if (!c) return send(res, 400, { error: msg('geral.aparencia-invalida') })
      novo[campo] = c
    }
    const valor = Object.keys(novo).length ? novo : null
    const tabela = appearance[kind]
    const atual = tabela.get(key)
    if (valor && atual === undefined) {
      // como no #349: sessão precisa estar viva; tabela cheia solta primeiro as entradas mortas
      if (kind === 'session' && !instanciaViva(key)) return send(res, 404, { error: msg(key.includes('/') ? 'sessao.agente-desconhecido' : 'sessao.desconhecida-ou-encerrada') })
      if (tabela.size >= MAX_APPEARANCE && kind === 'session') { descartarAparencia((k) => !instanciaViva(k)); flushAparencia() }
      if (tabela.size >= MAX_APPEARANCE) return send(res, 400, { error: msg('geral.aparencia-tabela-cheia') })
    }
    if (JSON.stringify(atual ?? null) !== JSON.stringify(valor)) {
      if (valor) tabela.set(key, valor); else tabela.delete(key)
      try { saveAppearance() } catch (e) {
        if (atual === undefined) tabela.delete(key); else tabela.set(key, atual)
        return send(res, 500, { error: msg('geral.gravar-appearance') })
      }
      enviarAparencia()
    }
    return send(res, 200, { ok: true, kind, key, override: valor, appearance: aparenciaObj() })
  }

  // H8 (#38): elenco disponível do projeto. POST { project, cast: [...] } substitui o elenco; GET ?project= devolve.
  if (m === 'POST' && p === '/api/cast') {
    const b = await readBody(req)
    if (!validKey(b.project)) return send(res, 400, { error: msg('geral.project-invalido') })
    if (!Array.isArray(b.cast)) return send(res, 400, { error: msg('geral.cast-lista') })
    const pr = proj(b.project)
    const limpo = cleanCast(b.cast)
    const informado = Number.isInteger(b.total) && b.total >= 0 && b.total <= MAX_CAST_TOTAL ? b.total : 0
    pr.cast = limpo.cast
    // o que este envio trouxe de inválido ou repetido sai do total informado
    pr.castTotal = Math.max(informado - (b.cast.length - limpo.total), limpo.total)
    broadcast(b.project, 'cast', { cast: pr.cast, total: pr.castTotal })
    return send(res, 200, { ok: true, count: pr.cast.length, total: pr.castTotal })
  }
  if (m === 'GET' && p === '/api/cast') {
    const key = url.searchParams.get('project')
    if (!validKey(key)) return send(res, 400, { error: msg('geral.project-invalido') })
    return send(res, 200, { cast: proj(key).cast, total: proj(key).castTotal })
  }

  // V1-116 (#360): prévia (não grava) e criação de um perfil. A criação repete o hash da prévia: só se grava o que foi mostrado.
  if (m === 'POST' && (p === '/api/perfis/previa' || p === '/api/perfis')) {
    // gravar exige a confirmação no navegador (o token sozinho não prova isso); vem antes de ler o destino ou tocar o disco
    if (p === '/api/perfis' && !cliqueDoNavegador(req)) return send(res, 403, { error: msg('lancador.so-navegador') })
    const b = await readBody(req, MAX_PERFIL_BODY)
    const base = basesDoPerfil(b)
    if (base.codigo) return send(res, base.status, { error: msgDoPerfil(base) })
    if (p === '/api/perfis/previa') {
      const r = prepararPerfil(b, base.bases)
      if (r.codigo) return send(res, r.status, { error: msgDoPerfil(r) })
      return send(res, 200, { texto: r.texto, caminho: r.caminho, existe: r.existe, previa: r.previa, avisos: r.avisos.map((a) => expandir({ message: msgDoPerfil(a) })) })
    }
    const r = gravarPerfil(b, base.bases) // síncrono: entre a conferência e a criação exclusiva não entra outro pedido
    if (r.codigo) return send(res, r.status, { error: msgDoPerfil(r) })
    const { name, description, model, effort, tools, onde } = r.perfil
    acrescentarAoElenco(b.project, { name, description, model, effort: effort || '', tools, source: onde })
    return send(res, 200, { ok: true, caminho: r.caminho, name })
  }

  // V1-166 (#484): modelo e esforço de um perfil do projeto ou do usuário. Mesma regra: a prévia não grava; gravar exige o clique e o hash.
  if (m === 'POST' && (p === '/api/perfis/modelo/previa' || p === '/api/perfis/modelo')) {
    const gravar = p === '/api/perfis/modelo'
    if (gravar && !cliqueDoNavegador(req)) return send(res, 403, { error: msg('lancador.so-navegador') })
    const b = await readBody(req, MAX_PERFIL_BODY)
    const base = basesDoPerfil(b)
    if (base.codigo) return send(res, base.status, { error: msgDoPerfil(base) })
    const r = gravar ? gravarModelo(b, base.bases) : prepararModelo(b, base.bases)
    if (r.codigo) return send(res, r.status, { error: msgDoPerfil(r) })
    if (gravar) atualizarModeloNoElenco(b.project, r)
    const utf8 = (l) => l.map((x) => Buffer.from(x, 'latin1').toString('utf8'))
    return send(res, 200, { ...(gravar ? { ok: true } : { previa: r.previa }), caminho: r.caminho, antes: utf8(r.antes), depois: utf8(r.depois), model: r.model, effort: r.effort })
  }

  if (m === 'GET' && p === '/api/state') {
    const key = url.searchParams.get('project')
    if (!key) return send(res, 200, { projects: [...projects.entries()].map(([k, v]) => ({ key: k, events: v.events.length, sessions: v.sessions.size, viewers: v.clients.size })) })
    if (!validKey(key)) return send(res, 400, { error: msg('geral.project-invalido') })
    const pr = proj(key)
    return send(res, 200, { events: pr.events, questions: [...pr.questions.values()].map(publicQuestion), sessions: [...pr.sessions.values()].map(publicSession), instructions: pr.instructions, viewers: pr.clients.size })
  }

  // --- L1 (#124): lançador de sessão interativa ---
  if (m === 'GET' && p === '/api/launch/projects') return send(res, 200, { projects: launchProjects(), dryRun: LAUNCH_DRYRUN, launch: LAUNCH_CAP })

  if (m === 'POST' && p === '/api/sessions/launch') {
    const b = await readBody(req)
    if (!b || typeof b !== 'object' || Array.isArray(b)) return send(res, 400, { error: msg('geral.corpo-invalido') })
    for (const k of ['cwd', 'path', 'folder', 'dir']) if (k in b) return send(res, 400, { error: msg('lancador.pasta-nao-aceita', { campo: k }) })
    // V1-90 (#327): clique no cartão de uma proposta (ProporSessao). Mesmo lançamento (lancarSessao), com as conferências da proposta.
    if ('proposalId' in b) {
      if (!cliqueDoNavegador(req)) return send(res, 403, { error: msg('lancador.so-navegador') })
      const ent = acharProposta(b.proposalId)
      if (!ent) return send(res, 404, { error: msg('lancador.proposta-desconhecida') })
      const pp = ent.q.proposal
      vencerProposta(ent)
      if (pp.state !== 'pending') return send(res, 409, { error: msg('lancador.proposta-respondida') })
      const txt = (v) => (typeof v === 'string' ? v.trim() : '')
      if (b.project !== pp.project || txt(b.name) !== pp.name || txt(b.prompt) !== pp.prompt || (b.model || null) !== pp.model || (b.effort || null) !== pp.effort || (b.papel && b.papel !== (pp.papel || 'lt'))) return send(res, 400, { error: msg('lancador.proposta-divergente') })
      pp.state = 'launching' // atômico: nada de await entre a conferência e a marca; o 2º clique leva 409
      let r
      try { r = await lancarSessao({ project: pp.project, cwd: isDir(pp.cwd) ? pp.cwd : null, name: pp.name, prompt: pp.prompt, model: pp.model, effort: pp.effort, papel: pp.papel }) } catch (e) { pp.state = 'pending'; throw e }
      if (r.status !== 200) { pp.state = 'pending'; return send(res, r.status, r.body, r.headers) }
      pp.state = 'launched'; pp.sessionId = r.body.sessionId
      const L = lancadas.get(pp.sessionId)
      if (L) L.proposalId = ent.q.id
      closeQuestion(ent.key, ent.q, 'office', { outcome: 'launched', sessionId: pp.sessionId })
      return send(res, 200, r.body)
    }
    if (!validKey(b.project)) return send(res, 400, { error: msg('geral.project-invalido') })
    const r = await lancarSessao({ project: b.project, cwd: launchCwd(b.project), name: b.name, prompt: b.prompt, model: b.model, effort: b.effort, papel: b.papel })
    return send(res, r.status, r.body, r.headers)
  }

  // V1-90 (#327): descartar a proposta (mesma exigência de navegador do lançamento).
  const pm = p.match(/^\/api\/proposals\/([A-Za-z0-9]+)\/discard$/)
  if (m === 'POST' && pm) {
    if (!cliqueDoNavegador(req)) return send(res, 403, { error: msg('lancador.so-navegador') })
    await readBody(req)
    const ent = acharProposta(pm[1])
    if (!ent) return send(res, 404, { error: msg('lancador.proposta-desconhecida') })
    vencerProposta(ent)
    if (ent.q.proposal.state !== 'pending') return send(res, 409, { error: msg('lancador.proposta-respondida') })
    ent.q.proposal.state = 'discarded'
    closeQuestion(ent.key, ent.q, 'office', { outcome: 'discarded' })
    return send(res, 200, { ok: true })
  }

  // V1-90 (#327): "Levar ao app": só sessão lançada pelo escritório, já encerrada no terminal, uma vez só.
  const dm = p.match(/^\/api\/sessions\/([^/]{1,80})\/desktop$/)
  if (m === 'POST' && dm) {
    if (!cliqueDoNavegador(req)) return send(res, 403, { error: msg('lancador.so-navegador') })
    let id; try { id = decodeURIComponent(dm[1]) } catch { return send(res, 400, { error: msg('lancador.id-invalido') }) }
    await readBody(req)
    const L = lancadas.get(id)
    if (!L) return send(res, 403, { error: msg('lancador.desktop-so-lancadas') })
    if (!LAUNCH_CAP) return send(res, 501, { error: msg('lancador.desktop-so-windows') })
    if (!L.ended) return send(res, 409, { error: msg('lancador.desktop-sessao-viva') })
    if (L.desktop) return send(res, 409, { error: msg('lancador.desktop-ja-pedido') })
    let plan
    try { plan = buildDesktop({ cwd: L.cwd, claudeBin: resolveClaude(process.env), sessionId: id }) } catch (e) {
      if (e instanceof LaunchError) return send(res, e.code, { error: e.msg })
      throw e
    }
    marcarDesktop(id, 'running') // antes de qualquer await: o 2º pedido leva 409
    if (LAUNCH_DRYRUN) { marcarDesktop(id, 'done'); return send(res, 200, { ok: true, sessionId: id, dryRun: { file: plan.file, args: plan.args, cwd: plan.cwd } }) }
    const codigo = await abrirNoApp(plan)
    marcarDesktop(id, codigo === 0 ? 'done' : 'failed')
    return codigo === 0 ? send(res, 200, { ok: true, sessionId: id }) : send(res, 500, { error: msg('lancador.desktop-falhou', { id }) })
  }

  // --- L3 (#126): encerrar a sessão lançada pelo escritório ---
  // /end: pede o encerramento limpo (instrução `/exit` na fila da sessão; o plugin chama $.command.run). /kill: taskkill /T /F do PID guardado.
  const em = p.match(/^\/api\/sessions\/([^/]{1,80})\/(end|kill)$/)
  if (m === 'POST' && em) {
    let id; try { id = decodeURIComponent(em[1]) } catch { return send(res, 400, { error: msg('lancador.id-invalido') }) } // % malformado: 400, não 500
    const action = em[2]
    const body = await readBody(req)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: msg('geral.corpo-invalido') })
    const L = launched.get(id)
    if (!L) return send(res, 403, { error: msg('lancador.so-lancadas') })
    if (action === 'end') {
      const pr = proj(L.project)
      let ins = pr.instructions.find((x) => x.session === id && x.status === 'queued' && x.text === '/exit') // pedido repetido não empilha
      if (!ins) {
        ins = { id: newId('i'), project: L.project, session: id, text: '/exit', status: 'queued', createdAt: Date.now() }
        pr.instructions.push(ins)
        broadcast(L.project, 'instruction', ins)
      }
      return send(res, 200, { ok: true, id: ins.id, sessionId: id })
    }
    // kill: só com confirmação explícita vinda da UI (defesa em profundidade; o diálogo é o gatilho humano)
    if (body.confirmed !== true) return send(res, 400, { error: msg('lancador.confirmacao-ausente') })
    if (!LAUNCH_CAP) return send(res, 501, { error: msg('lancador.encerrar-so-windows') })
    let plan = null
    if (L.pid > 0) { try { plan = buildKill(L.pid) } catch (e) { return send(res, 500, { error: msg('lancador.pid-guardado-invalido') }) } }
    if (LAUNCH_DRYRUN) {
      launched.delete(id); markEnded(L.project, id, ENDED_REASON)
      return send(res, 200, { ok: true, sessionId: id, dryRun: { file: plan ? plan.file : null, args: plan ? plan.args : null } })
    }
    let r = { status: 'gone' } // sem PID (o terminal nem abriu): só limpa o estado
    if (plan) r = await killTree(L.pid, { run: (f, a) => runFile(f, a, spawn) })
    if (r.status === 'failed') return send(res, 500, { error: msg('lancador.encerrar-falhou', { detalhe: r.errorMsg || detalhe(r.error) }) })
    launched.delete(id); markEnded(L.project, id, ENDED_REASON)
    return send(res, 200, { ok: true, sessionId: id, status: r.status })
  }

  // --- fila de pedidos de sessão (V1-91, #328) ---
  if (m === 'GET' && p === '/api/session-queue') {
    const key = url.searchParams.get('project')
    if (!validKey(key)) return send(res, 400, { error: msg('geral.project-invalido') })
    varrerFila()
    return send(res, 200, { items: filaDe(key) })
  }
  const corpoDaFila = async () => { const b = await readBody(req); return b && typeof b === 'object' && !Array.isArray(b) ? b : {} }
  if (m === 'POST' && p === '/api/session-queue') return gravarNaFila(res, await corpoDaFila())
  if (m === 'POST' && p === '/api/session-queue/claim') return entregarFila(res, await corpoDaFila())
  const fq = p.match(/^\/api\/session-queue\/([A-Za-z0-9]{1,60})\/(discard|result)$/)
  if (m === 'POST' && fq) {
    // Descartar é do usuário: só o clique no navegador (o plugin leva 403).
    if (fq[2] === 'discard' && !cliqueDoNavegador(req)) return send(res, 403, { error: msg('lancador.so-navegador') })
    const b = await corpoDaFila()
    return fq[2] === 'discard' ? descartarDaFila(res, fq[1]) : resultadoDaFila(res, fq[1], b)
  }

  // --- uso de tokens (V1-170, #488) ---
  if (m === 'GET' && p === '/api/uso') return send(res, 200, uso.estado())
  if (m === 'GET' && p === '/api/uso/resumo') {
    const c = consultaDoUso(url.searchParams)
    if (!c) return send(res, 400, { error: msg('geral.corpo-invalido') })
    const r = await uso.resumo(c.q)
    if (!r) return send(res, 500, uso.estado())
    const { consentido, lendo, parcial } = uso.estado()
    return send(res, 200, { consentido, lendo, parcial, ...r })
  }
  if (m === 'GET' && p === '/api/uso/tarefas') {
    const c = consultaDasTarefas(url.searchParams)
    if (!c) return send(res, 400, { error: msg('geral.corpo-invalido') })
    const { limite, ...filtros } = c.q // o corte é depois do custo, para o resumo contar todas as tarefas
    const r = await uso.tarefas({ ...filtros, limite: Infinity }, contextoDasTarefas())
    if (!r) return send(res, 500, uso.estado())
    const { consentido, lendo, parcial } = uso.estado()
    return send(res, 200, comCusto({ consentido, lendo, parcial, ...r }, carregarPrecos(DIR), tetoDeLinhas(limite))) // #490: custo estimado
  }
  // #493: tempo por coluna das tarefas de card que o painel mostra (até 50 por pedido). Única rota que busca o histórico no GitHub.
  if (m === 'GET' && p === '/api/uso/colunas') {
    const ids = (url.searchParams.get('ids') || '').split(',')
    const pedidos = ids.map((id) => /^([0-9a-f]{16}|-):card:([1-9]\d{0,5})$/.exec(id))
    if (ids.length > 50 || !pedidos.every(Boolean)) return send(res, 400, { error: msg('geral.corpo-invalido') })
    const r = await uso.colunas(pedidos.map(([id, projetoId, card]) => ({ id, projetoId, card: Number(card) })), sync.quadrosDoHistorico(), sync.buscarHistorico)
    return r ? send(res, 200, r) : send(res, 500, uso.estado())
  }
  // Consentir e apagar são do usuário: só o clique no navegador (um agente com o token leva 403).
  if (m === 'POST' && p === '/api/uso/consentimento') {
    if (!cliqueDoNavegador(req)) return send(res, 403, { error: msg('lancador.so-navegador') })
    const b = await readBody(req)
    if (!b || b.consentir !== true) return send(res, 400, { error: msg('geral.corpo-invalido') })
    if (!(await uso.consentir())) return send(res, 500, uso.estado())
    return send(res, 200, uso.estado())
  }
  if (m === 'POST' && p === '/api/uso/aviso') { // #493: o painel mostrou o aviso das colunas
    if (!cliqueDoNavegador(req)) return send(res, 403, { error: msg('lancador.so-navegador') })
    return send(res, uso.avisoVisto() ? 200 : 500, uso.estado())
  }
  if (m === 'POST' && p === '/api/uso/apagar') {
    if (!cliqueDoNavegador(req)) return send(res, 403, { error: msg('lancador.so-navegador') })
    if (!(await uso.apagar())) return send(res, 500, uso.estado())
    return send(res, 200, uso.estado())
  }

  if (m === 'POST' && p === '/api/shutdown') {
    send(res, 200, { ok: true })
    setTimeout(() => process.exit(0), 50)
    return
  }

  if (await sync.route(req, res, url, { send, readBody })) return

  return send(res, 404, { error: msg('geral.nao-encontrado') })
}

const server = http.createServer((req, res) => {
  route(req, res).catch((err) => {
    if (res.headersSent) return res.end()
    send(res, err && err.code === 413 ? 413 : err && err.code === 400 ? 400 : 500, { error: (err && err.msg) || detalhe(String((err && err.message) || err)) })
  })
})
// Porta ocupada: sai com código 2 (não 0) e mensagem clara; o plugin também confere o `name` do /api/health (#150).
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? termo('term.porta-em-uso', { porta: PORT }) : termo('term.erro', { detalhe: e.message }))
  process.exit(e.code === 'EADDRINUSE' ? 2 : 1)
})
server.listen(PORT, HOST, () => {
  anexos.iniciar() // V1-215 (#562): antes das pendentes, que prendem as imagens delas
  restaurarPendentes() // V1-204 (#549): só a instância que abriu a porta mexe nos arquivos
  console.log(termo('term.ouvindo', { host: HOST, porta: PORT, arquivo: TOKEN_FILE }))
  uso.iniciar()
  anexos.varrer() // o que nenhuma pendente usa e já passou do prazo
  setInterval(() => anexos.varrer(), 60 * 1000).unref()
})
