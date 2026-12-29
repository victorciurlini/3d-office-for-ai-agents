import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { OfficeProject, PainelAsk } from '../types'
import { adicionarFerramentas, ferramentasFaltando, createCallRegistry, permWaitMs, endTurnFor, registerCall, settleCall, settleCallById, unwatchPermission, watchPermission, type PendingCall, type PermWaiter, PEDIR_NAME, PEDIR_TOOL, PROPOR_NAME, PROPOR_TOOL, parseProposta, desfechoDaProposta, respostaProposta, avisoSemLancador, type Desfecho, type EstadoProposta, ENFILEIRAR_NAME, ENFILEIRAR_TOOL, FILA_SECTION_ID, FILA_CLAIM_PRAZO_MS, FILA_ORIGENS, parseItensFila, secaoFila, marcadorFila, casarPedido, type ItemFila, toolsSpec, WRAP_UP_TOOL, decisaoQuestions, parseDecisao, parseWrapUp, perguntaNoFimDoTurno, respostaDecisao, FILE_TOOLS, PERGUNTAR_NAME, PERGUNTAR_TOOL, buildFile, parsePergunta, perguntaQuestions, raceAsk, respostaTexto, needsRedetect, parseCardArg, planProjectChange, projectFromGit, nativeAnswers, shouldResume, pollOffice, raceAnswer, raceDecision, cardLogComSucesso, cardDoBranch, cardDoBranchCriado, cardsDoTexto, rememberFile, shouldPublishPermission, isOnlyInApp, classifySessionRefusal, classifySessionResult, appSessionLink, startSessionInfo, START_SESSION_TOOL, permissionExpiresAt, summarize, takeFiles, COMMAND_PRAZO_MS, POLL_PRAZO_MS, COMPACT_PRAZO_MS, compactVia, compactVeto, isCompactIndisponivel, type CompactSeen, createHandoffTracker, isHandoffInstruction, errText, modelOutcome, parseCommandInstruction, raceDeadline, profileInfo, listCast, pastasDePlugins, classifyHealth, nodeCheck, problemMessage, resolvePort, serverUrl, rememberSub, resumeSubs, parseGpArg, parseNomeArg, type NomeArg, ehWsl, abridores, motivoSemAbridor, toastSemNavegadorAoVivo, toastSemNavegadorDemo, textoWslAbriu, textoLink, textoFalhaAoVivo, textoSemTicket, textoLinkIndisponivel, textoFalhaDemo, parsePapelMarcador, semGpKey, gerenteAtual, manualGerente, limparCota, gpPergunta, gpSim, gpNao, gpCabecalho, GP_PRAZO_MS, GP_SECTION_ID, classificarErroSonda, limparErroSonda, sondaNegada, linhasDe, contarLinhas, contarThinking, resumirAgentes, temComando, resumirFork, formatarSonda, createConversa, parseKeepaliveMin, parseKeepaliveMax, decidirKeepalive, haSubVivo, linhaDoAgente, decidirFimSub, fimSubPrecisaDaLista, HANDBACK_TOOL, handbackEntregue, idDaTarefaEmSegundoPlano, lembrarDonoDaTarefa, linhaEsperando, linhaTerminal, linhaOciosa, linhaFimOk, linhaParada, reservaPropria, decidirSub, contarSegundoPlano, contarPorStatus, eventoCache, keepalivePrompt, erroDoServidor, type LeitorConversa, type SondaResultado, type GpModo, type LiveSub, deveBaterSegundoPlano, ehCaixaNossa, respostaDaCaixa, textoJaRespondida, textoRespostaTardia, temMarcaPo, LINHA_PAPEL_PO } from './bridge'
import { effortDoHook, forgetInstruction, promptSource, rememberInstruction, type PendingInstructions } from './bridge'
import type { CastDir, CastEntry } from './bridge'
import type { Problem } from './bridge'
import type { CommandInstruction, CommandResult } from './bridge'
import type { AskOutcome, FileChange, QuestionState, Waiting } from './bridge'
import { ehPainelAsk, idPainelAsk, linhasDoPainel, usaPainelNoTerminal } from './bridge'
import { avisoServidorAntigo, contextoComAviso, notaAoAgente, notaNoApp, parseImagens, prepararImagens, type EnvioDeImagens } from './imagens'
import { definirIdioma, detectarIdioma, ehEtiqueta, tr, type Idioma } from './idioma'

// V1-74 (#292): idioma do que o usuário lê vindo do plugin. Regra: ESCRITORIO_LANG > arquivo ~/.escritorio-agentes/idioma > sistema
// (detectarIdioma, em idioma.ts). Resolvido UMA vez por carga do módulo; o hot reload zera o módulo, por isso todo caminho que pode
// rodar antes do session.start aguarda `resolverIdioma` (ui.render, command.run, tool.call, classic.PermissionRequest e o ensureServer).
// Nunca lança e só faz leituras locais e rápidas (env, um arquivo pequeno, session.info). ATENÇÃO: `$.env.get` só aceita nome LITERAL.
async function lerIdioma($: EngineInterface): Promise<Idioma> {
  let env: unknown
  try { env = await $.env.get('ESCRITORIO_LANG') } catch { env = undefined }
  if (ehEtiqueta(env)) return detectarIdioma({ env })
  let arquivo: unknown
  try {
    const home = (await $.env.get('USERPROFILE')) || (await $.env.get('HOME')) || ''
    if (home) arquivo = await $.fs.read(`${String(home).replace(/\\/g, '/')}/.escritorio-agentes/idioma`)
  } catch {
    arquivo = undefined // sem arquivo: segue para o sistema
  }
  if (ehEtiqueta(arquivo)) return detectarIdioma({ arquivo })
  let plataforma: string | undefined
  try { plataforma = String((await $.session.info())?.platform ?? '') } catch { plataforma = undefined }
  let intl: unknown
  try { intl = typeof Intl !== 'undefined' ? new Intl.DateTimeFormat().resolvedOptions().locale : undefined } catch { intl = undefined }
  let lcAll: unknown
  let lcMessages: unknown
  let lang: unknown
  try { lcAll = await $.env.get('LC_ALL') } catch { lcAll = undefined }
  try { lcMessages = await $.env.get('LC_MESSAGES') } catch { lcMessages = undefined }
  try { lang = await $.env.get('LANG') } catch { lang = undefined }
  return detectarIdioma({ plataforma, intl, lcAll, lcMessages, lang })
}
let idiomaP: Promise<void> | null = null
function resolverIdioma($: EngineInterface): Promise<void> {
  if (!idiomaP) idiomaP = lerIdioma($).then(definirIdioma, () => {}) // nunca rejeita: sem leitura, fica o padrão ('pt')
  return idiomaP
}

// Projeto desta sessão (raiz git ou pasta atual). Um escritório por projeto.
const project = atom({ plugin: 'escritorio-agentes', key: 'project' } as const, null, {
  shape: 'project-1',
})

// cwd com que o projeto em cache foi detectado, se a sessão já enviou session.start e a detecção em curso.
let projCwd = ''
let startSent = false
let detecting: Promise<OfficeProject> | null = null

// cwd real da sessão: `$.session.cwd()`, senão o do session.start.
async function currentCwd($: EngineInterface): Promise<string> {
  try {
    const c = await $.session.cwd()
    if (c) return c
  } catch {
    // sem leitura: cai no cwd do session.start
  }
  return startCwd
}

// Detecta o projeto rodando `git -C <cwd>` (e não na pasta do processo, que pode ser a spare-*).
async function detectProject($: EngineInterface, cwd: string): Promise<OfficeProject> {
  let top = ''
  let common = ''
  const git = (args: string[]) => $.process.run(cwd ? ['git', '-C', cwd, ...args] : ['git', ...args], { timeoutMs: 5000 })
  try {
    const r = await git(['rev-parse', '--show-toplevel'])
    if (r.exitCode === 0) top = r.stdout.trim()
  } catch {
    // sem git: usa a pasta da sessão
  }
  if (top) {
    try {
      const r = await git(['rev-parse', '--path-format=absolute', '--git-common-dir'])
      if (r.exitCode === 0) common = r.stdout.trim()
    } catch {
      common = '' // git antigo (sem --path-format): fica a raiz do checkout atual
    }
  }
  let root = cwd
  if (!top && !root) {
    try {
      const st = await $.fs.stat('.', { resolve: true })
      root = st.realPath || ''
    } catch {
      root = ''
    }
  }
  return projectFromGit(top, common, root)
}

// Projeto da sessão, com cache por cwd. Se o cwd mudou (spare-* -> repo) detecta de novo e,
// se a chave mudou e a sessão já tinha começado, migra: session.end na chave antiga e
// session.start na nova (sem duplicar a sessão nos dois escritórios).
async function ensureProject($: EngineInterface): Promise<OfficeProject> {
  const cur = await read($, project)
  const cwd = await currentCwd($)
  if (!needsRedetect(cur, projCwd, cwd)) {
    if (!projCwd) projCwd = cwd
    return cur as OfficeProject
  }
  if (!detecting) {
    detecting = (async () => {
      const p = await detectProject($, cwd)
      const plan = planProjectChange(cur, p, startSent)
      projCwd = cwd
      await update($, project, () => p)
      if (plan.migrate) await migrateSession($, cur as OfficeProject, p)
      return p
    })().finally(() => {
      detecting = null
    })
  }
  return detecting
}

// Sessão iniciada com a chave antiga: encerra nela e reinicia na nova (direto pela API, fora da fila de eventos).
async function migrateSession($: EngineInterface, from: OfficeProject, to: OfficeProject): Promise<void> {
  try {
    if (!(await ready($))) return
    const session = await sessionId($)
    await api($, 'POST', '/api/events', { project: from.key, session, type: 'session.end', ts: Date.now(), data: { reason: 'migrated' } })
    let model = ''
    try {
      model = await $.session.model()
    } catch {
      model = ''
    }
    await api($, 'POST', '/api/events', { project: to.key, session, type: 'session.start', ts: Date.now(), data: { model, cwd: projCwd || startCwd, interactive: startInteractive, compactVia: compactViaNow($), project: to.name, resumed: true, migratedFrom: from.key } })
  } catch {
    // sem servidor: o próximo reenvio (known:false) reinicia a sessão na chave nova
  }
}

// #269: abre o alvo no navegador, tentando em ordem os abridores da plataforma (veja `abridores`). No Linux detecta o WSL pela env
// `WSL_DISTRO_NAME` ou por `/proc/version`. Sucesso = o processo iniciou (e, fora o explorer.exe, que costuma sair com 1 mesmo
// abrindo, saiu com 0). O `motivo` é curto e nunca leva argv (o argv pode conter a URL do ticket) nem token.
type Abertura = { ok: true; wsl: boolean } | { ok: false; motivo: string; wsl: boolean; distro: string; nativo: string }
async function detectarWsl($: EngineInterface, plataforma: string): Promise<{ wsl: boolean; distro: string }> {
  if (plataforma !== 'linux') return { wsl: false, distro: '' }
  let distro = ''
  try {
    distro = String((await $.env.get('WSL_DISTRO_NAME')) ?? '').trim()
  } catch {
    distro = ''
  }
  let ver = ''
  if (!distro) {
    try {
      ver = String(await $.fs.read('/proc/version'))
    } catch {
      ver = ''
    }
  }
  return { wsl: ehWsl(distro, ver), distro }
}

async function abrirNoNavegador($: EngineInterface, alvo: { arquivo: string; url?: string }): Promise<Abertura> {
  const info = await $.session.info()
  const { wsl, distro } = await detectarWsl($, info.platform)
  const lista = abridores(info.platform, wsl, alvo)
  for (const argv of lista) {
    try {
      const r: any = await $.process.run(argv, { timeoutMs: 15000 })
      if (argv[0] === 'explorer.exe' || typeof r?.exitCode !== 'number' || r.exitCode === 0) return { ok: true, wsl }
    } catch {
      // este abridor não existe ou não iniciou: tenta o próximo
    }
  }
  return { ok: false, motivo: motivoSemAbridor(lista), wsl, distro, nativo: info.platform === 'windows' ? alvo.arquivo.replace(/\//g, '\\') : alvo.arquivo }
}

// #269: pede ao servidor um ticket de abertura (uso único, 10 min) e devolve a URL `/abrir/<ticket>`, ou null (servidor antigo, sem token...).
async function pedirTicket($: EngineInterface, key: string): Promise<string | null> {
  try {
    const r = await api($, 'POST', '/api/abrir', { project: key })
    const t = r.ok ? r.json?.ticket : null
    if (typeof t !== 'string' || !/^[0-9a-f]{32}$/.test(t)) return null
    return `${await baseUrl($)}/abrir/${t}`
  } catch {
    return null
  }
}

// Abre o escritório do projeto no navegador padrão. O HTML único fica em office/;
// um lançador por projeto (offices/<key>.html) redireciona com #project=&key=.
async function openOfficeLocal($: EngineInterface): Promise<string> {
  const p = await ensureProject($)
  const base = String($.plugin.root).replace(/\\/g, '/')
  const hashPart = `#project=${encodeURIComponent(p.name)}&key=${encodeURIComponent(p.key)}`
  const launcher = `${base}/offices/${p.key}.html`
  const html =
    tituloLancador() +
    `<script>location.replace('../office/escritorio-agentes.html${hashPart.replace(/'/g, '%27')}')</script>`
  await $.fs.write(launcher, html)

  const ab = await abrirNoNavegador($, { arquivo: launcher })
  if (!ab.ok) {
    $.ui.toast(toastSemNavegadorDemo())
    return textoFalhaDemo(ab.nativo, ab.motivo, ab.wsl, ab.distro)
  }
  $.ui.toast(tr('Escritório de {nome} aberto no navegador', { nome: p.name }))
  return tr('Escritório de Agentes de {nome} aberto no navegador.', { nome: p.name })
}

// Contrato v2 §1.4: abre o escritório servido pelo servidor local (modo ao vivo), com o token só no
// fragmento (#token=). Se o servidor não sobe (ou é versão antiga sem /office), cai no HTML local (Demo).
async function openOffice($: EngineInterface): Promise<string> {
  failUntil = 0 // quem pede o escritório de propósito merece uma nova checagem (o Node pode ter sido instalado agora)
  problem = null
  try {
    const live = await openOfficeLive($)
    if (live) return live
  } catch {
    // falha aberta: cai no Demo
  }
  const demo = await openOfficeLocal($)
  return problem ? `${problemMessage(problem, currentPort)}

${demo}` : demo
}

// V1-16 (#173): quem abre o escritório vira o Gerente de Projeto (GP). `souGerente` vale enquanto o servidor tiver esta sessão como
// GP (o poll de instruções traz o `role` e corrige se o painel rebaixar); alimenta o manual do GP em prompt.compose.
let souGerente = false
// V1-47 (#224): o mesmo vale para o PO (Product Owner). Quem é PO não é promovido a GP por `/escritorio` nem pelo botão.
let souPo = false
// O marcador `[escritorio:papel=po]` só vale no primeiro prompt da sessão; os seguintes não o releem.
let primeiroPromptVisto = false

// `tentativas`: a sessão pode ainda não ter chegado ao servidor (404). O marcador do PO tenta mais vezes, em segundo plano.
async function setRoleComRetry($: EngineInterface, p: OfficeProject, sid: string, role: 'manager' | 'lead' | 'po', tentativas = 3): Promise<boolean> {
  for (let i = 0; i < tentativas; i++) {
    const r = await api($, 'POST', `/api/sessions/${encodeURIComponent(sid)}/role`, { project: p.key, role })
    if (r.ok) return true
    if (r.status !== 404) return false
    try {
      await $.clock.sleep(600) // a sessão ainda não chegou ao servidor (session.start em segundo plano)
    } catch {
      return false
    }
  }
  return false
}

// Promove ou rebaixa a sessão conforme o modo. Nunca lança: sem servidor/Demo não faz nada e devolve null.
async function promoverGp($: EngineInterface, modo: GpModo): Promise<{ text: string; context?: string[] } | null> {
  try {
    const p = await ensureProject($)
    const sid = await sessionId($)
    const key = semGpKey(p.key)
    if (modo === 'lt') {
      try {
        await $.store.set(key, true)
      } catch {
        // sem armazenamento: só rebaixa agora
      }
      if (await ready($)) {
        const g = gerenteAtual((await api($, 'GET', `/api/state?project=${encodeURIComponent(p.key)}`)).json?.sessions, sid)
        if (g.self) await setRoleComRetry($, p, sid, 'lead')
      }
      souGerente = false
      souPo = false
      return { text: tr('Esta sessão ficou como LT em {nome}; o escritório não vai mais promovê-la (use /escritorio gp para voltar a ser o Gerente de Projeto).', { nome: p.name }) }
    }
    if (modo === 'po') {
      if (!(await ready($))) return null
      if (!(await setRoleComRetry($, p, sid, 'po'))) return { text: tr('Não consegui marcar esta sessão como PO agora; use o botão "Marcar como PO" no painel do escritório.') }
      souPo = true
      souGerente = false
      $.ui.toast(tr('Esta sessão agora é o PO de {nome}', { nome: p.name }))
      return { text: tr('Esta sessão agora é o PO (Product Owner) de {nome}. Para voltar a LT: botão "Voltar a LT" no painel do escritório.', { nome: p.name }) }
    }
    if (modo === 'abrir') {
      if (souPo) return null // sessão PO que roda /escritorio ou clica em "Abrir escritório" não vira GP
      let sem = false
      try {
        sem = (await $.store.get(key)) === true
      } catch {
        sem = false
      }
      if (sem) return null
    } else {
      try {
        await $.store.delete(key)
      } catch {
        // sem armazenamento: a promoção segue
      }
    }
    if (!(await ready($))) return null
    const st = await api($, 'GET', `/api/state?project=${encodeURIComponent(p.key)}`)
    if (!st.ok) return null
    if (modo === 'abrir' && Array.isArray(st.json?.sessions) && st.json.sessions.some((x: any) => x && String(x.id) === sid && x.role === 'po')) { souPo = true; return null } // o servidor já a tem como PO
    const g = gerenteAtual(st.json?.sessions, sid)
    if (g.id && !g.self) {
      let resp = ''
      const sim = gpSim() // o mesmo texto que foi exibido é o que se compara com a resposta
      try {
        const r = await withDeadline($, Promise.resolve($.ui.ask(gpPergunta(), { options: [sim, gpNao()], header: gpCabecalho() })), GP_PRAZO_MS)
        resp = r.ok ? String(r.value) : ''
      } catch {
        resp = ''
      }
      if (resp !== sim) return { text: tr('Já existe um Gerente de Projeto em {nome}; esta sessão continua como LT.', { nome: p.name }) }
    }
    if (g.self) {
      souGerente = true
    } else if (!(await setRoleComRetry($, p, sid, 'manager'))) {
      return { text: tr('Não consegui tornar esta sessão o Gerente de Projeto agora; use o botão "Tornar Gerente" no painel do escritório.') }
    }
    souGerente = true
    souPo = false
    $.ui.toast(tr('Esta sessão agora é o Gerente de Projeto de {nome}', { nome: p.name }))
    return { text: tr('Esta sessão agora é o Gerente de Projeto de {nome}. Para desligar: /escritorio lt.', { nome: p.name }), context: [manualGerente(p.name, sid)] }
  } catch {
    return null
  }
}

// V1-47 (#224): aplica o marcador do brief. A sessão pode não existir ainda no servidor (404) ou o servidor estar subindo:
// tenta por cerca de 75 s com `$.clock.after` (segundo plano, sem gastar o orçamento do hook). Nunca lança.
// V1-214 (#561): se desistir, avisa (toast e linha no feed); nunca vira LT em silêncio.
const ESPERAS_PAPEL_MS = [600, 600, 600, 600, 1000, 2000, 4000, 8000, 15000, 20000, 25000]
let papelFalhaPendente = false // a linha do feed espera o servidor responder
async function marcarPoPeloMarcador($: EngineInterface): Promise<void> {
  souPo = true
  const geracao = geracaoSessao
  for (let i = 0; ; i++) {
    if (geracao !== geracaoSessao) return // a sessão acabou: nada a marcar
    if (souGerente) { souPo = false; return } // virou GP enquanto isso: não rebaixa
    try {
      const p = await ensureProject($)
      if (await ready($)) {
        const r = await api($, 'POST', `/api/sessions/${encodeURIComponent(await sessionId($))}/role`, { project: p.key, role: 'po' })
        if (r.ok) { souPo = true; $.ui.toast(tr('Esta sessão entrou como PO em {nome}', { nome: p.name })); return }
        if (r.status === 400 || r.status === 403) break // servidor antigo ou recusa: repetir não adianta
      } else if (problem && problem !== 'nao-subiu') break
    } catch (err) {
      logDebug($, `escritorio: papel: ${errText(err)}`)
    }
    const espera = ESPERAS_PAPEL_MS[i]
    if (espera === undefined) break
    await new Promise<void>(resolve => { $.clock.after(espera, () => resolve()) })
    failUntil = 0 // a espera já espaça: a pausa de falha do ready() não pode consumir as tentativas
  }
  souPo = false
  try {
    $.ui.toast(tr('Não consegui marcar esta sessão como PO: ela entrou como LT. Use "Marcar como PO" no painel do escritório ou /escritorio po.'))
  } catch {
    // sem toast: a linha no feed fica
  }
  papelFalhaPendente = true
  await enviarPapelFalha($)
}

async function enviarPapelFalha($: EngineInterface): Promise<void> {
  if (!papelFalhaPendente) return
  try {
    if (!(await ready($))) return
    const p = await ensureProject($)
    const sid = await sessionId($)
    if (!papelFalhaPendente) return
    papelFalhaPendente = false // antes do envio: o poll e o prompt podem chegar juntos, e a linha sai uma vez só
    const geracao = geracaoSessao
    const r = await api($, 'POST', '/api/events', { project: p.key, session: sid, type: 'papel.falha', ts: Date.now(), data: { motivo: 'marca' } }).catch(() => ({ ok: false }))
    if (!r.ok && geracao === geracaoSessao) papelFalhaPendente = true // fica para o próximo contato
  } catch {
    // fica para o próximo contato
  }
}

// /escritorio e o botão: abre o escritório e, salvo preferência em contrário, promove a sessão a GP.
async function abrirEPromover($: EngineInterface, args: string): Promise<{ text: string; context?: string[] }> {
  const nomeArg = parseNomeArg(args)
  if (nomeArg) return { text: await nomeDaSessao($, nomeArg) } // V1-86 (#317): não abre o escritório nem promove a GP
  const modo = parseGpArg(args)
  if (modo === 'link') return { text: await linkDoEscritorio($) }
  const text = await openOffice($)
  const gp = await promoverGp($, modo)
  return gp ? { text: `${text}

${gp.text}`, ...(gp.context ? { context: gp.context } : {}) } : { text }
}

// V1-86 (#317): `/escritorio nome <nome>`: mostra, define ou limpa o nome desta sessão no escritório. Nunca lança; o nome vai só no corpo da chamada ao servidor.
async function nomeDaSessao($: EngineInterface, a: NomeArg): Promise<string> {
  const indisponivel = tr('Não consegui falar com o escritório agora; tente /escritorio nome de novo em instantes.')
  try {
    failUntil = 0
    problem = null
    const p = await ensureProject($)
    const sid = await sessionId($)
    if (!(await ready($))) return problem ? problemMessage(problem, currentPort) : indisponivel
    if (a.acao === 'mostrar') {
      const st = await api($, 'GET', `/api/state?project=${encodeURIComponent(p.key)}`)
      if (!st.ok) return st.status === 0 ? indisponivel : tr('Não consegui ler o nome: {erro}', { erro: erroDoServidor(st.json, st.status) })
      const s = Array.isArray(st.json?.sessions) ? st.json.sessions.find((x: any) => x && String(x.id) === sid) : null
      const atual = s && typeof s.title === 'string' ? s.title.trim() : ''
      return atual
        ? tr('Nome desta sessão no escritório: {nome}. Para trocar: /escritorio nome <nome>; para limpar: /escritorio nome --limpar.', { nome: atual })
        : tr('Esta sessão está sem nome no escritório (aparece como "Líder xxxx"). Para definir: /escritorio nome <nome>. Para limpar: /escritorio nome --limpar.')
    }
    let r = { ok: false, status: 0, json: null as any }
    for (let i = 0; i < 3; i++) {
      r = await api($, 'POST', `/api/sessions/${encodeURIComponent(sid)}/title`, { project: p.key, title: a.acao === 'limpar' ? null : a.nome })
      if (r.ok || r.status !== 404) break
      try { await $.clock.sleep(600) } catch { break } // a sessão ainda não chegou ao servidor (session.start em segundo plano)
    }
    if (!r.ok) return r.status === 0 ? indisponivel : tr('Não consegui definir o nome: {erro}', { erro: erroDoServidor(r.json, r.status) })
    const t = typeof r.json?.title === 'string' ? r.json.title : ''
    return t ? tr('Nome desta sessão no escritório: {nome}.', { nome: t }) : tr('O nome desta sessão no escritório foi limpo (volta a "Líder xxxx").')
  } catch {
    return indisponivel
  }
}

// #269: `/escritorio link` só pede um ticket (uso único, 10 min) e devolve o endereço; não abre o navegador nem promove a GP.
async function linkDoEscritorio($: EngineInterface): Promise<string> {
  failUntil = 0
  problem = null
  try {
    const p = await ensureProject($)
    if (!(await ready($))) return problem ? problemMessage(problem, currentPort) : textoLinkIndisponivel()
    const url = await pedirTicket($, p.key)
    return url ? textoLink(url) : textoLinkIndisponivel()
  } catch {
    return textoLinkIndisponivel()
  }
}

async function openOfficeLive($: EngineInterface): Promise<string | null> {
  const p = await ensureProject($)
  if (!(await ready($))) return null
  let version = ''
  try {
    version = String(JSON.parse((await $.http.fetch(`${await baseUrl($)}/api/health`)).text).version || '')
  } catch {
    return null
  }
  const m = /^(\d+)\.(\d+)/.exec(version)
  if (!m || (Number(m[1]) === 0 && Number(m[2]) < 3)) return null // servidor antigo, sem /office
  const token = await readToken($)
  if (!token) return null
  const base = String($.plugin.root).replace(/\\/g, '/')
  const target = `${await baseUrl($)}/office?project=${encodeURIComponent(p.key)}#token=${token}`
  const launcher = `${base}/offices/live-${p.key}.html`
  await $.fs.write(launcher, tituloLancador() + `<script>location.replace(${JSON.stringify(target)})</script>`)
  const info = await $.session.info()
  const nativePath = info.platform === 'windows' ? launcher.replace(/\//g, '\\') : launcher
  // No WSL o lançador (file://) costuma não abrir no navegador do Windows; um ticket http://127.0.0.1 abre pelo wslview/cmd.exe.
  const { wsl } = await detectarWsl($, info.platform)
  const urlTicket = wsl ? await pedirTicket($, p.key) : null
  let ab: Abertura
  try {
    ab = await abrirNoNavegador($, { arquivo: nativePath, ...(urlTicket ? { url: urlTicket } : {}) })
  } finally {
    expireLauncher($, launcher) // #153: o lançador leva o token; depois de 60 s vira um aviso sem token
  }
  if (!ab.ok) {
    // Não cai no Demo: o servidor está de pé. Entrega um ticket novo (o anterior pode ter sido tocado por um abridor que falhou).
    $.ui.toast(toastSemNavegadorAoVivo())
    const novo = await pedirTicket($, p.key)
    return novo ? textoFalhaAoVivo(novo) : textoSemTicket()
  }
  $.ui.toast(tr('Escritório de {nome} aberto ao vivo', { nome: p.name }))
  const base2 = tr('Escritório de Agentes de {nome} aberto no navegador (ao vivo).', { nome: p.name })
  return ab.wsl ? `${base2}\n${textoWslAbriu()}` : base2
}

// #153 (A1): os lançadores live-*.html e poc-*.html levam o token em texto no fragmento. Depois de 60 s
// o mesmo arquivo é reescrito sem token; um novo open do mesmo arquivo cancela o timer anterior, e a
// varredura da ativação limpa o que sobrou de execuções antigas (sem ler o conteúdo).
const tituloLancador = (): string => '<!doctype html><meta charset="utf-8"><title>' + tr('Escritório@@título do atalho') + '</title>'
const launcherStub = (): string => tituloLancador() + '<p>' + tr('Este atalho expirou. Abra o escritório de novo com o comando /escritorio.') + '</p>'
const LAUNCHER_TTL_MS = 60000
const launcherTimers = new Map<string, { timer?: { cancel?: () => void } }>()

async function stubLauncher($: EngineInterface, launcher: string): Promise<void> {
  try {
    await $.fs.write(launcher, launcherStub())
  } catch (err) {
    try {
      $.ui.log(`escritorio: não limpei o lançador: ${errText(err)}`, { to: 'debug' })
    } catch {
      // sem log: segue
    }
  }
}

function expireLauncher($: EngineInterface, launcher: string): void {
  try {
    launcherTimers.get(launcher)?.timer?.cancel?.()
    const mark: { timer?: { cancel?: () => void } } = {}
    launcherTimers.set(launcher, mark)
    mark.timer = $.clock.after(LAUNCHER_TTL_MS, () => {
      if (launcherTimers.get(launcher) !== mark) return // um open mais novo do mesmo arquivo assumiu
      launcherTimers.delete(launcher)
      void stubLauncher($, launcher)
    })
  } catch {
    // sem timer: a varredura da próxima ativação limpa o arquivo
  }
}

async function sweepLaunchers($: EngineInterface): Promise<void> {
  try {
    const base = String($.plugin.root).replace(/\\/g, '/')
    const entries = await $.fs.list(`${base}/offices`)
    for (const en of entries) {
      const name = String((en as { name?: unknown }).name ?? '')
      if (!/^(live|poc)-.+\.html$/.test(name) || (en as { kind?: string }).kind === 'dir') continue
      const launcher = `${base}/offices/${name}`
      if (launcherTimers.has(launcher)) continue // aberto agora: o timer dele cuida
      await stubLauncher($, launcher)
    }
  } catch {
    // sem a pasta offices/ (ou sem listagem): nada a limpar
  }
}


// ---------------------------------------------------------------------------
// Canal sessão <-> servidor local do escritório (POC v2). Veja docs/V2-POC.md.
// ---------------------------------------------------------------------------
// #159: porta efetiva (env ESCRITORIO_PORT > arquivo ~/.escritorio-agentes/porta > 37821), relida a cada 5 s.
const PORT_TTL_MS = 5000
let portCache: { port: number; at: number } | null = null
let portWarned = ''
let currentPort = 37821 // última porta resolvida, para as mensagens de erro (síncronas)
async function getPort($: EngineInterface): Promise<number> {
  if (portCache && Date.now() - portCache.at < PORT_TTL_MS) return portCache.port
  let envVal: unknown
  try { envVal = await $.env.get('ESCRITORIO_PORT') } catch { envVal = undefined }
  let fileVal = ''
  try {
    const home = (await $.env.get('USERPROFILE')) || (await $.env.get('HOME')) || ''
    if (home) fileVal = String(await $.fs.read(`${home.replace(/\\/g, '/')}/.escritorio-agentes/porta`))
  } catch {
    fileVal = '' // sem arquivo: segue o padrão
  }
  const r = resolvePort(envVal, fileVal)
  const aviso = r.avisos.join(' ')
  if (aviso && aviso !== portWarned) {
    portWarned = aviso
    try { await $.ui.log(aviso, { to: 'debug' }) } catch { /* sem log */ }
  }
  portCache = { port: r.port, at: Date.now() }
  currentPort = r.port
  return r.port
}
const baseUrl = async ($: EngineInterface): Promise<string> => serverUrl(await getPort($))
// Quanto tempo o escritório pode decidir uma permissão (#103), em paralelo com o diálogo do chat, que
// abre na hora e segue valendo depois. Só se aplica quando há um navegador aberto (viewers > 0).
const PERM_WAIT_MS = 120000

let tokenCache = ''
let sidCache = ''
let readyP: Promise<boolean> | null = null
let sendQ: Promise<unknown> = Promise.resolve()
let pollTimer: { cancel: () => void } | null = null
// Instruções /model e /compact rodam uma de cada vez, fora do laço do poll (o prazo de uma não segura as outras).
let cmdQ: Promise<unknown> = Promise.resolve()
// Arquivos alterados desde a última pergunta, por sessão ('') ou sub-agente (agentId).
const changedFiles = new Map<string, FileChange[]>()
// Sub-agentes cujo agent.end já foi emitido (dedupe barato). Não decide SE emite: um hot reload do
// mod zera este Set, e o agent.end é idempotente no servidor, então no pior caso sai um repetido.
const endedAgents = new Set<string>()
// V1-22: agent.start (sem prompt) dos sub-agentes vivos, para reenviar se o servidor reiniciar.
const liveSubs = new Map<string, LiveSub>()
// V1-53 (#247): sub-agentes que encerraram o turno presos a tarefa em segundo plano (agent.wait emitido, sem agent.end), e a reserva
// (`background_tasks` do último classic.SubagentStop de cada um) para quando `$.agent.list()` falha.
const subsEmEspera = new Set<string>()
const bgReserva = new Map<string, number>()
// V1-77 (#299): dono de cada tarefa em segundo plano (`result.backgroundTaskId` do retorno da ferramenta; '' = líder), sub-agentes que entregaram o
// relatório (SubagentHandback com sucesso) e a última atividade de cada sub (para a leitura de `$.agent.list()` não passar por cima de uma retomada).
const donosTarefa = new Map<string, string>()
const subsEntregues = new Set<string>()
const ultimaAtividadeSub = new Map<string, number>()
let geracaoAtividade = 0
// V1-94 (#334): conferências em andamento (uma por sub) e subs cuja linha não assentou no prazo delas, que ficam com a reconciliação
// (mesmo que não estejam em `liveSubs`, p. ex. depois de um hot reload).
type Conferencia = { ok: boolean; tiques: number; ocupada: boolean; timer: { cancel: () => void } | null }
const conferencias = new Map<string, Conferencia>()
const subsSemAssento = new Set<string>()
let geracaoSessao = 0 // sobe no session.end: uma leitura da lista que ainda estava em voo não decide mais nada
const CONFERIR_MS = 500
const CONFERIR_TIQUES = 10 // ~5 s
// V1-77: o poll do servidor falhou (fora do ar) e ainda não voltou: na volta reenvia os subs vivos mesmo com `known: true`.
let pollFalhou = false
// Último número de comandos próprios do líder em segundo plano enviado ao escritório (session.background).
let bgLider = 0
// V1-131 (#392): hora do último envio (de qualquer origem) e do último `classic.Stop` do líder, para o batimento.
let bgEnviadoEm = 0
let bgStopEm = 0
// V1-57 (#256): último effort efetivo da sessão principal enviado ao escritório (session.effort); só reenvia quando muda.
let effortEnviado = ''
const ESPERA_LISTA_PRAZO_MS = 3000
// V1-34 (#211): feed de conversa (narração e resposta lidas de `$.session.messages`, só leitura local) por loop: sessão principal ou sub-agente.
const conversa = createConversa()
const CONVERSA_PRAZO_MS = 1500 // o tool.call não espera a leitura além disto (o texto, se vier depois, segue na fila de eventos)
const CONVERSA_FIM_PRAZO_MS = 3000
function leitorConversa($: EngineInterface): LeitorConversa {
  return {
    ler: args => $.session.messages(args as never) as Promise<unknown>,
    emitir: (m, agentId) => void emit($, 'message', { ...m }, agentId),
  }
}
function endAgent($: any, agentId: string, ok: boolean, parado = false) {
  liveSubs.delete(agentId)
  subsEmEspera.delete(agentId)
  subsEntregues.delete(agentId)
  bgReserva.delete(agentId)
  ausenciasSub.delete(agentId)
  pararConferencia(agentId)
  subsSemAssento.delete(agentId)
  if (!haSubAReconciliar()) pararReconciliacao()
  if (!agentId || endedAgents.has(agentId)) return
  endedAgents.add(agentId)
  if (endedAgents.size > 200) endedAgents.delete(endedAgents.values().next().value as string)
  void emit($, 'agent.end', { agentId, ok, ...(parado ? { motivo: 'parado' } : {}) }) // V1-58 (#258): `motivo: 'parado'` = o usuário (ou o engine) parou o sub
}
// V1-53 (#247): o sub volta a agir depois de um agent.end (retomado pelo mesmo id): o próximo agent.end não pode ser descartado pelo dedupe.
function subAgiu(agentId: string | undefined) {
  if (agentId) endedAgents.delete(agentId)
  if (agentId) subsEmEspera.delete(agentId)
  if (agentId) {
    pararConferencia(agentId) // V1-94: quem volta a agir não precisa de conferência
    subsSemAssento.delete(agentId)
    bgReserva.delete(agentId) // V1-77: a reserva é do último SubagentStop; um sub que age de novo ainda não parou
    ultimaAtividadeSub.delete(agentId)
    ultimaAtividadeSub.set(agentId, ++geracaoAtividade)
    if (ultimaAtividadeSub.size > 300) ultimaAtividadeSub.delete(ultimaAtividadeSub.keys().next().value as string)
  }
}
// V1-77 (#299): o sub agiu depois de `desde` (geração lida antes de um await)?
const subAgiuDesde = (agentId: string, desde: number): boolean => (ultimaAtividadeSub.get(agentId) ?? 0) > desde
// V1-94 (#334): o sub está em espera (um só `agent.wait` por espera) e a reconciliação passa a acompanhá-lo.
function entrarEmEspera($: EngineInterface, agentId: string) {
  pararConferencia(agentId)
  subsSemAssento.delete(agentId)
  if (!subsEmEspera.has(agentId)) {
    subsEmEspera.add(agentId)
    void emit($, 'agent.wait', { agentId, motivo: 'segundo-plano' })
  }
  armarReconciliacao($)
}
function pararConferencia(agentId: string) {
  const c = conferencias.get(agentId)
  if (!c) return
  conferencias.delete(agentId)
  try { c.timer?.cancel() } catch { /* já parado */ }
}
// V1-94 (#334): a linha ainda está `running` no fim do turno e não há reserva: não emite nada e relê a lista até ela assentar (`waiting` =
// agent.wait; terminal ou `idle` = agent.end). Roda num timer, sem segurar o hook. Sem assentar no prazo, o sub fica com a reconciliação.
function conferirSub($: EngineInterface, agentId: string, ok: boolean) {
  if (conferencias.has(agentId)) return
  const c: Conferencia = { ok, tiques: 0, ocupada: false, timer: null }
  conferencias.set(agentId, c)
  const desistir = () => {
    if (conferencias.get(agentId) !== c) return // já cancelada (saiu, voltou a agir, sessão encerrada)
    pararConferencia(agentId)
    subsSemAssento.add(agentId)
    armarReconciliacao($)
  }
  try {
    c.timer = $.clock.every(CONFERIR_MS, async () => {
      if (conferencias.get(agentId) !== c) return
      c.tiques++
      if (c.ocupada) return
      c.ocupada = true
      try {
        const lista = await listaDeAgentes($)
        if (conferencias.get(agentId) !== c) return // morreu enquanto a lista era lida (voltou a agir, saiu, entrou em espera)
        const linha = lista ? linhaDoAgente(lista, agentId) : null
        if (subsEntregues.has(agentId)) endAgent($, agentId, c.ok)
        else if (linhaEsperando(linha)) entrarEmEspera($, agentId)
        else if (linhaTerminal(linha)) endAgent($, agentId, linhaFimOk(linha) && c.ok, linhaParada(linha))
        else if (linhaOciosa(linha)) endAgent($, agentId, c.ok)
        else if (c.tiques >= CONFERIR_TIQUES) desistir()
      } catch {
        desistir()
      } finally {
        c.ocupada = false
      }
    })
  } catch {
    desistir() // sem timer: a reconciliação resolve
  }
}
const haSubAReconciliar = (): boolean => liveSubs.size > 0 || subsEmEspera.size > 0 || subsSemAssento.size > 0
// V1-77 (#299) e V1-94 (#334): UMA regra de fim para o `turn.complete` do sub e para o `agent.report` (`decidirFimSub`): espera (agent.wait, uma vez
// por espera, nunca agent.end), confere (linha ainda viva e sem reserva) ou encerra.
async function fimDeSub($: EngineInterface, agentId: string, o: { origem: 'turno' | 'relatorio'; parado: boolean; falhou: boolean; ok: boolean }) {
  const entrada = { parado: o.parado, falhou: o.falhou, ok: o.ok, entregue: subsEntregues.has(agentId) }
  const precisaLista = fimSubPrecisaDaLista(entrada)
  if (precisaLista && o.origem === 'relatorio' && subsEmEspera.has(agentId)) return // já esperando (o turn.complete decidiu): o relatório só repete o aviso; a reconciliação fecha se acabar
  const desde = geracaoAtividade
  const sessao = geracaoSessao
  const lista = precisaLista ? await listaDeAgentes($) : undefined
  if (sessao !== geracaoSessao) return // a sessão encerrou enquanto a lista era lida
  if (subAgiuDesde(agentId, desde)) return // voltou a agir (turn.step/tool.call/agent.spawn) enquanto a lista era lida: não decide nada
  const d = decidirFimSub({ ...entrada, entregue: subsEntregues.has(agentId), linha: lista ? linhaDoAgente(lista, agentId) : null, reserva: bgReserva.get(agentId) ?? 0 })
  if (d.acao === 'esperar' && !endedAgents.has(agentId)) entrarEmEspera($, agentId)
  else if (d.acao === 'conferir' && !endedAgents.has(agentId)) conferirSub($, agentId, d.ok)
  else {
    // V1-94: com a conferência aberta pelo outro hook, um "encerrar" sem sinal (lista que falhou, sem linha) não passa por cima dela
    if (conferencias.has(agentId) && precisaLista && !linhaTerminal(lista ? linhaDoAgente(lista, agentId) : null)) return
    endAgent($, agentId, d.ok, d.parado === true)
  }
}
// V1-53: lê `$.agent.list()` com prazo curto; undefined se falhou, foi recusada ou demorou.
async function listaDeAgentes($: EngineInterface): Promise<unknown[] | undefined> {
  try {
    const r = await withDeadline($, Promise.resolve($.agent.list()), ESPERA_LISTA_PRAZO_MS)
    return r.ok && Array.isArray(r.value) ? (r.value as unknown[]) : undefined
  } catch {
    return undefined
  }
}
// V1-58 (#258): reconcilia TODOS os subs vivos (liveSubs e subsEmEspera) com `$.agent.list()`. Não depende só dos hooks de fim:
// o engine não dispara o SubagentStop ao parar um sub (a linha vira `killed`). Lista indisponível (undefined) não fecha nada.
// Linha ausente fecha só na 2ª reconciliação seguida (ausenciasSub), para não matar um spawn que ainda não consta da lista.
const ausenciasSub = new Map<string, number>()
// V1-77 (#299): `desde` = geração lida antes de o `await` da lista; sub que agiu depois dela fica para a próxima rodada (a lista pode ser anterior à retomada).
// Achou `waiting` num sub vivo que não está em espera e não entregou o relatório: emite `agent.wait` (a rede de segurança do turn.complete/agent.report).
function reconciliarSubs($: EngineInterface, lista: unknown[] | undefined, desde = Infinity) {
  if (!lista) return
  for (const id of new Set([...liveSubs.keys(), ...subsEmEspera, ...subsSemAssento])) {
    if (subAgiuDesde(id, desde) || conferencias.has(id)) continue // V1-94: enquanto a conferência dura, o sub é dela
    const d = decidirSub(lista, id, ausenciasSub.get(id) ?? 0)
    if (d.acao === 'fechar') endAgent($, id, d.ok === true, d.parado === true)
    else {
      if (d.ausencias > 0) ausenciasSub.set(id, d.ausencias)
      else ausenciasSub.delete(id)
      if (!subsEmEspera.has(id) && !subsEntregues.has(id) && !endedAgents.has(id) && linhaEsperando(linhaDoAgente(lista, id))) {
        entrarEmEspera($, id)
      }
    }
  }
}
// Timer curto que reconcilia enquanto houver sub vivo (cancela sozinho quando não houver; sem sub não custa nada).
const SUBS_RECONCILIAR_MS = 4000
let reconcTimer: { cancel: () => void } | null = null
let reconcOcupada = false
function pararReconciliacao() {
  try { reconcTimer?.cancel() } catch { /* já parado */ }
  reconcTimer = null
}
function armarReconciliacao($: EngineInterface) {
  if (reconcTimer || !haSubAReconciliar()) return
  try {
    reconcTimer = $.clock.every(SUBS_RECONCILIAR_MS, async () => {
      if (reconcOcupada) return // reentrância: a leitura anterior ainda não terminou
      if (!haSubAReconciliar()) { pararReconciliacao(); return }
      reconcOcupada = true
      try {
        const desde = geracaoAtividade
        const sessao = geracaoSessao
        const lista = await listaDeAgentes($)
        if (sessao === geracaoSessao) reconciliarSubs($, lista, desde)
      } catch {
        // a reconciliação nunca derruba nada
      } finally {
        reconcOcupada = false
      }
      if (!haSubAReconciliar()) pararReconciliacao()
    })
  } catch {
    reconcTimer = null
  }
}
// Textos de instruções do escritório entregues à sessão (para marcar prompt.source).
const instructionTexts: PendingInstructions = new Map()
// L6 (#145): handoff pedido pelo escritório: o próximo turno da sessão principal volta como `handoff.result`.
const handoffs = createHandoffTracker()
let lastContextAt = 0
// V1-110 (#353): cota. Sem resposta do modelo vista desde a carga do módulo, a leitura do engine pode ser velha (sessão parada ou
// recarregada): nada é enviado. `ultimaRespostaEm` vira o `readAt`; cada resposta só autoriza um envio.
let ultimaRespostaEm = 0
let respostas = 0
let respostasEnviadas = 0
let cotaEnviadaEm = 0
let cotaAssinatura = ''
const COTA_REENVIO_MS = 60_000
// cwd do session.start original (reenviado se o servidor perder a sessão) e hora do último reenvio.
let startCwd = ''
let startInteractive = true
let lastResumeAt = 0

async function readToken($: EngineInterface): Promise<string> {
  if (tokenCache) return tokenCache
  const home = (await $.env.get('USERPROFILE')) || (await $.env.get('HOME')) || ''
  if (!home) return ''
  try {
    tokenCache = (await $.fs.read(`${home.replace(/\\/g, '/')}/.escritorio-agentes/token`)).trim()
  } catch {
    tokenCache = ''
  }
  return tokenCache
}

type Api = { ok: boolean; status: number; json: any }
async function api($: EngineInterface, method: string, path: string, body?: unknown, bytes?: { base64: string }): Promise<Api> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await readToken($)
    if (!token) return { ok: false, status: 0, json: null }
    let r: Awaited<ReturnType<typeof $.http.fetch>>
    try {
      r = await $.http.fetch(`${await baseUrl($)}${path}`, {
      method,
        headers: { authorization: `Bearer ${token}`, 'content-type': bytes ? 'application/octet-stream' : 'application/json' },
        body: bytes ?? (body === undefined ? undefined : JSON.stringify(body)),
        })
    } catch (err) {
      readyP = null // servidor caiu: a próxima chamada tenta subi-lo de novo
      throw err
    }
    if (r.status === 401 && attempt === 0) {
      tokenCache = '' // o servidor pode ter gerado outro token
      continue
    }
    let json: any = null
    try {
      json = JSON.parse(r.text)
    } catch {
      json = null
    }
    return { ok: r.ok, status: r.status, json }
  }
  return { ok: false, status: 401, json: null }
}

// H8 (#38): elenco disponível. Lê os perfis (.md) do projeto, do usuário e do próprio plugin e manda ao servidor (só no session.start).
// V1-102 (#345): depois completa com os perfis dos plugins instalados (`claude plugin list --json`, uns 10 s), num segundo envio.
let castSeq = 0 // um sendCast mais novo invalida o envio atrasado do anterior
async function sendCast($: EngineInterface, p: OfficeProject, cwd: string): Promise<void> {
  const seq = ++castSeq
  try {
    const norm = (d: string) => d.replace(/\\/g, '/').replace(/\/+$/, '')
    const home = norm((await $.env.get('USERPROFILE')) || (await $.env.get('HOME')) || '')
    const dirs: CastDir[] = []
    if (cwd) dirs.push({ dir: `${norm(cwd)}/.claude/agents`, source: 'projeto' })
    if (p.root && norm(p.root) !== norm(cwd || '')) dirs.push({ dir: `${norm(p.root)}/.claude/agents`, source: 'projeto' })
    if (home) dirs.push({ dir: `${home}/.claude/agents`, source: 'usuario' })
    dirs.push({ dir: `${norm(String($.plugin.root))}/agents`, source: 'plugin' })
    const ler = (pastas: CastDir[]) =>
      listCast(
        {
          list: path => $.fs.list(path),
          read: (path, options) => $.fs.read(path, { as: 'text', ...options }),
          stat: path => $.fs.stat(path),
        },
        pastas,
      )
    // V1-138 (#412): `total` = perfis distintos encontrados, inclusive os que passaram dos 100
    const enviar = async ({ cast, total }: { cast: CastEntry[]; total: number }) => api($, 'POST', '/api/cast', { project: p.key, session: await sessionId($), cast, total })
    const primeiro = await ler(dirs)
    await enviar(primeiro)
    const r = await $.process.run(['claude', 'plugin', 'list', '--json'], { ...(cwd ? { cwd } : {}), timeoutMs: 30000 })
    if (r.exitCode !== 0 || r.isStdoutTruncated) return
    const terceiros = pastasDePlugins(r.stdout, { cwd, root: p.root })
    if (!terceiros.length) return
    const completo = await ler([...dirs, ...terceiros.map(t => ({ ...t, source: 'plugin-terceiro' as const }))])
    // com o elenco cheio os de terceiros não entram na lista, mas mudam o total
    if (completo.total === primeiro.total && !completo.cast.some(e => e.source === 'plugin-terceiro')) return
    const atual = await read($, project)
    if (seq !== castSeq || (atual && atual.key !== p.key)) return // sessão/projeto novo: este envio ficou velho
    await enviar(completo)
  } catch {
    // sem elenco (ou sem `claude`) o escritório segue igual
  }
}


// 'ours' = nosso servidor; 'foreign' = a porta responde, mas é outro programa; 'down' = ninguém ouvindo.
async function probe($: EngineInterface): Promise<'ours' | 'foreign' | 'down'> {
  try {
    const r = await $.http.fetch(`${await baseUrl($)}/api/health`)
    return classifyHealth(r.status, r.text)
  } catch {
    return 'down'
  }
}
const healthy = async ($: EngineInterface): Promise<boolean> => (await probe($)) === 'ours'

// Diagnóstico de primeiro uso (#150): o aviso sai uma vez por sessão; depois de uma falha o servidor só é
// tentado de novo após FAIL_COOLDOWN_MS (ou quando o usuário roda /escritorio), sem esperar a cada evento.
const FAIL_COOLDOWN_MS = 30000
let problem: Problem | null = null
let problemWarned = false
let failUntil = 0
function reportProblem($: EngineInterface, p: Problem) {
  problem = p
  failUntil = Date.now() + FAIL_COOLDOWN_MS
  if (problemWarned) return
  problemWarned = true
  const msg = problemMessage(p, currentPort)
  try {
    $.ui.toast(msg)
    void Promise.resolve($.ui.notify(msg, { title: tr('Escritório de Agentes@@título da notificação') })).catch(() => {})
  } catch {
    // sem toast: a mensagem segue no /escritorio
  }
}

// Node no PATH e na versão mínima. Só roda quando o servidor não está no ar (uma vez por tentativa de subir).
async function checkNode($: EngineInterface): Promise<Problem | null> {
  let run: { exitCode?: number; stdout?: unknown } | null = null
  try {
    run = await $.process.run(['node', '--version'], { timeoutMs: 5000 })
  } catch {
    run = null
  }
  const c = nodeCheck(run)
  return c === 'ok' ? null : c
}

// Garante o servidor: checa /api/health; se não responde, inicia DESTACADO (sobrevive à sessão).
async function ensureServer($: EngineInterface): Promise<boolean> {
  await resolverIdioma($) // os avisos (problemMessage) saem no idioma certo, mesmo num caminho que rodou antes do session.start
  if (Date.now() < failUntil) return false
  const h = await probe($)
  if (h === 'ours') return true
  if (h === 'foreign') {
    reportProblem($, 'porta-ocupada')
    return false
  }
  const nodeProblem = await checkNode($)
  if (nodeProblem) {
    reportProblem($, nodeProblem)
    return false
  }
  const script = `${String($.plugin.root).replace(/\\/g, '/')}/server/index.mjs`
  const info = await $.session.info()
  const port = await getPort($) // o servidor sobe na mesma porta que o plugin vai usar
  try {
    if (info.platform === 'windows') {
      const ps = `$env:ESCRITORIO_PORT='${port}'; Start-Process -WindowStyle Hidden -FilePath node -ArgumentList '"${script.replace(/'/g, "''")}"'`
      await $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', ps], { timeoutMs: 15000 })
    } else {
      await $.process.run(['sh', '-c', `ESCRITORIO_PORT=${port} nohup node '${script.replace(/'/g, "'\\''")}' >/dev/null 2>&1 &`], { timeoutMs: 15000 })
    }
  } catch {
    reportProblem($, 'nao-subiu')
    return false
  }
  for (let i = 0; i < 25; i++) {
    const s = await probe($)
    if (s === 'ours') {
      problem = null
      return true
    }
    if (s === 'foreign') {
      reportProblem($, 'porta-ocupada')
      return false
    }
    await $.clock.sleep(200)
  }
  reportProblem($, 'nao-subiu')
  return false
}

// Memoizado: o servidor é garantido uma vez por carga do mod (hot reload inclusive).
function ready($: EngineInterface): Promise<boolean> {
  if (!readyP) readyP = ensureServer($).then(ok => ((readyP = ok ? readyP : null), ok))
  return readyP
}

async function sessionId($: EngineInterface): Promise<string> {
  if (!sidCache) sidCache = await $.session.id()
  return sidCache
}

// V1-25 (#194): link claude:// da sessão no app desktop (null fora dele). Lê a env uma vez.
let appLinkCache: string | null | undefined
async function appLink($: EngineInterface): Promise<string | null> {
  if (appLinkCache === undefined) {
    try {
      appLinkCache = appSessionLink(await $.env.get('CLAUDE_CODE_HOST_SESSION_ID'))
    } catch {
      appLinkCache = null
    }
  }
  return appLinkCache
}

const cap = <T,>($: EngineInterface, p: Promise<T>, ms: number): Promise<T | undefined> => {
  let timer: { cancel: () => void } | undefined
  const t = new Promise<undefined>(r => {
    timer = $.clock.after(ms, () => r(undefined))
  })
  return Promise.race([p, t]).finally(() => timer?.cancel?.())
}

// Prompt completo para o escritório (avaliação): corta no limite e avisa.
function clipPrompt(v: unknown, max: number): { text: string; truncated: boolean } {
  const t = typeof v === 'string' ? v : ''
  return t.length > max ? { text: t.slice(0, max), truncated: true } : { text: t, truncated: false }
}

// Envelope do contrato v2 (§1.1): agentId no topo. Cópia em data.agentId (se livre) p/ servidores antigos que só guardam data.
// Evento em ordem (fila), sem derrubar a ferramenta se o servidor estiver fora.
function emit($: EngineInterface, type: string, data: Record<string, unknown>, agentId?: string): Promise<unknown> {
  const ts = Date.now()
  const job = sendQ.then(async () => {
    try {
      if (!(await ready($))) return
      const p = await ensureProject($)
      await api($, 'POST', '/api/events', { project: p.key, session: await sessionId($), type, ts, ...(agentId ? { agentId } : {}), data: agentId && data.agentId === undefined ? { ...data, agentId } : data })
    } catch {
      // sem servidor: o escritório só não vê este evento
    }
  })
  sendQ = job
  return cap($, job, 1500)
}

// V1-57 (#256): effort efetivo da sessão principal (`effort.level`, já com o rebaixamento silencioso do engine). Só avisa quando muda.
function avisarEffort($: EngineInterface, e: unknown): void {
  try {
    const lv = effortDoHook(e)
    if (lv && lv !== effortEnviado) {
      effortEnviado = lv
      void emit($, 'session.effort', { effort: lv })
    }
  } catch {
    // só informativo
  }
}

// Uso de contexto da sessão principal (opcional, §1.1): `$.session.usage().context`. Sem leitura, nada é enviado.
async function emitContext($: EngineInterface, force = false): Promise<void> {
  const now = Date.now()
  if (!force && now - lastContextAt < 5000) return
  lastContextAt = now
  try {
    const u = await $.session.usage()
    const used = u?.context?.tokens
    const max = u?.context?.window
    if (typeof used === 'number' && typeof max === 'number' && max > 0) await emit($, 'context', { used, max })
  } catch {
    // sem leitura de contexto: a barra some no escritório
  }
}

// V1-110 (#353): chega pelo `session.measure`. Nunca usa `$.session.usage()` (pode ser número velho). Não espera o POST.
function enviarCota($: EngineInterface, e: unknown): void {
  const ev = e as { rateLimits?: unknown; changed?: unknown }
  const windows = limparCota(ev.rateLimits)
  if (!windows.length || respostas <= respostasEnviadas) return
  const agora = Date.now()
  const assinatura = JSON.stringify(windows)
  const mudou = assinatura !== cotaAssinatura || (Array.isArray(ev.changed) && ev.changed.includes('rateLimits'))
  if (!mudou && agora - cotaEnviadaEm <= COTA_REENVIO_MS) return
  respostasEnviadas = respostas
  cotaEnviadaEm = agora
  cotaAssinatura = assinatura
  void emit($, 'quota', { windows, readAt: ultimaRespostaEm })
}

type Pub = { id: string; viewers: number }

// V1-204 (#549): toda falha de publicação fica no log de debug e em memória (sem token nem texto da pergunta) e vai ao
// servidor no próximo contato que der certo.
type Falha = { ts: number; motivo: string; kind: string; tool: string; tentativas: number }
const MAX_FALHAS = 50
let falhas: Falha[] = []
function anotarFalha($: EngineInterface, body: Record<string, unknown>, motivo: string, tentativas: number): void {
  const kind = String(body.kind ?? 'ask')
  falhas.push({ ts: Date.now(), motivo, kind, tool: String(body.tool ?? ''), tentativas })
  if (falhas.length > MAX_FALHAS) falhas = falhas.slice(-MAX_FALHAS)
  logDebug($, `escritorio: publish falhou (${kind}, tentativa ${tentativas}): ${motivo}`)
}
async function enviarFalhas($: EngineInterface): Promise<void> {
  if (!falhas.length) return
  const lote = falhas
  falhas = []
  try {
    const p = await ensureProject($)
    const r = await api($, 'POST', '/api/decisoes/falhas', { project: p.key, session: await sessionId($), falhas: lote })
    if (!r.ok && r.status !== 404) falhas = [...lote, ...falhas].slice(-MAX_FALHAS) // 404: servidor antigo, sem a rota
  } catch {
    falhas = [...lote, ...falhas].slice(-MAX_FALHAS)
  }
}

type Tentativa = { pub: Pub | null; definitivo: boolean }
async function tentarPublicar($: EngineInterface, body: Record<string, unknown>, n: number, imagens: EnvioDeImagens | null = null): Promise<Tentativa> {
  let motivo = ''
  let definitivo = false
  try {
    if (!(await ready($))) {
      // V1-204 (#549): sem Node, Node antigo ou porta de outro programa não se resolvem repetindo; só o `nao-subiu` tenta de novo
      motivo = problem ?? 'servidor-fora'
      definitivo = !!problem && problem !== 'nao-subiu'
    } else {
      const p = await ensureProject($)
      // V1-215 (#562): as imagens vão antes (uma vez só, com prazo); o que falhar vira aviso no cartão e a pergunta sai do mesmo jeito
      const images = imagens ? await imagens.garantir(p.key) : null
      const extra = imagens && images ? { images, context: contextoComAviso(String(body.context ?? ''), imagens) } : {}
      const r = await api($, 'POST', '/api/questions', { project: p.key, session: await sessionId($), ...body, ...extra, tentativa: n })
      if (r.ok && r.json?.id) {
        void enviarFalhas($)
        return { pub: { id: r.json.id, viewers: r.json.viewers ?? 0 }, definitivo: false }
      }
      motivo = r.status ? `http-${r.status}` : 'sem-token'
      definitivo = r.status === 400 || r.status === 403 || r.status === 413 // conteúdo recusado: repetir não adianta
    }
  } catch (err) {
    motivo = 'excecao'
    logDebug($, `escritorio: publish falhou: ${errText(err)}`)
  }
  anotarFalha($, body, motivo, n)
  return { pub: null, definitivo }
}

// Uma publicação em andamento. `semCaixa`: não há caixa no app onde responder (fim de turno, -p ou diálogo dispensado).
type Envio = { kind: string; pergunta: string; semCaixa: boolean; cancelado: boolean; publicado: boolean; avisado: boolean; acordar: (() => void) | null }
const envios = new Set<Envio>()
const novoEnvio = (kind: string, pergunta: string): Envio => ({ kind, pergunta, semCaixa: false, cancelado: false, publicado: false, avisado: false, acordar: null })
function cancelarEnvio(x: Envio): void {
  x.cancelado = true
  envios.delete(x)
  x.acordar?.()
}
function cancelarEnvios(filtro: (x: Envio) => boolean): void {
  for (const x of [...envios]) if (filtro(x)) cancelarEnvio(x)
}
// Espera crescente entre as tentativas (75 s ao todo). Com `$.clock.after`: roda em segundo plano sem gastar o orçamento do hook.
const ESPERAS_PUBLICAR_MS = [1000, 2000, 4000, 8000, 15000, 20000, 25000]
function pausaPublicar($: EngineInterface, x: Envio, ms: number): Promise<void> {
  return new Promise<void>(resolve => {
    let timer: { cancel: () => void } | undefined
    const fim = () => {
      x.acordar = null
      timer?.cancel?.()
      resolve()
    }
    x.acordar = fim
    timer = $.clock.after(ms, fim)
  })
}
function avisarNaoChegou($: EngineInterface, x: Envio): void {
  if (x.avisado) return // uma vez por pedido
  x.avisado = true
  const msg = (x.semCaixa ? tr('Esta pergunta não chegou ao escritório: {pergunta}', { pergunta: x.pergunta }) : tr('Esta decisão não chegou ao escritório. Responda aqui no app: {pergunta}', { pergunta: x.pergunta })).slice(0, 300)
  try {
    $.ui.toast(msg)
    void Promise.resolve($.ui.notify(msg, { title: tr('Escritório de Agentes@@título da notificação') })).catch(() => {})
  } catch {
    // sem aviso: o registro fica
  }
}
// O prazo venceu (ou o diálogo foi dispensado) antes de qualquer tentativa dar certo: já não há onde responder.
function avisarPrazoSemEscritorio($: EngineInterface, x: Envio, desfecho: string): void {
  if (x.publicado || (desfecho !== 'timeout' && desfecho !== 'none')) return
  x.semCaixa = true
  avisarNaoChegou($, x)
}
let envioSeq = 0
const novoClientId = (): string => `${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 8)}.${++envioSeq}`
// Espera só a 1a tentativa (o diálogo do chat abre logo depois); `final` segue em segundo plano. Uma tentativa que dá certo
// depois do cancelamento fecha o cartão na hora (nunca cartão velho); o `clientId` impede o duplicado.
async function publicarComTentativas($: EngineInterface, body: Record<string, unknown>, envio: Envio, imagens: EnvioDeImagens | null = null): Promise<{ primeira: Pub | null; final: Promise<Pub | null> }> {
  const corpo = { ...body, clientId: novoClientId() }
  const fechar = (pub: Pub): null => {
    void answerAs($, pub.id, { answers: {} })
    return null
  }
  envios.add(envio)
  const t = await tentarPublicar($, corpo, 1, imagens)
  if (t.pub) envio.publicado = true
  if (t.pub || t.definitivo || envio.cancelado) {
    envios.delete(envio)
    const pub = t.pub && envio.cancelado ? fechar(t.pub) : t.pub
    if (!t.pub && !envio.cancelado) avisarNaoChegou($, envio)
    return { primeira: pub, final: Promise.resolve(pub) }
  }
  const final = (async (): Promise<Pub | null> => {
    for (let i = 0; i < ESPERAS_PUBLICAR_MS.length; i++) {
      await pausaPublicar($, envio, ESPERAS_PUBLICAR_MS[i]!)
      if (envio.cancelado) return null
      failUntil = 0 // a espera entre as tentativas já espaça: a pausa de falha do ready() não pode consumi-las
      const r = await tentarPublicar($, corpo, i + 2, imagens)
      if (envio.cancelado) return r.pub ? fechar(r.pub) : null
      if (r.pub) {
        envio.publicado = true
        return r.pub
      }
      if (r.definitivo) break
    }
    avisarNaoChegou($, envio)
    return null
  })()
    .catch(() => null)
    .finally(() => envios.delete(envio))
  return { primeira: null, final }
}

// V1-215 (#562): as imagens que o agente indicou em `imagens`; null sem nenhuma.
function imagensDoPedido($: EngineInterface, e: unknown): EnvioDeImagens | null {
  return prepararImagens(parseImagens(e), {
    stat: caminho => $.fs.stat(caminho),
    ler: async (caminho, offset, length) => (await $.fs.read(caminho, { as: 'bytes', offset, length })).base64,
    enviar: (consulta, base64) => api($, 'POST', `/api/attachments${consulta}`, undefined, { base64 }),
    prazo: ms => {
      let timer: { cancel: () => void } | undefined
      const fim = new Promise<void>(r => { timer = $.clock.after(ms, () => r()) })
      return { fim, cancelar: () => timer?.cancel?.() }
    },
    agora: () => Date.now(),
  })
}

async function getQuestion($: EngineInterface, id: string, waitS: number): Promise<QuestionState | null> {
  const r = await api($, 'GET', `/api/questions/${id}?wait=${waitS}`)
  return r.ok ? (r.json as QuestionState) : null
}

async function answerAs($: EngineInterface, id: string, body: Record<string, unknown>): Promise<void> {
  try {
    await api($, 'POST', '/api/answers', { id, source: 'chat', ...body })
  } catch {
    // o servidor já tinha a resposta, ou está fora
  }
}

// V1-203 (#548): a caixa do app já foi respondida (ou o prazo venceu): a pessoa fica sabendo; o que vier depois nela não muda nada.
let avisoSeq = 0
function avisarResposta($: EngineInterface, msg: string): void {
  try {
    $.ui.toast(msg, { timeoutMs: 10000 })
    void Promise.resolve($.ui.notify(msg, { title: tr('Escritório de Agentes@@título da notificação'), key: `respondida-${++avisoSeq}` })).catch(() => {})
  } catch {
    // sem aviso: o resultado não muda
  }
}

// AskUserQuestion: publica e corre o diálogo nativo contra o navegador. A 1a resposta vale.
async function handleAsk($: EngineInterface, e: any, next: any): Promise<any> {
  const agentId: string | undefined = e.agentId || undefined
  const files = takeFiles(changedFiles, agentId ?? '')
  const envio = novoEnvio('ask', String(e.questions?.[0]?.question ?? ''))
  const { final } = await publicarComTentativas($, { tool: 'AskUserQuestion', toolUseId: e.tool_use_id ?? '', questions: e.questions, files, ...(agentId ? { agentId } : {}) }, envio)
  let stopped = false
  let id = ''
  const remote = final.then(p => {
    if (!p || stopped) return null
    id = p.id
    return pollOffice(() => getQuestion($, p.id, 3), { stop: () => stopped, pauseMs: 300, tolerante: true, sleep: ms => $.clock.sleep(ms) })
  })
  const native = next(e)
  try {
    const res = await raceAnswer(native, remote)
    stopped = true
    if (res.from === 'chat') {
      if (id) void answerAs($, id, { answers: nativeAnswers(res.value) ?? {} })
      return res.value
    }
    const pergunta = String(e.questions?.[0]?.question ?? '')
    const valeu = Object.values(res.answers).join(', ')
    avisarResposta($, textoJaRespondida(pergunta, valeu))
    // o motor fecha o diálogo (resolve com erro, sem `answers`); só uma resposta de verdade é tardia
    native.then(
      (v: any) => {
        if (v && v.deny === undefined && v.isError !== true && Object.keys(nativeAnswers(v) ?? {}).length) avisarResposta($, textoRespostaTardia(pergunta, valeu))
      },
      () => {},
    )
    return { result: { questions: e.questions, answers: res.answers } }
  } finally {
    stopped = true
    cancelarEnvio(envio) // respondida (ou o diálogo falhou): as tentativas pendentes param
  }
}

// V1-61 (#270): seletor do terminal que o código consegue fechar. No terminal puro, a pergunta vira um painel do
// plugin (opções como botões e um campo de texto livre). Um `$.ui.open` do plugin "por conta própria" só é colocado
// com 144 colunas ou mais; abaixo disso o painel ficaria aberto e SEM desenho, e a pessoa não veria a pergunta.
// Por isso o painel abre sem `wait`: `isPlaced: false` (ou erro) fecha o painel e cai no `$.ui.ask` de sempre.
// Colocado, o clique grava a resposta no átomo (`resposta`) e fecha o painel; quem perguntou faz um laço com
// `$.clock.sleep` que lê o átomo e confere `$.ui.panes()`: painel sumido sem resposta (Esc, fechamento, unload) rejeita
// (o escritório ainda pode responder). Quando o escritório responde ou o prazo vence, `close()` para o laço e fecha o
// painel. O que o painel mostra fica num átomo (e não numa variável de módulo): quem desenha e quem trata o clique
// podem rodar fora do módulo de quem perguntou.
const paineisAsk = atom({ plugin: 'escritorio-agentes', key: 'askPanels' } as const, {}, { shape: 'ask-panels-2' })
let painelSeq = 0

type PerguntaNoChat = { answer: Promise<string>; close: () => void }
// Abaixo disso, uma recusa não passou por uma pessoa: não houve caixa e vale abrir a do `$.ui.ask` (sem abrir duas).
const RECUSA_SEM_CAIXA_MS = 1000

// V1-203 (#548): a caixa aberta por `$.agent.call` pode ser fechada pelo sinal (o `$.ui.ask` não tem cancelamento). Sem a API, ou
// se ela lançar/recusar na hora sem ter sido cortada, vale o `$.ui.ask` de sempre. Sem `agentId`: a conversa principal.
function caixaFechavel($: EngineInterface, texto: string, header: string, opcoes: PainelAsk['opcoes'], ask: () => Promise<string>): PerguntaNoChat {
  const corte = new AbortController()
  let fim = false
  // como o `$.ui.ask`: sem ao menos duas opções, a caixa leva Yes/No (e o texto livre em "Other")
  const rotulos: PainelAsk['opcoes'] = opcoes.length >= 2 ? opcoes : [{ rotulo: 'Yes' }, { rotulo: 'No' }]
  const input = { questions: [{ question: texto, header: header.slice(0, 12), multiSelect: false, options: rotulos.map(o => ({ label: o.rotulo, description: o.descricao || '' })) }] }
  const inicio = Date.now()
  const answer = (async (): Promise<string> => {
    let r: unknown = null
    let lancou = false
    try {
      r = await $.agent.call({ tool: 'AskUserQuestion', input }, { signal: corte.signal })
    } catch {
      lancou = true
    }
    const v = respostaDaCaixa(r, texto) // resposta dada antes de o corte pegar continua valendo como resposta (tardia)
    if (v !== null) return v
    if (corte.signal.aborted) throw new Error('caixa fechada')
    const recusou = (r as { deny?: unknown } | null)?.deny !== undefined && Date.now() - inicio < RECUSA_SEM_CAIXA_MS
    if (!lancou && !recusou) throw new Error('caixa dispensada')
    return ask()
  })().finally(() => { fim = true })
  answer.catch(() => {})
  return { answer, close: () => { if (!fim) corte.abort() } }
}

async function perguntarNoChat(
  $: EngineInterface,
  a: Omit<PainelAsk, 'resposta'> & { ask: () => Promise<string>; texto: string; header: string },
): Promise<PerguntaNoChat> {
  const nativo = (): PerguntaNoChat => caixaFechavel($, a.texto, a.header, a.opcoes, a.ask)
  let noTerminal = false
  try {
    noTerminal = usaPainelNoTerminal(await $.session.surfaces())
  } catch {
    noTerminal = false
  }
  if (!noTerminal) return nativo()
  const id = idPainelAsk(++painelSeq, Date.now())
  const painel: PainelAsk = { titulo: a.titulo, pergunta: a.pergunta, contexto: a.contexto, opcoes: a.opcoes }
  try {
    await update($, paineisAsk, m => ({ ...m, [id]: painel }))
  } catch {
    return nativo()
  }
  const limpar = () => void Promise.resolve(update($, paineisAsk, m => { const { [id]: _fora, ...resto } = m; return resto })).catch(() => {})
  const fechar = () => void Promise.resolve($.ui.close({ id })).catch(() => {})
  let colocado = false
  try {
    const r = await $.ui.open({ id, title: a.titulo, focus: true, closeOnEscape: true, rows: linhasDoPainel(a.pergunta, a.contexto, a.opcoes) })
    colocado = !!r?.isPlaced
  } catch {
    colocado = false
  }
  if (!colocado) {
    fechar() // aberto mas sem desenho (terminal estreito): não deixa painel invisível
    limpar()
    return nativo()
  }
  let parar = false
  let fim = false
  const lerResposta = async (): Promise<string> => {
    const st = ((await read($, paineisAsk)) as Record<string, PainelAsk>)[id]
    return typeof st?.resposta === 'string' ? st.resposta : ''
  }
  const answer = (async (): Promise<string> => {
    try {
      while (!parar) {
        await $.clock.sleep(300)
        if (parar) break
        const r = await lerResposta().catch(() => '')
        if (r) return r
        let listado: boolean | null = null
        try {
          listado = (await $.ui.panes()).some(x => x.id === id)
        } catch {
          listado = null // sem leitura: não conclui que fechou
        }
        if (listado === false && !(await lerResposta().catch(() => ''))) throw new Error('painel fechado sem resposta')
      }
      throw new Error('painel encerrado')
    } finally {
      fim = true
      limpar()
    }
  })()
  answer.catch(() => {})
  return {
    answer,
    close: () => {
      parar = true
      if (!fim) fechar()
    },
  }
}

// Venceu o escritório ou o prazo: avisa, e a resposta que chegar depois na caixa que sobrou só gera o aviso (uma vez).
function avisarDesfecho($: EngineInterface, pergunta: string, out: AskOutcome<string>, native: Promise<string>): void {
  if (out.from !== 'office' && out.from !== 'timeout') return
  const valeu = out.from === 'office' ? (out.answers[pergunta] ?? Object.values(out.answers)[0] ?? '') : null
  avisarResposta($, textoJaRespondida(pergunta, valeu))
  native.then(() => avisarResposta($, textoRespostaTardia(pergunta, valeu)), () => {}) // dispensada ou cortada: nada
}

// #41: PerguntarAoUsuario. Sub-agentes (e o líder) perguntam e ESPERAM; vale a 1a resposta, do escritório
// (sala de vidro, no personagem do `agentId` do chamador) ou do diálogo do chat. Prazo vencido devolve
// "sem resposta" e nada trava. Servido no `tool.call`, antes da checagem de permissão.
async function handlePerguntar($: EngineInterface, e: any): Promise<any> {
  const p = parsePergunta(e)
  if ('erro' in p) return { result: p.erro, isError: true }
  const agentId: string | undefined = e.agentId || undefined
  const end = Date.now() + p.prazoMs
  const files = takeFiles(changedFiles, agentId ?? '')
  const envio = novoEnvio('ask', p.pergunta)
  const imagens = imagensDoPedido($, e)
  const { primeira: pub, final } = await publicarComTentativas($, { kind: 'ask', tool: PERGUNTAR_NAME, toolUseId: e.tool_use_id ?? '', questions: perguntaQuestions(p), files, ...(agentId ? { agentId } : {}) }, envio, imagens)
  // Escritório fechado (viewers 0) ou servidor fora: o aviso vai ao próprio Claude (toast e notificação) e o diálogo do chat responde.
  const aviso = (agentId ? tr('Um sub-agente pergunta: {pergunta}', { pergunta: p.pergunta }) : tr('O Claude pergunta: {pergunta}', { pergunta: p.pergunta })).slice(0, 200)
  $.ui.toast(aviso)
  if (imagens?.situacao().antigo) $.ui.toast(avisoServidorAntigo())
  if (!pub || pub.viewers === 0) void Promise.resolve($.ui.notify(aviso, { title: tr('Escritório de Agentes@@título da notificação') })).catch(() => {})
  let stopped = false
  let id = ''
  const remote = final.then(q => {
    if (!q || stopped) return null
    id = q.id
    return pollOffice(() => getQuestion($, q.id, 3), { stop: () => stopped, maxMs: p.prazoMs, pauseMs: 300, tolerante: true, sleep: ms => $.clock.sleep(ms) }).then(a => a ?? (Date.now() >= end ? ('timeout' as const) : null))
  })
  const nota = notaNoApp(imagens)
  const texto = nota ? `${p.pergunta}\n\n${nota}` : p.pergunta
  const chat = await perguntarNoChat($, {
    titulo: p.header || tr('Plugin'),
    pergunta: p.pergunta,
    contexto: nota || undefined,
    opcoes: p.opcoes.map(rotulo => ({ rotulo })),
    texto,
    header: p.header || tr('Pergunta'),
    ask: () => $.ui.ask(texto, p.opcoes.length >= 2 ? { options: p.opcoes, ...(p.header ? { header: p.header } : {}) } : p.header ? { header: p.header } : undefined),
  })
  const native = chat.answer
  native.catch(() => { envio.semCaixa = true }) // dispensado ou -p: o escritório ainda pode responder
  let timer: { cancel: () => void } | undefined
  const tm = new Promise<void>(r => {
    timer = $.clock.after(p.prazoMs, () => r())
  })
  let out: AskOutcome<string>
  try {
    out = await raceAsk(native, remote, tm)
  } finally {
    stopped = true
    cancelarEnvio(envio)
    timer?.cancel?.()
    chat.close() // escritório, prazo ou ninguém venceu: fecha o painel do terminal (se o chat venceu, já fechou)
  }
  avisarPrazoSemEscritorio($, envio, out.from)
  if (id) {
    if (out.from === 'chat') void answerAs($, id, { answers: { [p.pergunta]: out.value } })
    else if (out.from === 'timeout' || out.from === 'none') void answerAs($, id, { answers: { [p.pergunta]: tr('(sem resposta no prazo)') }, reason: 'prazo' })
  }
  avisarDesfecho($, p.pergunta, out, native)
  return { result: respostaTexto(p, out) + notaAoAgente(imagens) }
}

// V1-18 (#178): PedirDecisao. Igual ao PerguntarAoUsuario, mas publica `kind: 'decision'` (opções com descrição,
// recomendada, contexto e texto livre) e devolve "Decisão do usuário (escritório|chat): <texto>". Prazo padrão 900 s.
async function handleDecisao($: EngineInterface, e: any): Promise<any> {
  const p = parseDecisao(e)
  if ('erro' in p) return { result: p.erro, isError: true }
  const agentId: string | undefined = e.agentId || undefined
  const end = Date.now() + p.prazoMs
  const expiresAt = Math.round(end)
  const envio = novoEnvio('decision', p.pergunta)
  const imagens = imagensDoPedido($, e)
  const { primeira: pub, final } = await publicarComTentativas($, { kind: 'decision', tool: PEDIR_NAME, toolUseId: e.tool_use_id ?? '', questions: decisaoQuestions(p), recommended: p.recomendada, context: p.contexto, allowFreeText: true, expiresAt, ...(agentId ? { agentId } : {}) }, envio, imagens)
  const aviso = (agentId ? tr('Um sub-agente pede uma decisão: {pergunta}', { pergunta: p.pergunta }) : tr('O Claude pede uma decisão: {pergunta}', { pergunta: p.pergunta })).slice(0, 200)
  $.ui.toast(aviso)
  if (imagens?.situacao().antigo) $.ui.toast(avisoServidorAntigo())
  if (!pub || pub.viewers === 0) void Promise.resolve($.ui.notify(aviso, { title: tr('Escritório de Agentes@@título da notificação') })).catch(() => {})
  let stopped = false
  let id = ''
  const remote = final.then(q => {
    if (!q || stopped) return null
    id = q.id
    return pollOffice(() => getQuestion($, q.id, 3), { stop: () => stopped, maxMs: p.prazoMs, pauseMs: 300, tolerante: true, sleep: ms => $.clock.sleep(ms) }).then(a => a ?? (Date.now() >= end ? ('timeout' as const) : null))
  })
  const contexto = [p.contexto, notaNoApp(imagens)].filter(Boolean).join('\n\n') // V1-215 (#562): a caixa do app só mostra texto
  const texto = contexto ? `${p.pergunta}\n\n${contexto}` : p.pergunta
  const chat = await perguntarNoChat($, {
    titulo: tr('Decisão'),
    pergunta: p.pergunta,
    contexto: contexto || undefined,
    opcoes: p.opcoes.map((o, i) => ({ rotulo: o.rotulo, descricao: o.descricao || undefined, recomendada: p.recomendada === i })),
    texto,
    header: tr('Decisão'),
    ask: () => $.ui.ask(texto, { options: p.opcoes.map(o => o.rotulo), header: tr('Decisão') }),
  })
  const native = chat.answer
  native.catch(() => { envio.semCaixa = true }) // dispensado ou -p: o escritório ainda pode responder
  let timer: { cancel: () => void } | undefined
  const tm = new Promise<void>(r => {
    timer = $.clock.after(p.prazoMs, () => r())
  })
  let out: AskOutcome<string>
  try {
    out = await raceAsk(native, remote, tm)
  } finally {
    stopped = true
    cancelarEnvio(envio)
    timer?.cancel?.()
    chat.close() // escritório, prazo ou ninguém venceu: fecha o painel do terminal (se o chat venceu, já fechou)
  }
  avisarPrazoSemEscritorio($, envio, out.from)
  if (id) {
    if (out.from === 'chat') void answerAs($, id, { answers: { [p.pergunta]: out.value } })
    else if (out.from === 'timeout' || out.from === 'none') void answerAs($, id, { answers: { [p.pergunta]: tr('(sem resposta no prazo)') }, reason: 'prazo' })
  }
  avisarDesfecho($, p.pergunta, out, native)
  return { result: respostaDecisao(p, out) + notaAoAgente(imagens) }
}

// V1-90 (#327): ProporSessao. Publica a proposta (kind 'session') e espera o desfecho no servidor. Não há diálogo no chat: só o
// clique no escritório abre a sessão. Vencido o prazo, o servidor fecha a proposta (expiresAt) e a ferramenta devolve "sem resposta".
async function handlePropor($: EngineInterface, e: any): Promise<any> {
  const p = parseProposta(e)
  if ('erro' in p) return { result: p.erro, isError: true }
  const agentId: string | undefined = e.agentId || undefined
  const semServidor = { result: tr('O escritório não está disponível agora: nada foi proposto.'), isError: true }
  let pub: { id: string; viewers: number }
  let end = 0
  try {
    if (!(await ready($))) return semServidor
    const saude = JSON.parse((await $.http.fetch(`${await baseUrl($)}/api/health`)).text) as { launch?: boolean }
    if (saude.launch === false) return { result: avisoSemLancador(), isError: true }
    const proj = await ensureProject($)
    end = Date.now() + p.prazoMs
    const r = await api($, 'POST', '/api/questions', {
      kind: 'session', project: proj.key, session: await sessionId($), tool: PROPOR_NAME, toolUseId: e.tool_use_id ?? '', context: p.contexto, expiresAt: Math.round(end),
      proposal: { name: p.nome, prompt: p.prompt, model: p.modelo, effort: p.effort, project: p.projeto || proj.key, ...(p.papel ? { papel: p.papel } : {}) },
      ...(agentId ? { agentId } : {}),
    })
    if (!r.ok || !r.json?.id) return { result: tr('O escritório recusou a proposta: {motivo}', { motivo: erroDoServidor(r.json, r.status) }), isError: true }
    pub = { id: r.json.id, viewers: r.json.viewers ?? 0 }
  } catch (err) {
    $.ui.log(`escritorio: proposta falhou: ${errText(err)}`, { to: 'debug' })
    return semServidor
  }
  const aviso = tr('Proposta de sessão no escritório: {nome}', { nome: p.nome }).slice(0, 200)
  $.ui.toast(aviso)
  if (pub.viewers === 0) void Promise.resolve($.ui.notify(aviso, { title: tr('Escritório de Agentes@@título da notificação') })).catch(() => {})
  let d: Desfecho | null = null
  let erros = 0
  // Long-poll: o servidor segura a consulta (wait), então o sono (que gasta o orçamento do hook) só cobre o que faltar.
  while (!d) {
    const t0 = Date.now()
    try {
      const r = await api($, 'GET', `/api/questions/${pub.id}?wait=10`)
      erros = 0
      d = desfechoDaProposta(r.ok ? (r.json as EstadoProposta) : null)
      if (r.status === 404) d = { tipo: 'sem-resposta' }
    } catch {
      if (++erros >= 5) return { result: tr('Perdi o contato com o escritório esperando a proposta: confira lá se a sessão foi aberta antes de propor de novo.'), isError: true }
    }
    if (d || Date.now() >= end + 2000) break
    const falta = 300 - (Date.now() - t0)
    if (falta > 0) await $.clock.sleep(falta)
  }
  const desfecho: Desfecho = d ?? { tipo: 'sem-resposta' }
  if (desfecho.tipo === 'lancada' || desfecho.tipo === 'levada') $.ui.toast(tr('Sessão aberta pelo escritório: {nome}', { nome: p.nome }))
  return { result: respostaProposta(p, desfecho) }
}

// V1-91 (#328): EnfileirarSessao. Só grava o pedido no servidor e volta na hora; não consulta o lançador (funciona em qualquer sistema).
async function handleEnfileirar($: EngineInterface, e: any): Promise<any> {
  const p = parseProposta(e)
  if ('erro' in p) return { result: p.erro, isError: true }
  const semServidor = { result: tr('O escritório não está disponível agora: nada foi gravado na fila.'), isError: true }
  try {
    if (!(await ready($))) return semServidor
    const proj = await ensureProject($)
    const r = await api($, 'POST', '/api/session-queue', {
      project: proj.key, session: await sessionId($), name: p.nome, prompt: p.prompt, model: p.modelo, effort: p.effort, context: p.contexto, targetProject: p.projeto || proj.key, ...(p.papel ? { papel: p.papel } : {}),
    })
    if (!r.ok || !r.json?.id) return { result: tr('O escritório recusou o pedido: {motivo}', { motivo: erroDoServidor(r.json, r.status) }), isError: true }
    $.ui.toast(tr('Pedido de sessão na fila do escritório: {nome}', { nome: p.nome }).slice(0, 200))
    const semGp = r.json.gp === false ? ' ' + tr('Este projeto ainda não tem Gerente de Projeto: rode /escritorio numa sessão para que a fila seja entregue.') : ''
    return { result: tr('Pedido na fila (id {id}). Ele aparece no escritório e só é aberto quando o usuário mandar a próxima mensagem no app.', { id: String(r.json.id) }) + semGp }
  } catch (err) {
    $.ui.log(`escritorio: fila: gravação falhou: ${errText(err)}`, { to: 'debug' })
    return semServidor
  }
}

// V1-91 (#328): pedidos entregues ao turno digitado pelo usuário e ainda sem resultado. A entrega vale só para o turno que a mensagem
// abriu (`turno`): o começo ou o fim de um turno troca a chave e devolve o que sobrou.
type Entrega = ItemFila & { turnId: string; turno: number; emUso?: boolean }
let filaTurno: Entrega[] = []
let turnoChave = 0
let turnoAguardaInicio = false // um prompt.submit abriu o turno e o turn.start dele ainda não veio
let filaSeq = 0

// Troca a chave do turno e devolve à fila o que sobrou. A lista é zerada antes de qualquer await (nada é injetado no turno seguinte).
async function encerrarFila($: EngineInterface): Promise<void> {
  turnoChave++
  const sobra = filaTurno.filter(x => !x.emUso) // em uso: o resultado do start_session em voo ainda será informado
  filaTurno = []
  for (const x of sobra) await resultadoFila($, x, 'nao-tentado')
}

async function reivindicarFila($: EngineInterface): Promise<void> {
  const turno = turnoChave
  const claim = (async () => {
    if (!(await ready($))) return
    const p = await ensureProject($)
    const session = await sessionId($)
    const turnId = `${session.slice(0, 80)}.${Date.now().toString(36)}.${++filaSeq}`
    const r = await api($, 'POST', '/api/session-queue/claim', { project: p.key, session, turnId })
    if (!r.ok) return
    const itens: Entrega[] = parseItensFila(r.json).map(x => ({ ...x, turnId, turno }))
    // chegou depois do fim do turno que a pediu: devolve à fila em vez de ficar presa
    if (turno !== turnoChave) for (const x of itens) void resultadoFila($, x, 'nao-tentado')
    else filaTurno.push(...itens)
  })().catch(err => logDebug($, `escritorio: fila: claim falhou: ${errText(err)}`))
  await withDeadline($, claim, FILA_CLAIM_PRAZO_MS) // falha ou demora nunca quebra o turno
}

// Informa o resultado; falha de rede ou 5xx tenta de novo (um `executado` perdido faria o pedido voltar à fila).
async function resultadoFila($: EngineInterface, x: Entrega, outcome: 'executado' | 'recusado' | 'nao-tentado'): Promise<void> {
  for (let i = 0; i < 3; i++) {
    try {
      if (await ready($)) {
        const r = await api($, 'POST', `/api/session-queue/${x.id}/result`, { turnId: x.turnId, outcome })
        if (r.ok || (r.status >= 400 && r.status < 500)) return
      }
    } catch {
      // tenta de novo
    }
    if (i < 2) await $.clock.sleep(500)
  }
  logDebug($, `escritorio: fila: resultado não gravado (${x.id}: ${outcome})`)
}

// Antes do start_session: o pedido casado ainda vale? Descartado (ou já devolvido) não abre. Nunca lança.
async function conferirPedidoFila($: EngineInterface, input: unknown): Promise<{ pedido?: Entrega; bloqueio?: string }> {
  const x = casarPedido(input, filaTurno.filter(i => !i.emUso))
  if (!x) return marcadorFila(input) ? { bloqueio: tr('Este pedido da fila não foi entregue neste turno (ou já foi aberto): não abra a sessão. Ele é entregue na próxima mensagem do usuário, se ainda estiver na fila.') } : {}
  // V1-214 (#561): pedido de PO sem a marca abriria uma sessão LT em silêncio
  if (x.papel === 'po' && !temMarcaPo(input)) return { bloqueio: tr('O pedido "{nome}" é de um PO: chame start_session de novo com a linha {linha} isolada no brief.', { nome: x.name, linha: LINHA_PAPEL_PO }) }
  x.emUso = true // antes de qualquer await: a mesma chamada em paralelo não passa duas vezes
  try {
    const p = await ensureProject($)
    const r = await api($, 'GET', `/api/session-queue?project=${encodeURIComponent(p.key)}`)
    const atual = r.ok && Array.isArray(r.json?.items) ? r.json.items.find((i: any) => i?.id === x.id) : null
    if (atual && atual.state === 'entregue' && atual.turnId === x.turnId) return { pedido: x }
    if (atual) {
      filaTurno = filaTurno.filter(i => i !== x)
      return { bloqueio: tr('O pedido "{nome}" foi descartado ou já não está na fila deste turno: não abra a sessão.', { nome: x.name }) }
    }
  } catch {
    // sem confirmação: não abre
  }
  x.emUso = false
  return { bloqueio: tr('Não consegui confirmar o pedido "{nome}" na fila do escritório: não abra a sessão agora.', { nome: x.name }) }
}

async function fecharPedidoFila($: EngineInterface, x: Entrega, aceito: boolean): Promise<void> {
  filaTurno = filaTurno.filter(i => i !== x)
  await resultadoFila($, x, aceito ? 'executado' : 'recusado')
}

// V1-18 (#178): sessão parada esperando o usuário, sem ferramenta (kind waiting). Só a sessão principal.
// Estado do turno: já houve wrap_up com ask (publicado), ou a última ferramenta foi uma pergunta/decisão.
let turnWaitingPublished = false
let turnoWaiting = 0 // sobe quando o estado do turno é zerado: uma confirmação atrasada não vale para o turno seguinte
let wrapPendente: Envio | null = null // V1-204 (#549): wrap_up ainda tentando publicar (o fim do turno não passa por cima)
let lastMainTool = ''
// V1-25 (#194): origem do turno atual da sessão principal ('composer', 'plugin:<nome>', 'peer'...; '' se desconhecida)
let mainTurnOrigin = ''
const ASK_TOOLS: readonly string[] = ['AskUserQuestion', PERGUNTAR_TOOL, PEDIR_TOOL, PROPOR_TOOL]
function publishWaiting($: EngineInterface, tool: 'wrap_up' | 'fim-de-turno', w: Waiting, toolUseId = ''): void {
  const questions = [{ question: w.question, header: tr('Próximo passo'), multiSelect: false, options: w.options.map(label => ({ label, description: '' })) }]
  cancelarEnvios(x => x.kind === 'waiting') // uma por sessão: a mais nova vale
  const envio = novoEnvio('waiting', w.question)
  envio.semCaixa = tool === 'fim-de-turno'
  if (tool === 'wrap_up') wrapPendente = envio
  const turno = turnoWaiting
  void publicarComTentativas($, { kind: 'waiting', tool, toolUseId, questions, context: w.context, allowFreeText: true }, envio)
    .then(r => r.final)
    .then(p => { if (p && tool === 'wrap_up' && turno === turnoWaiting) turnWaitingPublished = true })
    .catch(() => {})
    .finally(() => { if (wrapPendente === envio) wrapPendente = null })
}

// V1-55 (#254): chamadas de ferramenta pendentes e quem espera a decisão delas (casamento por agente + ferramenta + entrada).
const callReg = createCallRegistry()

// Permissão (#10): hook `classic.PermissionRequest`, que o engine só consulta quando uma pessoa
// (diálogo/cartão) responderia a um ask. Modo auto/bypass/dontAsk, regras e classificador decidem
// antes e nunca passam por aqui; `permission_mode` ainda é conferido por garantia. Com navegador
// aberto, o diálogo do chat abre já e o escritório tem PERM_WAIT_MS para decidir em paralelo; vale a 1a decisão.
//
// V1-55 (#254): o `next(e)` deste hook só roda os hooks de settings que estão abaixo e, sem nenhum, volta NA HORA e VAZIO
// (o diálogo do app segue aberto). Vazio não é decisão: só `decision` é. O cartão fica aberto até um sinal real:
// (a) decisão do escritório, (b) a chamada casada assentar no tool.call/tool.run (decidida no app), (c) fim de turno
// do agente, (d) `next.signal` abortado. Aos 120 s (ou orçamento acabando) o hook devolve vazio e o cartão passa a "aprove
// no app" (o Core vira o cartão no `expiresAt`); o sinal real segue sendo escutado aqui, fora do hook.
const hasDecision = (r: unknown): boolean => !!r && typeof r === 'object' && (r as { decision?: unknown }).decision !== undefined
// Fecha o cartão como "decidido no Claude" quando o sinal real chegar, mesmo depois de o hook ter devolvido.
function closeWhenSettled($: EngineInterface, id: string, w: PermWaiter): void {
  void w.done
    .then(() => {
      unwatchPermission(callReg, w)
      return answerAs($, id, {})
    })
    .catch(() => {})
}
async function handlePermission($: EngineInterface, e: any, next: any): Promise<any> {
  if (!shouldPublishPermission(e)) return next(e)
  const tool = String(e.tool_name ?? '')
  const input = (e.tool_input ?? {}) as Record<string, unknown>
  const target = summarize(tool, input)
  const agentId: string | undefined = e.agent_id || undefined
  const onlyApp = isOnlyInApp(tool)
  const watch = watchPermission(callReg, agentId ?? '', tool, input) // antes do next(e): a chamada já está registrada
  let handedOver = false // o vigia foi entregue ao fechamento em segundo plano
  try {
    // next(e) primeiro: se um hook de settings decidir, é a decisão; vazio não é.
    const nativeP: Promise<any> = Promise.resolve(next(e))
    nativeP.catch(() => {}) // a rejeição é tratada no race abaixo
    let nativeRes: any
    nativeP.then(r => { nativeRes = r }, () => {})
    // #189: ferramenta que o app só aceita aprovada na tela dele. O cartão é só um aviso (sem prazo, sem Permitir/Negar) e a
    // decisão é sempre a do diálogo nativo: o escritório nunca é consultado, então nenhuma resposta dele vira allow/deny.
    const link = onlyApp ? await appLink($) : ''
    const nova = onlyApp && tool === START_SESSION_TOOL ? startSessionInfo(e.tool_input) : null // V1-25 (#194): abrir sessão ganha o cartão próprio
    let waitMs = PERM_WAIT_MS
    try {
      waitMs = permWaitMs(await $.env.get('ESCRITORIO_PERM_WAIT_MS'), PERM_WAIT_MS) // só para teste
    } catch {
      waitMs = PERM_WAIT_MS
    }
    const expiresAt = onlyApp ? undefined : permissionExpiresAt(Date.now(), waitMs) // prazo do navegador; depois o cartão vira "aprove no app"
    const corpo: Record<string, unknown> = onlyApp
      ? { kind: 'permission', tool, target, toolUseId: '', title: `${tool}: ${target}`, onlyInApp: true, ...(link ? { appLink: link } : {}), ...(nova ? { novaSessao: true, sessaoTitulo: nova.title } : {}), ...(agentId ? { agentId } : {}) }
      : { kind: 'permission', tool, target, toolUseId: '', title: `${tool}: ${target}`, ...(agentId ? { agentId } : {}), ...(expiresAt ? { expiresAt } : {}) }
    corpo.clientId = novoClientId()
    let tent = await tentarPublicar($, corpo, 1)
    if (!tent.pub && !tent.definitivo) tent = await tentarPublicar($, corpo, 2) // V1-204 (#549)
    const pub = tent.pub
    if (!pub) return await nativeP
    if (pub.viewers === 0) {
      await answerAs($, pub.id, {}) // ninguém olhando: segue direto para o chat
      return await nativeP
    }
    const id = pub.id
    // Um hook de settings decidiu: repassa e fecha o cartão como "chat".
    const decisao = nativeP.then(r => (hasDecision(r) ? ({ k: 'native', res: r } as const) : new Promise<never>(() => {})))
    const falha = nativeP.then(() => new Promise<never>(() => {}), err => ({ k: 'erro', err }) as const)
    const sinal = watch.done.then(() => ({ k: 'sinal' }) as const)
    const abortado = new Promise<{ k: 'abort' }>(res => {
      const sg: AbortSignal | undefined = next.signal
      if (!sg) return
      if (sg.aborted) res({ k: 'abort' })
      else sg.addEventListener?.('abort', () => res({ k: 'abort' }), { once: true })
    })
    let stopped = false
    // Fora do app só-no-app, o escritório decide em paralelo. A consulta não dorme com $.clock.sleep (gasta o orçamento de
    // 10 s) e para se o orçamento estiver acabando.
    const remoto = onlyApp
      ? new Promise<never>(() => {})
      : (pollOffice(() => getQuestion($, id, 3), {
          stop: () => stopped || watch.settled || (next.budget?.remainingMs ?? Infinity) < 1500,
          maxMs: waitMs,
          pauseMs: 300,
          paceByElapsed: true,
          sleep: ms => $.clock.sleep(ms),
        }) as Promise<{ decision?: string } | null>).then(
          got => (got?.decision === 'allow' || got?.decision === 'deny' ? ({ k: 'office', decision: got.decision } as const) : ({ k: 'prazo' } as const)),
          () => ({ k: 'prazo' }) as const,
        )
    // Só no app: o hook não segura nada além do `next(e)`; com ele vazio, devolve e o sinal real fecha o cartão em segundo plano.
    const vazio = nativeP.then(r => (hasDecision(r) ? new Promise<never>(() => {}) : ({ k: 'devolve' }) as const), () => new Promise<never>(() => {}))
    const fim: any = onlyApp ? await Promise.race([decisao, falha, sinal, abortado, vazio]) : await Promise.race([decisao, falha, remoto, sinal, abortado])
    stopped = true
    switch (fim.k) {
      case 'native':
        void answerAs($, id, {}) // um hook de settings decidiu: o cartão fecha como "respondido no chat"
        return fim.res
      case 'erro':
        throw fim.err
      case 'office':
        $.ui.toast(tr('Permissão decidida pelo escritório'))
        return fim.decision === 'allow' ? { decision: { behavior: 'allow' } } : { decision: { behavior: 'deny', message: tr('Negado no escritório (navegador)') } }
      case 'sinal':
      case 'abort':
        void answerAs($, id, {}) // decidida no app, fim de turno ou abortada: o cartão some só agora
        return nativeRes ?? {}
      default: // 'prazo' (120 s ou orçamento) e 'devolve': o hook volta vazio, o diálogo do app segue e o cartão fica
        if (hasDecision(nativeRes)) {
          void answerAs($, id, {}) // um hook de settings decidiu no meio da corrida
          return nativeRes
        }
        handedOver = true
        closeWhenSettled($, id, watch)
        return nativeRes ?? {}
    }
  } finally {
    if (!handedOver) unwatchPermission(callReg, watch)
  }
}

// /model e /compact do escritório (#110): APIs próprias do engine, com prazo, e o resultado vai num `command.result`.
// O `command.run` entra na fila e roda com a sessão ociosa; se o built-in abrir o seletor, a promessa pode nunca resolver:
// por isso a corrida com prazo (a promessa solta ganha um catch). Spike do V1-30 (#206, claude 2.1.334, -p stream-json) resolveu a hipótese do #98: `$.session.compact` rejeita em sessão headless/SDK (a do app), `$.prompt.submit('/compact ...')` é recusado pelo host (texto com `/`), e `$.command.run({ command: 'compact', args })` funciona: dispara o hook `session.compact` (trigger manual) e só resolve, com `{}`, quando a compactação termina; chamado com um turno em andamento ele enfileira e roda depois dele. De dentro de um hook `prompt.submit` o host o recusa (aqui parte do timer do poll, então vale).
async function runCommandInstruction($: EngineInterface, instructionId: string, cmd: CommandInstruction): Promise<void> {
  let res: CommandResult
  try {
    res = cmd.command === 'exit' ? await runExit($) : cmd.command === 'model' && cmd.invalid ? { command: 'model', ok: false, error: tr('argumento inválido') } : cmd.command === 'model' ? await runModel($, cmd.args) : await runCompact($, cmd.instructions)
  } catch (err) {
    res = { command: cmd.command, ok: false, error: errText(err) }
  }
  await emit($, 'command.result', { instructionId, ...res })
}

async function readModel($: EngineInterface): Promise<string> {
  try {
    return String((await $.session.model()) ?? '')
  } catch {
    return ''
  }
}

async function withDeadline<T>($: EngineInterface, p: Promise<T>, ms = COMMAND_PRAZO_MS) {
  p.catch(() => {}) // vencido o prazo, uma rejeição tardia não fica sem tratamento
  let timer: { cancel: () => void } | undefined
  const tm = new Promise<void>(r => {
    timer = $.clock.after(ms, () => r())
  })
  try {
    return await raceDeadline(p, tm)
  } finally {
    timer?.cancel?.()
  }
}

async function runModel($: EngineInterface, args: string): Promise<CommandResult> {
  if (!args) return { command: 'model', ok: false, error: tr('informe o modelo (por exemplo /model sonnet)') }
  const before = await readModel($)
  let run: Promise<{ text?: string }>
  try {
    run = Promise.resolve($.command.run({ command: 'model', args }))
  } catch (err) {
    return { command: 'model', ok: false, error: errText(err) }
  }
  const r = await withDeadline($, run)
  if (!r.ok) return { command: 'model', ok: false, error: r.error, ...(before ? { model: before } : {}) }
  return modelOutcome(args, before, await readModel($), r.value?.text)
}

// /exit do escritório (L3, #126): o `command.run` enfileira o /exit e roda com a sessão ociosa. Se o host encerrar o processo, o
// `command.result` nem chega (quem avisa é o session.end). Se rejeitar, estourar o prazo ou voltar com a sessão viva, o erro vai ao
// escritório, que mantém o "Forçar encerramento" à disposição. Hipótese a confirmar na sessão real (#98): `exit` existe como comando.
async function runExit($: EngineInterface): Promise<CommandResult> {
  let run: Promise<unknown>
  try {
    run = Promise.resolve($.command.run({ command: 'exit' }))
  } catch (err) {
    return { command: 'exit', ok: false, error: errText(err) }
  }
  const r = await withDeadline($, run)
  return r.ok ? { command: 'exit', ok: true } : { command: 'exit', ok: false, error: r.error }
}

// Último resultado de `session.compact` visto pelo observador (só líder; manual/plugin): serve para detectar veto no caminho do command.run.
let compactSeen: CompactSeen = null

function compactViaNow(_$: EngineInterface): string {
  // O sandbox de hooks não deixa ler `$.command` como valor, então não dá para sondar o `run`: o `command.run` é sempre considerado disponível (o '' fica para quando o engine passar a informar). Falha em runtime vira ok:false com o motivo.
  return compactVia(startInteractive, true)
}

// V1-30 (#206): no CLI interativo vale $.session.compact; se o engine disser que ele não existe aqui (sessão headless/SDK do app) ou a sessão
// não é interativa, cai para $.command.run({ command: 'compact', args }), que resolve só quando a compactação termina. Nunca usa $.prompt.submit.
// Só um `session.compact` observado sem skip confirma (no spike o hook sempre termina antes do resolve do command.run); resolve sem compactação observada, prazo vencido ou veto = ok:false, e o servidor não envia a retomada. Rejeição do host ou nada compactado marca `unsupported`: o servidor passa a tratar a sessão como `compactVia ''`.
async function runCompact($: EngineInterface, instructions: string): Promise<CommandResult> {
  if (startInteractive) {
    let run: Promise<{ skip?: unknown }>
    try {
      run = Promise.resolve($.session.compact(instructions ? { instructions } : {}))
    } catch (err) {
      if (!isCompactIndisponivel(err)) return { command: 'compact', ok: false, via: 'session', error: errText(err) }
      return runCompactCommand($, instructions)
    }
    const r = await withDeadline($, run, COMPACT_PRAZO_MS)
    if (!r.ok) return !r.timeout && isCompactIndisponivel(r.error) ? runCompactCommand($, instructions) : { command: 'compact', ok: false, via: 'session', error: r.error }
    if (r.value?.skip) return { command: 'compact', ok: false, via: 'session', error: tr('um hook vetou a compactação') + (typeof r.value.skip === 'string' ? ' (' + r.value.skip.slice(0, 60) + ')' : '') }
    return { command: 'compact', ok: true, via: 'session' }
  }
  return runCompactCommand($, instructions)
}

async function runCompactCommand($: EngineInterface, instructions: string): Promise<CommandResult> {
  compactSeen = null
  let run: Promise<unknown>
  try {
    run = Promise.resolve($.command.run({ command: 'compact', ...(instructions ? { args: instructions } : {}) }))
  } catch (err) {
    return { command: 'compact', ok: false, via: 'command', unsupported: true, error: errText(err) }
  }
  const r = await withDeadline($, run, COMPACT_PRAZO_MS)
  if (!r.ok) return { command: 'compact', ok: false, via: 'command', error: r.error, ...(r.timeout ? {} : { unsupported: true }) } // prazo vencido não prova que o caminho não existe; rejeição do host prova
  const veto = compactVeto(compactSeen)
  if (veto) return { command: 'compact', ok: false, via: 'command', error: veto }
  if (!compactSeen) return { command: 'compact', ok: false, via: 'command', unsupported: true, error: tr('o /compact não compactou a conversa (nenhuma compactação confirmada)') }
  return { command: 'compact', ok: true, via: 'command' }
}

// Envia o número atual de comandos em segundo plano do líder (mudança, reenvio ao servidor reiniciado ou batimento).
function enviarSegundoPlano($: EngineInterface, agora: number): void {
  bgEnviadoEm = agora
  void emit($, 'session.background', { n: bgLider })
}

// Instruções do navegador -> mensagem na sessão (entra na fila e roda quando ociosa).
function startPolling($: EngineInterface): void {
  pollTimer?.cancel()
  let busy = false, busyDesde = 0, rodada = 0
  pollTimer = $.clock.every(1000, async () => {
    // V1-88 (#319): um GET que nunca responde não pode segurar o poll para sempre. Passado POLL_PRAZO_MS, a rodada presa é abandonada
    // e outra começa (se a presa ainda resolver, entrega o que trouxe: o servidor já marcou essas instruções como delivered).
    const agora = await kaAgora($)
    if (busy && agora - busyDesde < POLL_PRAZO_MS) return
    if (busy) pollFalhou = true
    const minha = ++rodada
    busy = true; busyDesde = agora
    try {
      if (!(await ready($))) { pollFalhou = true; return }
      const p = await ensureProject($)
      const sid = await sessionId($)
      const r = await api($, 'GET', `/api/instructions?project=${encodeURIComponent(p.key)}&session=${encodeURIComponent(sid)}`)
      const eraPo = souPo // o reenvio do session.start (abaixo) devolve o papel de PO mesmo se o servidor reiniciado o perdeu
      if (r.json?.role === 'manager' || r.json?.role === 'po' || r.json?.role === 'lead') { souGerente = r.json.role === 'manager'; souPo = r.json.role === 'po' } // V1-16: rebaixamento/promoção feitos pelo painel (V1-47: e a marcação como PO)
      const voltouDoAr = pollFalhou && r.json != null // V1-77 (#299): o servidor esteve fora e voltou
      if (r.json != null) pollFalhou = false
      if (r.json != null) void enviarFalhas($) // V1-204 (#549)
      if (r.json != null) void enviarPapelFalha($) // V1-214 (#561)
      if (shouldResume(r.json?.known, lastResumeAt, Date.now())) {
        // O servidor reiniciou e não conhece esta sessão: avisa de novo (cwd, modelo) para ela voltar ao escritório.
        lastResumeAt = Date.now()
        let model = ''
        try {
          model = await $.session.model()
        } catch {
          model = ''
        }
        await emit($, 'session.start', { model, cwd: projCwd || startCwd || p.root, interactive: startInteractive, compactVia: compactViaNow($), project: p.name, resumed: true, ...(eraPo ? { role: 'po' } : {}) })
        for (const s of resumeSubs(liveSubs)) void emit($, 'agent.start', s.payload, s.parentAgentId) // V1-22: sub-agentes vivos voltam
        for (const id of subsEmEspera) void emit($, 'agent.wait', { agentId: id, motivo: 'segundo-plano' }) // V1-53: e a espera deles
        armarReconciliacao($) // V1-58: e a reconciliação dos subs vivos
        if (bgLider > 0) enviarSegundoPlano($, agora)
        if (effortEnviado) void emit($, 'session.effort', { effort: effortEnviado }) // V1-57: e o effort efetivo
      } else if (voltouDoAr && r.json?.known === true) {
        // V1-77 (#299): o servidor reiniciou mas outro evento da sessão já a recriou (known:true) e os subs vivos sumiram: reenvia só eles (agent.start é idempotente), a espera e o segundo plano.
        for (const s of resumeSubs(liveSubs)) void emit($, 'agent.start', s.payload, s.parentAgentId)
        for (const id of subsEmEspera) void emit($, 'agent.wait', { agentId: id, motivo: 'segundo-plano' })
        armarReconciliacao($)
        if (bgLider > 0) enviarSegundoPlano($, agora)
      } else if (r.json != null && r.json.known !== false && deveBaterSegundoPlano({ n: bgLider, agora, enviadoEm: bgEnviadoEm, stopEm: bgStopEm })) {
        enviarSegundoPlano($, agora) // V1-131 (#392): a espera longa continua confirmada no servidor
      }
      for (const ins of (r.json?.instructions ?? []) as { id: string; text: string; kind?: string }[]) {
        void emit($, 'instruction.submitted', { id: ins.id, text: ins.text.slice(0, 200) })
        const cmd = parseCommandInstruction(ins.text)
        if (cmd) {
          cmdQ = cmdQ.then(() => runCommandInstruction($, ins.id, cmd)).catch(() => {})
          continue
        }
        rememberInstruction(instructionTexts, ins.text, Date.now())
        if (isHandoffInstruction(ins)) handoffs.submitted(ins.id, ins.text)
        else handoffs.noteSubmit() // L6: a sessão passa a ter um turno em andamento (um handoff pedido depois não pode tomar o fim dele)
        const handoffText = isHandoffInstruction(ins) ? ins.text : '' // L6: o hook prompt.submit pode não ver a chamada do próprio plugin; ao aceitar o submit, passa a valer também (se a sessão já estava em turno, pula o fim dele)
        // V1-88 (#319): só vale como entregue quando o submit resolve (instruction.accepted); a rejeição vira instruction.failed e o servidor devolve a instrução à fila
        void Promise.resolve($.prompt.submit({ text: ins.text, asUser: true })).then(() => { forgetInstruction(instructionTexts, ins.text); if (handoffText) handoffs.accepted(handoffText); void emit($, 'instruction.accepted', { id: ins.id }) }).catch((err) => { forgetInstruction(instructionTexts, ins.text); void emit($, 'instruction.failed', { id: ins.id, motivo: errText(err).slice(0, 200) }) }) // sem rejeição solta (hipótese a confirmar na sessão real, #98: o host pode recusar texto começando com '/')
      }
    } catch {
      pollFalhou = true // V1-77: o servidor pode ter caído; na volta reenvia os subs vivos
      // tenta de novo no próximo tick
    } finally {
      if (minha === rodada) busy = false // uma rodada abandonada não libera a que a substituiu
    }
  })
}

// Abre a página de teste /poc do projeto. Um lançador local leva o token no fragmento (#),
// que nunca vai ao servidor nem a logs; a página o guarda só na aba.
async function openPoc($: EngineInterface): Promise<string> {
  const p = await ensureProject($)
  if (!(await ready($))) {
    $.ui.toast(tr('Servidor do escritório não iniciou'))
    return problem ? problemMessage(problem, currentPort) : tr('Não consegui iniciar o servidor do escritório (porta {porta}).', { porta: await getPort($) })
  }
  const token = await readToken($)
  const base = String($.plugin.root).replace(/\\/g, '/')
  const target = `${await baseUrl($)}/poc?project=${encodeURIComponent(p.key)}#token=${token}`
  const launcher = `${base}/offices/poc-${p.key}.html`
  await $.fs.write(launcher, `<!doctype html><meta charset="utf-8"><title>POC</title><script>location.replace(${JSON.stringify(target)})</script>`)
  const info = await $.session.info()
  const nativePath = info.platform === 'windows' ? launcher.replace(/\//g, '\\') : launcher
  let ab: Abertura
  try {
    ab = await abrirNoNavegador($, { arquivo: nativePath })
  } finally {
    expireLauncher($, launcher) // #153: ver openOfficeLive
  }
  if (!ab.ok) {
    $.ui.toast(toastSemNavegadorDemo())
    return tr('Falha ao abrir a página POC ({motivo}).', { motivo: ab.motivo })
  }
  return tr('Página POC de {nome} aberta no navegador.', { nome: p.name })
}

// K5: /card N vincula esta sessão ao card #N do Kanban (o servidor grava o vínculo e o campo Agente no GitHub).
const cardHelp = (): string => tr('Uso: /card 15 acrescenta o card #15 do Kanban a esta sessão; /card -15 tira só o #15; /card 0 desvincula todos.')
async function cardCommand($: EngineInterface, args: string): Promise<{ text: string; context?: string[] }> {
  const a = parseCardArg(args)
  if (a.kind === 'help') return { text: cardHelp() }
  if (a.kind === 'invalid') return { text: tr('Não entendi "{texto}". {ajuda}', { texto: a.text, ajuda: cardHelp() }) }
  try {
    if (!(await ready($))) return { text: tr('Servidor do escritório fora do ar; tente de novo em instantes.') }
    const p = await ensureProject($)
    const body = { project: p.key, sessionId: await sessionId($), by: 'command', ...(a.kind === 'unlink' ? { key: null } : { number: a.number }), ...(a.kind === 'remove' ? { remove: true } : {}) }
    const r = await api($, 'POST', '/api/board/link', body)
    if (!r.ok) {
      const msg = erroDoServidor(r.json, r.status) // V1-75 (#293): em inglês traduz por errorCode; em português é o texto como veio
      return { text: a.kind === 'link' ? tr('Não consegui vincular: {erro}', { erro: msg }) : tr('Não consegui desvincular: {erro}', { erro: msg }) }
    }
    if (a.kind === 'remove') {
      const text = r.json && r.json.removed === false ? tr('Esta sessão não estava vinculada ao card #{n}.', { n: a.number }) : tr('Card #{n} desvinculado desta sessão.', { n: a.number })
      return { text, context: [text] }
    }
    if (a.kind === 'unlink') return { text: tr('Sessão desvinculada do card do Kanban.'), context: [tr('Esta sessão não está mais vinculada a um card do Kanban.')] }
    const n = r.json && r.json.number != null ? r.json.number : a.number
    // título que o servidor inventou ('(sem título)' + titleCode): em inglês vira '(untitled)'; em português é o mesmo texto de sempre
    const title = r.json && typeof r.json.title === 'string' ? (r.json.titleCode === 'kanban.sem-titulo' ? tr('(sem título)') : r.json.title) : ''
    return {
      text: title ? tr('Sessão vinculada ao card #{n} — {titulo}.', { n, titulo: title }) : tr('Sessão vinculada ao card #{n}.', { n }),
      context: [title ? tr('Esta sessão está vinculada ao card #{n} ({titulo}) do Kanban do projeto.', { n, titulo: title }) : tr('Esta sessão está vinculada ao card #{n} do Kanban do projeto.', { n })],
    }
  } catch {
    return { text: tr('Servidor do escritório fora do ar; tente de novo em instantes.') }
  }
}

// V1-212 (#559): vínculo automático. A sessão principal que roda `card-log <N> assumido` com sucesso fica vinculada ao card; o sub-agente
// ganha o card dele (só exibição) pelo `card-log` dele ou pelo branch que criar. Tudo em segundo plano: nunca atrasa nem derruba a ferramenta.
const ETAPAS_DO_DEV = ['dev-iniciou', 'dev-entregou', 'pr-aberto']
let vinculoFila: Promise<unknown> = Promise.resolve() // mantém a ordem de vinculação
let vinculoAvisado = false

async function vincularSozinho($: EngineInterface, numero: number, repo: string | undefined): Promise<void> {
  try {
    if (!(await ready($))) throw new Error('servidor fora')
    const p = await ensureProject($)
    const r = await api($, 'POST', '/api/board/link', { project: p.key, sessionId: await sessionId($), by: 'auto', number: numero, ...(repo ? { repo } : {}) })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
  } catch {
    if (vinculoAvisado) return
    vinculoAvisado = true // um aviso só: o LT ainda pode usar o /card
    $.ui.toast(tr('Escritório: não consegui vincular o card #{n} a esta sessão; use /card {n}.', { n: numero }))
  }
}

function marcarCardDoSub($: EngineInterface, agentId: string, numero: number, fonte: 'card-log' | 'branch'): void {
  const payload = liveSubs.get(agentId)?.payload // reenviado se o servidor reiniciar
  if (payload && fonte === 'card-log') payload.cardLog = numero
  else if (payload) payload.cardCands = [...((payload.cardCands as { n: number; fonte: string }[] | undefined) ?? []), { n: numero, fonte }]
  void emit($, 'agent.card', { agentId, number: numero, fonte }, agentId)
}

function verCardNoComando($: EngineInterface, tool: string, a: Record<string, unknown>, out: any, agentId: string | undefined): void {
  if (!/^(Bash|PowerShell)$/.test(tool)) return
  const input = (a.tool_input ?? a) as { command?: unknown; run_in_background?: unknown }
  const command = typeof input.command === 'string' ? input.command : ''
  if (!command.includes('card-log') && !(agentId && command.includes('git'))) return
  // Em segundo plano (ou interrompido) a ferramenta volta antes do fim: sem prova de sucesso, nada é vinculado.
  if (input.run_in_background === true || idDaTarefaEmSegundoPlano(out) || out?.result?.interrupted === true) return
  if (agentId) {
    const doBranch = cardDoBranchCriado(command)
    if (doBranch !== null) marcarCardDoSub($, agentId, doBranch, 'branch')
  }
  if (!command.includes('card-log')) return
  for (const c of cardLogComSucesso(command, `${String(out?.text ?? '')}\n${String(out?.result?.stdout ?? '')}`)) {
    if (agentId) { if (ETAPAS_DO_DEV.includes(c.etapa)) marcarCardDoSub($, agentId, c.numero, 'card-log') }
    else if (c.etapa === 'assumido') vinculoFila = vinculoFila.then(() => vincularSozinho($, c.numero, c.repo))
  }
}

// Branch da pasta própria do sub-agente (spawn com `cwd`). Sem git ou sem branch de card, nada.
async function cardDaPastaDoSub($: EngineInterface, agentId: string, cwd: string): Promise<void> {
  try {
    const r = await $.process.run(['git', '-C', cwd, 'rev-parse', '--abbrev-ref', 'HEAD'], { timeoutMs: 5000 })
    const n = r.exitCode === 0 ? cardDoBranch(r.stdout) : null
    if (n !== null) marcarCardDoSub($, agentId, n, 'branch')
  } catch {
    // só informativo
  }
}

// #160: modo de desenvolvimento (comando /escritorio-poc). Qualquer falha na leitura conta como desligado.
async function devAtivo($: EngineInterface): Promise<boolean> {
  try {
    return (await $.env.get('ESCRITORIO_DEV')) === '1'
  } catch {
    return false
  }
}

// V1-37 (#214): cache aquecido. Enquanto há sub-agente vivo, um `$.model.fork` (sem `effort`, sem ferramentas, fora da conversa)
// renova o cache do prompt da sessão principal antes de ele expirar. Nada de `$.prompt.submit`: a transcrição do LT não ganha mensagens.
// A decisão é `decidirKeepalive` (bridge.ts). Ao servidor vai só o evento `cache.renovado` com contagens; o texto do fork nunca sai daqui.
const KEEPALIVE_FORK_PRAZO_MS = 120000
let kaTimer: { cancel?: () => void } | null = null
let kaGen = 0 // cada rearme invalida o timer anterior (um timer velho que dispare depois não faz nada)
let kaUltimo: number | null = null // início do último request da main (depois de uma renovação, a hora dela)
let kaRenovacoes = 0
let kaCfg: { minMs: number; max: number } | null = null
let kaSemFork = false
let kaFalhaAvisada = false
let kaSemForkAvisado = false

function kaParar(): void {
  kaGen++
  try {
    kaTimer?.cancel?.()
  } catch {
    // o timer já tinha sumido
  }
  kaTimer = null
}
function kaZerar(): void {
  kaParar()
  kaUltimo = null
  kaRenovacoes = 0
  kaCfg = null
  kaSemFork = false
  kaFalhaAvisada = false
  kaSemForkAvisado = false
}
async function kaConfig($: EngineInterface): Promise<{ minMs: number; max: number }> {
  if (kaCfg) return kaCfg
  let min: unknown
  let max: unknown
  try {
    min = await $.env.get('ESCRITORIO_KEEPALIVE_MIN')
    max = await $.env.get('ESCRITORIO_KEEPALIVE_MAX')
  } catch {
    min = max = undefined
  }
  kaCfg = { minMs: Math.round(parseKeepaliveMin(min) * 60000), max: parseKeepaliveMax(max) }
  return kaCfg
}
async function kaAgora($: EngineInterface): Promise<number> {
  try {
    const n = await $.clock.now()
    return typeof n === 'number' && Number.isFinite(n) ? n : Date.now()
  } catch {
    return Date.now()
  }
}
// Arma (ou rearma) o timer para `minMs` depois do último request. Sem request visto, desligado ou sem fork: não arma.
async function kaArmar($: EngineInterface): Promise<void> {
  try {
    const cfg = await kaConfig($)
    kaParar()
    if (cfg.minMs <= 0 || cfg.max <= 0 || kaSemFork || kaUltimo == null) return
    const espera = Math.max(1, cfg.minMs - ((await kaAgora($)) - kaUltimo))
    const gen = kaGen
    kaTimer = $.clock.after(espera, () => void kaTick($, gen))
  } catch {
    // sem timer: o cache só não é renovado
  }
}
// Um request da sessão principal (turn.step; turn.complete só se ainda não houve nenhum): zera o contador e rearma.
async function kaRequest($: EngineInterface, soSeNovo = false): Promise<void> {
  try {
    if (soSeNovo && kaUltimo != null) return
    kaUltimo = await kaAgora($)
    kaRenovacoes = 0
    await kaArmar($)
  } catch {
    // o cache aquecido nunca derruba o turno
  }
}
async function kaSubVivo($: EngineInterface): Promise<boolean> {
  try {
    const sessao = geracaoSessao
    const lista = await $.agent.list()
    if (sessao === geracaoSessao) reconciliarSubs($, Array.isArray(lista) ? lista : undefined)
    return haSubVivo(lista)
  } catch {
    return liveSubs.size > 0 // reserva: o V1-22 guarda os sub-agentes vistos pelo plugin
  }
}
async function kaEvento($: EngineInterface, d: Record<string, unknown>): Promise<void> {
  try {
    await emit($, 'cache.renovado', d)
  } catch {
    // sem servidor: o feed só não mostra
  }
}
async function kaTick($: EngineInterface, gen: number): Promise<void> {
  if (gen !== kaGen) return
  kaTimer = null
  try {
    if (!(await ready($))) return // Demo (sem servidor): nenhum efeito, nenhum fork
    if (gen !== kaGen) return
    const cfg = await kaConfig($)
    const dec = decidirKeepalive({ agora: await kaAgora($), ultimoRequestMain: kaUltimo, subVivo: await kaSubVivo($), renovacoes: kaRenovacoes, minMs: cfg.minMs, max: cfg.max, forkDisponivel: !kaSemFork })
    if (gen !== kaGen) return
    if (dec.acao === 'esperar') {
      kaTimer = $.clock.after(Math.max(1, dec.aguardarMs ?? cfg.minMs), () => void kaTick($, gen))
      return
    }
    if (dec.acao === 'parar') return
    const n = ++kaRenovacoes
    await resolverIdioma($) // o prompt do fork sai no idioma do plugin
    const r = await withDeadline($, Promise.resolve($.model.fork({ prompt: keepalivePrompt() })), KEEPALIVE_FORK_PRAZO_MS) // sem `effort`: outro nível poderia reescrever o cache
    const mudou = gen !== kaGen // houve request real da main durante o fork: ele já rearmou o timer
    let semFork = false
    let falha: string | null = null
    let lidos: number | null = null
    if (!r.ok) {
      if (!r.timeout && classificarErroSonda(r.error) === 'negado') semFork = true
      else falha = r.timeout ? 'prazo' : limparErroSonda(r.error).slice(0, 40)
    } else if (sondaNegada(r.value)) {
      semFork = true
    } else {
      const f = resumirFork(r.value)
      if (f.isAnswered === false || (f.isAnswered === null && f.reason)) falha = f.reason || tr('sem resposta@@motivo da renovação do cache')
      else lidos = f.cacheRead
    }
    if (semFork) {
      kaSemFork = true // sem fork no app: fica desligado e não cai para o prompt.submit
      if (!kaSemForkAvisado) {
        kaSemForkAvisado = true
        await kaEvento($, eventoCache(false, { motivo: 'sem-fork' }))
      }
      return
    }
    if (falha !== null) {
      if (!kaFalhaAvisada) {
        kaFalhaAvisada = true
        await kaEvento($, eventoCache(false, { motivo: 'falha', reason: falha }))
      }
    } else {
      await kaEvento($, eventoCache(true, { n, max: cfg.max, lidos }))
    }
    if (mudou) return
    kaUltimo = await kaAgora($) // a renovação conta como leitura do cache
    await kaArmar($)
  } catch {
    // o cache aquecido nunca derruba nada
  }
}

// V1-33 (#210): sonda das APIs do engine. Cada item roda isolado, com prazo e try/catch próprios; um que trava ou falha não
// impede os outros. Sem efeito colateral: sem `--fork` o modelo não é chamado. Só contagens, tamanhos e status vão ao relatório.
const SONDA_PRAZO_MS = 15000
const SONDA_FORK_PRAZO_MS = 120000
async function sondaItem($: EngineInterface, id: string, titulo: string, fn: () => Promise<{ status?: 'ok' | 'negado'; detalhe: string }>, ms = SONDA_PRAZO_MS): Promise<SondaResultado> {
  const r = await withDeadline($, (async () => fn())(), ms)
  if (!r.ok) return { id, titulo, status: r.timeout ? 'erro' : classificarErroSonda(r.error), detalhe: limparErroSonda(r.error) }
  return { id, titulo, status: r.value.status ?? 'ok', detalhe: r.value.detalhe }
}
async function rodarSonda($: EngineInterface, opts: { fork: boolean }): Promise<string> {
  const out: SondaResultado[] = []
  let uuid = null as string | null
  out.push(await sondaItem($, 'engine-version', 'versão do engine', async () => {
    // o engine exige a chamada escrita por inteiro ($.session.version()); sem a API ela lança e o item sai como erro, sem parar os outros
    const r: unknown = await $.session.version()
    if (sondaNegada(r)) return { status: 'negado', detalhe: 'recusado pelo host' }
    const v = (r ?? {}) as { version?: unknown; base?: unknown; builtAt?: unknown }
    const curto = (x: unknown) => (typeof x === 'string' || typeof x === 'number' ? String(x).replace(/[^\w.:+-]/g, '').slice(0, 40) || '?' : '?')
    return { detalhe: `version=${curto(v.version)}, base=${curto(v.base)}, builtAt=${curto(v.builtAt)}` }
  }))
  out.push(await sondaItem($, 'interactive', 'interactive e plataforma', async () => {
    const info = (await $.session.info()) as { platform?: unknown } | null
    return { detalhe: `interactive=${startInteractive}, platform=${String(info?.platform ?? '?').slice(0, 20)}` }
  }))
  out.push(await sondaItem($, 'messages-last', 'session.messages({ last: 5 })', async () => {
    const r = await $.session.messages({ last: 5 })
    if (sondaNegada(r)) return { status: 'negado', detalhe: 'recusado pelo host' }
    const c = contarLinhas(linhasDe(r))
    uuid = c.primeiroUuid
    return { detalhe: `${c.linhas} linha(s), ${c.comUuid} com uuid` }
  }))
  out.push(await sondaItem($, 'messages-after', 'session.messages({ after })', async () => {
    if (!uuid) throw new Error('nenhuma linha com uuid para testar')
    const r = await $.session.messages({ after: uuid })
    if (sondaNegada(r)) return { status: 'negado', detalhe: 'recusado pelo host' }
    return { detalhe: `${linhasDe(r).length} linha(s) depois da referência` }
  }))
  out.push(await sondaItem($, 'messages-api', "session.messages({ as: 'api', last: 20 })", async () => {
    const r = await $.session.messages({ as: 'api', last: 20 })
    if (sondaNegada(r)) return { status: 'negado', detalhe: 'recusado pelo host' }
    const t = contarThinking(linhasDe(r))
    return { detalhe: `thinking=${t.thinking}, com texto=${t.comTexto}, tamanhos=[${t.tamanhos.join(',')}], redacted_thinking=${t.redacted}` }
  }))
  out.push(await sondaItem($, 'agent-list', 'agent.list()', async () => {
    const r = await $.agent.list()
    if (sondaNegada(r)) return { status: 'negado', detalhe: 'recusado pelo host' }
    const a = resumirAgentes(linhasDe(r))
    const st = Object.entries(a.status).map(([k, v]) => `${k}:${v}`).join(',') || '-'
    const ss = Object.entries(contarPorStatus(linhasDe(r))).map(([k, v]) => `${k}:${v}`).join(',') || '-' // V1-53: `waiting` é o sub preso a tarefa em segundo plano
    return { detalhe: `${a.agentes} agente(s), taskStatus=[${st}], status=[${ss}], com lastRequest.cacheTtl=${a.comCacheTtl}` }
  }))
  out.push(await sondaItem($, 'command-list', 'command.list()', async () => {
    const r = await $.command.list()
    if (sondaNegada(r)) return { status: 'negado', detalhe: 'recusado pelo host' }
    return { detalhe: `compact na lista=${temComando(linhasDe(r), 'compact')}` }
  }))
  if (opts.fork) {
    out.push(await sondaItem($, 'model-fork', 'model.fork (sem effort)', async () => {
      await resolverIdioma($)
      const r = await $.model.fork({ prompt: keepalivePrompt() })
      if (sondaNegada(r)) return { status: 'negado', detalhe: 'recusado pelo host' }
      const f = resumirFork(r)
      return { detalhe: `isAnswered=${f.isAnswered}, reason=${f.reason || '-'}, cache_read=${f.cacheRead}, cache_creation=${f.cacheCreation}, output=${f.saida}` }
    }, SONDA_FORK_PRAZO_MS))
  }
  return formatarSonda(out, opts)
}

// Ferramentas e comandos do plugin (V1-18, #178; #255).
// #255: as ferramentas NÃO usam `$.tool.register`: o host sobe um servidor MCP HTTP local para elas e o `tools/list` dele
// falha ("TypeError dialing ... InvalidHTTPResponse"), então nunca apareciam. Entram pelo hook `tool.list` (entrada com
// `mcp: false`, nome simples); a chamada chega ao `on('tool.call')` abaixo, que responde com handlePerguntar/handleDecisao.
// Cada ferramenta é montada à parte (erro numa não derruba a outra nem o pool) e nome já existente no pool não duplica.
// Registro de depuração (sem token): `$.ui.log` no log de debug do Claude Code (`claude --debug`, arquivo em ~/.claude/debug/).
function logDebug($: EngineInterface, msg: string): void {
  try {
    void Promise.resolve($.ui.log(msg, { to: 'debug' })).catch(() => {})
  } catch {
    // sem log: o resto segue
  }
}
// Depois do session.start: confere se o pool traz as duas ferramentas. Se não, registra no log de debug e avisa o
// escritório com o evento `plugin.aviso` (sem token). Nunca lança.
async function conferirFerramentas($: EngineInterface): Promise<void> {
  try {
    await resolverIdioma($)
    const pool = (await $.tool.list()) as unknown
    const spec = toolsSpec()
    const faltam = ferramentasFaltando(pool, spec)
    if (faltam && !faltam.length) logDebug($, `escritorio: ferramentas no pool: ${spec.map(x => x.name).join(', ')}`)
    if (!faltam || !faltam.length) return
    const msg = tr('Ferramentas do escritório indisponíveis nesta sessão: {faltam} (hook tool.list; card #255).', { faltam: faltam.join(', ') })
    logDebug($, `escritorio: ${msg}`)
    void emit($, 'plugin.aviso', { codigo: 'ferramentas-indisponiveis', mensagem: msg, faltam })
  } catch (err) {
    logDebug($, `escritorio: não consegui conferir as ferramentas: ${errText(err)}`)
  }
}
// V1-74 (#292): função (o idioma só é conhecido em tempo de execução). `/office` é apelido do `/escritorio`; as descrições em português
// são as de sempre. Os argumentos extras (pm, tl, none, unlink) valem em qualquer idioma e ficam no README.
const comandosSpec = (): { name: string; description: string; dev?: true; aliases?: readonly string[] }[] => [
  { name: 'escritorio', aliases: ['office'], description: tr('Abre o Escritório de Agentes 3D deste projeto e torna esta sessão o Gerente de Projeto (/escritorio lt: abre sem ser GP; /escritorio gp: volta a ser GP; /escritorio po: abre e marca esta sessão como PO; /escritorio link: só mostra um endereço de uso único para abrir à mão, útil no WSL ou sem navegador; /escritorio nome <nome>: dá nome a esta sessão no escritório, e --limpar tira)') },
  // #160: a página POC é ferramenta de desenvolvimento; só aparece com ESCRITORIO_DEV=1.
  { name: 'escritorio-poc', description: tr('Abre a página POC do canal de volta (eventos, perguntas, instruções)'), dev: true },
  { name: 'escritorio-sonda', description: tr('Sonda das APIs do engine (contagens e status, sem conteúdo); --fork também testa model.fork e gasta tokens'), dev: true },
  { name: 'card', description: tr('Vincula cards do Kanban a esta sessão: /card 15 acrescenta, /card -15 tira, /card 0 desvincula todos') },
]
async function registerSurface($: EngineInterface): Promise<void> {
  await resolverIdioma($) // as descrições dos comandos já saem no idioma certo
  const falha = (o: string, err: unknown) => {
    try {
      $.ui.log(`escritorio: não registrei ${o}: ${errText(err)}`, { to: 'debug' })
    } catch {
      // sem log: o resto segue
    }
  }
  const dev = await devAtivo($)
  for (const { dev: soDev, ...c } of comandosSpec()) {
    if (soDev && !dev) continue
    try {
      await $.command.register(c)
    } catch (err) {
      // O erro de um apelido já usado (o usuário tem o próprio /office) recusa o registro INTEIRO: registra de novo sem apelidos, para o /escritorio nunca se perder.
      if (!c.aliases) {
        falha(`o comando /${c.name}`, err)
        continue
      }
      falha(`o apelido /${c.aliases.join(', /')} de /${c.name}`, err)
      try {
        await $.command.register({ name: c.name, description: c.description })
      } catch (err2) {
        falha(`o comando /${c.name}`, err2)
      }
    }
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await registerSurface($) // nunca rejeita: cada registro de comando no seu try/catch
    const started = await next(e)
    void conferirFerramentas($) // #255: avisa (log de debug + escritório) se as ferramentas não entraram no pool
    void sweepLaunchers($) // #153: lançadores antigos com token viram o aviso sem token
    void (async () => {
      try {
        startCwd = e.cwd
        startInteractive = e.isInteractive
        const p = await ensureProject($)
        if (!(await ready($))) return
        let model = ''
        try {
          model = await $.session.model()
        } catch {
          model = ''
        }
        startSent = true
        await emit($, 'session.start', { model, cwd: e.cwd, interactive: e.isInteractive, compactVia: compactViaNow($), project: p.name })
        startPolling($)
        armarReconciliacao($) // V1-58: o hot reload zera o timer; se ainda há subs (liveSubs), rearma
        void emitContext($, true)
        void sendCast($, p, e.cwd)
      } catch {
        // a POC nunca derruba a sessão
      }
    })()
    return started
  }).catch(($, e, next) => next(e)) // falha do hook (ex.: estouro de prazo): o engine segue com a sessão, sem derrubar nada

  // #255: PerguntarAoUsuario e PedirDecisao entram no pool por aqui (não por `$.tool.register`); o hook nunca lança.
  on('tool.list', async ($, e, next) => {
    const r = await next(e)
    try {
      if (!r || !Array.isArray(r.value)) return r
      await resolverIdioma($) // as descrições saem no idioma do plugin
      const lista = adicionarFerramentas(r.value, toolsSpec(), (nome, err) => logDebug($, `escritorio: não montei a ferramenta ${nome}: ${errText(err)}`))
      return lista === r.value ? r : { ...r, value: [...lista] }
    } catch {
      return r
    }
  }).catch(($, e, next) => next(e))

  // V1-30 (#206): só observa (repassa next(e); trigger ausente conta como manual, como no engine de teste); guarda se a compactação manual/do plugin do líder foi vetada, porque o command.run resolve `{}` mesmo assim.
  on('session.compact', async ($, e, next) => {
    const res = await next(e)
    await resolverIdioma($) // o motivo do veto aparece no erro do /compact (compactVeto)
    if (!e.agentId && (e.trigger === undefined || e.trigger === 'manual' || e.trigger === 'plugin')) compactSeen = { skip: typeof res?.skip === 'string' ? res.skip || tr('sem motivo') : res?.skip ? tr('sem motivo') : null }
    return res
  })

  on('session.end', async ($, e, next) => {
    pollTimer?.cancel()
    pollTimer = null
    pararReconciliacao() // V1-58
    // V1-94 (#334): conferências abertas morrem com a sessão, e leitura da lista em voo não emite nem rearma nada depois
    geracaoSessao++
    for (const id of [...conferencias.keys()]) pararConferencia(id)
    subsSemAssento.clear()
    kaZerar() // V1-37: cancela o timer do cache aquecido
    cancelarEnvios(() => true) // V1-204 (#549): nada de cartão de sessão encerrada
    await emit($, 'session.end', { reason: e.reason })
    startSent = false
    primeiroPromptVisto = false
    souPo = false
    papelFalhaPendente = false // V1-214 (#561): aviso de sessão encerrada não vai para a próxima
    bgLider = 0 // V1-131 (#392): o batimento não sobrevive à sessão
    bgEnviadoEm = 0
    bgStopEm = 0
    return next(e)
  })

  on('command.run', { command: 'escritorio' }, async ($, e) => {
    await resolverIdioma($) // o hot reload pode chegar aqui antes do session.start
    return abrirEPromover($, e.args)
  })

  // V1-16: manual do GP no prompt de sistema enquanto esta sessão for o Gerente de Projeto.
  on('prompt.compose', async ($, e, next) => {
    const r = await next(e)
    if (!souGerente) return r
    const traits = (e as { traits?: readonly string[] }).traits ?? []
    if (traits.includes('teammate') || traits.includes('analysis')) return r // só a sessão principal recebe o manual
    try {
      await resolverIdioma($) // o manual sai no idioma do plugin (só o GP lê; sem custo nas outras sessões)
      const p = await read($, project)
      const fila = filaTurno.filter(x => !x.emUso && x.turno === turnoChave) // V1-91 (#328): só no turno que o usuário abriu
      return { ...r, sections: [...r.sections, { id: GP_SECTION_ID, text: manualGerente(p ? p.name : '', sidCache), scope: 'session' as const }, ...(fila.length ? [{ id: FILA_SECTION_ID, text: secaoFila(fila), scope: 'session' as const }] : [])] }
    } catch {
      return r
    }
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'card' }, async ($, e) => {
    await resolverIdioma($)
    return cardCommand($, e.args)
  })

  on('command.run', { command: 'escritorio-poc' }, async ($, e, next) => {
    if (!(await devAtivo($))) return next(e)
    await resolverIdioma($)
    return { text: await openPoc($) }
  })

  on('command.run', { command: 'escritorio-sonda' }, async ($, e, next) => {
    if (!(await devAtivo($))) return next(e)
    return { text: await rodarSonda($, { fork: /(^|\s)--fork(\s|$)/.test(String(e.args ?? '')) }) }
  })

  // Toda chamada de ferramenta: início/fim para o escritório. AskUserQuestion corre contra o navegador.
  on('tool.call', async ($, e, next) => {
    await resolverIdioma($) // avisos, cartões e o texto das ferramentas de pergunta saem no idioma certo mesmo antes do session.start
    const a = e as unknown as Record<string, unknown>
    const tool = e.tool as string
    const agentId = (a.agentId as string | undefined) || undefined
    const callId = String(a.tool_use_id ?? '')
    // V1-203 (#548): a caixa que o próprio plugin abre não vira pergunta, evento nem "última ferramenta" no escritório
    if (ehCaixaNossa(tool, (next as { origin?: { plugin?: unknown } }).origin?.plugin)) return next(e)
    // V1-34 (#211): antes do tool.start, o que o agente escreveu desde a última leitura (uma leitura por loop, limitada por `after`).
    try {
      await withDeadline($, conversa.aoChamarFerramenta(leitorConversa($), agentId), CONVERSA_PRAZO_MS)
    } catch {
      // a conversa é só informativa: nunca atrasa nem derruba a ferramenta
    }
    void emit($, 'tool.start', { callId, tool, target: summarize(tool, a) }, agentId)
    if (!agentId) {
      lastMainTool = tool
      // Caixa de "próximo passo" do Claude Desktop: publica em segundo plano e deixa a chamada seguir intacta.
      if (tool === WRAP_UP_TOOL) {
        const w = parseWrapUp(a)
        if (w) publishWaiting($, 'wrap_up', w, callId) // `turnWaitingPublished` só com a publicação confirmada
      }
    }
    subAgiu(agentId) // V1-53: voltou a agir
    const t0 = Date.now()
    let out: any
    // V1-91 (#328): start_session da sessão principal: confere o pedido da fila antes de abrir.
    const conf = !agentId && tool === START_SESSION_TOOL ? await conferirPedidoFila($, a.tool_input ?? a) : {}
    // V1-55 (#254): a chamada fica registrada enquanto a permissão e a ferramenta correm; o PermissionRequest casa com ela.
    const pend: PendingCall = registerCall(callReg, callId, agentId ?? '', tool, a)
    try {
      out = tool === 'AskUserQuestion' ? await handleAsk($, e, next) : tool === PERGUNTAR_TOOL ? await handlePerguntar($, e) : tool === PEDIR_TOOL ? await handleDecisao($, e) : tool === PROPOR_TOOL ? await handlePropor($, e) : tool === ENFILEIRAR_TOOL ? await handleEnfileirar($, e) : conf.bloqueio ? { deny: conf.bloqueio } : await next(e)
    } catch (err) {
      if (conf.pedido) await fecharPedidoFila($, conf.pedido, false) // V1-91: não abriu
      void emit($, 'tool.end', { callId, tool, ok: false, ms: Date.now() - t0 }, agentId)
      throw err
    } finally {
      settleCall(callReg, pend) // decidida (negada, ou já rodou) ou erro: o cartão de permissão casado fecha
    }
    // V1-77 (#299): dono da tarefa em segundo plano e relatório entregue (SubagentHandback com sucesso); só leitura, nunca atrasa nem derruba a ferramenta
    try {
      const tid = idDaTarefaEmSegundoPlano(out)
      if (tid) lembrarDonoDaTarefa(donosTarefa, tid, agentId ?? '')
      if (agentId && tool === HANDBACK_TOOL && handbackEntregue(out)) {
        subsEntregues.add(agentId)
        if (subsEntregues.size > 200) subsEntregues.delete(subsEntregues.values().next().value as string)
        if (subsEmEspera.has(agentId) || conferencias.has(agentId)) endAgent($, agentId, true) // o agent.report chegou ~0,1 s antes do retorno do Handback e o pôs em espera (ou em conferência, V1-94): sai agora (endedAgents impede que um fimDeSub pendente o recoloque)
      }
    } catch {
      // informativo
    }
    const ok = !!out && out.deny === undefined && out.isError !== true
    // V1-91 (#328): recusa do app, erro ou permissão negada não contam como executado (o pedido volta a pendente).
    if (conf.pedido) await fecharPedidoFila($, conf.pedido, ok && !classifySessionRefusal(tool, out))
    let file: FileChange | null = null
    if (ok && FILE_TOOLS.includes(tool)) {
      try {
        file = buildFile(tool, a, out)
        if (file) rememberFile(changedFiles, agentId ?? '', file)
      } catch {
        file = null
      }
    }
    void emit($, 'tool.end', { callId, tool, ok, ms: Date.now() - t0, ...(file ? { file } : {}) }, agentId)
    if (ok) {
      try {
        verCardNoComando($, tool, a, out, agentId)
      } catch {
        // o vínculo automático nunca derruba a ferramenta
      }
    }
    if (!agentId) {
      void emitContext($)
      // V1-25 (#194): o app recusou o start_session; só avisa o escritório (nunca altera `out`, nunca lança).
      try {
        const rec = classifySessionResult(tool, out)
        if (rec && 'motivo' in rec) void emit($, 'app.recusa', { tool, motivo: rec.motivo, origem: mainTurnOrigin, viaEscritorio: mainTurnOrigin === 'plugin:escritorio-agentes', appLink: await appLink($) })
        else if (rec) void emit($, 'app.sessao', { tipo: 'proposta', titulo: startSessionInfo(a.tool_input ?? a).title, appLink: await appLink($) })
      } catch {
        // aviso é só informativo
      }
    }
    return out
  }).catch(($, e, next) => next(e))

  // V1-55 (#254): depois do allow e antes de a ferramenta rodar (o sinal mais cedo de "decidido no app"). Só avisa; nunca altera a chamada.
  on('tool.run', ($, e, next) => {
    try {
      settleCallById(callReg, String((e as unknown as Record<string, unknown>).tool_use_id ?? ''))
    } catch {
      // só informativo
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  // Permissão: só quando o diálogo nativo realmente seria mostrado (#10).
  on('classic.PermissionRequest', async ($, e, next) => {
    await resolverIdioma($)
    return handlePermission($, e, next)
  }).catch(($, e, next) => next(e))

  on('prompt.submit', async ($, e, next) => {
    let model = ''
    try {
      model = await $.session.model()
    } catch {
      model = ''
    }
    try {
      const org = (e as { origin?: { kind?: string; name?: string } }).origin // V1-25 (#194): quem iniciou o turno (digitado no app, plugin, outra sessão...)
      mainTurnOrigin = org?.kind ? (org.kind === 'plugin' && org.name ? `plugin:${org.name}` : String(org.kind)) : ''
    } catch {
      mainTurnOrigin = ''
    }
    // V1-91 (#328): a fila só é entregue quando uma mensagem DIGITADA pelo usuário no app ABRE um turno da sessão principal do GP. Com outro
    // turno rodando (`turnId`), comando de barra (`command`), plugin, outra sessão, notificação, origem desconhecida ou ausente: não consome.
    const s = e as { agentId?: string; turnId?: string; command?: unknown }
    if (!s.agentId && !s.turnId) {
      await withDeadline($, encerrarFila($), FILA_CLAIM_PRAZO_MS)
      turnoAguardaInicio = true
      if (!s.command && souGerente && FILA_ORIGENS.includes(mainTurnOrigin)) {
        await resolverIdioma($)
        await reivindicarFila($)
      }
    }
    const source = promptSource((e as { origin?: { kind?: string; name?: string } }).origin, e.text, instructionTexts, Date.now()) // V1-29 (#202): a origem decide; o texto pendente é só reserva sem origin
    // V1-176 (#494): aviso que entra no meio do turno não apaga o que o turno já fez (wrap_up publicado, última ferramenta).
    if (!(source === 'sistema' && s.turnId)) {
      turnWaitingPublished = false
      turnoWaiting++
      lastMainTool = ''
    }
    if (source === 'user') cancelarEnvios(x => x.kind === 'waiting') // a pessoa já respondeu: nada de cartão atrasado
    void enviarPapelFalha($) // V1-214 (#561): o servidor pode ter voltado sem o poll ligado
    handoffs.onPrompt(e.text)
    // V1-47 (#224): o GP abre o PO com a linha `[escritorio:papel=po]` no brief; só o primeiro prompt vale e o GP nunca é rebaixado.
    if (!primeiroPromptVisto) {
      primeiroPromptVisto = true
      if (!souGerente && parsePapelMarcador(e.text) === 'po') void marcarPoPeloMarcador($) // em segundo plano: não atrasa o turno
    }
    const full = clipPrompt(e.text, 8000)
    void emit($, 'prompt', { text: e.text.slice(0, 200), full: full.text, ...(full.truncated ? { promptTruncated: true } : {}), source, ...(mainTurnOrigin ? { origin: mainTurnOrigin } : {}), model })
    const entrou = await next(e)
    // V1-91: prompt barrado não abre turno: devolve o que foi reivindicado
    if ((entrou as { drop?: string } | undefined)?.drop !== undefined && !s.agentId && !s.turnId) await encerrarFila($)
    return entrou
  }).catch(($, e, next) => next(e))

  // V1-91 (#328): turno que começa sem um prompt.submit que o abrisse (continuação, mensagem enfileirada) não herda a fila.
  on('turn.start', async ($, e, next) => {
    const t = e as { agentId?: string; text?: string }
    if (!t.agentId) {
      const doPrompt = turnoAguardaInicio && t.text !== ''
      turnoAguardaInicio = false
      if (!doPrompt) await withDeadline($, encerrarFila($), FILA_CLAIM_PRAZO_MS)
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  // V1-37 (#214): cada request da sessão principal (sem agentId) renova o cache sozinho: guarda a hora e rearma o timer do cache aquecido.
  on('turn.step', async function* ($, e, next) {
    if (!(e as { agentId?: string }).agentId) await kaRequest($)
    else subAgiu((e as { agentId?: string }).agentId) // V1-53: sub retomado
    const r = yield* next(e)
    // V1-110 (#353): prova de resposta da API (líder ou sub: a cota é da conta). Vem antes do fim do turno e do `session.measure` dele.
    const res = r as { usage?: unknown; stopReason?: unknown } | undefined
    if (res?.usage || res?.stopReason) {
      ultimaRespostaEm = Date.now()
      respostas++
    }
    return r
  })

  // V1-110 (#353): cota de 5 h e semanal. Glob de propósito: um engine sem `session.measure` recusaria o módulo inteiro
  // se o nome fosse registrado direto; aqui ele só nunca acontece. Os outros eventos `session.*` passam direto.
  on('session.*', ($, e, next) => {
    if (next.event === 'session.measure') {
      try {
        enviarCota($, e)
      } catch {
        // só informativo
      }
    }
    return next(e as never) as never
  }).catch(($, e, next) => next(e as never) as never)

  // Fim de turno da sessão principal (native): o líder volta ao lounge. Num sub-agente é o fim dele.
  on('turn.complete', async ($, e, next) => {
    await resolverIdioma($) // publishWaiting (cabeçalho "Próximo passo") pode rodar antes do session.start após um hot reload
    const agentId = (e as { agentId?: string }).agentId
    endTurnFor(callReg, agentId ?? '') // V1-55 (#254): permissão ainda aberta deste agente fecha como "decidida no Claude"
    let handoffAnswered = false
    // V1-34 (#211): o que faltou da narração e a resposta final (no sub-agente, o relatório), antes do turn.end/agent.end.
    try {
      await withDeadline($, conversa.aoFimDoTurno(leitorConversa($), agentId, (e as { answer?: unknown }).answer), CONVERSA_FIM_PRAZO_MS)
    } catch {
      // a conversa é só informativa
    }
    if (!agentId) {
      // V1-91 (#328): o que foi entregue neste turno e não chegou ao start_session volta à fila.
      turnoAguardaInicio = false
      await encerrarFila($)
      void emit($, 'turn.end', {})
      void emitContext($, true)
      const h = handoffs.onTurnComplete(e as { answer?: unknown; isAborted?: boolean })
      if (h) { handoffAnswered = true; void emit($, 'handoff.result', { ...h }) }
    } else {
      // V1-53 (#247) e V1-77 (#299): sub que só encerrou o turno preso a tarefa em segundo plano não sai do escritório (regra única em `fimDeSub`).
      const abortado = e.reason === 'aborted' || e.isAborted === true // V1-58 (#258): sub parado pelo usuário/engine
      await fimDeSub($, agentId, { origem: 'turno', parado: abortado, falhou: false, ok: e.reason === 'answer' && !abortado })
    }
    if (agentId) return next(e)
    const desdeLider = geracaoAtividade
    const sessaoLider = geracaoSessao
    const listaLider = haSubAReconciliar() ? await listaDeAgentes($) : undefined
    reconciliarSubs($, sessaoLider === geracaoSessao ? listaLider : undefined, desdeLider) // V1-53: fim de turno do líder reconcilia os subs vivos (V1-58)
    void kaRequest($, true) // V1-37: sem turn.step visto, o fim do turno é a melhor hora-base
    // V1-18: fim de turno da sessão principal com pergunta no último parágrafo = esperando o usuário (sem duplicar com wrap_up/ferramentas de pergunta).
    const skip = handoffAnswered || turnWaitingPublished || (!!wrapPendente && !wrapPendente.cancelado) || ASK_TOOLS.includes(lastMainTool) // o handoff é resposta ao escritório, nunca pergunta ao usuário
    turnWaitingPublished = false
    turnoWaiting++
    lastMainTool = ''
    const r = await next(e)
    if (e.reason === 'answer' && !skip) {
      try {
        const w = perguntaNoFimDoTurno((r as { text?: string } | undefined)?.text || e.answer)
        if (w) publishWaiting($, 'fim-de-turno', w)
      } catch {
        // heurística nunca derruba o fim do turno
      }
    }
    return r
  }).catch(($, e, next) => next(e))

  // O spawn resolve quando o sub-agente COMEÇOU (o fim vem em turn.complete/agent.report).
  on('agent.spawn', async ($, e, next) => {
    const r = await next(e)
    const agentId = (r as { agentId?: string }).agentId
    if (agentId && !(r as { deny?: string }).deny) {
      endedAgents.delete(agentId)
      subsEntregues.delete(agentId) // V1-77 (#299): retomado pelo mesmo id: o relatório anterior não vale mais
      subAgiu(agentId)
      const sub = clipPrompt(e.prompt, 16000)
      // H4 (#34): modelo pedido pelo líder (e.model), separado do efetivo (r.model); só vai se o host o informou.
      const modelRequested = typeof e.model === 'string' && e.model.trim() ? e.model.trim().slice(0, 80) : undefined
      // V1-212 (#559): candidatos ao card do sub, na ordem descrição > prompt; o servidor só aceita o que existir no quadro
      const cardCands = [
        ...cardsDoTexto(String(e.description ?? '')).map(n => ({ n, fonte: 'descricao' })),
        ...cardsDoTexto(e.prompt).map(n => ({ n, fonte: 'prompt' })),
      ]
      const startData = {
          agentId,
          ...(cardCands.length ? { cardCands } : {}),
          subagentType: e.subagentType,
          description: String(e.description ?? '').slice(0, 120),
          model: (r as { model?: string }).model ?? e.model ?? e.parentModel,
          ...(modelRequested ? { modelRequested } : {}),
          prompt: sub.text,
          ...(sub.truncated ? { promptTruncated: true } : {}),
          ...(profileInfo(e.subagentType) ?? {}),
        }
      rememberSub(liveSubs, agentId, startData, e.parentAgentId || undefined)
      if (!kaTimer && kaUltimo != null) void kaArmar($) // V1-37: um sub novo rearma o timer se ele tinha parado (a hora-base segue o último request da main)
      void emit($, 'agent.start', startData, e.parentAgentId || undefined)
      const pasta = (e as { cwd?: unknown }).cwd
      if (typeof pasta === 'string' && pasta) void cardDaPastaDoSub($, agentId, pasta)
      ausenciasSub.delete(agentId)
      armarReconciliacao($) // V1-58: sub vivo = timer de reconciliação
    }
    return r
  }).catch(($, e, next) => next(e))

  // V1-53 (#247): reserva do `waiting` (se `$.agent.list()` falhar) e comando próprio do líder em segundo plano.
  on('classic.SubagentStop', async ($, e, next) => {
    try {
      const x = e as unknown as { agent_id?: string; background_tasks?: unknown }
      if (x.agent_id) {
        // V1-77 (#299): só as tarefas PRÓPRIAS (`background_tasks` é da sessão inteira: traz o próprio sub, os irmãos e os shells de todos)
        const aid = x.agent_id
        bgReserva.set(aid, reservaPropria(x.background_tasks, aid, id => donosTarefa.get(id), id => liveSubs.get(id)?.parentAgentId === aid))
        if (bgReserva.size > 100) bgReserva.delete(bgReserva.keys().next().value as string)
      }
    } catch {
      // só uma reserva
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  // (PostToolUse e não PreToolUse: o $.classic do engine 2.1.334 não tem PreToolUse; o effort chega cedo, após a 1a ferramenta)
  on('classic.PostToolUse', async ($, e, next) => {
    avisarEffort($, e)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('classic.Stop', async ($, e, next) => {
    avisarEffort($, e)
    try {
      const n = contarSegundoPlano((e as unknown as { background_tasks?: unknown }).background_tasks, id => donosTarefa.get(id)) // V1-77: sem os shells de sub-agente
      const agora = await kaAgora($)
      bgStopEm = agora
      if (n !== bgLider) {
        bgLider = n
        enviarSegundoPlano($, agora)
      }
    } catch {
      // só informativo
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('agent.report', async ($, e, next) => {
    // V1-58: parada = ok:false + motivo 'parado'; V1-77 (#299) e V1-94 (#334): `completed` de um sub que só parou à espera não o encerra (mesma regra do turn.complete)
    // (sem await: a leitura da lista não atrasa a entrega do relatório ao líder)
    void fimDeSub($, e.agentId, { origem: 'relatorio', parado: e.status === 'stopped', falhou: e.status !== 'completed' && e.status !== 'stopped', ok: e.status === 'completed' })
      .catch(() => endAgent($, e.agentId, e.status === 'completed', e.status === 'stopped'))
    return next(e)
  }).catch(($, e, next) => next(e))

  // V1-61 (#270): desenho do painel de pergunta/decisão no terminal (um painel por chamada; ver `perguntarNoChat`).
  on('ui.render', { component: 'Pane' }, async ($, e, next) => {
    const id = (e as any).requestId
    if (!ehPainelAsk(id)) return next(e)
    await resolverIdioma($)
    const { Box, Button, Input, Text } = $.ui.resolve(e)
    const st = (await read($, paineisAsk))[id]
    if (!st) return <Text dimColor>{tr('Esta pergunta já foi respondida ou expirou. Feche o painel (Esc).')}</Text>
    const responder = (v: string) => {
      const t = v.trim()
      if (!t) return
      // grava a resposta no átomo (quem perguntou a lê) e fecha o painel
      void Promise.resolve(update($, paineisAsk, m => (m[id] ? { ...m, [id]: { ...m[id], resposta: t } } : m)))
        .catch(() => {})
        .then(() => $.ui.close({ id }))
        .catch(() => {})
    }
    return (
      <Box flexDirection="column">
        <Text bold>{st.pergunta}</Text>
        {st.contexto ? <Text dimColor>{st.contexto}</Text> : null}
        {st.opcoes.map((o, i) => (
          <Box key={`o${i}`} flexDirection="column">
            <Button key={`opt-${i}`} label={`${i + 1}. ${o.rotulo}${o.recomendada ? ` (${tr('recomendada')})` : ''}`} hotkey={i < 9 ? String(i + 1) : undefined} onPress={() => responder(o.rotulo)} />
            {o.descricao ? <Text dimColor>   {o.descricao}</Text> : null}
          </Box>
        ))}
        <Input key="outra" label={tr('Outra resposta: ')} placeholder={tr('digite e tecle Enter')} onSubmit={responder} />
        <Text dimColor>{tr('Também dá para responder pelo escritório. Esc fecha sem responder.')}</Text>
      </Box>
    )
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    await resolverIdioma($)
    const p = await read($, project)
    const { Box, Button, Text } = $.ui.resolve(e)
    return (
      <Box>
        <Button key="open-office" label={tr('🏢 Abrir escritório')} onPress={() => void abrirEPromover($, '').catch(() => {})} />
        <Text dimColor> {p ? p.name : ''}</Text>
      </Box>
    )
  })
}
