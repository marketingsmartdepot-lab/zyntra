-- Atributo do anúncio sem value_id (texto livre) deixava "não se aplica"
-- nulo. Agora compara com coalesce.
create or replace function privado.preencher_catalogo_dos_anuncios()
returns table(produtos integer, atributos integer)
language plpgsql security definer set search_path to ''
as $$
declare v_prod integer := 0; v_attr integer := 0;
begin
  -- Os anúncios de cada produto, do melhor para o pior.
  drop table if exists ranque;
  create temporary table ranque on commit drop as
  select a.sku_id, a.id, a.atributos, a.termos, a.video_id, a.condicao, a.preco, a.preco_original,
         row_number() over (partition by a.sku_id order by (a.status = 'active') desc, a.vendidos desc nulls last, a.id) as r
    from public.anuncios a
   where a.sku_id is not null and not a.desvinculado and not coalesce(a.tem_variacoes, false);

  -- Ficha técnica: atributo a atributo, do melhor anúncio que o tem.
  with candidatos as (
    select distinct on (k.sku_id, at->>'id')
           k.sku_id, at->>'id' as atributo_id, at
      from ranque k
      cross join lateral jsonb_array_elements(coalesce(k.atributos, '[]'::jsonb)) at
     where at->>'id' not in ('SELLER_SKU', 'GTIN', 'EMPTY_GTIN_REASON')
       and (at->>'value_id' = '-1' or coalesce(at->>'value_name', '') <> '')
     order by k.sku_id, at->>'id', k.r
  )
  insert into public.sku_atributos_ml (sku_id, atributo_id, valor_id, valor_nome, unidade, nao_se_aplica)
  select c.sku_id, c.atributo_id,
         case when coalesce(c.at->>'value_id', '') = '-1' or jsonb_array_length(coalesce(c.at->'values', '[]')) > 1 then null else nullif(c.at->>'value_id', '') end,
         case
           when coalesce(c.at->>'value_id', '') = '-1' then null
           when jsonb_array_length(coalesce(c.at->'values', '[]')) > 1 then
             (select string_agg(v->>'name', '; ') from jsonb_array_elements(c.at->'values') v where coalesce(v->>'name', '') <> '')
           when c.at->'value_struct' is not null and jsonb_typeof(c.at->'value_struct') = 'object' then
             replace(trim_scale((c.at#>>'{value_struct,number}')::numeric)::text, '.', ',')
           else c.at->>'value_name'
         end,
         case when jsonb_typeof(c.at->'value_struct') = 'object' then c.at#>>'{value_struct,unit}' end,
         coalesce(c.at->>'value_id', '') = '-1'
    from candidatos c
  on conflict (sku_id, atributo_id) do nothing;
  get diagnostics v_attr = row_count;

  -- O que vai para o Conteúdo, só onde está vazio.
  with melhor as (
    select k.*,
      (select x from jsonb_array_elements(coalesce(k.atributos, '[]')) x where x->>'id' = 'BRAND' limit 1) brand,
      (select x from jsonb_array_elements(coalesce(k.atributos, '[]')) x where x->>'id' = 'MODEL' limit 1) model,
      (select x from jsonb_array_elements(coalesce(k.atributos, '[]')) x where x->>'id' = 'VOLTAGE' limit 1) volt,
      (select x from jsonb_array_elements(coalesce(k.atributos, '[]')) x where x->>'id' = 'HEIGHT' limit 1) alt,
      (select x from jsonb_array_elements(coalesce(k.atributos, '[]')) x where x->>'id' = 'WIDTH' limit 1) larg,
      (select x from jsonb_array_elements(coalesce(k.atributos, '[]')) x where x->>'id' in ('LENGTH', 'DEPTH') limit 1) comp,
      (select x from jsonb_array_elements(coalesce(k.atributos, '[]')) x where x->>'id' = 'WEIGHT' limit 1) peso,
      (select x from jsonb_array_elements(coalesce(k.atributos, '[]')) x where x->>'id' = 'SELLER_PACKAGE_HEIGHT' limit 1) e_alt,
      (select x from jsonb_array_elements(coalesce(k.atributos, '[]')) x where x->>'id' = 'SELLER_PACKAGE_WIDTH' limit 1) e_larg,
      (select x from jsonb_array_elements(coalesce(k.atributos, '[]')) x where x->>'id' = 'SELLER_PACKAGE_LENGTH' limit 1) e_comp,
      (select x from jsonb_array_elements(coalesce(k.atributos, '[]')) x where x->>'id' = 'SELLER_PACKAGE_WEIGHT' limit 1) e_peso,
      (select t->>'value_name' from jsonb_array_elements(coalesce(k.termos, '[]')) t where t->>'id' = 'WARRANTY_TYPE' limit 1) g_tipo,
      (select t from jsonb_array_elements(coalesce(k.termos, '[]')) t where t->>'id' = 'WARRANTY_TIME' limit 1) g_tempo
      from ranque k where k.r = 1
  )
  update public.skus s set
    marca = coalesce(s.marca, nullif(m.brand->>'value_name', '')),
    modelo = coalesce(s.modelo, nullif(m.model->>'value_name', '')),
    voltagem = coalesce(s.voltagem, case
      when m.volt->>'value_name' ilike '%bivolt%' then 'Bivolt'
      when m.volt->>'value_name' ~ '^\s*110' then '110V'
      when m.volt->>'value_name' ~ '^\s*127' then '127V'
      when m.volt->>'value_name' ~ '^\s*220' then '220V' end),
    altura_cm = coalesce(s.altura_cm, round(privado.medida_ml(m.alt, 'cm'), 2)),
    largura_cm = coalesce(s.largura_cm, round(privado.medida_ml(m.larg, 'cm'), 2)),
    profundidade_cm = coalesce(s.profundidade_cm, round(privado.medida_ml(m.comp, 'cm'), 2)),
    peso_liquido_g = coalesce(s.peso_liquido_g, round(privado.medida_ml(m.peso, 'g'))::integer),
    embalagem_altura_cm = coalesce(s.embalagem_altura_cm, round(privado.medida_ml(m.e_alt, 'cm'), 2)),
    embalagem_largura_cm = coalesce(s.embalagem_largura_cm, round(privado.medida_ml(m.e_larg, 'cm'), 2)),
    embalagem_comprimento_cm = coalesce(s.embalagem_comprimento_cm, round(privado.medida_ml(m.e_comp, 'cm'), 2)),
    peso_bruto_g = coalesce(s.peso_bruto_g, round(privado.medida_ml(m.e_peso, 'g'))::integer),
    tipo_garantia = coalesce(s.tipo_garantia, case
      when m.g_tipo ilike '%fábrica%' or m.g_tipo ilike '%fabrica%' then 'Garantia de fábrica'
      when m.g_tipo ilike '%vendedor%' then 'Garantia do vendedor'
      when m.g_tipo ilike '%sem garantia%' then 'Sem garantia' end),
    garantia_valor = coalesce(s.garantia_valor, nullif(coalesce(m.g_tempo#>>'{value_struct,number}',
      substring(m.g_tempo->>'value_name' from '([0-9]+)')), '')::numeric::integer),
    garantia_unidade = coalesce(s.garantia_unidade, case
      when coalesce(m.g_tempo#>>'{value_struct,unit}', m.g_tempo->>'value_name') ilike '%dia%' then 'dias'
      when coalesce(m.g_tempo#>>'{value_struct,unit}', m.g_tempo->>'value_name') ilike '%m_s%' then 'meses'
      when coalesce(m.g_tempo#>>'{value_struct,unit}', m.g_tempo->>'value_name') ilike '%ano%' then 'anos' end),
    video_url = coalesce(s.video_url, case when m.video_id is not null then 'https://www.youtube.com/watch?v=' || m.video_id end),
    condicao = case when s.condicao = 'nao_especificado' and m.condicao in ('new', 'used')
                    then case m.condicao when 'new' then 'novo' else 'usado' end else s.condicao end,
    preco_venda = coalesce(s.preco_venda, coalesce(m.preco_original, m.preco)),
    atualizado_em = now()
  from melhor m
  where m.sku_id = s.id
    and (s.marca is null or s.modelo is null or s.voltagem is null or s.altura_cm is null or s.largura_cm is null
         or s.profundidade_cm is null or s.peso_liquido_g is null or s.embalagem_altura_cm is null
         or s.embalagem_largura_cm is null or s.embalagem_comprimento_cm is null or s.peso_bruto_g is null
         or s.tipo_garantia is null or s.garantia_valor is null or s.video_url is null
         or s.condicao = 'nao_especificado' or s.preco_venda is null);
  get diagnostics v_prod = row_count;

  return query select v_prod, v_attr;
end;
$$;

