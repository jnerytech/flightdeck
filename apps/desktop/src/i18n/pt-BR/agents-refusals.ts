/** What the daemon says when it refuses a persona, an agent setting, a plugin, the harness, a runtime, a teleport or a team. */
export const agentsRefusal = {
  plugin_arg_refused: "O valor {value} foi recusado: seria lido como uma opção.",
  plugin_not_installed: "{id} não está instalado.",
  marketplace_missing: "O marketplace {marketplace} não existe.",
  plugin_not_in_marketplace: "{id} não está no marketplace.",
  marketplace_update_failed: "Não deu para atualizar o marketplace {marketplace}: {why}",
  plugin_preview_unavailable_update: "O conteúdo de {id} não pode ser mostrado antes de atualizar.",
  plugin_validate_refused: "O validador de plugins recusou: {errors}",
  plugin_preview_unavailable_install:
    "O conteúdo de {name} não pode ser mostrado antes de instalar.",
  plugin_pinned: "{id} está fixado na versão {version}: solte antes de atualizar.",
  plugin_remove_confirm: "Remover um plugin pede a sua confirmação.",
  marketplace_add_confirm: "Adicionar um marketplace pede a sua confirmação.",
  marketplace_remove_confirm: "Remover um marketplace pede a sua confirmação.",
  plugin_content_changed: "O conteúdo mudou desde que foi mostrado: veja a prévia de novo.",
  marketplace_catalog_unreadable: "O catálogo do marketplace {marketplace} não pôde ser lido.",
  plugin_command_mismatch: "Só se aceita o comando que foi mostrado: peça de novo para ver.",
  plugins_stopped: "O gerenciador de plugins foi parado.",
  plugin_cli_failed: "claude plugin {command} falhou: {why}",
  plugin_cli_not_json: "claude plugin {command} não devolveu JSON.",
  claude_not_found: "O claude não foi encontrado no PATH deste host.",
  plugin_dir_missing: "A pasta {dir} não existe.",
  plugin_too_many_files: "O plugin tem arquivos demais (mais de {max}).",
  team_quota_until:
    "A cota do plano está acima do limite até {until}: crie o time depois, senão ele nasce parado.",
  team_quota_over:
    "A cota do plano está acima do limite: crie o time depois, senão ele nasce parado.",
  team_session_foreign: "Esta sessão não faz parte do time {team}.",
  team_report_not_coordinator: "Só a coordenadora do time {team} relata o resultado dele.",
  team_manage_not_coordinator: "Só a coordenadora do time {team} acrescenta ou tira membros dele.",
  team_full: "O time {name} já tem {workers} executoras: tire uma antes de acrescentar outra.",
  team_close_confirm: "Encerrar o time {name} pede a sua confirmação.",
  team_coordinator_stays: "A coordenadora não sai do time: encerre o time.",
  team_delete_open: "O time {name} ainda está aberto: encerre-o primeiro.",
  team_delete_live:
    "O time {name} ainda tem {members} membro(s) trabalhando: espere até que descansem e exclua depois.",
  team_closed: "O time {name} está encerrado.",
  agentcfg_file_missing: "{path} não existe neste projeto.",
  agentcfg_path_invalid: "{path} não é um caminho válido para este tipo de arquivo ({kind}).",
  agentcfg_confirm: "Gravar o arquivo pede a sua confirmação.",
  agentcfg_user_readonly: "A configuração do usuário (~/.claude) é só leitura aqui.",
  agentcfg_outside_project: "{path} ficaria fora do projeto: nada foi gravado.",
  agentcfg_exists: "{path} já existe: abra-o para alterar.",
  agentcfg_changed: "{path} mudou desde que você o abriu: abra de novo antes de salvar.",
  agentcfg_frontmatter_missing: "O arquivo precisa de um frontmatter YAML entre linhas ---.",
  agentcfg_field_required: "O frontmatter precisa do campo {field}.",
  agentcfg_tools_type: "No frontmatter, tools é um texto ou uma lista de textos.",
  agentcfg_model_type: "No frontmatter, model é um texto.",
  mcp_write_confirm: "Gravar no .mcp.json pede a sua confirmação.",
  mcp_remove_confirm: "Remover do .mcp.json pede a sua confirmação.",
  mcp_toggle_confirm: "Ligar ou desligar um servidor pede a sua confirmação.",
  mcp_masked_values:
    "Os valores de env e headers aparecem mascarados: digite o valor de novo para salvar.",
  mcp_server_missing: "O servidor MCP {name} não existe.",
  mcp_server_external: "O servidor {name} vem do ~/.claude.json, que o Flightdeck só lê.",
  mcp_timeout: "O servidor {name} não respondeu em {seconds} s.",
  plugin_too_big: "O plugin passa de 50 MB: o Flightdeck não o lê.",
  harness_stale:
    "O projeto mudou desde a prévia, ou a prévia não era destas partes: faça a prévia de novo.",
  harness_reformat:
    "Gravar as configurações de volta mudaria o layout delas e pode reescrever alguns valores: confirme isso também, ou edite o arquivo à mão.",
  harness_commit_stale:
    "Os arquivos não estão como a configuração os gravou: aplique a configuração de novo e faça o commit.",
  harness_commit_no_head: "O projeto ainda não tem commit de onde começar um branch.",
  harness_commit_identity:
    "O git não tem nome e e-mail para este repositório: defina user.name e user.email e faça o commit.",
  harness_commit_secret: "{file} contém um segredo, então não foi para o commit.",
  harness_commit_branch_taken: "O branch {branch} já existe: tente de novo em um minuto.",
  harness_commit_git:
    "O git não conseguiu fazer o commit ou o branch da configuração neste repositório.",
  harness_commit_ignored:
    "{file} é ignorado pelo git neste projeto, então não foi para o commit: faça o commit você mesmo se quiser.",
  harness_commit_withheld:
    "{file} poderia rodar um comando ou dar uma permissão ao carregar, então não foi para o commit: faça o commit você mesmo se quiser.",
  harness_draft_exists: "O projeto já tem um CLAUDE.md: um rascunho só cria um.",
  harness_draft_failed: "O modelo não respondeu com um CLAUDE.md: tente de novo.",
  harness_draft_secret: "O rascunho tinha um segredo, então foi descartado: tente de novo.",
  harness_template_id: "O id de um modelo usa letras minúsculas, dígitos e hífens, até 40.",
  harness_template_secret: "{file} contém um segredo, então nada foi compartilhado.",
  harness_template_empty: "O projeto não tem CLAUDE.md, agente ou skill para compartilhar.",
  harness_template_taken: "Já existe um modelo chamado {id} neste host: escolha outro nome.",
  harness_template_title_secret:
    "O título do modelo contém um segredo, então nada foi compartilhado.",
  harness_template_missing: "Não há mais um modelo {id} neste host: escolha outro.",
  request_invalid: "O pedido tem um {field} errado ({command}): confira o que foi preenchido.",
  persona_unknown: "A persona {persona} não existe neste host.",
  team_not_found: "O time {id} não existe neste host.",
  team_paused: "O time {name} está pausado: retome antes de acrescentar um membro.",
  team_member_unknown: "O time não tem o membro {member}.",
  persona_id_invalid: "O id de persona não é válido.",
  persona_frontmatter_missing: "A persona começa com um frontmatter entre linhas ---.",
  persona_frontmatter_invalid: "O frontmatter não é válido: {error}",
  persona_frontmatter_map: "O frontmatter precisa ser um mapa.",
  persona_id_filename: "O id ({id}) precisa ser o nome do arquivo ({file}).",
  scope_project_path: "O escopo project pede projectPath.",
  persona_not_found: "Essa persona não foi encontrada.",
  persona_publish_confirm: "Publicar como agente do projeto pede a sua confirmação.",
  persona_publisher_off: "O editor de agentes do projeto não está disponível.",
  persona_pack_only: "Só as personas do pacote voltam ao original.",
  persona_changed: "A persona mudou desde que foi mostrada: confira de novo.",
  persona_ref_needed: "Informe a persona por id ou por definição, uma das duas.",
  persona_project_path: "Uma persona de projeto pede projectPath.",
  persona_file_big: "O arquivo da persona é grande demais.",
  persona_untrusted_project:
    "A persona {id} vem do projeto e muda o comportamento do agente: confie nela antes de usar.",
  persona_not_applied: "Nenhuma persona foi aplicada a esta sessão.",
  session_target_needed: "Informe sessionId ou claudeSessionId, um dos dois.",
  terminal_sessions_off: "Sessões de terminal não estão disponíveis neste host.",
  snippet_scope_fixed: "Para mudar o escopo de um snippet, crie outro.",
  snippet_place_fixed: "Para mudar um snippet entre o arquivo e o host, crie outro.",
  snippet_file_missing: "O projeto não tem .flightdeck/snippets.yaml.",
  snippet_file_changed: "O arquivo mudou desde que foi mostrado: confira de novo.",
  snippet_file_errors: "O .flightdeck/snippets.yaml tem erros: corrija antes de salvar.",
  snippet_project_path: "Um snippet de projeto pede projectPath.",
  snippet_is_command: "Um comando é colado ou rodado, não enviado.",
  snippet_is_prompt: "Um prompt é enviado, não colado nem rodado.",
  snippet_untrusted_run:
    "Este comando vem do .flightdeck/snippets.yaml do projeto: confie no arquivo para rodá-lo, ou cole sem Enter.",
  snippet_terminal_needed: "Colar pede o terminal onde colar.",
  snippet_cwd_needed: "Rodar pede a pasta onde rodar.",
  terminals_off: "Terminais não estão disponíveis neste host.",
  session_not_found: "A sessão {id} não existe neste host.",
  teleport_busy:
    "Esta sessão está trabalhando ou espera uma resposta. Mova-a quando estiver parada.",
  teleport_team:
    "Uma sessão de time ainda não pode mudar de host: mova uma sessão de cada vez, fora de um time.",
  teleport_runtime: "Só uma sessão do Claude Code pode mudar de host.",
  teleport_no_transcript: "Este host não tem a transcrição da sessão para mover.",
  teleport_unsafe_transcript:
    "A transcrição da sessão não é um arquivo comum dentro do histórico do Claude Code, por isso não é lida.",
  teleport_too_large: "A transcrição passa de {max} bytes, o máximo que uma mudança leva.",
  teleport_not_found:
    "Esta mudança não está mais no host: foi cancelada ou o tempo acabou. Comece de novo.",
  teleport_too_many: "Este host já está movendo duas sessões. Espere uma terminar, ou cancele-a.",
  teleport_no_git:
    "A pasta da sessão não é um repositório git com um commit: o código dela não pode mudar de host.",
  teleport_no_remote:
    "O repositório da sessão não tem uma branch do origin para partir: o outro host não conseguiria buscar o código.",
  teleport_git:
    "O git não conseguiu empacotar o código da sessão. Tente de novo; se falhar outra vez, confira o repositório.",
  teleport_stopped:
    "O host está parando, por isso a sessão não mudou de host. Tente de novo quando ele voltar.",
  teleport_incomplete:
    "Parte da sessão ainda não chegou a este host, por isso ela não pode começar aqui. Tente mudar de novo.",
  teleport_corrupt:
    "O que chegou a este host não bate com o que o outro host mandou, por isso foi descartado. Tente mudar de novo.",
  teleport_no_project:
    "Este repositório não é o projeto da sessão: ele não tem o commit de onde a sessão parte. Escolha o repositório do mesmo projeto.",
  teleport_exists:
    "Este host já tem essa sessão do Claude, com turnos que a movida não tem ou ainda em uso aqui, por isso ela não foi movida por cima. Abra a que está aqui, ou feche-a aqui e mova de novo.",
  runtime_unavailable: "O OpenCode não está disponível neste host.",
  opencode_unsafe_global:
    "O OpenCode {version} não pode rodar aqui: a configuração global ou do sistema carrega código ou servidores que o Flightdeck não permite ({found}).",
  opencode_config_outranks:
    "OpenCode {version}: {what} passaria por cima das perguntas do Flightdeck, então a sessão não foi iniciada.",
  opencode_saved_rules:
    'O OpenCode {version} tem regras "sempre" salvas para esta pasta, que pulariam as perguntas do Flightdeck: {rules}. Remova com: {commands}',
  opencode_preflight_failed:
    "O OpenCode {version} não conseguiu verificar esta pasta. Tente de novo ou rode flightdeckd doctor.",
  opencode_changed:
    "O OpenCode mudou desde que o daemon o verificou. Reinicie o daemon, ou rode flightdeckd doctor, para verificar de novo.",
  opencode_permissions_overridden:
    "Algo fora do Flightdeck mudou as regras do OpenCode durante a sessão ({detail}), então a sessão foi parada.",
  opencode_auth_required:
    "O OpenCode não tem login neste provedor: rode opencode auth login no host.",
  opencode_disabled: "O OpenCode está desligado na configuração deste host.",
  opencode_missing: "O OpenCode não está instalado neste host.",
  opencode_version_failed: "O OpenCode não informou a versão.",
  opencode_v1: "Este host tem o OpenCode 1; o Flightdeck precisa do OpenCode 2.",
  opencode_project_config_not_disabled:
    "O OpenCode {version} não desligou a configuração do projeto, então o Flightdeck não pode usá-lo com segurança.",
  opencode_canary_failed: "Não foi possível verificar o OpenCode neste host.",
  opencode_scope_mismatch:
    "O OpenCode lê a configuração global de outra pasta, não da que o Flightdeck verificou.",
  personas_off: "Personas não estão disponíveis neste host.",
  external_no_channel:
    "Esta sessão não tem canal: só sessões abertas com flightdeckd claude recebem mensagens.",
  bypass_not_allowed:
    "Este host não permite sessões sem pedidos de permissão. Ative antes nas configurações do host.",
};
