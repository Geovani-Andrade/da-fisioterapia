-- Perfil público das fisioterapeutas.
-- Título no SQL Editor: perfil_publico_fisio
-- Rodar inteiro de uma vez, deixar salvo, não apagar.
-- Cada fisio aprovada edita só o próprio perfil; o público só enxerga
-- quem publicou, pela função listar_perfis_publicos().

create table if not exists public.perfil_publico_fisio (
  fisio_id uuid primary key,
  chamada text,
  bio text,
  especialidades text,
  cidade text,
  anos_experiencia int,
  formacao text,
  locais_trabalho text,
  foto_url text,
  exibir_whatsapp boolean not null default false,
  publicado boolean not null default false,
  atualizado_em timestamptz not null default now()
);

alter table public.perfil_publico_fisio enable row level security;

grant select, insert, update on public.perfil_publico_fisio to authenticated;
grant all on public.perfil_publico_fisio to service_role;

-- Fisio aprovada lê/edita só a própria linha
drop policy if exists "fisio le proprio perfil publico" on public.perfil_publico_fisio;
create policy "fisio le proprio perfil publico"
  on public.perfil_publico_fisio for select to authenticated
  using (auth.uid() = fisio_id or public.eh_dev());

drop policy if exists "fisio cria proprio perfil publico" on public.perfil_publico_fisio;
create policy "fisio cria proprio perfil publico"
  on public.perfil_publico_fisio for insert to authenticated
  with check (
    auth.uid() = fisio_id
    and exists (
      select 1 from public.perfis
      where id = auth.uid()
        and tipo_perfil = 'fisioterapeuta'
        and status_aprovacao = 'aprovado'
    )
  );

drop policy if exists "fisio edita proprio perfil publico" on public.perfil_publico_fisio;
create policy "fisio edita proprio perfil publico"
  on public.perfil_publico_fisio for update to authenticated
  using (auth.uid() = fisio_id)
  with check (auth.uid() = fisio_id);

-- Lista pública: só fisio aprovada com perfil publicado.
-- Telefone só sai se ela marcou exibir_whatsapp.
create or replace function public.listar_perfis_publicos()
returns table (
  fisio_id uuid, nome text, crefito text, telefone text,
  chamada text, bio text, especialidades text, cidade text,
  anos_experiencia int, formacao text, locais_trabalho text, foto_url text
)
language sql
security definer
set search_path = public
as $$
  select p.id, p.nome_completo, p.crefito,
         case when pp.exibir_whatsapp then p.telefone else null end,
         pp.chamada, pp.bio, pp.especialidades, pp.cidade,
         pp.anos_experiencia, pp.formacao, pp.locais_trabalho, pp.foto_url
  from public.perfil_publico_fisio pp
  join public.perfis p on p.id = pp.fisio_id
  where pp.publicado = true
    and p.tipo_perfil = 'fisioterapeuta'
    and p.status_aprovacao = 'aprovado'
  order by p.nome_completo;
$$;
revoke all on function public.listar_perfis_publicos() from public;
grant execute on function public.listar_perfis_publicos() to anon;
grant execute on function public.listar_perfis_publicos() to authenticated;
