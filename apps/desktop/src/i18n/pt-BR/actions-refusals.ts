/** What the daemon says when it refuses an action, a workflow, a run environment or the vault. */
export const actionsRefusal = {
  approval_proof_required:
    "Este host exige o seu aparelho cadastrado para confirmar isto, e a prova faltou ou não conferiu.",
  approval_challenge_expired: "A confirmação demorou demais: faça de novo.",
  findings_missing:
    "A resposta da etapa {step} não traz uma lista de achados, então nenhum card foi criado.",
  findings_invalid:
    "A resposta da etapa {step} não é uma lista de achados válida ({where}), então nenhum card foi criado.",
  action_param_unknown: "Parâmetro desconhecido: {param}.",
  action_param_missing: "A ação precisa do parâmetro {param}.",
  action_param_pattern: "O valor de {param} não casa com o padrão {pattern}.",
  action_secret_missing:
    "O segredo {secret} não veio com o pedido. Destrave o cofre e tente de novo.",
  action_ssh_unavailable: "A ação {action} roda por ssh, e este host não tem destinos ssh.",
  action_spawn_failed: "Não foi possível iniciar {command}. Confira se está instalado e no PATH.",
  action_request_gone: "Esse pedido não existe mais: venceu, foi recusado ou já terminou.",
  action_no_approval_needed: "Esse pedido não precisa de aprovação.",
  action_tray_refused: "A bandeja não aprova pedidos de prod ou de risco alto. Aprove no app.",
  action_hold_needed: "Segure o botão Aprovar por 2 segundos.",
  action_session_refused_risky:
    "Um pedido de prod ou de risco alto é aprovado um uso por vez, nunca para a sessão.",
  action_session_refused_rule:
    "A regra não permite aprovar para a sessão: este pedido pergunta a cada uso.",
  action_needs_approval: "O pedido precisa da sua aprovação antes de entregar o segredo.",
  usage_rules_unavailable: "As regras de uso não estão disponíveis neste host.",
  action_not_found: "A ação {action} não existe.",
  action_changed_review: "A ação {action} mudou. Revise de novo antes de confiar.",
  action_ssh_host_unsupported:
    "O host {host} é um destino ssh, e este daemon não roda comandos em destinos.",
  action_secret_name_invalid: "O nome de segredo {secret} não é válido.",
  action_not_trusted: "A ação {action} não está confiada. Revise e confie nela antes.",
  action_changed_since_trust:
    "A ação {action} mudou desde que foi confiada ({changes}). Revise e confie de novo.",
  action_requester_refused:
    "Só o Claude, uma automação ou um workflow podem pedir segredos ao app por este caminho.",
  action_use_denied: "Uso negado: {detail}",
  action_app_offline: "O app não está conectado. Ele precisa estar aberto para liberar o segredo.",
  action_secret_refused: "O app recusou o segredo {secret}.",
  action_secret_expired: "O pedido do segredo {secret} venceu sem resposta e foi negado.",
  action_ssh_env_name: "{name} não é um nome de variável válido para uma ação ssh.",
  workflow_changed_review: "O workflow {name} mudou. Revise os comandos de novo antes de confiar.",
  workflow_invalid: "O workflow {name} tem erros. Corrija antes de usar.",
  workflow_not_trusted: "O workflow {name} não é confiado. Confie nele na tela de Workflows antes.",
  run_resume_not_failed: "Só uma execução que falhou pode continuar de onde parou.",
  run_resume_card:
    "O card desta execução sumiu, está sem worktree ou tem outra execução em andamento, então ela não pode continuar.",
  run_resume_no_head:
    "Esta execução terminou antes de o Flightdeck guardar onde o código estava, então ela só roda de novo do começo.",
  run_resume_workflow_changed:
    "O workflow {name} mudou desde esta execução, então ela só roda de novo do começo.",
  run_card_gone: "O card desta execução sumiu, então ela parou quando o Flightdeck reiniciou.",
  run_resume_branch_moved:
    "O branch do card mudou desde que esta execução parou, então ela só roda de novo do começo.",
  workflow_input_required: "O workflow precisa do input {input}.",
  workflow_input_unknown: "O workflow não tem o input {input}.",
  workflow_gate_closed: "O gate {step} (tentativa {attempt}) não está aberto.",
  workflow_run_not_found: "A execução {id} não existe.",
  workflow_not_on_branch: "O workflow {name} não está na branch {branch}.",
  action_invalid: "A ação tem problemas. Corrija e salve de novo.",
  action_ssh_env_value: "A variável {name} tem quebra de linha ou NUL, que uma ação ssh não envia.",
  run_config_missing: "O ramo-base não tem run.yaml: adicione um para rodar este projeto.",
  run_config_changed: "O run.yaml mudou: revise os comandos de novo antes de confiar.",
  run_config_invalid: "O run.yaml tem erros de validação: {errors}",
  run_config_untrusted: "O run.yaml ainda não é confiável: confie nele no card.",
  run_exclusive: "Outro card está rodando neste projeto, que roda um card por vez: pare-o antes.",
  run_ports_exhausted: "Não há bloco de {size} portas livres: pare um card em execução.",
  run_setup_start_failed: "Não foi possível iniciar o setup: {cause}",
  run_process_start_failed: "Não foi possível iniciar {name}: {cause}",
  run_setup_failed: "O setup falhou (código {code})",
  vault_rules_invalid: "Algumas regras não valem: corrija o que está marcado.",
  transport_refused:
    "Isto só funciona por uma conexão próxima: este computador (loopback) ou a Tailscale, que o WireGuard cifra. Para um host WSL, adicione-o como ws://localhost:<porta> (o WSL repassa a porta) ou pelo endereço da Tailscale.",
  workflow_template_confirm: "Adicionar o modelo precisa da sua confirmação antes.",
  workflow_template_unknown: "Este host não tem o modelo {id}: abra os modelos de novo.",
  workflow_template_exists:
    "{path} já está em {base}: o projeto já tem este workflow. Veja na página de Workflows.",
  workflow_template_no_head:
    "O origin ainda não tem a branch base: envie a branch e adicione o modelo.",
  workflow_template_identity:
    "O git não tem nome e e-mail para este repositório: defina user.name e user.email e adicione o modelo.",
  workflow_template_branch_taken: "A branch {branch} já existe: tente de novo em um minuto.",
  workflow_template_git:
    "O git não conseguiu fazer o commit ou a branch do modelo neste repositório.",
  secret_expired: "O prazo de uso do segredo passou: peça de novo.",
  vault_full:
    "O cofre do daemon está com segredos demais entregues: espere alguns serem usados ou vencerem.",
  vault_action_unknown: "A ação do cofre {action} não existe.",
  vault_action_failed: "A ação do cofre {action} falhou.",
  secret_wait_cancelled: "A espera pelo segredo foi cancelada.",
  secret_wait_timeout:
    "O segredo não foi entregue a tempo: o app está aberto, com o cofre destravado?",
  vault_closed: "O cofre foi encerrado.",
  secret_not_here:
    "O segredo não está com este daemon: o cofre é do app, que precisa estar aberto para entregá-lo.",
  secret_purpose_mismatch: "O segredo foi entregue para {held}, não para {purpose}.",
  bg_cli_failed: "O Claude Code recusou: {message}",
  bg_not_found: "A sessão em segundo plano {id} não aparece no claude agents.",
  bg_no_message_path:
    "Não dá para mandar mensagem a uma sessão em segundo plano que está rodando: trazer para o terminal, ou esperar ela terminar.",
  feature_off: "Este host não oferece {feature}: atualize o daemon ou confira as configurações.",
};
