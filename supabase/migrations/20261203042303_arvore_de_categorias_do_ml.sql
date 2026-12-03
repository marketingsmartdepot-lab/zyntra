-- A árvore de categorias do ML para o campo de categoria do Catálogo.
-- Vem inteira de /sites/MLB/categories/all (público, sem token, ~29 MB). O ML
-- cria e aposenta categorias; uma vez por semana a cópia é refeita. Categoria
-- que sumiu do ML sai da cópia, mas o produto que a usa fica com o id dela — a
-- Ficha técnica vai mostrar o erro do ML em vez de esconder.
create or replace function privado.atualizar_categorias_ml()
returns table(ok boolean, motivo text, categorias integer, folhas integer)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_r extensions.http_response;
  v_j jsonb;
  v_n integer;
begin
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '120000');
  select * into v_r from extensions.http((
    'GET', 'https://api.mercadolibre.com/sites/MLB/categories/all',
    array[extensions.http_header('Accept', 'application/json')], null, null
  )::extensions.http_request);
  if v_r.status not between 200 and 299 then
    return query select false, 'ml_respondeu_' || v_r.status, 0, 0; return;
  end if;
  v_j := v_r.content::jsonb;
  if jsonb_typeof(v_j) <> 'object' or (select count(*) from jsonb_object_keys(v_j)) < 1000 then
    return query select false, 'resposta_estranha', 0, 0; return;
  end if;

  create temporary table nova_arvore on commit drop as
  select c.value->>'id' as id,
         c.value->>'name' as nome,
         case when jsonb_array_length(coalesce(c.value->'path_from_root', '[]')) >= 2
              then c.value->'path_from_root'->(jsonb_array_length(c.value->'path_from_root') - 2)->>'id' end as pai_id,
         jsonb_array_length(coalesce(c.value->'children_categories', '[]')) = 0 as folha
    from jsonb_each(v_j) c;

  insert into public.ml_categorias (id, nome, pai_id, folha)
  select id, nome, pai_id, folha from nova_arvore where id is not null and nome is not null
  on conflict (id) do update set nome = excluded.nome, pai_id = excluded.pai_id, folha = excluded.folha;
  delete from public.ml_categorias m where not exists (select 1 from nova_arvore n where n.id = m.id);

  select count(*) into v_n from public.ml_categorias;
  return query select true, 'ok', v_n, (select count(*)::integer from public.ml_categorias where folha);
end;
$$;

select cron.schedule('zyntra-categorias-ml', '30 4 * * 0', $c$ select privado.atualizar_categorias_ml() $c$);
