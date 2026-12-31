-- Endereço do paciente em partes separadas (31/12/2026)
-- Título para salvar no SQL Editor: endereco_paciente (deixar salvo)
--
-- O que faz, em linguagem simples:
-- 1) Cria as gavetas cidade, bairro, rua, numero e ponto_referencia em
--    pacientes. O campo antigo `endereco` (texto único) NÃO é apagado:
--    ele passa a guardar o endereço montado, para nada quebrar.
-- 2) Cria a função atualizar_meu_endereco(): o paciente corrige o
--    próprio endereço em "Meu cadastro", mexendo só no registro dele
--    (mesma trava do atualizar_meu_whatsapp).
-- Pode rodar mais de uma vez sem estragar nada (idempotente).
-- Rodar ANTES de publicar o código novo.

-- 1) Gavetas novas ---------------------------------------------------------
alter table public.pacientes
  add column if not exists cidade text,
  add column if not exists bairro text,
  add column if not exists rua text,
  add column if not exists numero text,
  add column if not exists ponto_referencia text;

-- 2) Paciente corrige o próprio endereço -----------------------------------
create or replace function public.atualizar_meu_endereco(
  p_cidade text,
  p_bairro text,
  p_rua text,
  p_numero text,
  p_ponto_referencia text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_paciente_id uuid;
  v_nome text;
  v_candidatos integer;
  v_montado text;
begin
  if v_uid is null then
    return false;
  end if;

  -- Essenciais obrigatórios (referência é opcional)
  if coalesce(trim(p_cidade), '') = ''
     or coalesce(trim(p_bairro), '') = ''
     or coalesce(trim(p_rua), '') = ''
     or coalesce(trim(p_numero), '') = '' then
    return false;
  end if;

  -- Quem é o paciente: vínculo forte primeiro
  select paciente_id, nome_completo
    into v_paciente_id, v_nome
    from public.perfis
   where id = v_uid and tipo_perfil = 'paciente';
  if not found then
    return false;
  end if;

  -- Reserva temporária por nome exato único, só sem vínculo
  if v_paciente_id is null and coalesce(trim(v_nome), '') <> '' then
    select count(*) into v_candidatos
      from public.pacientes
     where lower(nome_completo) = lower(trim(v_nome));
    if v_candidatos = 1 then
      select id into v_paciente_id
        from public.pacientes
       where lower(nome_completo) = lower(trim(v_nome));
    end if;
  end if;

  if v_paciente_id is null then
    return false;
  end if;

  -- Endereço montado no campo antigo, para compatibilidade
  v_montado := trim(p_rua) || ', ' || trim(p_numero)
               || ' - ' || trim(p_bairro)
               || ' - ' || trim(p_cidade);
  if coalesce(trim(p_ponto_referencia), '') <> '' then
    v_montado := v_montado || ' (ref.: ' || trim(p_ponto_referencia) || ')';
  end if;

  update public.pacientes
     set cidade = trim(p_cidade),
         bairro = trim(p_bairro),
         rua = trim(p_rua),
         numero = trim(p_numero),
         ponto_referencia = nullif(trim(p_ponto_referencia), ''),
         endereco = v_montado
   where id = v_paciente_id;

  return found;
end;
$$;

revoke all on function public.atualizar_meu_endereco(text, text, text, text, text)
  from public, anon;
grant execute on function public.atualizar_meu_endereco(text, text, text, text, text)
  to authenticated;

-- Conferência (opcional, pode apagar depois): deve listar as 5 colunas novas
-- select column_name from information_schema.columns
--  where table_schema = 'public' and table_name = 'pacientes'
--    and column_name in ('cidade','bairro','rua','numero','ponto_referencia');

-- 3) Local da sessão: clínica ou domicílio (31/12/2026) ------------------
-- O local é escolha de CADA sessão. pacientes.tipo_atendimento vira só
-- a preferência (pré-seleciona); atendimentos.tipo_atendimento guarda o
-- local daquela sessão; a solicitação do paciente também guarda a
-- escolha dele, e a aprovação usa esse local.
alter table public.pacientes
  add column if not exists tipo_atendimento text not null default 'clinica';
alter table public.atendimentos
  add column if not exists tipo_atendimento text not null default 'clinica';
alter table public.solicitacoes_agendamento
  add column if not exists tipo_atendimento text not null default 'clinica';

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'solicitacoes_tipo_atendimento_check'
  ) then
    alter table public.solicitacoes_agendamento
      add constraint solicitacoes_tipo_atendimento_check
      check (tipo_atendimento in ('clinica', 'domiciliar'));
  end if;
end $$;

-- Paciente grava a própria preferência de local (mesma trava do endereço)
create or replace function public.atualizar_minha_preferencia_local(
  p_tipo_atendimento text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_paciente_id uuid;
  v_nome text;
  v_candidatos integer;
begin
  if v_uid is null or p_tipo_atendimento not in ('clinica', 'domiciliar') then
    return false;
  end if;

  select paciente_id, nome_completo
    into v_paciente_id, v_nome
    from public.perfis
   where id = v_uid and tipo_perfil = 'paciente';
  if not found then
    return false;
  end if;

  if v_paciente_id is null and coalesce(trim(v_nome), '') <> '' then
    select count(*) into v_candidatos
      from public.pacientes
     where lower(nome_completo) = lower(trim(v_nome));
    if v_candidatos = 1 then
      select id into v_paciente_id
        from public.pacientes
       where lower(nome_completo) = lower(trim(v_nome));
    end if;
  end if;

  if v_paciente_id is null then
    return false;
  end if;

  update public.pacientes
     set tipo_atendimento = p_tipo_atendimento
   where id = v_paciente_id;

  return found;
end;
$$;

revoke all on function public.atualizar_minha_preferencia_local(text)
  from public, anon;
grant execute on function public.atualizar_minha_preferencia_local(text)
  to authenticated;
