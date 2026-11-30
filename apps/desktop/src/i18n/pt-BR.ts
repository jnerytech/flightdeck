import { account } from "./pt-BR/account.ts";
import { agent } from "./pt-BR/agent.ts";
import { approval } from "./pt-BR/approval.ts";
import { assistant } from "./pt-BR/assistant.ts";
import { automations } from "./pt-BR/automations.ts";
import { backup } from "./pt-BR/backup.ts";
import { board } from "./pt-BR/board.ts";
import { changes } from "./pt-BR/changes.ts";
import { chrome } from "./pt-BR/chrome.ts";
import { clients } from "./pt-BR/clients.ts";
import { costs } from "./pt-BR/costs.ts";
import { doctor } from "./pt-BR/doctor.ts";
import { firstrun } from "./pt-BR/firstrun.ts";
import { github } from "./pt-BR/github.ts";
import { hosts } from "./pt-BR/hosts.ts";
import { inbox } from "./pt-BR/inbox.ts";
import { notifications } from "./pt-BR/notifications.ts";
import { palette } from "./pt-BR/palette.ts";
import { personas } from "./pt-BR/personas.ts";
import { plugins } from "./pt-BR/plugins.ts";
import { projects } from "./pt-BR/projects.ts";
import { refusals } from "./pt-BR/refusals.ts";
import { sessions } from "./pt-BR/sessions.ts";
import { shortcuts } from "./pt-BR/shortcuts.ts";
import { snippets } from "./pt-BR/snippets.ts";
import { telemetry } from "./pt-BR/telemetry.ts";
import { terminal } from "./pt-BR/terminal.ts";
import { vault } from "./pt-BR/vault.ts";
import { watch } from "./pt-BR/watch.ts";

/**
 * The source dictionary (pt-BR): every other language has exactly these keys (en.ts is typed from
 * it). Leaves are strings with `{name}` placeholders, or `{ one, other }` for plurals.
 * Terms follow docs/GLOSSARY.md.
 */
export const ptBR = {
  inFlight: {
    working: "Trabalhando…",
    stillWorking: "Ainda trabalhando…",
    cancelWaits: "Espere a resposta antes de cancelar.",
  },
  nav: { back: "Voltar", forward: "Avançar", overview: "Início" },
  ...chrome,
  scope: {
    menu: "Dados de {scope}",
    all: "Todos os hosts",
    hosts: "Hosts",
    projects: "Projetos",
    showing: "Mostrando {scope}",
    offline: "{host} está offline. Os números voltam quando ele reconectar.",
    offlineSessions: "{host} está offline. As sessões dele voltam quando ele reconectar.",
    incompatible: "{host} precisa de uma atualização do daemon para os dados aparecerem aqui.",
    showAll: "Mostrar todos os hosts",
    projectNoSessions: "{project} não tem sessões.",
    noCosts: "{host} não informa custos.",
    projectEmpty: "{project} não tem custos neste período.",
  },
  ...sessions,
  ...hosts,
  ...projects,
  ...doctor,
  ...github,
  ...board,
  ...costs,
  ...inbox,
  ...personas,
  ...snippets,
  ...vault,
  ...backup,
  states: {
    connecting: "Conectando a {host}…",
    loading: "Carregando…",
    loadingSessions: "Carregando sessões",
    loadingProjects: "Carregando projetos",
    loadingBoard: "Carregando o board",
    loadBoardFailed: "O board não carregou.",
    retry: "Tentar de novo",
    emptyHistory: "Nenhuma sessão no histórico.",
    emptyHistoryHint: "Comece uma sessão e ela entra aqui quando terminar.",
    emptyHistoryLink: "Nova sessão",
    emptyProjects: "Nenhum projeto cadastrado.",
    addProject: "Adicionar projeto",
    emptyCards: "Nenhum card neste projeto.",
    newCard: "Criar o primeiro card",
  },
  ...firstrun,
  activity: {
    thinking: "Pensando",
    writing: "Escrevendo",
    waiting: "Esperando você",
    command: "Executando um comando",
    edit: "Editando arquivos",
    read: "Lendo arquivos",
    search: "Pesquisando no projeto",
    web: "Buscando na web",
    agent: "Rodando um subagente",
    other: "Usando {tool}",
  },
  line: {
    request: "Pedido: {request}",
    running: "rodando",
    runningTool: "rodando {tool}",
    waiting: "esperando aprovação",
    waitingTool: "esperando aprovação de {tool}",
    idle: "ociosa {since}",
    lessThanMinute: "há menos de 1 min",
    minutes: "há {n} min",
    hours: "há {n} h",
  },
  history: {
    pick: "Escolha uma sessão para ler.",
  },
  settings: {
    language: "Idioma",
    theme: "Tema",
    density: "Densidade da lista",
    storageRefused: "O navegador não quis guardar suas escolhas; elas valem até fechar o app.",
    densities: { compact: "Compacta", comfortable: "Confortável" },
    themes: { system: "Sistema", light: "Claro", dark: "Escuro" },
    terminalFont: "Tamanho da fonte do terminal",
    terminalFontRange: "Entre {min} e {max} px.",
    terminalReader: "Suporte a leitor de tela no terminal",
    terminalReaderHint:
      "Deixa um leitor de tela ler a saída do terminal. Saída longa demora mais para aparecer.",
    cacheTimer: "Contador do cache do prompt",
    cacheTtl: "Duração do cache",
    cacheTtlOff: "Ligue o contador do cache do prompt para escolher a duração.",
    cacheTtls: { fiveMinutes: "5 minutos", oneHour: "1 hora" },
    tabOrder: "Ordem do Ctrl+Tab",
    tabOrders: { mru: "Mais recente primeiro", sequential: "Ordem das abas" },
  },
  cacheTimer: {
    expires: "Cache do prompt expira em {time}",
    cold: "Cache do prompt frio",
    coldTip: "A próxima mensagem vai reenviar todo o contexto como tokens sem cache",
    minutes: "{n} minutos",
    minutesOne: "1 minuto",
    seconds: "{n} segundos",
    secondsOne: "1 segundo",
  },
  languages: { "pt-BR": "Português (Brasil)", en: "English" },
  ...palette,
  time: {
    now: "agora",
    ago: "há {d}",
    agoDay: "há 1 dia",
    agoDays: "há {n} dias",
    hours: "{n} h",
    minutes: "{n} min",
    seconds: "{n} s",
    hoursMinutes: "{h} h {m} min",
  },
  tray: {
    needsYou: "Precisa de você ({n})",
    empty: "Nada esperando você",
    approve: "Aprovar",
    deny: "Negar",
    open: "Abrir",
    more: "e mais {n}…",
    show: "Abrir o Flightdeck",
    quit: "Sair",
    idle: "Flightdeck: nada esperando você",
    waiting: {
      one: "Flightdeck: {n} pedido esperando você ({hosts})",
      other: "Flightdeck: {n} pedidos esperando você ({hosts})",
    },
    plainWaiting: {
      one: "Flightdeck: {n} tarefa esperando a sua resposta ({hosts})",
      other: "Flightdeck: {n} tarefas esperando a sua resposta ({hosts})",
    },
    moreHosts: {
      one: "e mais {n} host",
      other: "e mais {n} hosts",
    },
    autoApproved: {
      one: "{n} aprovação automática",
      other: "{n} aprovações automáticas",
    },
  },
  ...notifications,
  ...account,
  errors: {
    bad_request: "O host recusou o pedido.",
    unauthorized:
      "O host recusou o token: pareie de novo com o link novo do host (flightdeckd pair).",
    not_found: "Não encontrado no host.",
    invalid_state: "Não dá para fazer isso agora.",
    contract_unmet: "O card não atende ao que essa coluna pede.",
    forbidden_cwd:
      "A pasta está fora das pastas permitidas do host. Adicione-a com flightdeckd setup ou em allowedRoots, em ~/.flightdeck/config.json.",
    protocol_incompatible:
      "Versão do host incompatível com este app: atualize o host e o app para a mesma versão.",
    internal: "Erro interno no host: veja o log do daemon; os Detalhes trazem a mensagem.",
    invalid_permission_update: "Essa regra de permissão não é aceita.",
    update_verification_failed: "A atualização não passou na verificação.",
    update_needs_service: "Para atualizar, o host precisa rodar como serviço.",
    offline:
      "O host está offline: confira se o daemon roda lá (flightdeckd start) e se a rede alcança o endereço.",
    timeout: "O host não respondeu a tempo: tente de novo; se repetir, confira a rede e o daemon.",
    file_conflict: "O arquivo mudou no disco depois de aberto.",
    terminal_disabled:
      "O terminal está desligado neste host: ligue nas configurações do host e tente de novo.",
    hostkey_unconfirmed:
      "A chave deste servidor nunca foi confirmada: confira a impressão digital e confirme para conectar.",
    hostkey_changed:
      "A chave do servidor mudou desde que você a confirmou: confira com quem cuida dele; se a troca é esperada, esqueça a chave guardada e confirme a nova.",
    snippet_untrusted:
      "Este comando vem do arquivo de snippets do projeto, que ainda não é confiável: confie no arquivo para rodá-lo, ou cole sem Enter.",
    persona_secret: "Uma persona não pode conter segredo: guarde-o no cofre.",
    persona_untrusted:
      "Esta persona vem do projeto e muda o comportamento do agente: confie nela antes de usar.",
    snippet_secret: "Um snippet não pode conter segredo: guarde-o no cofre, ou transforme em ação.",
    unknown:
      "O host informou um erro que o app não conhece. Tente de novo; se repetir, confira o log do daemon.",
  },
  ...automations,
  ...watch,
  ...refusals,
  ...approval,
  ...assistant,
  common: {
    cancel: "Cancelar",
    close: "Fechar",
    /** A wide table's frame (#641): it scrolls sideways by itself. */
    scrollsSideways: "{name}, rola para os lados",
  },
  toolCall: {
    waiting: "aguardando resultado…",
  },
  whatsNew: {
    title: "Novidades",
    description: "Os destaques das últimas versões do Flightdeck.",
    loading: "Lendo as notas de versão…",
    releases: "Versões",
    noHighlights: "Esta versão não tem destaques.",
    none: "Nenhum host conectado consegue ler as notas de versão ainda: conecte um host com um daemon recente, ou abra a página das versões.",
    retry: "Tentar de novo",
    viewAll: "Ver todas as versões",
    open: "No GitHub",
    openRelease: "Abrir {title} no GitHub",
    close: "Fechar",
  },
  alwaysAllow: {
    rule: "Regra",
    saveRule: "Salvar regra",
    ruleEmpty: "Digite uma regra para salvá-la.",
    session: "Permitir nesta sessão",
    project: "Sempre neste projeto",
    refusedFolder:
      "Essa regra nomeia uma pasta, ou um caminho que ainda não existe, então cobriria tudo que há dentro ({tool}). Nomeie um arquivo.",
  },
  modes: {
    option: "{name}: {description}",
    default: {
      name: "Padrão",
      description: "pergunta antes de agir",
      explain: "Pergunta antes de editar arquivos ou rodar comandos",
    },
    acceptEdits: {
      name: "Aceitar edições",
      description: "edita arquivos sem perguntar",
      explain: "Edita arquivos sem perguntar; ainda pergunta antes de rodar comandos",
    },
    plan: {
      name: "Planejar",
      description: "só lê e propõe um plano",
      explain: "Só lê e propõe um plano; não muda nada",
    },
    auto: {
      name: "Automático",
      description: "um classificador decide o que segue",
      explain: "Um classificador decide o que segue",
    },
    dontAsk: {
      name: "Só o permitido",
      description: "nega o que as regras não liberam",
      explain: "Nega o que as regras não liberam",
    },
    bypassPermissions: {
      name: "Ignorar permissões",
      description: "sem pedidos de permissão",
      explain: "Executa tudo sem perguntar. Só numa pasta que possa ser descartada",
    },
    bypassWarning:
      "Ignorar permissões: o Claude executa tudo sem pedir aprovação. Use só numa pasta que possa ser descartada.",
  },
  ...changes,
  status: {
    starting: "iniciando",
    running: "rodando",
    awaiting_permission: "esperando você",
    idle: "ociosa",
    ended: "encerrada",
    error: "erro",
  },
  ...terminal,
  ...telemetry,
  bg: {
    region: "Sessão em segundo plano {name}",
    state: {
      working: "trabalhando",
      blocked: "esperando você",
      done: "pronta",
      failed: "falhou",
      stopped: "parada",
    },
    stateUnknown: "estado: {state}",
    waitingFor: "esperando: {what}",
    cost: "custo {cost}",
    stop: "Parar",
    respawn: "Reiniciar",
    stopTitle: "Parar a sessão",
    stopConfirm: 'Parar "{name}"? A sessão em execução termina.',
    stopOff: "A sessão não está rodando.",
    respawnOff: "A sessão ainda está trabalhando.",
    stopFailed: "Não foi possível parar a sessão.",
    respawnFailed: "Não foi possível reiniciar a sessão.",
    noScreen: 'Não dá para abrir "{name}": o host não informou a sessão do Claude.',
    attach: "Trazer para o terminal",
    message: "Mensagem",
    send: "Enviar",
    sent: "Mensagem enviada.",
    sendFailed: "A mensagem não foi enviada. Seu texto continua no campo.",
    start: "Iniciar em segundo plano",
    startHint: "A sessão roda sem terminal, com o canal do Flightdeck, e aparece em Sessões.",
    startItem: "Iniciar em segundo plano, sem terminal",
    started: 'Sessão "{name}" iniciada em segundo plano. Ela aparece em Sessões.',
    startFailed: "Não foi possível iniciar em segundo plano.",
    note: "Sessões em segundo plano do Claude Code (claude --bg).",
  },
  ...clients,
  conversationsUi: {
    title: "Conversas",
    subtitle: "Mensagens entre sessões, em todos os hosts, dos últimos {days} dias",
    list: "Mensagens entre sessões",
    filter: "Filtrar mensagens",
    status: "Estado",
    any: "Qualquer",
    empty: "Nenhuma mensagem",
    emptyHint:
      "As mensagens entre sessões aparecem aqui quando o envio entre elas está ligado, por exemplo num time.",
    emptyLink: "Abrir Times",
    noMatch: "Nenhuma mensagem corresponde ao filtro.",
    clearFilter: "Limpar filtro",
    countOf: { one: "{shown} de {n} mensagem", other: "{shown} de {n} mensagens" },
    cut: "Mostrando {n} mensagens. Um host pode ter mais: cada host lista as {limit} mais recentes, dos últimos {days} dias.",
    loading: "Carregando mensagens",
    to: "para",
    open: "Abrir a sessão",
    openNamed: "Abrir a sessão de {name}",
    silent: "Sem resposta de {hosts}. As mensagens de lá não aparecem na lista.",
    retry: "Tentar de novo",
    hostGone: "Esse host não está conectado.",
    paused: "Estas sessões estão pausadas por um laço de mensagens: {a} e {b}.",
    statuses: {
      pending: "Pendente",
      delivered: "Entregue",
      queued: "Na fila",
      refused: "Recusada",
      expired: "Vencida",
    },
  },
  deps: {
    blocked: "Bloqueado · {count}",
    blockedTip: "Esperando por: {titles}",
    blocking: "Bloqueando {count}",
    blockingTip: "Segurando: {titles}",
    unblocked: "Desbloqueado",
    filter: "Bloqueados",
    title: "Bloqueado por",
    blockingTitle: "Bloqueando",
    none: "Nada bloqueia este card.",
    noneToPick: "Nenhum outro card pode bloquear este.",
    pickFirst: "Escolha antes o card que ele espera.",
    pick: "Escolha um card…",
    addLabel: "Adicionar bloqueio",
    add: "Adicionar",
    remove: "Remover bloqueio {title}",
    whenLabel: "Libera quando o bloqueio está",
    when: { done: "em Concluído", merged: "com o PR mesclado" },
    autoStart: "Iniciar sozinho quando liberar",
    workflowLabel: "Workflow do início automático",
    noWorkflow: "Sem workflow",
    more: "e mais {count}",
    dismiss: "Dispensar aviso",
    unblockedNotice: "Todos os bloqueios acabaram: o card pode iniciar.",
    notifyTitle: "Card desbloqueado",
    notifyBody: "{title}: todos os bloqueios acabaram.",
    satisfied: "pronto",
  },
  postMortem: {
    open: "Redigir um post-mortem",
    title: "Redigir um post-mortem",
    intro:
      "Um card novo vai escrever o post-mortem deste como um arquivo Markdown e perguntar antes de abrir um pull request. Confira o que ele vai receber sobre o incidente e edite.",
    loading: "Lendo a sessão",
    field: "Incidente",
    missing:
      "O workflow Rascunho de post-mortem não está configurado neste projeto. Adicione em Workflows, Modelos, e tente de novo.",
    start: "Iniciar o post-mortem",
    cardTitle: "Post-mortem: {title}",
    started: "Post-mortem iniciado: {title}",
    notStarted:
      'O card "{title}" foi criado, mas não iniciou. Aperte Iniciar para tentar de novo; não vai criar outro.',
  },
  ...shortcuts,
  historyUi: {
    title: "Histórico de {host}",
    folder: "Pasta",
    folderHelp: "Parte da pasta do projeto",
    project: "Projeto: {name}",
    clearProject: "Limpar projeto",
    from: "De",
    to: "Até",
    origin: "Origem",
    allOrigins: "Todas as origens",
    flightdeck: "Flightdeck",
    external: "Externa",
    externalTag: "externa",
    filter: "Filtrar",
    hideAutomated: "Ocultar execuções automáticas",
    automatedHidden: "{count} execuções automáticas ocultas",
    emptyAutomated: "{count} execuções automáticas estão ocultas pelo filtro.",
    loadFailed: "Não foi possível ler o histórico.",
    retry: "Tentar de novo",
    emptyFiltered: "Nenhuma sessão atende a estes filtros.",
    periodReversed: "A data De vem depois da data Até: escolha um período que comece antes.",
    clearFilters: "Limpar os filtros",
    showAutomated: "Mostrar",
    automatedTag: "automática",
    list: "Sessões do histórico",
    /** Said by the status line once a read of the list ends (#5378). */
    found: { one: "{n} sessão", other: "{n} sessões" },
    foundNone: "Nenhuma sessão",
  },
  ...plugins,
  quotaCharts: {
    window: "Janela de {label}",
    utilization: "Utilização da janela de {label}: {value}% às {to}, leituras desde {from}",
    utilizationUnknown:
      "Utilização da janela de {label}: a última leitura, às {to}, é desconhecida; leituras desde {from}",
    failed: "A janela de {label} não carregou.",
    retry: "Tentar de novo",
    one: "Uma leitura até agora, às {time}.",
    range: "Leituras de {from} a {to}",
    consumers: "Quem consumiu a janela de 5 horas",
    attribution: "atribuição aproximada: o plano não diz quem consumiu",
    title: "Cota",
    loading: "Carregando as leituras da cota",
    empty: "Nenhuma leitura de cota para mostrar.",
  },
  prefs: {
    title: "Configurações",
    appearance: "Aparência",
    window: "Janela",
    notifications: "Notificações",
    closeToTray: "Fechar a janela manda para a bandeja",
    autostart: "Iniciar com o Windows",
    unavailable: "indisponível nesta plataforma",
    updates: "Atualizações",
    notifyUpdates: "Avisar sobre atualizações",
    autoUpdate: "Atualizar automaticamente",
    checkNow: "Procurar atualização agora",
    updatesUnsupported:
      "Este build não se atualiza sozinho. Instale uma versão mais nova do Flightdeck para atualizar.",
    upToDate: "Você está na versão mais recente",
    shortcut: "Atalho global",
    shortcutKeys: "Combinação de teclas",
    shortcutNote:
      "Digite as teclas ligadas por +. Por exemplo: Ctrl+Alt+J. Ele traz o Flightdeck para frente com a busca aberta, mesmo em segundo plano. Dentro do app, Ctrl+K continua abrindo a busca.",
    showShortcuts: "Mostrar os atalhos do teclado",
    previewGroup: "Recursos em prévia",
    saveShortcut: "Salvar atalho",
    shortcutSaved: "Atalho salvo: {accelerator}",
    shortcutUnchanged: "Nada mudou",
    shortcutUnavailable: "atalho global indisponível nesta plataforma",
  },
  ...agent,
  messages: {
    windowRefused: "O sistema recusou a mudança: {error}",
    shortcutTaken:
      "O atalho {accelerator} não pôde ser registrado: outro programa já deve usá-lo. Escolha outro.",
    terminalFailed: "Terminal não abriu: {error}. Use Copiar comando e cole no seu terminal.",
    updateCheckFailed:
      "A verificação de atualização não terminou: {error}. Confira a rede e tente de novo em Configurações.",
    updateDownloadFailed:
      "A versão nova não foi baixada: {error}. Ela é tentada de novo na próxima verificação, ou instale por Configurações.",
    updateInstallFailed:
      "A atualização não foi instalada: {error}. Tente de novo; se repetir, baixe o instalador da versão nova.",
    daemonUpdateLate: "o daemon não voltou na versão {version} a tempo",
    budgetTitle: "Orçamento",
    budgetBody: "{host}: {label} em {percent}% de {limit}",
    budgetBodyQuota: "{host}: {label} em {percent}% de {limit} do plano{estimate}",
    tokenRefused: "token recusado: copie o link novo do host (flightdeckd pair) e cole de novo.",
    cannotConnect:
      "não foi possível conectar: confira o endereço e se o daemon está rodando (flightdeckd start); se não resolver, rode flightdeckd doctor.",
    shortcutFormat: "formato esperado: Modificadores+Tecla, por exemplo Ctrl+Alt+F",
    shortcutModifier: "use ao menos Ctrl, Alt ou Super",
    shortcutReserved: "Ctrl+K abre a busca dentro do app; escolha outro atalho",
  },
} as const;
