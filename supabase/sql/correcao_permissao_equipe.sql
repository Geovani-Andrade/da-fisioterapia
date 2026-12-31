-- Correção urgente: equipe sem permissão para cadastrar paciente (31/12/2026)
-- Título para salvar no SQL Editor: correcao_permissao_equipe (deixar salvo)
--
-- Causa provável, em linguagem simples: o site reconhece o Geovani como
-- "dev" (gestor) pelo e-mail dele, mas a trava do banco (eh_equipe) só
-- olhava o tipo gravado no perfil. Se o perfil dele não estiver gravado
-- como 'dev', o site mostra as telas da equipe, mas o banco recusa
-- gravar — o erro "Você não tem permissão para fazer isso".
--
-- O que este script faz (pode rodar mais de uma vez, sem estragar nada):
-- 1) eh_dev() passa a reconhecer também o e-mail do gestor, igual ao site.
-- 2) eh_equipe() usa eh_dev() ou fisioterapeuta aprovada (sem diferenciar
--    maiúsculas/espaços no tipo gravado).
-- 3) Grava tipo_perfil = 'dev' no perfil do e-mail do gestor, para o
--    cadastro ficar certo de uma vez.
-- 4) Recria as travas da equipe em pacientes, atendimentos e
--    solicitacoes_agendamento (ler, criar, editar e apagar), com os
--    grants correspondentes. Paciente continua só no próprio registro:
--    nenhuma porta nova é aberta para paciente ou deslogado.
-- Rodar já, antes de qualquer merge: destrava o cadastro no site oficial.

-- 1) Quem é dev: tipo gravado OU e-mail do gestor (igual ao site) ----------
create or replace function public.eh_dev()
returns boolean
language sql security definer set search_path = public stable
as $$
  select exists (
    select 1 from public.perfis
    where id = auth.uid()
      and lower(trim(coalesce(tipo_perfil, ''))) = 'dev'
  )
  or lower(coalesce(auth.jwt() ->> 'email', '')) = 'geovani.95.ga@gmail.com';
$$;
revoke all on function public.eh_dev() from public, anon;
grant execute on function public.eh_dev() to authenticated;

-- 2) Quem é equipe: dev ou fisioterapeuta aprovada --------------------------
create or replace function public.eh_equipe()
returns boolean
language sql security definer set search_path = public stable
as $$
  select public.eh_dev()
  or exists (
    select 1 from public.perfis
    where id = auth.uid()
      and lower(trim(coalesce(tipo_perfil, ''))) = 'fisioterapeuta'
      and lower(trim(coalesce(status_aprovacao, ''))) = 'aprovado'
  );
$$;
revoke all on function public.eh_equipe() from public, anon;
grant execute on function public.eh_equipe() to authenticated;

-- 3) Perfil do gestor gravado como dev --------------------------------------
update public.perfis
   set tipo_perfil = 'dev'
 where lower(trim(coalesce(email, ''))) = 'geovani.95.ga@gmail.com'
   and lower(trim(coalesce(tipo_perfil, ''))) <> 'dev';

-- 4) Travas da equipe: pacientes ---------------------------------------------
alter table public.pacientes enable row level security;

drop policy if exists "equipe le pacientes" on public.pacientes;
create policy "equipe le pacientes"
  on public.pacientes for select to authenticated
  using (public.eh_equipe());

drop policy if exists "equipe cria pacientes" on public.pacientes;
create policy "equipe cria pacientes"
  on public.pacientes for insert to authenticated
  with check (public.eh_equipe());

drop policy if exists "equipe edita pacientes" on public.pacientes;
create policy "equipe edita pacientes"
  on public.pacientes for update to authenticated
  using (public.eh_equipe())
  with check (public.eh_equipe());

drop policy if exists "equipe apaga pacientes" on public.pacientes;
create policy "equipe apaga pacientes"
  on public.pacientes for delete to authenticated
  using (public.eh_equipe());

grant select, insert, update, delete on public.pacientes to authenticated;
grant all on public.pacientes to service_role;

-- 5) Travas da equipe: atendimentos -------------------------------------------
alter table public.atendimentos enable row level security;

drop policy if exists "equipe le atendimentos" on public.atendimentos;
create policy "equipe le atendimentos"
  on public.atendimentos for select to authenticated
  using (public.eh_equipe());

drop policy if exists "equipe cria atendimentos" on public.atendimentos;
create policy "equipe cria atendimentos"
  on public.atendimentos for insert to authenticated
  with check (public.eh_equipe());

drop policy if exists "equipe edita atendimentos" on public.atendimentos;
create policy "equipe edita atendimentos"
  on public.atendimentos for update to authenticated
  using (public.eh_equipe())
  with check (public.eh_equipe());

drop policy if exists "equipe apaga atendimentos" on public.atendimentos;
create policy "equipe apaga atendimentos"
  on public.atendimentos for delete to authenticated
  using (public.eh_equipe());

grant select, insert, update, delete on public.atendimentos to authenticated;
grant all on public.atendimentos to service_role;

-- 6) Travas da equipe: solicitações de agendamento -----------------------------
alter table public.solicitacoes_agendamento enable row level security;

drop policy if exists "equipe le solicitacoes" on public.solicitacoes_agendamento;
create policy "equipe le solicitacoes"
  on public.solicitacoes_agendamento for select to authenticated
  using (public.eh_equipe());

drop policy if exists "equipe cria solicitacoes" on public.solicitacoes_agendamento;
create policy "equipe cria solicitacoes"
  on public.solicitacoes_agendamento for insert to authenticated
  with check (public.eh_equipe());

drop policy if exists "equipe decide solicitacoes" on public.solicitacoes_agendamento;
create policy "equipe decide solicitacoes"
  on public.solicitacoes_agendamento for update to authenticated
  using (public.eh_equipe())
  with check (public.eh_equipe());

drop policy if exists "equipe apaga solicitacoes" on public.solicitacoes_agendamento;
create policy "equipe apaga solicitacoes"
  on public.solicitacoes_agendamento for delete to authenticated
  using (public.eh_equipe());

grant select, insert, update, delete
  on public.solicitacoes_agendamento to authenticated;
grant all on public.solicitacoes_agendamento to service_role;

-- Conferência (opcional, pode apagar depois): o perfil do gestor deve
-- aparecer com tipo_perfil = 'dev'.
-- select nome_completo, email, tipo_perfil, status_aprovacao
--   from public.perfis
--  where lower(trim(coalesce(email, ''))) = 'geovani.95.ga@gmail.com';
