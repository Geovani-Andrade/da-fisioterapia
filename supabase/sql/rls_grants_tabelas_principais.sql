-- RLS e grants das tabelas principais, versionados (item 7)
-- Título para salvar a query no SQL Editor: rls_grants_tabelas_principais
--
-- ⚠️ NÃO RODAR SEM CONFERIR ANTES NO PAINEL. Este é o SQL mais delicado
-- da rodada: ele mexe nas travas de todas as tabelas que o site usa.
-- Rodar por ÚLTIMO, depois de vinculo_paciente_conta e de
-- pedidos_troca_fisioterapeuta, e de preferência com o site em horário
-- calmo. Deixar salvo, não apagar. Seguro rodar de novo (recria as
-- policies com os mesmos nomes e reaplica os mesmos grants).
--
-- POR QUE CONFERIR ANTES: as travas de hoje foram criadas em parte
-- direto no painel e não estão todas no repositório. Este script
-- (re)cria as policies ESPERADAS pelo código, com os nomes abaixo, e
-- reaplica grants estreitos (só o que o código usa). Ele NÃO apaga
-- policy com outro nome: se hoje existe uma policy ampla (ex.: usando
-- "true", liberando todo mundo), ela continua valendo depois deste
-- script, porque policies somam (basta uma liberar). Apagar policy
-- desconhecida sem olhar poderia quebrar o site; deixar policy ampla
-- sem olhar deixa a porta aberta. Por isso a conferência é sua, com
-- calma, antes de rodar.
--
-- COMO CONFERIR (antes de rodar este script):
-- 1) No Supabase: Authentication > Policies (ou Table Editor > cada
--    tabela > RLS policies). Anote as policies de: perfis, pacientes,
--    atendimentos, solicitacoes_agendamento, horarios_bloqueados,
--    mural_posts, newsletter_inscritos, notas_fiscais,
--    pedidos_nota_fiscal, perfil_publico_fisio, pedidos_troca_fisioterapeuta.
-- 2) Ou rode esta consulta solta no SQL Editor (não salvar por cima de
--    query com nome; pode apagar depois):
--      select tablename, policyname, cmd, roles, qual, with_check
--      from pg_policies where schemaname = 'public'
--      order by tablename, policyname;
--    Procure "qual = true" ou policy para anon em tabela de paciente:
--    isso é porta aberta. Se achar, me mostre antes de apagar.
-- 3) Grants de hoje:
--      select table_name, grantee, privilege_type
--      from information_schema.role_table_grants
--      where table_schema = 'public'
--        and grantee in ('anon', 'authenticated')
--      order by table_name, grantee, privilege_type;
-- 4) Depois de rodar este script, testar logado como: paciente,
--    fisioterapeuta (Debora) e dev (Geovani), e deslogado (página de
--    entrada + mural). Se alguma tela der "permission denied", me
--    mostre a mensagem: é grant/policy faltando, não dado perdido.
--
-- O QUE ESTE SCRIPT FAZ, em linguagem simples:
-- - Liga a trava (RLS) nas tabelas principais.
-- - Recria as policies esperadas: equipe (dev ou fisioterapeuta
--   aprovada) trabalha nas tabelas da clínica; paciente só enxerga o
--   próprio registro/atendimentos/pedidos (pelo vínculo forte
--   perfis.paciente_id; nome exato só como reserva enquanto o vínculo
--   estiver nulo); público deslogado só vê mural aprovado para todos,
--   perfis públicos publicados (pela função própria) e pode se
--   inscrever na newsletter. Nada de acesso amplo novo.
-- - Reaplica grants estreitos: tira o grant geral de anon/authenticated
--   de cada tabela e devolve só as operações que o código usa.
--   service_role (robôs/Edge Functions) continua com acesso total.
-- - Não mexe no bucket de fotos do mural (storage): conferir as
--   policies dele no painel, em Storage > mural-fotos.

-- Perguntas sim/não das travas (iguais às dos SQLs anteriores) --------------
create or replace function public.eh_dev()
returns boolean
language sql security definer set search_path = public stable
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
language sql security definer set search_path = public stable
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
language sql security definer set search_path = public stable
as $$
  select paciente_id from public.perfis where id = auth.uid();
$$;
revoke all on function public.meu_paciente_id() from public;
grant execute on function public.meu_paciente_id() to authenticated;

create or replace function public.meu_nome_perfil()
returns text
language sql security definer set search_path = public stable
as $$
  select nome_completo from public.perfis where id = auth.uid();
$$;
revoke all on function public.meu_nome_perfil() from public;
grant execute on function public.meu_nome_perfil() to authenticated;

create or replace function public.minha_fisio_id()
returns uuid
language sql security definer set search_path = public stable
as $$
  select fisioterapeuta_id from public.perfis where id = auth.uid();
$$;
revoke all on function public.minha_fisio_id() from public;
grant execute on function public.minha_fisio_id() to authenticated;

-- Lista estreita de fisioterapeutas aprovadas (selects do site) -------------
create or replace function public.listar_fisioterapeutas()
returns table (id uuid, nome_completo text, telefone text)
language sql security definer set search_path = public stable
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

-- perfis ----------------------------------------------------------------------
alter table public.perfis enable row level security;
revoke all on public.perfis from anon, authenticated;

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

-- Por coluna: e-mail grava no cadastro, mas não sai em leitura.
grant select (id, nome_completo, tipo_perfil, crefito, telefone,
              fisioterapeuta_id, status_aprovacao, paciente_id)
  on public.perfis to authenticated;
grant insert (id, email, nome_completo, tipo_perfil, crefito, telefone,
              fisioterapeuta_id, status_aprovacao, paciente_id)
  on public.perfis to authenticated;
grant update (email, nome_completo, tipo_perfil, crefito, telefone,
              fisioterapeuta_id, status_aprovacao, paciente_id)
  on public.perfis to authenticated;
grant all on public.perfis to service_role;

-- pacientes -------------------------------------------------------------------
alter table public.pacientes enable row level security;
revoke all on public.pacientes from anon, authenticated;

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

grant select, insert, update on public.pacientes to authenticated;
grant all on public.pacientes to service_role;

-- atendimentos ------------------------------------------------------------------
alter table public.atendimentos enable row level security;
revoke all on public.atendimentos from anon, authenticated;

drop policy if exists "equipe le atendimentos" on public.atendimentos;
create policy "equipe le atendimentos"
  on public.atendimentos for select to authenticated
  using (public.eh_equipe());

drop policy if exists "paciente le os proprios atendimentos" on public.atendimentos;
create policy "paciente le os proprios atendimentos"
  on public.atendimentos for select to authenticated
  using (
    paciente_id = public.meu_paciente_id()
    or (
      public.meu_paciente_id() is null
      and exists (
        select 1 from public.pacientes pac
        where pac.id = atendimentos.paciente_id
          and lower(pac.nome_completo) = lower(trim(public.meu_nome_perfil()))
      )
    )
  );

drop policy if exists "equipe cria atendimentos" on public.atendimentos;
create policy "equipe cria atendimentos"
  on public.atendimentos for insert to authenticated
  with check (public.eh_equipe());

drop policy if exists "equipe edita atendimentos" on public.atendimentos;
create policy "equipe edita atendimentos"
  on public.atendimentos for update to authenticated
  using (public.eh_equipe())
  with check (public.eh_equipe());

grant select, insert, update on public.atendimentos to authenticated;
grant all on public.atendimentos to service_role;

-- solicitacoes_agendamento -------------------------------------------------------
alter table public.solicitacoes_agendamento enable row level security;
revoke all on public.solicitacoes_agendamento from anon, authenticated;

drop policy if exists "equipe le solicitacoes" on public.solicitacoes_agendamento;
create policy "equipe le solicitacoes"
  on public.solicitacoes_agendamento for select to authenticated
  using (public.eh_equipe());

drop policy if exists "paciente le as proprias solicitacoes" on public.solicitacoes_agendamento;
create policy "paciente le as proprias solicitacoes"
  on public.solicitacoes_agendamento for select to authenticated
  using (paciente_id = public.meu_paciente_id());

drop policy if exists "paciente pede horario" on public.solicitacoes_agendamento;
create policy "paciente pede horario"
  on public.solicitacoes_agendamento for insert to authenticated
  with check (
    status = 'pendente'
    and (paciente_id is null or paciente_id = public.meu_paciente_id())
  );

drop policy if exists "equipe decide solicitacoes" on public.solicitacoes_agendamento;
create policy "equipe decide solicitacoes"
  on public.solicitacoes_agendamento for update to authenticated
  using (public.eh_equipe())
  with check (public.eh_equipe());

grant select, insert, update on public.solicitacoes_agendamento to authenticated;
grant all on public.solicitacoes_agendamento to service_role;

-- horarios_bloqueados --------------------------------------------------------------
-- Só horários (sem dado de paciente): quem está logado lê para ver as
-- vagas; só a equipe bloqueia/libera.
alter table public.horarios_bloqueados enable row level security;
revoke all on public.horarios_bloqueados from anon, authenticated;

drop policy if exists "logado le bloqueios" on public.horarios_bloqueados;
create policy "logado le bloqueios"
  on public.horarios_bloqueados for select to authenticated
  using (true);

drop policy if exists "equipe bloqueia horario" on public.horarios_bloqueados;
create policy "equipe bloqueia horario"
  on public.horarios_bloqueados for insert to authenticated
  with check (public.eh_equipe());

drop policy if exists "equipe libera horario" on public.horarios_bloqueados;
create policy "equipe libera horario"
  on public.horarios_bloqueados for delete to authenticated
  using (public.eh_equipe());

grant select, insert, delete on public.horarios_bloqueados to authenticated;
grant all on public.horarios_bloqueados to service_role;

-- mural_posts ------------------------------------------------------------------------
alter table public.mural_posts enable row level security;
revoke all on public.mural_posts from anon, authenticated;

drop policy if exists "publico le mural aprovado" on public.mural_posts;
create policy "publico le mural aprovado"
  on public.mural_posts for select to anon
  using (status = 'aprovado' and publico_alvo = 'geral');

drop policy if exists "logado le mural" on public.mural_posts;
create policy "logado le mural"
  on public.mural_posts for select to authenticated
  using (
    public.eh_equipe()
    or autor_id = auth.uid()
    or (
      status = 'aprovado'
      and (
        publico_alvo = 'geral'
        or (publico_alvo = 'meus_pacientes'
            and autor_id = public.minha_fisio_id())
      )
    )
  );

drop policy if exists "equipe publica no mural" on public.mural_posts;
create policy "equipe publica no mural"
  on public.mural_posts for insert to authenticated
  with check (public.eh_equipe() and autor_id = auth.uid());

drop policy if exists "dev modera mural" on public.mural_posts;
create policy "dev modera mural"
  on public.mural_posts for update to authenticated
  using (public.eh_dev())
  with check (public.eh_dev());

drop policy if exists "dev exclui post do mural" on public.mural_posts;
create policy "dev exclui post do mural"
  on public.mural_posts for delete to authenticated
  using (public.eh_dev());

grant select on public.mural_posts to anon;
grant select, insert, update, delete on public.mural_posts to authenticated;
grant all on public.mural_posts to service_role;

-- newsletter_inscritos -----------------------------------------------------------------
alter table public.newsletter_inscritos enable row level security;
revoke all on public.newsletter_inscritos from anon, authenticated;

drop policy if exists "publico se inscreve na newsletter" on public.newsletter_inscritos;
create policy "publico se inscreve na newsletter"
  on public.newsletter_inscritos for insert to anon, authenticated
  with check (true);

drop policy if exists "dev le inscritos da newsletter" on public.newsletter_inscritos;
create policy "dev le inscritos da newsletter"
  on public.newsletter_inscritos for select to authenticated
  using (public.eh_dev());

grant insert on public.newsletter_inscritos to anon;
grant select, insert on public.newsletter_inscritos to authenticated;
grant all on public.newsletter_inscritos to service_role;

-- notas_fiscais --------------------------------------------------------------------------
alter table public.notas_fiscais enable row level security;
revoke all on public.notas_fiscais from anon, authenticated;

drop policy if exists "equipe le notas fiscais" on public.notas_fiscais;
create policy "equipe le notas fiscais"
  on public.notas_fiscais for select to authenticated
  using (public.eh_equipe());

drop policy if exists "equipe cria notas fiscais" on public.notas_fiscais;
create policy "equipe cria notas fiscais"
  on public.notas_fiscais for insert to authenticated
  with check (public.eh_equipe());

grant select, insert on public.notas_fiscais to authenticated;
grant all on public.notas_fiscais to service_role;

-- pedidos_nota_fiscal (mesmas travas do SQL próprio, com o vínculo) ----------------------
alter table public.pedidos_nota_fiscal enable row level security;
revoke all on public.pedidos_nota_fiscal from anon, authenticated;

drop policy if exists "paciente cria o proprio pedido" on public.pedidos_nota_fiscal;
create policy "paciente cria o proprio pedido"
  on public.pedidos_nota_fiscal for insert to authenticated
  with check (
    auth.uid() = solicitante_id
    and (paciente_id is null or paciente_id = public.meu_paciente_id())
  );

drop policy if exists "paciente ve os proprios pedidos" on public.pedidos_nota_fiscal;
create policy "paciente ve os proprios pedidos"
  on public.pedidos_nota_fiscal for select to authenticated
  using (auth.uid() = solicitante_id);

drop policy if exists "equipe ve todos os pedidos" on public.pedidos_nota_fiscal;
create policy "equipe ve todos os pedidos"
  on public.pedidos_nota_fiscal for select to authenticated
  using (public.eh_equipe());

drop policy if exists "equipe atualiza pedidos" on public.pedidos_nota_fiscal;
create policy "equipe atualiza pedidos"
  on public.pedidos_nota_fiscal for update to authenticated
  using (public.eh_equipe())
  with check (public.eh_equipe());

grant select, insert, update on public.pedidos_nota_fiscal to authenticated;
grant all on public.pedidos_nota_fiscal to service_role;

-- pedidos_troca_fisioterapeuta (mesmas travas do SQL próprio) ------------------------------
alter table public.pedidos_troca_fisioterapeuta enable row level security;
revoke all on public.pedidos_troca_fisioterapeuta from anon, authenticated;

drop policy if exists "paciente cria pedido de troca" on public.pedidos_troca_fisioterapeuta;
create policy "paciente cria pedido de troca"
  on public.pedidos_troca_fisioterapeuta for insert to authenticated
  with check (
    auth.uid() = solicitante_id
    and status = 'pendente'
    and (paciente_id is null or paciente_id = public.meu_paciente_id())
  );

drop policy if exists "paciente ve os proprios pedidos de troca" on public.pedidos_troca_fisioterapeuta;
create policy "paciente ve os proprios pedidos de troca"
  on public.pedidos_troca_fisioterapeuta for select to authenticated
  using (auth.uid() = solicitante_id);

drop policy if exists "equipe ve pedidos de troca" on public.pedidos_troca_fisioterapeuta;
create policy "equipe ve pedidos de troca"
  on public.pedidos_troca_fisioterapeuta for select to authenticated
  using (public.eh_equipe());

grant select, insert on public.pedidos_troca_fisioterapeuta to authenticated;
grant all on public.pedidos_troca_fisioterapeuta to service_role;

-- perfil_publico_fisio (mesmas travas do SQL próprio) ---------------------------------------
alter table public.perfil_publico_fisio enable row level security;
revoke all on public.perfil_publico_fisio from anon, authenticated;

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

grant select, insert, update on public.perfil_publico_fisio to authenticated;
grant all on public.perfil_publico_fisio to service_role;

-- resumo_financeiro_pacientes (visão) ---------------------------------------------------------
-- security_invoker: a visão passa a respeitar as travas de quem consulta
-- (equipe vê tudo; paciente, se consultar, só a própria linha). Sem
-- isso, visão antiga pode mostrar o financeiro de todo mundo para
-- qualquer logado. Conferir no painel se é visão mesmo antes de rodar.
do $$
begin
  if exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'resumo_financeiro_pacientes'
      and c.relkind = 'v'
  ) then
    execute 'alter view public.resumo_financeiro_pacientes '
         || 'set (security_invoker = true)';
    execute 'revoke all on public.resumo_financeiro_pacientes '
         || 'from anon, authenticated';
    execute 'grant select on public.resumo_financeiro_pacientes '
         || 'to authenticated';
    execute 'grant all on public.resumo_financeiro_pacientes '
         || 'to service_role';
  end if;
end $$;

-- Bastidores dos robôs (só service_role; site não encosta) -------------------------------------
do $$
begin
  if to_regclass('public.whatsapp_lembretes') is not null then
    execute 'alter table public.whatsapp_lembretes enable row level security';
    execute 'revoke all on public.whatsapp_lembretes from anon, authenticated';
    execute 'drop policy if exists "equipe ve lembretes whatsapp" '
         || 'on public.whatsapp_lembretes';
    execute 'create policy "equipe ve lembretes whatsapp" '
         || 'on public.whatsapp_lembretes for select to authenticated '
         || 'using (public.eh_equipe())';
    execute 'grant select on public.whatsapp_lembretes to authenticated';
    execute 'grant all on public.whatsapp_lembretes to service_role';
  end if;
  if to_regclass('public.whatsapp_eventos') is not null then
    execute 'alter table public.whatsapp_eventos enable row level security';
    execute 'revoke all on public.whatsapp_eventos from anon, authenticated';
    execute 'grant all on public.whatsapp_eventos to service_role';
  end if;
  if to_regclass('public.bot_acoes_log') is not null then
    execute 'alter table public.bot_acoes_log enable row level security';
    execute 'revoke all on public.bot_acoes_log from anon, authenticated';
    execute 'grant all on public.bot_acoes_log to service_role';
  end if;
end $$;
