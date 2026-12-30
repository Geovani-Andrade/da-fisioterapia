-- Aprovação de cadastro de fisioterapeuta.
-- Título no SQL Editor: aprovacao_fisioterapeutas
-- Rodar inteiro de uma vez, deixar salvo, não apagar.
-- Conta de fisioterapeuta nasce pendente e só entra após aprovação do dev
-- (Geovani). Contas existentes ficam aprovadas (backfill), ninguém cai em
-- pendência retroativamente.

-- 1) Coluna de status (nasce nula para todo mundo)
alter table public.perfis
  add column if not exists status_aprovacao text;

-- 2) Backfill: quem já existe fica aprovado
update public.perfis
set status_aprovacao = 'aprovado'
where status_aprovacao is null;

-- 3) Padrão pendente + valores permitidos
alter table public.perfis
  alter column status_aprovacao set default 'pendente';
alter table public.perfis
  alter column status_aprovacao set not null;
alter table public.perfis
  drop constraint if exists perfis_status_aprovacao_check;
alter table public.perfis
  add constraint perfis_status_aprovacao_check
  check (status_aprovacao in ('pendente', 'aprovado', 'recusado'));

-- 4) Quem é dev (gestor) no banco
create or replace function public.eh_dev()
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.perfis
    where id = auth.uid() and tipo_perfil = 'dev'
  );
$$;
revoke all on function public.eh_dev() from public;
grant execute on function public.eh_dev() to authenticated;

-- 5) Trava anti-autoaprovação: quem não é dev não escolhe o próprio status
--    nem muda o próprio tipo de perfil (nem o paciente_id do vínculo;
--    ver vinculo_paciente_conta.sql). ATENÇÃO: rodar este SQL antes de
--    vinculo_paciente_conta quebra, porque a trava cita paciente_id.
create or replace function public.proteger_status_perfil()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.eh_dev() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.tipo_perfil = 'fisioterapeuta' then
      new.status_aprovacao := 'pendente';
    else
      new.status_aprovacao := 'aprovado';
    end if;
    -- Vínculo forte (rodada estrutural): só as funções do vínculo,
    -- com a chave interna ligada, gravam paciente_id.
    if coalesce(current_setting('app.vinculando_paciente', true), '') <> 'on' then
      new.paciente_id := null;
    end if;
  elsif tg_op = 'UPDATE' then
    new.status_aprovacao := old.status_aprovacao;
    new.tipo_perfil := old.tipo_perfil;
    if coalesce(current_setting('app.vinculando_paciente', true), '') <> 'on' then
      new.paciente_id := old.paciente_id;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists proteger_status_perfil on public.perfis;
create trigger proteger_status_perfil
  before insert or update on public.perfis
  for each row execute function public.proteger_status_perfil();

-- 6) Lista pública de fisios: só aprovadas
create or replace function public.listar_fisioterapeutas()
returns table (id uuid, nome_completo text, telefone text)
language sql
security definer
set search_path = public
as $$
  select p.id, p.nome_completo, p.telefone
  from public.perfis p
  where p.tipo_perfil = 'fisioterapeuta'
    and p.status_aprovacao = 'aprovado'
  order by p.nome_completo;
$$;
revoke all on function public.listar_fisioterapeutas() from public;
grant execute on function public.listar_fisioterapeutas() to authenticated;
grant execute on function public.listar_fisioterapeutas() to anon;

-- 7) Equipe nas policies (pedidos de nota): fisio só se aprovada
create or replace function public.eh_equipe()
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.perfis
    where id = auth.uid()
      and (tipo_perfil = 'dev'
        or (tipo_perfil = 'fisioterapeuta' and status_aprovacao = 'aprovado'))
  );
$$;
revoke all on function public.eh_equipe() from public;
grant execute on function public.eh_equipe() to authenticated;

-- 8) Fila do dev: fisios aguardando aprovação
create or replace function public.listar_fisios_pendentes()
returns table (id uuid, nome_completo text, email text, telefone text, crefito text)
language sql
security definer
set search_path = public
as $$
  select p.id, p.nome_completo, p.email, p.telefone, p.crefito
  from public.perfis p
  where public.eh_dev()
    and p.tipo_perfil = 'fisioterapeuta'
    and p.status_aprovacao = 'pendente'
  order by p.nome_completo;
$$;
revoke all on function public.listar_fisios_pendentes() from public;
grant execute on function public.listar_fisios_pendentes() to authenticated;

-- 9) Decisão do dev: aprovar ou recusar
create or replace function public.decidir_fisio(p_id uuid, p_decisao text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  afetadas integer;
begin
  if not public.eh_dev() then
    return false;
  end if;
  if p_decisao not in ('aprovado', 'recusado') then
    return false;
  end if;
  update public.perfis
  set status_aprovacao = p_decisao
  where id = p_id and tipo_perfil = 'fisioterapeuta';
  get diagnostics afetadas = row_count;
  return afetadas > 0;
end;
$$;
revoke all on function public.decidir_fisio(uuid, text) from public;
grant execute on function public.decidir_fisio(uuid, text) to authenticated;
