-- whatsapp_comando_audio_v2.sql
-- Título para salvar no Supabase: whatsapp_comando_audio_v2 (deixar salvo)
-- Rodar ANTES de publicar a função whatsapp-webhook com o comando
-- por áudio v2 (cancelar/remarcar). Idempotente: pode rodar de novo
-- sem duplicar nada e sem apagar dados.
--
-- Em linguagem simples: a "gaveta" dos comandos por áudio
-- (whatsapp_comandos_pendentes) nasceu aceitando só o tipo
-- 'agendar_audio' na coluna tipo. A v2 usa a MESMA gaveta e as MESMAS
-- colunas — nenhuma coluna nova — só precisa aceitar dois tipos a
-- mais: 'cancelar_audio' e 'remarcar_audio'. É o que este SQL faz:
-- troca a regra (check) da coluna tipo pela versão com os três tipos.
-- Na sessão alvo do cancelar/remarcar, a função usa a coluna
-- atendimento_id, que já existe na tabela desde a v1.

alter table public.whatsapp_comandos_pendentes
  drop constraint if exists whatsapp_comandos_pendentes_tipo_check;

alter table public.whatsapp_comandos_pendentes
  add constraint whatsapp_comandos_pendentes_tipo_check
  check (tipo in ('agendar_audio', 'cancelar_audio', 'remarcar_audio'));

-- Conferência (opcional, rodar depois): deve listar os três tipos
-- na definição do check da coluna tipo.
-- select pg_get_constraintdef(oid) as definicao
-- from pg_constraint
-- where conname = 'whatsapp_comandos_pendentes_tipo_check';
