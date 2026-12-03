-- O ML exige altura, largura, comprimento e peso da embalagem de envio
-- (SELLER_PACKAGE_*). Vêm da aba Conteúdo quando a ficha não tem.
create or replace function privado.corpo_do_rascunho(p_id uuid)
returns table(corpo jsonb, descricao text, falta text)
language plpgsql security definer set search_path to ''
as $$
declare
  r record; s record; v_fotos jsonb; v_attrs jsonb; v_cat jsonb; v_ean text; v_ids text[];
  v_http extensions.http_response; v_termos jsonb := '[]'::jsonb;
begin
  select * into r from public.anuncio_rascunhos where id = p_id;
  if r.id is null then return query select null::jsonb, null::text, 'rascunho_nao_encontrado'; return; end if;
  select * into s from public.skus where id = r.sku_id;

  if s.categoria_ml_id is null then return query select null::jsonb, null::text, 'produto_sem_categoria'; return; end if;
  if r.preco is null or r.preco <= 0 then return query select null::jsonb, null::text, 'sem_preco'; return; end if;
  if coalesce(r.estoque, 0) <= 0 then return query select null::jsonb, null::text, 'sem_estoque'; return; end if;

  -- Fotos: as próprias da conta, senão as padrão.
  select jsonb_agg(jsonb_build_object('source', x.url) order by x.ordem) into v_fotos from (
    select i.url, i.ordem from public.sku_imagens_proprias i where i.sku_id = r.sku_id and i.conta_id = r.conta_id
    union all
    select i.url, i.ordem from public.sku_imagens i where i.sku_id = r.sku_id
      and not exists (select 1 from public.sku_imagens_proprias j where j.sku_id = r.sku_id and j.conta_id = r.conta_id)
    order by 2 limit 12
  ) x;
  if v_fotos is null then return query select null::jsonb, null::text, 'sem_fotos'; return; end if;

  -- Atributos da categoria, lidos do ML: só vai o que existe nela.
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '15000');
  select * into v_http from extensions.http(('GET',
    'https://api.mercadolibre.com/categories/' || s.categoria_ml_id || '/attributes',
    array[extensions.http_header('Accept', 'application/json')], null, null)::extensions.http_request);
  if v_http.status not between 200 and 299 then
    return query select null::jsonb, null::text, 'ml_nao_deu_a_ficha'; return;
  end if;
  v_cat := v_http.content::jsonb;
  select array_agg(c->>'id') into v_ids from jsonb_array_elements(v_cat) c
   where not coalesce((c#>>'{tags,read_only}')::boolean, false);

  select coalesce(jsonb_agg(
    case
      when a.nao_se_aplica then jsonb_build_object('id', a.atributo_id, 'value_id', '-1', 'value_name', null)
      when coalesce((c#>>'{tags,multivalued}')::boolean, false) and a.valor_nome like '%;%' then
        jsonb_build_object('id', a.atributo_id, 'values',
          (select jsonb_agg(jsonb_build_object('name', btrim(x))) from unnest(string_to_array(a.valor_nome, ';')) x where btrim(x) <> ''))
      when a.unidade is not null then jsonb_build_object('id', a.atributo_id, 'value_name', replace(a.valor_nome, ',', '.') || ' ' || a.unidade)
      when a.valor_id is not null then jsonb_build_object('id', a.atributo_id, 'value_id', a.valor_id)
      else jsonb_build_object('id', a.atributo_id, 'value_name', a.valor_nome)
    end), '[]'::jsonb)
    into v_attrs
    from public.sku_atributos_ml a
    join jsonb_array_elements(v_cat) c on c->>'id' = a.atributo_id
   where a.sku_id = r.sku_id and a.atributo_id = any(v_ids)
     and a.atributo_id not in ('SELLER_SKU');

  -- O que o produto já sabe e a ficha não tem.
  v_attrs := v_attrs || jsonb_build_array(jsonb_build_object('id', 'SELLER_SKU', 'value_name', s.codigo));
  select b.codigo into v_ean from public.sku_codigos_barras b where b.sku_id = r.sku_id order by b.principal desc, b.criado_em limit 1;
  if v_ean is not null and not v_attrs @> jsonb_build_array(jsonb_build_object('id', 'GTIN')) and 'GTIN' = any(v_ids) then
    v_attrs := v_attrs || jsonb_build_array(jsonb_build_object('id', 'GTIN', 'value_name', v_ean));
  end if;
  if s.marca is not null and 'BRAND' = any(v_ids) and not exists (select 1 from jsonb_array_elements(v_attrs) e where e->>'id' = 'BRAND') then
    v_attrs := v_attrs || jsonb_build_array(jsonb_build_object('id', 'BRAND', 'value_name', s.marca));
  end if;
  if s.modelo is not null and 'MODEL' = any(v_ids) and not exists (select 1 from jsonb_array_elements(v_attrs) e where e->>'id' = 'MODEL') then
    v_attrs := v_attrs || jsonb_build_array(jsonb_build_object('id', 'MODEL', 'value_name', s.modelo));
  end if;

  -- Embalagem de envio (aba Conteúdo): o ML exige as quatro.
  if s.embalagem_altura_cm is not null and not exists (select 1 from jsonb_array_elements(v_attrs) e where e->>'id' = 'SELLER_PACKAGE_HEIGHT') then
    v_attrs := v_attrs || jsonb_build_array(jsonb_build_object('id', 'SELLER_PACKAGE_HEIGHT', 'value_name', trim_scale(s.embalagem_altura_cm) || ' cm'));
  end if;
  if s.embalagem_largura_cm is not null and not exists (select 1 from jsonb_array_elements(v_attrs) e where e->>'id' = 'SELLER_PACKAGE_WIDTH') then
    v_attrs := v_attrs || jsonb_build_array(jsonb_build_object('id', 'SELLER_PACKAGE_WIDTH', 'value_name', trim_scale(s.embalagem_largura_cm) || ' cm'));
  end if;
  if s.embalagem_comprimento_cm is not null and not exists (select 1 from jsonb_array_elements(v_attrs) e where e->>'id' = 'SELLER_PACKAGE_LENGTH') then
    v_attrs := v_attrs || jsonb_build_array(jsonb_build_object('id', 'SELLER_PACKAGE_LENGTH', 'value_name', trim_scale(s.embalagem_comprimento_cm) || ' cm'));
  end if;
  if s.peso_bruto_g is not null and not exists (select 1 from jsonb_array_elements(v_attrs) e where e->>'id' = 'SELLER_PACKAGE_WEIGHT') then
    v_attrs := v_attrs || jsonb_build_array(jsonb_build_object('id', 'SELLER_PACKAGE_WEIGHT', 'value_name', s.peso_bruto_g || ' g'));
  end if;

  if s.tipo_garantia is not null then
    v_termos := v_termos || jsonb_build_array(jsonb_build_object('id', 'WARRANTY_TYPE', 'value_name', s.tipo_garantia));
    if s.garantia_valor is not null and s.tipo_garantia <> 'Sem garantia' then
      v_termos := v_termos || jsonb_build_array(jsonb_build_object('id', 'WARRANTY_TIME', 'value_name', s.garantia_valor || ' ' || coalesce(s.garantia_unidade, 'meses')));
    end if;
  end if;

  return query select jsonb_strip_nulls(jsonb_build_object(
      'title', r.titulo,
      'category_id', s.categoria_ml_id,
      'price', r.preco,
      'currency_id', 'BRL',
      'available_quantity', r.estoque,
      'buying_mode', 'buy_it_now',
      'listing_type_id', r.tipo_anuncio,
      'condition', case s.condicao when 'usado' then 'used' else 'new' end,
      'pictures', v_fotos,
      'attributes', v_attrs,
      'sale_terms', case when jsonb_array_length(v_termos) > 0 then v_termos end,
      'shipping', jsonb_build_object('mode', 'me2', 'local_pick_up', r.retirada, 'free_shipping', r.frete_gratis)
    )),
    s.descricao_longa, null::text;
end;
$$;

