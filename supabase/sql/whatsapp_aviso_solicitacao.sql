-- =====================================================================
-- Aviso no WhatsApp de solicitação nova / lista de espera
-- Título para salvar no SQL Editor: whatsapp_aviso_solicitacao
-- DEIXAR SALVO (não apagar): é o registro desta mudança.
-- Idempotente: pode rodar de novo sem duplicar tabela, gatilho ou aviso.
--
-- Pré-requisitos (já rodados em produção):
--   - tabela public.solicitacoes_agendamento (solicitação do paciente)
--   - supabase/sql/lista_espera.sql (public.lista_espera)
--
-- O que este SQL faz, em linguagem simples:
-- 1) Cria a "fila de avisos" public.whatsapp_avisos_solicitacao.
--    Cada solicitação/lista nova gera NO MÁXIMO um aviso
--    (unique tipo + referencia_id) — é a trava contra aviso duplicado.
-- 2) Cria gatilhos (triggers): quando o site grava uma solicitação de
--    agendamento ou uma entrada na lista de espera, o banco coloca um
--    aviso "pendente" na fila sozinho. O navegador não manda nada e
--    nenhum segredo fica no site.
-- 3) Quem envia de verdade é a Edge Function
--    whatsapp-aviso-solicitacao, chamada pelo relógio (cron) a cada
--    minuto. Ela marca o aviso como enviado/falhou/segurado_teste.
--
-- Segurança:
-- - A fila é bastidor: anon/authenticated não leem nem escrevem
--   (RLS ligada, sem policy para eles, grants revogados).
-- - A função do gatilho é SECURITY DEFINER (roda como dona da tabela)
--   só para conseguir enfileirar o aviso mesmo quando quem grava é o
--   visitante da lista de espera (anon). Ela só insere tipo + id.
-- - Se enfileirar falhar por qualquer motivo, o erro é engolido de
--   propósito: o aviso NUNCA pode impedir o paciente de solicitar
--   horário ou entrar na lista de espera.
-- =====================================================================

create table if not exists public.whatsapp_avisos_solicitacao (
  id uuid primary key default gen_random_uuid(),
  tipo text not null
    check (tipo in ('solicitacao', 'lista_espera')),
  referencia_id uuid not null,
  status text not null default 'pendente'
    check (status in (
      'pendente',       -- esperando o relógio enviar
      'enviando',       -- reservado por uma execução da função
      'enviado',        -- entregue à Meta para todos os destinatários
      'falhou',         -- vai tentar de novo (com espera crescente)
      'segurado_teste', -- modo de teste segurou (número fora da lista)
      'expirado'        -- velho demais (>24h) ou registro apagado
    )),
  tentativas integer not null default 0,
  proxima_tentativa_em timestamptz,
  -- Resultado por destinatário (chave = telefone só com dígitos):
  -- {"55359...": {"status": "enviado", "via": "texto"|"modelo", ...}}
  -- É o que impede reenviar para quem já recebeu numa nova tentativa.
  detalhes jsonb not null default '{}'::jsonb,
  ultimo_erro text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  enviado_em timestamptz,
  unique (tipo, referencia_id)
);

create index if not exists whatsapp_avisos_solicitacao_fila_idx
  on public.whatsapp_avisos_solicitacao (status, criado_em);

alter table public.whatsapp_avisos_solicitacao enable row level security;

revoke all on public.whatsapp_avisos_solicitacao from public;
revoke all on public.whatsapp_avisos_solicitacao from anon;
revoke all on public.whatsapp_avisos_solicitacao from authenticated;
grant all on public.whatsapp_avisos_solicitacao to service_role;

-- Enfileira o aviso. TG_ARGV[0] = 'solicitacao' ou 'lista_espera'.
create or replace function public.enfileirar_aviso_whatsapp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    -- Trava contra clique duplo/spam: mesmo telefone repetindo o
    -- mesmo pedido em menos de 5 minutos não gera outro aviso
    -- (o registro em si continua gravado normalmente no site).
    if TG_ARGV[0] = 'lista_espera' and exists (
      select 1
      from public.whatsapp_avisos_solicitacao a
      join public.lista_espera l on l.id = a.referencia_id
      where a.tipo = 'lista_espera'
        and l.whatsapp = NEW.whatsapp
        and a.criado_em > now() - interval '5 minutes'
    ) then
      return NEW;
    end if;
    if TG_ARGV[0] = 'solicitacao'
       and NEW.paciente_telefone is not null
       and exists (
      select 1
      from public.whatsapp_avisos_solicitacao a
      join public.solicitacoes_agendamento s on s.id = a.referencia_id
      where a.tipo = 'solicitacao'
        and s.paciente_telefone = NEW.paciente_telefone
        and s.data_hora = NEW.data_hora
        and a.criado_em > now() - interval '5 minutes'
    ) then
      return NEW;
    end if;

    insert into public.whatsapp_avisos_solicitacao (tipo, referencia_id)
    values (TG_ARGV[0], NEW.id)
    on conflict (tipo, referencia_id) do nothing;
  exception when others then
    -- Nunca travar a solicitação/lista do paciente por causa do aviso.
    null;
  end;
  return NEW;
end;
$$;

revoke all on function public.enfileirar_aviso_whatsapp() from public;
revoke all on function public.enfileirar_aviso_whatsapp() from anon;
revoke all on function public.enfileirar_aviso_whatsapp() from authenticated;

drop trigger if exists trg_aviso_whatsapp_solicitacao
  on public.solicitacoes_agendamento;
create trigger trg_aviso_whatsapp_solicitacao
  after insert on public.solicitacoes_agendamento
  for each row
  execute function public.enfileirar_aviso_whatsapp('solicitacao');

drop trigger if exists trg_aviso_whatsapp_lista_espera
  on public.lista_espera;
create trigger trg_aviso_whatsapp_lista_espera
  after insert on public.lista_espera
  for each row
  execute function public.enfileirar_aviso_whatsapp('lista_espera');

-- =====================================================================
-- Conferência (opcional, rodar depois — não deixar salvo por cima):
--   select status, count(*) from public.whatsapp_avisos_solicitacao
--   group by status;
--   select tgname from pg_trigger
--   where tgname like 'trg_aviso_whatsapp_%' and not tgisinternal;
-- Esperado: os dois gatilhos listados; fila vazia ou só com avisos
-- novos criados depois deste SQL (nada antigo é avisado).
--
-- Reenfileirar um aviso que falhou de vez (ex.: modelo aprovado só
-- depois): troque o id e rode uma vez.
--   update public.whatsapp_avisos_solicitacao
--   set status = 'pendente', tentativas = 0, proxima_tentativa_em = null
--   where id = '<id-do-aviso>';
-- =====================================================================
