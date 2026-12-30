-- Vínculo forte conta↔paciente (item 1)
-- Título para salvar a query no SQL Editor: vinculo_paciente_conta
-- Rodar inteiro, de uma vez, ANTES de aprovar (merge) o PR desta rodada.
-- Deixar salvo, não apagar: é o registro de como o vínculo nasceu.
-- Seguro rodar de novo: "if not exists" / recria função e policy com o
-- mesmo nome, sem apagar dados.
--
-- Em linguagem simples:
-- 1) Cria a "gaveta" perfis.paciente_id: cada conta de paciente aponta
--    para o seu registro em pacientes (antes a ligação era só pelo nome,
--    que mistura homônimos e não cria registro no cadastro).
-- 2) Uma conta por registro de paciente (índice único) e o registro não
--    some se o paciente for apagado (a gaveta só fica vazia).
-- 3) Função vincular_paciente_conta(): o cadastro chama ela; ela cria o
--    registro em pacientes (ou liga num pré-cadastro de nome EXATO ainda
--    sem conta) e grava o paciente_id na conta. Rodar 2x não duplica.
-- 4) Função atualizar_meu_whatsapp(): paciente corrige o próprio número;
--    só mexe no registro dele.
-- 5) Travas (RLS/grants) mínimas para isso funcionar sem abrir a tabela:
--    cada um lê/edita a própria conta; paciente lê só o próprio registro
--    (reserva temporária por nome exato só enquanto paciente_id é nulo);
--    equipe (dev ou fisioterapeuta aprovada) trabalha como hoje.
--    ATENÇÃO: policy antiga com outro nome, se existir, continua valendo
--    (policies somam). A conferência disso é o SQL
--    rls_grants_tabelas_principais, rodado por último.

-- 1) A gaveta do vínculo ---------------------------------------------------
alter table public.perfis
  add column if not exists paciente_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'perfis_paciente_id_fkey'
      and conrelid = 'public.perfis'::regclass
  ) then
    alter table public.perfis
      add constraint perfis_paciente_id_fkey
      foreign key (paciente_id) references public.pacientes(id)
      on delete set null;
  end if;
end $$;

-- Uma conta por registro de paciente (duas contas não apontam para o mesmo)
create unique index if not exists perfis_paciente_id_unico
  on public.perfis (paciente_id)
  where paciente_id is not null;

-- Busca rápida do pré-cadastro pelo nome exato no cadastro
create index if not exists pacientes_nome_lower_idx
  on public.pacientes (lower(nome_completo));

-- 2) Perguntas sim/não usadas nas travas (security definer: consultam
--    perfis por dentro, sem abrir a tabela para todo mundo) ---------------
create or replace function public.eh_dev()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.perfis
    where id = auth.uid() and tipo_perfil = 'dev'
  );
$$;
revoke all on function public.eh_dev() from public;
grant execute on function public.eh_dev() to authenticated;

create or replace function public.eh_equipe()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.perfis
    where id = auth.uid()
      and (tipo_perfil = 'dev'
        or (tipo_perfil = 'fisioterapeuta'
            and status_aprovacao = 'aprovado'))
  );
$$;
revoke all on function public.eh_equipe() from public;
grant execute on function public.eh_equipe() to authenticated;

create or replace function public.meu_paciente_id()
returns uuid
language sql
security definer
set search_path = public
stable
as $$
  select paciente_id from public.perfis where id = auth.uid();
$$;
revoke all on function public.meu_paciente_id() from public;
grant execute on function public.meu_paciente_id() to authenticated;

create or replace function public.meu_nome_perfil()
returns text
language sql
security definer
set search_path = public
stable
as $$
  select nome_completo from public.perfis where id = auth.uid();
$$;
revoke all on function public.meu_nome_perfil() from public;
grant execute on function public.meu_nome_perfil() to authenticated;

-- 3) Trava da conta: ninguém escolhe o próprio status/tipo nem aponta a
--    conta para o registro de outro paciente. Só o dev, ou as funções
--    desta rodada (que ligam a chave interna app.vinculando_paciente,
--    impossível de ligar pelo site), mudam paciente_id.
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

-- 4) Cadastro do paciente cria/vincula o registro e grava o vínculo -------
create or replace function public.vincular_paciente_conta(
  p_nome text,
  p_telefone text default null,
  p_fisioterapeuta_id uuid default null,
  p_fisioterapeuta_nome text default null,
  p_fisioterapeuta_whatsapp text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_paciente_id uuid;
  v_candidatos integer;
begin
  if v_uid is null then
    return null;
  end if;

  -- Só conta de paciente ganha vínculo; conta precisa já existir em perfis
  -- (o cadastro grava perfis antes de chamar esta função).
  select paciente_id into v_paciente_id
  from public.perfis
  where id = v_uid and tipo_perfil = 'paciente';
  if not found then
    return null;
  end if;
  if v_paciente_id is not null then
    return v_paciente_id; -- já vinculado: rodar de novo não duplica
  end if;

  -- Pré-cadastro da equipe com o mesmo nome EXATO e ainda sem conta:
  -- liga nele em vez de criar outro registro. Se houver 2+ com o mesmo
  -- nome, não adivinha: cria um registro novo para esta conta.
  select count(*) into v_candidatos
  from public.pacientes pac
  where lower(pac.nome_completo) = lower(trim(p_nome))
    and not exists (
      select 1 from public.perfis pf where pf.paciente_id = pac.id
    );

  if v_candidatos = 1 then
    select pac.id into v_paciente_id
    from public.pacientes pac
    where lower(pac.nome_completo) = lower(trim(p_nome))
      and not exists (
        select 1 from public.perfis pf where pf.paciente_id = pac.id
      );
    update public.pacientes
    set telefone = coalesce(nullif(trim(p_telefone), ''), telefone),
        fisioterapeuta_id = coalesce(p_fisioterapeuta_id, fisioterapeuta_id),
        fisioterapeuta_nome = coalesce(p_fisioterapeuta_nome, fisioterapeuta_nome),
        fisioterapeuta_whatsapp = coalesce(p_fisioterapeuta_whatsapp, fisioterapeuta_whatsapp)
    where id = v_paciente_id;
  else
    insert into public.pacientes (
      nome_completo, telefone, tipo_atendimento, endereco,
      valor_sessao, ativo, observacoes,
      fisioterapeuta_id, fisioterapeuta_nome, fisioterapeuta_whatsapp
    ) values (
      trim(p_nome),
      nullif(trim(p_telefone), ''),
      'clinica',
      null,
      120,
      true,
      'Cadastro feito pelo paciente no site — conferir valor da sessão e tipo de atendimento',
      p_fisioterapeuta_id,
      p_fisioterapeuta_nome,
      p_fisioterapeuta_whatsapp
    )
    returning id into v_paciente_id;
  end if;

  perform set_config('app.vinculando_paciente', 'on', true);
  update public.perfis
  set paciente_id = v_paciente_id,
      fisioterapeuta_id = coalesce(p_fisioterapeuta_id, fisioterapeuta_id)
  where id = v_uid;

  return v_paciente_id;
end;
$$;
revoke all on function public.vincular_paciente_conta(text, text, uuid, text, text) from public;
grant execute on function public.vincular_paciente_conta(text, text, uuid, text, text) to authenticated;

-- 5) Paciente corrige o próprio WhatsApp -----------------------------------
-- p_telefone: só dígitos, DDD + 9 + 8 números (a tela já valida; aqui
-- valida de novo). Atualiza pacientes.telefone e perfis.telefone juntos.
create or replace function public.atualizar_meu_whatsapp(p_telefone text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_paciente_id uuid;
  v_nome text;
  v_formatado text;
  v_candidatos integer;
begin
  if v_uid is null or p_telefone !~ '^[1-9][0-9]9[0-9]{8}$' then
    return false;
  end if;
  v_formatado := '(' || substr(p_telefone, 1, 2) || ') ' ||
                 substr(p_telefone, 3, 1) || ' ' ||
                 substr(p_telefone, 4, 4) || '-' ||
                 substr(p_telefone, 8, 4);

  select paciente_id, nome_completo into v_paciente_id, v_nome
  from public.perfis
  where id = v_uid and tipo_perfil = 'paciente';
  if not found then
    return false;
  end if;

  if v_paciente_id is null then
    -- Conta antiga sem vínculo: só aceita nome exato único (reserva
    -- temporária). Não grava vínculo aqui; quem vincula é o cadastro
    -- ou a equipe.
    select count(*) into v_candidatos
    from public.pacientes
    where lower(nome_completo) = lower(trim(v_nome));
    if v_candidatos <> 1 then
      return false;
    end if;
    select id into v_paciente_id
    from public.pacientes
    where lower(nome_completo) = lower(trim(v_nome));
  end if;

  update public.pacientes set telefone = v_formatado where id = v_paciente_id;
  update public.perfis set telefone = v_formatado where id = v_uid;
  return true;
end;
$$;
revoke all on function public.atualizar_meu_whatsapp(text) from public;
grant execute on function public.atualizar_meu_whatsapp(text) to authenticated;

-- 6) Travas mínimas (RLS + grants) -----------------------------------------
alter table public.perfis enable row level security;
alter table public.pacientes enable row level security;

-- perfis: cada um lê a própria conta; fisioterapeuta aprovada é visível
-- para quem está logado (nome/telefone/CREFITO nos selects e no contato
-- do paciente). E-mail não é liberado por coluna (ver grants abaixo).
drop policy if exists "le a propria conta" on public.perfis;
create policy "le a propria conta"
  on public.perfis for select to authenticated
  using (
    id = auth.uid()
    or (tipo_perfil = 'fisioterapeuta' and status_aprovacao = 'aprovado')
    or public.eh_dev()
  );

drop policy if exists "cria a propria conta" on public.perfis;
create policy "cria a propria conta"
  on public.perfis for insert to authenticated
  with check (id = auth.uid());

drop policy if exists "edita a propria conta" on public.perfis;
create policy "edita a propria conta"
  on public.perfis for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- pacientes: equipe trabalha; paciente lê só o próprio registro.
-- Reserva temporária: conta antiga sem vínculo lê o registro de nome
-- exato igual ao da conta (a tela só usa se for único). Apagar esta
-- reserva quando toda conta de paciente tiver paciente_id.
drop policy if exists "equipe le pacientes" on public.pacientes;
create policy "equipe le pacientes"
  on public.pacientes for select to authenticated
  using (public.eh_equipe());

drop policy if exists "paciente le o proprio registro" on public.pacientes;
create policy "paciente le o proprio registro"
  on public.pacientes for select to authenticated
  using (
    id = public.meu_paciente_id()
    or (
      public.meu_paciente_id() is null
      and lower(nome_completo) = lower(trim(public.meu_nome_perfil()))
    )
  );

drop policy if exists "equipe cria pacientes" on public.pacientes;
create policy "equipe cria pacientes"
  on public.pacientes for insert to authenticated
  with check (public.eh_equipe());

drop policy if exists "equipe edita pacientes" on public.pacientes;
create policy "equipe edita pacientes"
  on public.pacientes for update to authenticated
  using (public.eh_equipe())
  with check (public.eh_equipe());

-- Grants: sem grant a trava nem é consultada (lição de 28/12/2026).
-- perfis por coluna: e-mail só entra no cadastro, não sai em leitura.
grant select (id, nome_completo, tipo_perfil, crefito, telefone,
              fisioterapeuta_id, status_aprovacao, paciente_id)
  on public.perfis to authenticated;
grant insert (id, email, nome_completo, tipo_perfil, crefito, telefone,
              fisioterapeuta_id, status_aprovacao, paciente_id)
  on public.perfis to authenticated;
-- email entra no update porque o cadastro usa upsert (grava ou atualiza);
-- ele não entra no select, então não dá para ler e-mail de ninguém.
grant update (email, nome_completo, tipo_perfil, crefito, telefone,
              fisioterapeuta_id, status_aprovacao, paciente_id)
  on public.perfis to authenticated;
grant all on public.perfis to service_role;

grant select, insert, update on public.pacientes to authenticated;
grant all on public.pacientes to service_role;
