-- =====================================================================
-- Lista de espera sem login (página de entrada pública)
-- Título para salvar no SQL Editor: lista_espera (deixar salvo)
-- RODAR ANTES do merge da rodada. Idempotente: pode rodar de novo.
-- Depende de public.eh_equipe() (rls_grants_tabelas_principais.sql).
-- Visitante (anon) só INSERE, com validação; equipe lê e muda status.
-- Ninguém lê a lista sem ser equipe.
-- =====================================================================

create table if not exists public.lista_espera (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (char_length(trim(nome)) between 2 and 120),
  whatsapp text not null check (whatsapp ~ '^[1-9][0-9]9[0-9]{8}$'),
  procura text check (procura is null or char_length(procura) <= 300),
  preferencia_horario text not null default 'qualquer'
    check (preferencia_horario in ('manha', 'tarde', 'noite', 'qualquer')),
  cidade_bairro text check (cidade_bairro is null or char_length(cidade_bairro) <= 120),
  status text not null default 'novo'
    check (status in ('novo', 'chamado', 'agendado', 'descartado')),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists lista_espera_status_criado_idx
  on public.lista_espera (status, criado_em);

alter table public.lista_espera enable row level security;

-- Grants mínimos: anon só insere; authenticated lê/atualiza (RLS filtra).
revoke all on public.lista_espera from public;
revoke all on public.lista_espera from anon;
revoke all on public.lista_espera from authenticated;
grant insert on public.lista_espera to anon;
grant select, update on public.lista_espera to authenticated;
grant all on public.lista_espera to service_role;

drop policy if exists "visitante entra na lista de espera" on public.lista_espera;
create policy "visitante entra na lista de espera"
  on public.lista_espera for insert to anon
  with check (
    status = 'novo'
    and whatsapp ~ '^[1-9][0-9]9[0-9]{8}$'
    and char_length(trim(nome)) between 2 and 120
  );

drop policy if exists "equipe ve lista de espera" on public.lista_espera;
create policy "equipe ve lista de espera"
  on public.lista_espera for select to authenticated
  using (public.eh_equipe());

drop policy if exists "equipe atualiza lista de espera" on public.lista_espera;
create policy "equipe atualiza lista de espera"
  on public.lista_espera for update to authenticated
  using (public.eh_equipe())
  with check (public.eh_equipe());
