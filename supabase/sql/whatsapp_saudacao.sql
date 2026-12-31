-- whatsapp_saudacao.sql
-- Título para salvar no Supabase: whatsapp_saudacao (deixar salvo)
-- Rodar ANTES de republicar a função whatsapp-webhook com a saudação.
-- Idempotente: pode rodar de novo sem duplicar nada.
--
-- Guarda, por número de telefone, quando a saudação automática foi
-- enviada pela última vez. É o que garante no máximo 1 saudação a
-- cada 24h para o mesmo número. Não guarda texto de conversa.

create table if not exists public.whatsapp_saudacoes (
  telefone text primary key,
  ultima_saudacao_em timestamptz not null default now()
);

-- Bastidor: ninguém logado no site lê nem escreve. Quem grava é a
-- Edge Function whatsapp-webhook com a chave service_role.
alter table public.whatsapp_saudacoes enable row level security;

grant all on public.whatsapp_saudacoes to service_role;
revoke all on public.whatsapp_saudacoes from anon, authenticated;
