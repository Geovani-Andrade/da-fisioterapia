-- Pedidos de nota fiscal feitos pelo paciente (Fase A, 28/12/2026)
-- (eh_equipe atualizada na rodada estrutural: fisioterapeuta só conta
--  como equipe se aprovada; rodar de novo não desfaz a trava.)
-- Rodar no SQL Editor do Supabase. Seguro rodar de novo: usa "if not exists"
-- e recria as policies com os mesmos nomes.

create table if not exists public.pedidos_nota_fiscal (
  id uuid primary key default gen_random_uuid(),
  solicitante_id uuid not null default auth.uid(),
  paciente_id uuid references public.pacientes(id) on delete set null,
  paciente_nome text not null,
  cpf_cnpj text not null,
  endereco text,
  mes_referencia date not null,
  quantidade_sessoes integer,
  valor numeric(12,2),
  status text not null default 'pendente'
    check (status in ('pendente','enviado_contador','emitida','recusado')),
  observacao text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Um pedido pendente por paciente logado e mês (evita duplicar ao tocar 2x)
create unique index if not exists pedidos_nota_pendente_unico
  on public.pedidos_nota_fiscal (solicitante_id, mes_referencia)
  where status = 'pendente';

alter table public.pedidos_nota_fiscal enable row level security;

drop policy if exists "paciente cria o proprio pedido" on public.pedidos_nota_fiscal;
create policy "paciente cria o proprio pedido"
  on public.pedidos_nota_fiscal for insert
  to authenticated
  with check (auth.uid() = solicitante_id);

drop policy if exists "paciente ve os proprios pedidos" on public.pedidos_nota_fiscal;
create policy "paciente ve os proprios pedidos"
  on public.pedidos_nota_fiscal for select
  to authenticated
  using (auth.uid() = solicitante_id);

-- Função auxiliar: a trava consulta "perfis" por dentro, sem precisar
-- abrir a tabela perfis para todo mundo (security definer).
create or replace function public.eh_equipe()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.perfis p
    where p.id = auth.uid()
      and (p.tipo_perfil = 'dev'
        or (p.tipo_perfil = 'fisioterapeuta'
            and p.status_aprovacao = 'aprovado'))
  );
$$;

revoke all on function public.eh_equipe() from public;
grant execute on function public.eh_equipe() to authenticated;

drop policy if exists "equipe ve todos os pedidos" on public.pedidos_nota_fiscal;
create policy "equipe ve todos os pedidos"
  on public.pedidos_nota_fiscal for select
  to authenticated
  using (public.eh_equipe());

drop policy if exists "equipe atualiza pedidos" on public.pedidos_nota_fiscal;
create policy "equipe atualiza pedidos"
  on public.pedidos_nota_fiscal for update
  to authenticated
  using (public.eh_equipe())
  with check (public.eh_equipe());

-- Permissões de acesso à tabela (as policies acima decidem QUAIS linhas)
grant select, insert, update on public.pedidos_nota_fiscal to authenticated;
grant all on public.pedidos_nota_fiscal to service_role;
