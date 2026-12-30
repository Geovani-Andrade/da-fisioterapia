-- Pedido de troca de fisioterapeuta (item 10)
-- Título para salvar a query no SQL Editor: pedidos_troca_fisioterapeuta
-- Rodar inteiro, de uma vez, DEPOIS de vinculo_paciente_conta e ANTES de
-- aprovar (merge) o PR desta rodada. Deixar salvo, não apagar.
-- Seguro rodar de novo: "if not exists" / recria função e policy com o
-- mesmo nome, sem apagar dados.
--
-- Em linguagem simples: o paciente pede a troca na área dele (Meu
-- cadastro), mas NÃO troca direto. O pedido cai nesta tabela como
-- "pendente" e aparece para a equipe na tela WhatsApp, junto das
-- solicitações de horário. Só quando a equipe aprova é que a
-- fisioterapeuta responsável muda no cadastro do paciente e na conta
-- dele. Nada é apagado: atendimentos antigos e pedidos antigos ficam
-- como histórico.
--
-- Depende de vinculo_paciente_conta (eh_equipe, meu_paciente_id).

create table if not exists public.pedidos_troca_fisioterapeuta (
  id uuid primary key default gen_random_uuid(),
  solicitante_id uuid not null default auth.uid(),
  paciente_id uuid references public.pacientes(id) on delete set null,
  paciente_nome text not null,
  paciente_telefone text,
  fisioterapeuta_atual_id uuid,
  fisioterapeuta_atual_nome text,
  fisioterapeuta_desejada_id uuid not null,
  fisioterapeuta_desejada_nome text not null,
  motivo text,
  status text not null default 'pendente'
    check (status in ('pendente', 'aprovado', 'recusado')),
  observacao_equipe text,
  criado_em timestamptz not null default now(),
  decidido_em timestamptz
);

-- Um pedido pendente por paciente logado (tocar 2x não duplica a fila)
create unique index if not exists pedidos_troca_pendente_unico
  on public.pedidos_troca_fisioterapeuta (solicitante_id)
  where status = 'pendente';

create index if not exists pedidos_troca_status_idx
  on public.pedidos_troca_fisioterapeuta (status, criado_em);

alter table public.pedidos_troca_fisioterapeuta enable row level security;

-- Paciente cria o próprio pedido, já como pendente, e sem apontar para
-- o registro de outro paciente (paciente_id é o dele ou nulo, quando a
-- conta antiga ainda não tem vínculo).
drop policy if exists "paciente cria pedido de troca"
  on public.pedidos_troca_fisioterapeuta;
create policy "paciente cria pedido de troca"
  on public.pedidos_troca_fisioterapeuta for insert to authenticated
  with check (
    auth.uid() = solicitante_id
    and status = 'pendente'
    and (paciente_id is null or paciente_id = public.meu_paciente_id())
  );

drop policy if exists "paciente ve os proprios pedidos de troca"
  on public.pedidos_troca_fisioterapeuta;
create policy "paciente ve os proprios pedidos de troca"
  on public.pedidos_troca_fisioterapeuta for select to authenticated
  using (auth.uid() = solicitante_id);

drop policy if exists "equipe ve pedidos de troca"
  on public.pedidos_troca_fisioterapeuta;
create policy "equipe ve pedidos de troca"
  on public.pedidos_troca_fisioterapeuta for select to authenticated
  using (public.eh_equipe());

-- Sem policy de update/delete para o site: quem decide é a função
-- abaixo, que confere se é equipe e faz a troca inteira de uma vez.

grant select, insert on public.pedidos_troca_fisioterapeuta to authenticated;
grant all on public.pedidos_troca_fisioterapeuta to service_role;

-- Decisão da equipe ---------------------------------------------------------
-- Aprovar: muda a fisioterapeuta no registro do paciente e na conta
-- dele, anota a troca nas observações do paciente (histórico) e fecha o
-- pedido como aprovado. Recusar: só fecha o pedido. Pedido já decidido
-- não muda de novo.
create or replace function public.decidir_troca_fisioterapeuta(
  p_id uuid,
  p_decisao text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos_troca_fisioterapeuta%rowtype;
  v_paciente_id uuid;
  v_whatsapp text;
begin
  if not public.eh_equipe() then
    return false;
  end if;
  if p_decisao not in ('aprovado', 'recusado') then
    return false;
  end if;

  select * into v_pedido
  from public.pedidos_troca_fisioterapeuta
  where id = p_id and status = 'pendente'
  for update;
  if not found then
    return false;
  end if;

  if p_decisao = 'aprovado' then
    -- Registro do paciente: pelo vínculo do pedido, ou pelo vínculo da
    -- conta de quem pediu (pedido de conta antiga pode vir sem id).
    v_paciente_id := v_pedido.paciente_id;
    if v_paciente_id is null then
      select paciente_id into v_paciente_id
      from public.perfis
      where id = v_pedido.solicitante_id;
    end if;

    select telefone into v_whatsapp
    from public.perfis
    where id = v_pedido.fisioterapeuta_desejada_id
      and tipo_perfil = 'fisioterapeuta'
      and status_aprovacao = 'aprovado';
    if not found then
      return false; -- fisioterapeuta desejada não está aprovada
    end if;

    if v_paciente_id is not null then
      update public.pacientes
      set fisioterapeuta_id = v_pedido.fisioterapeuta_desejada_id,
          fisioterapeuta_nome = v_pedido.fisioterapeuta_desejada_nome,
          fisioterapeuta_whatsapp = v_whatsapp,
          observacoes = trim(both ' •' from
            coalesce(observacoes, '') || ' • Troca de fisioterapeuta aprovada em ' ||
            to_char(now(), 'DD/MM/YYYY') || ': ' ||
            coalesce(v_pedido.fisioterapeuta_atual_nome, 'sem fisioterapeuta') ||
            ' → ' || v_pedido.fisioterapeuta_desejada_nome)
      where id = v_paciente_id;
    end if;

    update public.perfis
    set fisioterapeuta_id = v_pedido.fisioterapeuta_desejada_id
    where id = v_pedido.solicitante_id;
  end if;

  update public.pedidos_troca_fisioterapeuta
  set status = p_decisao,
      decidido_em = now()
  where id = p_id;

  return true;
end;
$$;
revoke all on function public.decidir_troca_fisioterapeuta(uuid, text) from public;
grant execute on function public.decidir_troca_fisioterapeuta(uuid, text) to authenticated;
