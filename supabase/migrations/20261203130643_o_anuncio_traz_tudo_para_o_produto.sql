-- Quando o anúncio vem do ML, o produto no ZYNTRA recebe tudo o que o
-- anúncio tem preenchido (pedido dela em 03/12/2026): ficha técnica, marca,
-- modelo, medidas, embalagem de envio, garantia, vídeo, condição, preço e
-- descrição — além das fotos e da categoria, que já vinham.
--
-- Regras:
--   * Só preenche o que está vazio no ZYNTRA. Nunca escreve por cima.
--   * Produto com vários anúncios: vale o ativo que mais vende, como nas fotos.
--     Atributo a atributo: se o melhor anúncio não tem um atributo e outro tem,
--     vem do outro.
--   * SKU e código de barras não vêm do anúncio: o código de barras é o que a
--     bancada bipa, e só se mexe no Estoque.
--   * A descrição mora num endpoint próprio do ML: é lida depois, aos poucos.

alter table public.anuncios
  add column if not exists atributos jsonb,
  add column if not exists termos jsonb,
  add column if not exists video_id text,
  add column if not exists condicao text;
alter table public.skus add column if not exists descricao_ml_lida_em timestamptz;

create or replace function privado.gravar_anuncio_ml(p_conta_id uuid, b jsonb)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_sku text;
  v_desv boolean;
begin
  if b is null or coalesce(b->>'id', '') = '' then return; end if;

  v_sku := coalesce(
    (select a->>'value_name' from jsonb_array_elements(coalesce(b->'attributes', '[]')) a
      where a->>'id' = 'SELLER_SKU' limit 1),
    nullif(b->>'seller_custom_field', ''));
  v_desv := coalesce((select an.desvinculado from public.anuncios an where an.id = b->>'id'), false);

  insert into public.anuncios (
    id, conta_id, sku_id, sku_informado, titulo, categoria_id, status, sub_status,
    preco, preco_original, estoque, vendidos, tipo_anuncio, catalogo, frete_modo,
    logistica, foto_url, fotos, permalink, tem_variacoes, criado_no_ml, atualizado_no_ml, lido_em,
    atributos, termos, video_id, condicao
  ) values (
    b->>'id', p_conta_id,
    case when v_desv then null else (select s.id from public.skus s where upper(btrim(s.codigo)) = upper(btrim(v_sku)) limit 1) end,
    v_sku, b->>'title', b->>'category_id', b->>'status',
    (select array_agg(x) from jsonb_array_elements_text(coalesce(b->'sub_status', '[]')) x),
    nullif(b->>'price', '')::numeric, nullif(b->>'original_price', '')::numeric,
    nullif(b->>'available_quantity', '')::integer, nullif(b->>'sold_quantity', '')::integer,
    b->>'listing_type_id', (b->>'catalog_listing')::boolean,
    b#>>'{shipping,mode}', b#>>'{shipping,logistic_type}',
    coalesce(b#>>'{pictures,0,secure_url}', b#>>'{pictures,0,url}'),
    (select array_agg(coalesce(p->>'secure_url', p->>'url') order by o)
       from jsonb_array_elements(coalesce(b->'pictures', '[]')) with ordinality as t(p, o)
      where coalesce(p->>'secure_url', p->>'url') is not null),
    b->>'permalink',
    jsonb_array_length(coalesce(b->'variations', '[]')) > 0,
    nullif(b->>'date_created', '')::timestamptz, nullif(b->>'last_updated', '')::timestamptz,
    now(),
    b->'attributes', b->'sale_terms', nullif(b->>'video_id', ''), nullif(b->>'condition', '')
  )
  on conflict (id) do update set
    conta_id = excluded.conta_id, sku_id = excluded.sku_id, sku_informado = excluded.sku_informado,
    titulo = excluded.titulo, categoria_id = excluded.categoria_id, status = excluded.status,
    sub_status = excluded.sub_status, preco = excluded.preco, preco_original = excluded.preco_original,
    estoque = excluded.estoque, vendidos = excluded.vendidos, tipo_anuncio = excluded.tipo_anuncio,
    catalogo = excluded.catalogo, frete_modo = excluded.frete_modo, logistica = excluded.logistica,
    foto_url = excluded.foto_url, fotos = excluded.fotos, permalink = excluded.permalink, tem_variacoes = excluded.tem_variacoes,
    criado_no_ml = excluded.criado_no_ml, atualizado_no_ml = excluded.atualizado_no_ml,
    lido_em = excluded.lido_em,
    -- Leitura parcial (sem o campo) não apaga o que uma leitura completa trouxe.
    atributos = coalesce(excluded.atributos, public.anuncios.atributos),
    termos = coalesce(excluded.termos, public.anuncios.termos),
    video_id = coalesce(excluded.video_id, public.anuncios.video_id),
    condicao = coalesce(excluded.condicao, public.anuncios.condicao);

  delete from public.anuncio_variacoes where anuncio_id = b->>'id';
  insert into public.anuncio_variacoes (anuncio_id, variacao_id, sku_id, sku_informado, estoque, vendidos)
  select b->>'id', v->>'id',
         case when v_desv then null else (select s.id from public.skus s where upper(btrim(s.codigo)) = upper(btrim(x.vs)) limit 1) end,
         x.vs,
         nullif(v->>'available_quantity', '')::integer,
         nullif(v->>'sold_quantity', '')::integer
    from jsonb_array_elements(coalesce(b->'variations', '[]')) v
   cross join lateral (
     select coalesce(
       (select a->>'value_name' from jsonb_array_elements(coalesce(v->'attributes', '[]')) a
         where a->>'id' = 'SELLER_SKU' limit 1),
       nullif(v->>'seller_custom_field', '')) as vs
   ) x
   where v->>'id' is not null;
end;
$function$;


create or replace function public.varrer_anuncios_ml(p_paginas integer default 1)
returns table(conta text, lidos integer, terminou boolean, erro text)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  c record;
  v_token text;
  v_scroll text;
  v_r extensions.http_response;
  v_rm extensions.http_response;
  v_j jsonb;
  v_ids text[];
  v_lote text[];
  v_id text;
  v_i integer;
  v_tentativa integer;
  v_lidos integer;
  v_fim boolean;
  e jsonb;
  v_cab extensions.http_header[];
  v_campos constant text :=
    'id,title,category_id,status,sub_status,price,original_price,available_quantity,'
    || 'sold_quantity,listing_type_id,catalog_listing,shipping,pictures,permalink,'
    || 'seller_custom_field,attributes,variations,date_created,last_updated,'
    || 'sale_terms,video_id,condition';
begin
  for c in
    select ct.id, ct.apelido, ct.ref_externa
      from public.contas ct
      join public.canais ca on ca.id = ct.canal_id
      join public.varreduras_anuncios va on va.conta_id = ct.id
     where ca.slug in ('mercado_livre', 'mercado_livre_full')
       and ct.situacao = 'conectada'
       and ct.ref_externa is not null
       -- Só a importação que alguém começou e ainda não terminou.
       and va.iniciada_em is not null
       and va.terminada_em is null
     order by ct.apelido
  loop
    v_lidos := 0;
    v_fim := false;

    select v.scroll_id into v_scroll from public.varreduras_anuncios v where v.conta_id = c.id;

    select t.token into v_token from privado.token_ml(c.id) t;
    if coalesce(v_token, '') = '' then
      update public.varreduras_anuncios set ultimo_erro = 'sem_conexao' where conta_id = c.id;
      return query select c.apelido, 0, false, 'sem_conexao'::text;
      continue;
    end if;
    v_cab := array[
      extensions.http_header('Accept', 'application/json'),
      extensions.http_header('Authorization', 'Bearer ' || v_token)
    ];

    for v_pag in 1 .. greatest(coalesce(p_paginas, 1), 1) loop
      begin
        perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '10000');
        select * into v_r from extensions.http((
          'GET',
          'https://api.mercadolibre.com/users/' || c.ref_externa
            || '/items/search?search_type=scan&limit=100'
            || coalesce('&scroll_id=' || v_scroll, ''),
          v_cab, null, null
        )::extensions.http_request);
      exception when others then
        update public.varreduras_anuncios set ultimo_erro = 'rede: ' || left(sqlerrm, 200) where conta_id = c.id;
        exit;
      end;

      if v_r.status not between 200 and 299 then
        -- O scroll vence se ficar parado: a mesma importação recomeça do início.
        update public.varreduras_anuncios
           set scroll_id = null, lidos = 0,
               ultimo_erro = 'ML ' || v_r.status || ': ' || left(v_r.content, 200)
         where conta_id = c.id;
        exit;
      end if;

      v_j := v_r.content::jsonb;
      v_scroll := nullif(v_j->>'scroll_id', '');
      select array_agg(x) into v_ids from jsonb_array_elements_text(coalesce(v_j->'results', '[]')) x;

      if v_ids is null then
        update public.varreduras_anuncios
           set scroll_id = null, terminada_em = now(), ultimo_erro = null,
               total = nullif(v_j#>>'{paging,total}', '')::integer
         where conta_id = c.id;
        v_fim := true;
        exit;
      end if;

      v_i := 1;
      while v_i <= array_length(v_ids, 1) loop
        v_lote := v_ids[v_i : v_i + 19];
        v_i := v_i + 20;

        -- O ML está desligando o /items?ids=: em dez/2026 ele recusa com 403
        -- "Resource deprecated" umas 4 vezes em 10. Tenta o lote três vezes;
        -- se não passar, lê um por um, que segue funcionando.
        v_rm := null;
        for v_tentativa in 1 .. 3 loop
          begin
            select * into v_rm from extensions.http((
              'GET',
              'https://api.mercadolibre.com/items?ids=' || array_to_string(v_lote, ',')
                || '&include_attributes=all&attributes=' || v_campos,
              v_cab, null, null
            )::extensions.http_request);
          exception when others then
            v_rm := null;
          end;
          exit when v_rm.status between 200 and 299;
        end loop;

        if v_rm.status between 200 and 299 then
          for e in select * from jsonb_array_elements(v_rm.content::jsonb) loop
            continue when coalesce((e->>'code')::integer, 0) <> 200;
            perform privado.gravar_anuncio_ml(c.id, e->'body');
            v_lidos := v_lidos + 1;
          end loop;
        else
          foreach v_id in array v_lote loop
            begin
              select * into v_rm from extensions.http((
                'GET',
                'https://api.mercadolibre.com/items/' || v_id || '?include_attributes=all',
                v_cab, null, null
              )::extensions.http_request);
            exception when others then
              continue;
            end;
            continue when v_rm.status not between 200 and 299;
            perform privado.gravar_anuncio_ml(c.id, v_rm.content::jsonb);
            v_lidos := v_lidos + 1;
          end loop;
        end if;
      end loop;

      update public.varreduras_anuncios va
         set scroll_id = v_scroll, lidos = va.lidos + coalesce(array_length(v_ids, 1), 0),
             total = nullif(v_j#>>'{paging,total}', '')::integer, ultimo_erro = null
       where va.conta_id = c.id;
    end loop;

    return query
      select c.apelido, v_lidos, v_fim, (select v.ultimo_erro from public.varreduras_anuncios v where v.conta_id = c.id);
  end loop;
end;
$function$;


-- Converte "15 cm", "150 mm", "1,2 m" em centímetros; "13,4 kg", "500 g" em gramas.
create or replace function privado.medida_ml(p_attr jsonb, p_para text)
returns numeric language plpgsql immutable set search_path to ''
as $$
declare v_n numeric; v_u text;
begin
  if p_attr is null then return null; end if;
  v_n := nullif(p_attr#>>'{value_struct,number}', '')::numeric;
  v_u := lower(coalesce(p_attr#>>'{value_struct,unit}', ''));
  if v_n is null then
    v_n := nullif(replace(substring(p_attr->>'value_name' from '([0-9]+[.,]?[0-9]*)'), ',', '.'), '')::numeric;
    v_u := lower(btrim(regexp_replace(coalesce(p_attr->>'value_name', ''), '[0-9.,\s]+', '', 'g')));
  end if;
  if v_n is null then return null; end if;
  if p_para = 'cm' then
    return case v_u when 'mm' then v_n / 10 when 'm' then v_n * 100 when '"' then v_n * 2.54 else v_n end;
  else
    return case v_u when 'kg' then v_n * 1000 when 'mg' then v_n / 1000 else v_n end;
  end if;
exception when others then
  return null;
end;
$$;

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

-- A descrição do melhor anúncio, para quem está sem. Aos poucos: uma chamada
-- ao ML por produto, e cada produto só é tentado uma vez.
create or replace function privado.buscar_descricoes_ml(p_limite integer default 30)
returns table(lidas integer, preenchidas integer)
language plpgsql security definer set search_path to ''
as $$
declare v record; v_r record; v_lidas integer := 0; v_ok integer := 0; v_txt text;
begin
  for v in
    select distinct on (a.sku_id) a.sku_id, a.id, a.conta_id
      from public.anuncios a join public.skus s on s.id = a.sku_id
     where s.descricao_longa is null and s.descricao_ml_lida_em is null
       and not a.desvinculado
     order by a.sku_id, (a.status = 'active') desc, a.vendidos desc nulls last, a.id
     limit p_limite
  loop
    v_lidas := v_lidas + 1;
    select * into v_r from privado.ml_chamar(v.conta_id, 'GET', '/items/' || v.id || '/description');
    v_txt := case when v_r.status between 200 and 299 then nullif(btrim(v_r.corpo->>'plain_text'), '') end;
    update public.skus set
      descricao_longa = coalesce(descricao_longa, v_txt),
      -- Sem resposta do ML (rede): tenta de novo na próxima passada.
      descricao_ml_lida_em = case when v_r.status is null then null else now() end
    where id = v.sku_id;
    if v_txt is not null then v_ok := v_ok + 1; end if;
  end loop;
  return query select v_lidas, v_ok;
end;
$$;

select cron.schedule('zyntra-catalogo-dos-anuncios', '7-59/10 * * * *', $c$ select privado.preencher_catalogo_dos_anuncios() $c$);
select cron.schedule('zyntra-descricoes-ml', '* * * * *', $c$ select privado.buscar_descricoes_ml(30) $c$);
