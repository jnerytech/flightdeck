import { actionsRefusal } from "./actions-refusals.ts";
import { agentsRefusal } from "./agents-refusals.ts";
import { automationRefusal } from "./automation-refusals.ts";
import { boardRefusal } from "./board-refusals.ts";
import { reviewRefusal } from "./review-refusals.ts";
import { sshRefusal } from "./ssh-refusals.ts";

/** What a refusal of the daemon, of the assistant and of the snippets says, one entry per code. */
export const refusals = {
  daemonRefusal: {
    account_refresh_too_soon: "A conta foi lida há pouco: tente de novo em {waitSeconds} s.",
    account_unavailable:
      "A conta do Claude deste host não pôde ser lida. Confira se o `claude` está instalado lá e tente de novo.",
    autoapprove_resume_confirm: "Reativar a aprovação automática pede a sua confirmação.",
    terminal_enable_confirm:
      "Ligar o terminal dá um shell completo neste host: confirme para seguir.",
    central_confirm: "Mexer no ~/.claude/settings.json do host pede a sua confirmação.",
    service_confirm: "Instalar o serviço no host pede a sua confirmação.",
    service_unsupported:
      "Este host não tem um gerenciador de serviços que inicie o flightdeckd com o computador ({platform}).",
    permission_request_closed: "O pedido de permissão {id} não está aberto.",
    hold_required: "Um pedido de risco alto só é aprovado segurando o botão.",
    approval_challenge_busy:
      "Há aprovações demais esperando neste host: tente de novo em um minuto.",
    approval_enroll_closed:
      "Este host não aceita um aparelho novo: abra o cadastro no host com flightdeckd approvers enroll.",
    approval_last_key:
      "Este é o último aparelho cadastrado: remova-o no host com flightdeckd approvers reset.",
    input_changed: "Um pedido é aprovado como foi feito: a resposta muda o que ele executa.",
    update_needs_service:
      "O daemon não roda como serviço: atualize no host com flightdeckd update --from <binário novo>.",
    update_signature_failed: "Não foi possível verificar a atualização: {why}",
    messaging_session_missing: "A sessão {id} não existe.",
    messaging_plain_session:
      "Um claude puro, sem canal, só recebe pela troca nativa do Claude Code.",
    messaging_channel_down: "O canal do terminal não está conectado.",
    messaging_idle_other_host:
      "A sessão {address} é de outro host: o aviso de ocioso só vale para sessões deste host.",
    messaging_asker_unknown: "A sessão que pede não existe neste host: não sei quem está mandando.",
    messaging_target_not_found: "A sessão {address} não foi encontrada.",
    messaging_host_unknown: "O host {host} não é conhecido: o app descreve os hosts.",
    messaging_peer_not_found: "A sessão {address} não foi encontrada no host {host}.",
    messaging_self: "Uma sessão não manda mensagem para si mesma.",
    messaging_no_route:
      "As sessões não são do mesmo projeto nem do mesmo time, e nenhuma exceção em Configurações libera este par.",
    messaging_read_other_host: "A sessão é de outro host: o read_session só lê sessões deste host.",
    messaging_policy_invalid: "As regras de mensagens não valem: {errors}",
    messaging_text_empty: "A mensagem está vazia.",
    messaging_text_too_big: "A mensagem passa de 32 KB.",
    messaging_pair_paused:
      "Essas duas sessões estão pausadas depois de um ciclo de mensagens: libere o par em Configurações.",
    messaging_limit_loop:
      "Mais de {messages} mensagens em {minutes} minutos foram e voltaram entre essas sessões: o par foi pausado.",
    messaging_limit_pair:
      "O limite de {limit} mensagens por hora entre essas duas sessões foi atingido.",
    messaging_limit_session: "O limite de {limit} mensagens por hora desta sessão foi atingido.",
    messaging_session_ended: "A sessão terminou.",
    messaging_restarted: "O daemon reiniciou antes de a mensagem ser entregue.",
    messaging_relay_expired:
      "O app não levou a mensagem ao outro host em 24 horas: ela não foi enviada.",
    messaging_relay_session_only: "Só mensagens entre sessões passam para outro host.",
    messaging_relay_other_host: "A mensagem é para o host {host}, não para este.",
    spec_template_untrusted:
      "Este projeto tem um modelo de spec próprio, mas o projeto não é confiável, então foi usado o embutido. Confie no projeto para usar o dele.",
    spec_template_unsafe:
      "O modelo de spec do projeto não foi usado (é um link, tem um segundo nome ou não é um arquivo comum): foi usado o embutido.",
    spec_template_too_big:
      "O modelo de spec do projeto não foi usado (passa de 32 KiB): foi usado o embutido.",
    spec_template_empty:
      "O modelo de spec do projeto não foi usado (está vazio): foi usado o embutido.",
    name_blank: "O nome não pode ficar em branco.",
    session_unnamed: "A sessão {id} não tem nome.",
    terminal_disabled: "O terminal está desligado neste host: ligue nas configurações dele.",
    terminal_stopping: "O daemon deste host está parando: nenhum terminal abre agora.",
    terminal_ended: "O terminal {id} já terminou.",
    terminal_limit: "Este host permite {max} terminais: feche um para abrir outro.",
    claude_here_unavailable: '"Claude aqui" não está disponível neste host.',
    terminal_open_failed: "Não foi possível abrir o terminal: {why}",
    update_no_binary: "Não há binário do daemon para {platform}-{arch}.",
    update_confirm: "Atualizar o daemon pede a sua confirmação.",
    shutdown_confirm: "Parar o daemon pede a sua confirmação.",
    update_manifest_unchecked:
      "O daemon ainda não verificou se há atualização: tente de novo daqui a pouco.",
    update_manifest_no_binary: "A versão {version} não tem binário para {key}.",
    releases_unavailable:
      "Não foi possível ler as notas de versão no GitHub: tente de novo mais tarde.",
    perm_rule_other_tool: "Essa regra é de outra ferramenta ({tool}).",
    perm_rule_too_broad:
      "Essa regra também permitiria usos de {tool} de risco {level}, mais do que este pedido: estreite-a.",
    perm_rule_content_invalid: "O conteúdo da regra não vale: uma linha, até 500 caracteres.",
    perm_destination_denied: "O destino {destination} não é permitido para uma regra.",
    perm_mode_denied: "O modo {mode} não pode ser definido por uma resposta.",
    perm_tool_always_asks: "Esta ferramenta sempre pergunta: nenhuma regra a libera.",
    perm_not_suggested: "Isso não é uma das sugestões do pedido nem uma regra do projeto.",
    ...automationRefusal,
    branch_invalid: "{name} não é um nome de branch válido.",
    watch_off: "O PR deste card não está sendo vigiado: ligue o Vigiar antes.",
    watch_extend_blocked: "Mais rodadas não resolveriam: {reason}",
    watch_round_not_held: "Essa rodada não está retida: não há nada para enviar ou descartar.",
    watch_pr_not_open: "O PR do card está {state}: nada é enviado a ele.",
    watch_held_moved:
      "O branch tem commits novos desde que a rodada foi retida: veja-os antes de enviar ou descartar.",
    trust_root_refused:
      "Esta pasta é uma pasta permitida com vários projetos, ou fica acima de uma: confie na pasta do próprio projeto.",
    trust_path_differs:
      "Essa pasta na verdade é {path}: o dispositivo confirma a pasta em que o host confia, então abra essa e tente de novo.",
    harness_path_differs:
      "Essa pasta na verdade é {path}: o dispositivo confirma a pasta em que o host grava, então abra essa e tente de novo.",
    plugin_path_differs:
      "Essa pasta na verdade é {path}: o dispositivo confirma a pasta de que o host instala, então escolha essa e tente de novo.",
    harness_confirm: "Mudar a configuração do Claude Code precisa da sua confirmação.",
    changes_commit_confirm: "Confirme o commit antes que ele seja feito.",
    changes_pr_confirm: "Confirme o PR antes que ele seja aberto.",
    budget_needs_project: "Um orçamento de projeto precisa de um projeto: escolha um.",
    budget_not_found: "Esse orçamento não existe mais.",
    telemetry_confirm: "Mexer no ~/.claude/settings.json pede a sua confirmação.",
    telemetry_owned_keys:
      "O settings.json já define {keys}: são suas, então nada foi mudado. Remova-as e tente de novo.",
    telemetry_port:
      "O receptor de telemetria não tem porta fixa: defina telemetry.port (ou hooks.port) na config do host.",
    period_inverted: "O período está invertido: {from} é depois de {to}.",
    cwd_missing: "A pasta {cwd} não existe neste host.",
    persona_not_object: "A persona precisa ser um objeto.",
    persona_field_unknown: "Campo desconhecido: {field}.",
    persona_id_format:
      "O id leva letras minúsculas, números e hífen, de 1 a 40 (vira nome de arquivo e de agente).",
    persona_field_required: "{field} é obrigatório.",
    persona_field_length: "{field}: de 1 a {max} caracteres.",
    persona_field_line: "{field}: de 1 a {max} caracteres, numa linha só.",
    persona_field_invalid: "{field} não é válido.",
    persona_effort: "effort deve ser um de: {values}.",
    persona_mode: "permissionMode deve ser um de: {values}.",
    persona_body_empty: "O corpo da persona não pode ser vazio.",
    persona_body_big: "O corpo passa de 8 KB.",
    persona_body_control: "O corpo tem caracteres de controle.",
    persona_has_secret: "A persona tem um segredo ({kinds}): instruções não levam segredo.",
    persona_tools_list: "tools: uma lista de até 50 nomes.",
    persona_tools_names:
      "tools: nomes de ferramenta simples, sem repetir e sem regras de permissão.",
    roi_period_invalid: "O período precisa ser de dias reais, de no máximo um ano.",
    root_path_differs:
      "Essa pasta na verdade é {path}: o dispositivo confirma a pasta que o host guarda, então adicione essa e tente de novo.",
    session_not_ended: "A sessão ainda está rodando: não há o que retomar.",
    session_not_running: "A sessão não tem um processo rodando: retome-a antes.",
    mcp_set_not_live: "A sessão não está rodando, então os servidores MCP não podem ser mudados.",
    mcp_query_not_live: "A sessão não está rodando, então não dá para consultar os servidores MCP.",
    bypass_confirm: "Ativar sessões sem pedidos de permissão precisa da sua confirmação.",
    session_maybe_active:
      "A sessão pode estar em uso em outro lugar: retome mesmo assim só se tiver certeza de que não está.",
    ...actionsRefusal,
    ...agentsRefusal,
    ...boardRefusal,
    ...reviewRefusal,
    ...sshRefusal,
  },
  assistantRefusal: {
    assistant_not_configured: "Escolha antes um provedor de IA em Configurações, Assistente.",
    assistant_empty_input: "Escreva algo primeiro.",
    assistant_too_long: "O texto é longo demais para o assistente (no máximo {max} caracteres).",
    assistant_secret_found:
      "Nada foi enviado: o texto parece conter um segredo ({labels}). Remova-o e tente de novo.",
    assistant_vault_value:
      "Nada foi enviado: o texto contém o valor de um segredo do cofre ({names}). Remova-o e tente de novo.",
    assistant_quota_blocked:
      "O plano do Claude no host está no limite até {until}. Tente depois disso, ou escolha outro provedor.",
    assistant_host_unavailable: "O Claude Code no host não consegue responder: {detail}",
    assistant_auth: "O provedor recusou a chave. Confira em Configurações, Assistente.",
    assistant_credits: "O provedor diz que não há mais crédito nesta chave.",
    assistant_rate_limited: "Pedidos demais agora. Espere um pouco e tente de novo.",
    assistant_repo_other_host:
      "O host do assistente não é o host deste cartão e não lê o repositório dele. Escolha o host do cartão ou uma chave de API.",
    assistant_overloaded: "O provedor está sobrecarregado. Tente de novo em instantes.",
    assistant_routing_unavailable:
      "Nenhum provedor deste modelo no OpenRouter aceita o pedido sem coletar dados. Desligue a opção de dados em Configurações, ou escolha outro modelo.",
    assistant_model_unavailable:
      "O provedor não oferece este modelo. Escolha outro em Configurações.",
    assistant_truncated:
      "A resposta foi cortada antes do fim. Tente de novo, ou use um texto mais curto.",
    assistant_refused: "O modelo se recusou a responder a este texto.",
    assistant_bad_output: "O modelo deu uma resposta que não dá para usar. Tente de novo.",
    assistant_placeholders_changed:
      "A sugestão mudou as variáveis do snippet, então não é oferecida. Tente de novo.",
    assistant_timeout: "O provedor demorou demais para responder.",
    assistant_cancelled: "Cancelado.",
    assistant_offline: "Não foi possível alcançar o provedor. Confira a conexão.",
    assistant_no_changes: "Não há alterações para descrever.",
    assistant_not_a_repo: "Esta pasta não é um repositório git.",
    assistant_request_id: "Id do pedido: {id}",
    assistant_key_invalid: "Essa chave não pode ser usada: {why}.",
    assistant_key_store:
      "Não deu para acessar o cofre de credenciais do sistema. Tente de novo ou veja se ele está desbloqueado.",
  },
  snippetRefusal: {
    name_invalid: "Nome de 1 a 64 caracteres: letras, números, espaço, . _ -",
    needs_run: "Um comando precisa de algo para rodar.",
    needs_text: "Um prompt precisa de texto.",
    no_text: "Um comando não leva texto: use só o campo do comando.",
    no_run: "Um prompt não leva comando: use só o campo do texto.",
    too_big: "O snippet é grande demais.",
    control_command: "Um comando é uma linha, sem caracteres de controle.",
    control_prompt: "O texto tem caracteres de controle.",
    var_name:
      "{name} não é um nome de variável válido: use letras, dígitos e _, sem começar por dígito.",
    var_special: "{name} é uma variável especial: vem do contexto, então não a declare.",
    var_unused: "A variável {name} não é usada no texto.",
    too_many_tags: "No máximo {max} tags.",
    tag_invalid: "Uma tag é inválida: até 30 caracteres, sem vírgula.",
    too_many_options: "Opções demais em {name}.",
    options_plain: "As opções de {name} são texto simples, sem repetir.",
    default_control: "O padrão de {name} tem caracteres de controle.",
    default_not_option: "O padrão de {name} precisa estar entre as opções.",
    value_control: "O valor de {name} tem quebra de linha ou caracteres de controle.",
    value_not_option: "{name}: o valor está fora das opções ({options}).",
    missing_values: "Faltam valores: {names}.",
    name_taken: "Já existe um snippet chamado {name}.",
    not_found: "Esse snippet não foi encontrado.",
    secret: "O snippet tem um segredo ({kinds}): guarde-o no cofre, ou transforme em ação.",
  },
} as const;
