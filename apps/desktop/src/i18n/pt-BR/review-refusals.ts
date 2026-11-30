/** What the daemon says when it refuses a review, a checkpoint, a memory or a knowledge note. */
export const reviewRefusal = {
  terminal_missing: "O terminal {id} não existe.",
  rewind_nothing: "Não há volta para desfazer nesta sessão.",
  rewind_confirm: "Voltar os arquivos pede a sua confirmação.",
  rewind_turn_running: "A sessão está num turno: pare-a antes de voltar.",
  snapshot_missing: "O turno {n} não tem snapshot nesta sessão.",
  rewind_no_safety_snapshot:
    "Não deu para guardar o snapshot de segurança ({why}); nada foi voltado.",
  rewind_through_link:
    "{path} é um link, ou está dentro de um: nada foi voltado. Remova o link e tente de novo.",
  rewind_blob_unreadable: "Não deu para ler {path} do snapshot: nada foi voltado.",
  fork_unsupported: "Este runtime não bifurca sessões.",
  review_path_outside: "O caminho {path} está fora do repositório.",
  review_target_invalid: "{target} não é uma sessão nem um card para revisar.",
  review_file_missing: "O arquivo {path} não existe.",
  review_file_big: "O arquivo {path} passa de 1 MB: edite fora do Flightdeck.",
  review_file_binary: "O arquivo {path} não é texto.",
  review_text_big: "O texto passa de 1 MB: encurte-o ou edite o arquivo fora do Flightdeck.",
  review_file_changed:
    "O arquivo {path} mudou desde que foi aberto: recarregue e aplique a edição de novo.",
  knowledge_frontmatter:
    "O front matter de {path} não pode ser mudado com segurança por aqui: edite o arquivo à mão.",
  knowledge_title_invalid: "Dê ao documento um título com letras ou dígitos.",
  knowledge_folder_unsafe:
    "A pasta deste documento é um link ou fica fora do projeto: nada foi gravado.",
  knowledge_exists: "Já existe um documento chamado {path}: nada foi sobrescrito.",
  review_revert_confirm: "Confirme o revert para continuar.",
  review_undo_confirm: "Confirme o desfazer para continuar.",
  review_undo_nothing:
    "Não há nada para desfazer em {path}: o revert só pode ser desfeito por 30 segundos.",
  review_path_link: "O caminho {path} aponta para fora do repositório.",
  review_file_secret:
    "O arquivo {path} pode guardar uma credencial: o Flightdeck não o mostra nem o altera.",
  review_comment_empty: "O comentário está vazio: escreva algo.",
  review_side_missing: "O arquivo {path} não existe desse lado do diff.",
  review_lines_outside: "As linhas {start}–{end} estão fora de {path}.",
  review_comment_sent: "Esse comentário já foi enviado: não dá mais para editar.",
  review_no_drafts: "Não há comentário em rascunho para enviar.",
  review_comment_not_found: "O comentário {id} não existe.",
  memory_write_confirm: "Confirme a gravação para continuar.",
  memory_exists: "A memória {name} já existe: abra-a para editar.",
  memory_changed: "A memória {name} mudou desde que foi aberta: recarregue antes.",
  memory_delete_confirm: "Confirme a exclusão para continuar.",
  memory_not_found: "A memória {name} não existe.",
  memory_name_invalid:
    "{name} não é um nome válido de memória: use um nome de arquivo simples terminado em .md.",
  memory_is_link: "{name} é um link: o Flightdeck não o segue.",
  memory_dir_outside:
    "A pasta de memória fica fora da pasta do Claude: o Flightdeck não mexe nela.",
  changes_commit_target:
    "Só uma sessão iniciada à mão vira commit aqui: um cartão tem o seu próprio Abrir PR.",
  changes_commit_state:
    "O repositório está ocupado ({state}): termine ou desfaça isso num terminal e faça o commit de novo.",
  changes_commit_stale:
    "Os arquivos mudaram desde que você olhou: confira de novo e faça o commit.",
  changes_commit_secret:
    "{file} parece conter um segredo, então nada foi para o commit: tire-o antes.",
  changes_commit_message_secret:
    "A mensagem parece conter um segredo, então nada foi para o commit: tire-o antes.",
  changes_commit_too_large:
    "{file} é grande demais para procurar segredos: faça o commit você mesmo.",
  changes_commit_branch_taken: "Já existe um branch {branch}: escolha outro nome.",
  changes_commit_hook:
    "O commit foi recusado: {output}. Você está em {branch} com os arquivos como estavam; corrija e faça o commit de novo, ou volte com git checkout {base}.",
  changes_commit_timeout:
    "O commit passou do tempo (um hook ou um pedido de assinatura que não terminou). Você está em {branch} com os arquivos como estavam; volte com git checkout {base}.",
  changes_commit_hook_withheld:
    "O commit foi recusado, e o que o hook disse não aparece: parece conter um segredo. Você está em {branch} com os arquivos como estavam; volte com git checkout {base}.",
  changes_pr_target:
    "Só uma sessão iniciada à mão abre o seu PR aqui: um cartão tem o seu próprio Abrir PR.",
  changes_pr_on_base: "O checkout está no branch base: faça o commit num branch novo antes.",
  changes_pr_detached: "O checkout não está em nenhum branch: faça o commit num branch novo antes.",
  changes_pr_base:
    "Este branch não veio de um commit do app, então a base dele não é conhecida: abra o PR num terminal.",
  changes_pr_remote: "O destino do push mudou desde que você olhou: confira de novo e abra o PR.",
  changes_pr_ahead:
    "O branch base tem commits que ainda não estão no origin, e eles iriam junto com este PR: faça o push deles antes ou abra o PR num terminal.",
  changes_pr_moved:
    "O branch mudou desde o commit do app (outros commits ou outro ponto), então o PR dele só abre num terminal.",
  changes_commit_rewritten:
    "{files} mudou durante o commit (um hook que formata, ou a sessão ainda escrevendo), então o commit foi desfeito: confira as mudanças de novo e faça o commit.",
  changes_commit_git: "O git não conseguiu criar o branch ou o commit neste repositório.",
  repo_not_git: "{path} não é um repositório git.",
  search_busy: "Há buscas demais em andamento: tente de novo em instantes.",
  search_superseded: "Essa busca foi trocada por uma mais nova.",
  card_no_worktree: "O card ainda não tem worktree.",
  card_review_running: "O card está ocupado, ou a revisão dele já está rodando.",
  card_review_held:
    "Sem revisão agora: o host está pausado, no limite da cota, com pouca memória, ou o projeto está no orçamento.",
  card_review_no_diff: "O card não tem mudanças para revisar.",
  card_review_limit: "Este card já teve {max} revisões nas últimas 24 horas, o máximo por dia.",
  runtime_unsupported: "Uma sessão do OpenCode não oferece {feature}.",
  transcript_not_indexed: "O transcript {id} não está indexado neste host.",
};
