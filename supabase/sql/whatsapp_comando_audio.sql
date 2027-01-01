-- whatsapp_comando_audio.sql
-- Título para salvar no Supabase: whatsapp_comando_audio (deixar salvo)
-- Rodar ANTES de republicar a função whatsapp-webhook com o comando
-- por áudio da equipe. Idempotente: pode rodar de novo sem duplicar
-- nada e sem apagar dados.
--
-- Em linguagem simples: cria a "gaveta" onde fica guardado, por até
-- 15 minutos, o agendamento que a equipe pediu por áudio e ainda não
-- confirmou. É essa gaveta que permite a conversa em duas mensagens:
--   1) equipe manda o áudio -> sistema entende e pergunta "confirma?";
--   2) equipe toca Sim -> só então a sessão entra na agenda.
-- Sem esta tabela, o passo 2 não teria como saber o que foi pedido
-- no passo 1. Não guarda o áudio nem a transcrição: só o paciente,
-- a data/hora e o local já interpretados.

create table if not exists public.whatsapp_comandos_pendentes (
  id uuid primary key default gen_random_uuid(),
  -- Telefone da equipe que mandou o áudio (só dígitos, com DDI).
  telefone text not null,
  tipo text not null default 'agendar_audio'
    check (tipo in ('agendar_audio')),
  paciente_id uuid not null
    references public.pacientes (id) on delete cascade,
  data_hora timestamptz not null,
  tipo_atendimento text not null
    check (tipo_atendimento in ('clinica', 'domiciliar')),
  status text not null default 'pendente'
    check (status in ('pendente', 'confirmado', 'cancelado')),
  -- Sessão criada depois do Sim (para conferência; pode ficar nulo).
  atendimento_id uuid
    references public.atendimentos (id) on delete set null,
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null default (now() + interval '15 minutes'),
  resolvido_em timestamptz
);

-- Busca rápida do pendente mais recente de cada número da equipe.
create index if not exists whatsapp_comandos_pendentes_telefone_idx
  on public.whatsapp_comandos_pendentes (telefone, status, criado_em desc);

-- Bastidor: ninguém logado no site lê nem escreve. Quem grava é a
-- Edge Function whatsapp-webhook com a chave service_role (que passa
-- por cima da RLS). Sem policy para anon/authenticated de propósito:
-- com a RLS ligada e sem grant, a porta fica fechada para o site.
alter table public.whatsapp_comandos_pendentes enable row level security;

grant all on public.whatsapp_comandos_pendentes to service_role;
revoke all on public.whatsapp_comandos_pendentes from anon, authenticated;

-- Conferência (opcional, rodar depois): deve retornar a tabela nova
-- com rowsecurity = true.
-- select tablename, rowsecurity from pg_tables
-- where schemaname = 'public'
--   and tablename = 'whatsapp_comandos_pendentes';
