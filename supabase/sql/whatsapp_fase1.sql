-- WhatsApp oficial — Fase 1: fila de remarcar/cancelar (31/12/2026)
-- Rodar inteiro, de uma vez, no SQL Editor do Supabase, ANTES do merge.
-- Título para salvar a query: whatsapp_fase1
-- Deixar salvo (não apagar): é o registro desta mudança.
-- Seguro rodar de novo: "if not exists" em tudo, sem apagar dados.
--
-- Pré-requisito: whatsapp_lembretes.sql já rodado (30/12/2026), que
-- criou confirmacao_status/confirmacao_em e as tabelas do lembrete.
--
-- O que este SQL faz, em linguagem simples:
-- 1) Cria a "gaveta" confirmacao_resolvido_em no atendimento: quando
--    o paciente pede remarcar/cancelar pelo botão do lembrete, o
--    pedido entra na fila da tela WhatsApp; quando a equipe resolve
--    e toca "Marcar resolvido", esta gaveta guarda a hora e o pedido
--    sai da fila. Novo pedido do paciente esvazia a gaveta (reabre).
-- 2) Índice para a fila carregar rápido.
-- Nada aqui cancela atendimento sozinho.

alter table public.atendimentos
  add column if not exists confirmacao_resolvido_em timestamptz;

create index if not exists atendimentos_fila_lembrete_idx
  on public.atendimentos (confirmacao_status, confirmacao_em)
  where confirmacao_resolvido_em is null;

-- Conferência (opcional, rodar depois): deve retornar a coluna nova.
-- select column_name from information_schema.columns
-- where table_schema = 'public' and table_name = 'atendimentos'
--   and column_name = 'confirmacao_resolvido_em';
