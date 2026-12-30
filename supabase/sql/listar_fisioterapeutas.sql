-- Lista estreita de fisioterapeutas para os selects da equipe e do cadastro.
-- A tabela perfis não é legível por inteiro para authenticated (permission
-- denied em 28/12/2026); esta função security definer expõe só id, nome e
-- telefone de quem é fisioterapeuta APROVADA, sem abrir a tabela.
-- (Atualizado na rodada estrutural: antes listava também pendentes;
--  rodar esta versão não desfaz a trava de aprovacao_fisioterapeutas.)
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
