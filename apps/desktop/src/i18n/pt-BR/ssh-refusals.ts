/** What the daemon says when it refuses a host's SSH targets, keys and connections. */
export const sshRefusal = {
  ssh_hostkey_exists:
    "Já há uma chave de servidor guardada para este destino: esqueça-a antes de trocar.",
  ssh_hostkey_mismatch: "Confirme o fingerprint que acabou de ser mostrado: verifique de novo.",
  ssh_target_unknown: "Não há um destino ssh chamado {name}.",
  ssh_target_ambiguous: "Mais de um destino ssh se chama {name}: renomeie um.",
  ssh_password_in_action:
    "{name} usa senha: uma ação ssh roda sem ninguém para digitá-la. Use um agent ou uma chave.",
  ssh_exec_off: "Este host não roda ações ssh.",
  ssh_key_missing: "A chave do cofre não veio com o pedido: destrave o cofre e tente de novo.",
  ssh_key_not_for_auth: "Uma chave do cofre só vale para um destino que use uma.",
  ssh_askpass_off: "Senha pede o askpass, que não está disponível neste host.",
  ssh_jump_auth: "O jump {name} usa {auth}: um jump só pode usar o agent ou uma chave em arquivo.",
  ssh_key_unreachable:
    "Não deu para ler a chave do servidor de {name} daqui: a primeira conexão precisa alcançá-lo direto.",
  ssh_hostkey_unconfirmed: "{name}: confira o fingerprint {fingerprint} e confirme para conectar.",
  ssh_hostkey_changed:
    "{name}: a chave do servidor mudou (guardada {pinned}, agora {fingerprint}). Fale com quem cuida dele; se a mudança é esperada, esqueça a chave guardada e confirme a nova.",
  ssh_askpass_ticket_invalid: "O pedido de senha não vale mais. Conecte de novo.",
  ssh_askpass_no_app:
    "Nenhuma janela do Flightdeck está aberta para pedir a senha. Abra o app e conecte de novo.",
  ssh_askpass_timeout: "Ninguém respondeu ao pedido de senha a tempo. Conecte de novo.",
  ssh_askpass_request_unknown:
    "Esse pedido de senha não existe mais: já foi respondido ou expirou.",
  ssh_askpass_cancelled: "O pedido de senha foi cancelado.",
  ssh_askpass_cmd_path:
    "O caminho do daemon tem % ou aspas, que um .cmd do Windows não comporta. Mova o daemon para uma pasta sem eles.",
  ssh_key_perms:
    "Não foi possível restringir as permissões do arquivo da chave ao seu usuário, então a chave não foi usada.",
  ssh_agent_down: "O ssh-agent desta conexão não subiu. Confira se o ssh-agent está instalado.",
  ssh_add_refused: "O ssh-add recusou a chave. Confira se a chave é válida e não tem frase-senha.",
  ssh_import_cycle: "As entradas de ProxyJump levam umas às outras em círculo.",
  ssh_import_not_in_config: "Esse nome não está no seu ~/.ssh/config.",
  ssh_import_exists: "Já cadastrado.",
  ssh_import_multi_jump:
    "O ProxyJump {jump} lista vários jumps, o que não é suportado. Importe cada salto separado.",
  ssh_import_jump_unknown: "O ProxyJump {jump} não é um destino cadastrado. Importe-o antes.",
  ssh_import_jump_failed: "O jump {jump} não pôde ser criado, então este foi pulado.",
  ssh_test_auth: "O servidor recusou a autenticação. Confira o usuário e a chave.",
  ssh_test_refused: "O servidor recusou a conexão. Confira o host e a porta.",
  ssh_test_host_unknown: "O nome do host não foi encontrado. Confira a grafia e a sua rede.",
  ssh_test_timeout: "A conexão demorou demais. Confira o host, a porta e a sua rede.",
  ssh_test_hostkey:
    "A chave do servidor é diferente da guardada. Fale com quem cuida do servidor, depois esqueça a chave guardada e confirme a nova.",
  ssh_test_exit: "O ssh terminou com código {code} sem dizer nada.",
  ssh_test_no_password: "O teste não cobre senha. Conecte para testar.",
  ssh_target_not_found: "Esse destino ssh não foi encontrado.",
  ssh_name_invalid: "O nome tem de 1 a 100 caracteres.",
  ssh_host_invalid: "O host não é um nome ou endereço válido.",
  ssh_user_invalid: "O usuário não é válido.",
  ssh_port_invalid: "A porta tem de ser um número de 1 a 65535.",
  ssh_forward_agent_confirm:
    "ForwardAgent entrega o seu agent ao host remoto: confirme para continuar.",
  ssh_remove_confirm: "Remover um destino pede confirmação.",
  ssh_jump_in_use: "“{name}” passa por este destino (como jump): mude isso antes.",
  ssh_key_path_needed: "Informe o caminho do arquivo da chave.",
  ssh_vault_key_needed: "Escolha a chave do cofre.",
  ssh_secret_ref_invalid: "A referência do segredo não é válida.",
  ssh_jump_unknown: "O jump precisa ser um destino cadastrado.",
  ssh_jump_cycle: "O jump não pode formar um ciclo.",
  ssh_alive_range: "ServerAliveInterval vai de 1 a 3600 segundos.",
  ssh_forward_too_many: "LocalForward demais.",
  ssh_forward_invalid: "LocalForward inválido: {forward}",
  ssh_too_many_tags: "No máximo {max} tags.",
  ssh_tag_invalid: "Uma tag é inválida: até 40 caracteres, sem vírgula.",
};
