-- As fotos dos anúncios passam a encher o Catálogo, e a separação deixa de
-- depender do /items?ids= que o ML está desligando.
--
-- Ideia dela em 03/12: "como vai puxar os anúncios, já puxa a foto e mantém
-- ali no catálogo". A varredura já lê cada anúncio inteiro; agora ela guarda
-- todas as fotos dele, e uma rotina enche a galeria do produto com as fotos
-- do melhor anúncio daquele SKU.
--
-- Duas regras, de propósito:
--   * só anúncio SEM variação enche a foto do produto. Anúncio com variação
--     junta as fotos de todas as cores; usar aquilo no produto é pôr foto de
--     outra cor — o receio dela de 26/10.
--   * produto que já tem galeria não é tocado. Foto posta à mão manda.
-- A capa (skus.foto_url) só é trocada quando está vazia ou é link vencido do
-- S3 do Bling; quem já tem foto que funciona continua com ela.

alter table public.anuncios add column if not exists fotos text[];

create table if not exists public.sku_imagens (
  id uuid primary key default gen_random_uuid(),
  sku_id uuid not null references public.skus(id) on delete cascade,
  ordem integer not null,
  url text not null,
  origem text not null default 'upload' check (origem in ('anuncio', 'upload')),
  anuncio_id text references public.anuncios(id) on delete set null,
  criado_em timestamptz not null default now(),
  unique (sku_id, ordem)
);
alter table public.sku_imagens enable row level security;
create policy sku_imagens_equipe_le on public.sku_imagens for select using ((select public.e_da_equipe()));

create or replace function privado.gravar_anuncio_ml(p_conta_id uuid, b jsonb)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_sku text;
begin
  if b is null or coalesce(b->>'id', '') = '' then return; end if;

  v_sku := coalesce(
    (select a->>'value_name' from jsonb_array_elements(coalesce(b->'attributes', '[]')) a
      where a->>'id' = 'SELLER_SKU' limit 1),
    nullif(b->>'seller_custom_field', ''));

  insert into public.anuncios (
    id, conta_id, sku_id, sku_informado, titulo, categoria_id, status, sub_status,
    preco, preco_original, estoque, vendidos, tipo_anuncio, catalogo, frete_modo,
    logistica, foto_url, fotos, permalink, tem_variacoes, criado_no_ml, atualizado_no_ml, lido_em
  ) values (
    b->>'id', p_conta_id,
    (select s.id from public.skus s where upper(btrim(s.codigo)) = upper(btrim(v_sku)) limit 1),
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
    now()
  )
  on conflict (id) do update set
    conta_id = excluded.conta_id, sku_id = excluded.sku_id, sku_informado = excluded.sku_informado,
    titulo = excluded.titulo, categoria_id = excluded.categoria_id, status = excluded.status,
    sub_status = excluded.sub_status, preco = excluded.preco, preco_original = excluded.preco_original,
    estoque = excluded.estoque, vendidos = excluded.vendidos, tipo_anuncio = excluded.tipo_anuncio,
    catalogo = excluded.catalogo, frete_modo = excluded.frete_modo, logistica = excluded.logistica,
    foto_url = excluded.foto_url, fotos = excluded.fotos, permalink = excluded.permalink, tem_variacoes = excluded.tem_variacoes,
    criado_no_ml = excluded.criado_no_ml, atualizado_no_ml = excluded.atualizado_no_ml,
    lido_em = excluded.lido_em;

  delete from public.anuncio_variacoes where anuncio_id = b->>'id';
  insert into public.anuncio_variacoes (anuncio_id, variacao_id, sku_id, sku_informado, estoque, vendidos)
  select b->>'id', v->>'id',
         (select s.id from public.skus s where upper(btrim(s.codigo)) = upper(btrim(x.vs)) limit 1),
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
$$;

-- Enche a galeria de quem ainda não tem, com as fotos do melhor anúncio sem
-- variação daquele SKU: o ativo antes do pausado, e o que mais vendeu.
create or replace function privado.preencher_fotos_do_catalogo()
returns table(produtos integer, imagens integer, capas integer)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_produtos integer := 0;
  v_imagens integer := 0;
  v_capas integer := 0;
begin
  with melhor as (
    select distinct on (a.sku_id) a.sku_id, a.id as anuncio_id, a.fotos
      from public.anuncios a
     where a.sku_id is not null
       and not a.tem_variacoes
       and cardinality(a.fotos) > 0
       and not exists (select 1 from public.sku_imagens i where i.sku_id = a.sku_id)
     order by a.sku_id, (a.status = 'active') desc, a.vendidos desc nulls last, a.lido_em desc
  ),
  novas as (
    insert into public.sku_imagens (sku_id, ordem, url, origem, anuncio_id)
    select m.sku_id, (f.o - 1)::integer, f.url, 'anuncio', m.anuncio_id
      from melhor m
     cross join lateral unnest(m.fotos) with ordinality as f(url, o)
    returning sku_id
  )
  select count(distinct n.sku_id)::integer, count(*)::integer into v_produtos, v_imagens from novas n;

  update public.skus s
     set foto_url = i.url, atualizado_em = now()
    from public.sku_imagens i
   where i.sku_id = s.id and i.ordem = 0
     and (s.foto_url is null or s.foto_url ilike '%orgbling.s3%');
  get diagnostics v_capas = row_count;

  return query select v_produtos, v_imagens, v_capas;
end;
$$;

-- ------------------------------------------------- a foto da separação
-- Antes de ir ao ML, pega da cópia dos anúncios; o que faltar vai em lote
-- (três tentativas) e, se o lote for recusado, um por um.
create or replace function privado.buscar_fotos_da_conta(p_conta_id uuid, p_lotes integer default 2)
returns table(ok boolean, motivo text, anuncios integer, itens integer)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_token text;
  v_r extensions.http_response;
  v_ids text[];
  v_lote text[];
  v_i integer;
  v_tentativa integer;
  v_lote_n integer := 0;
  v_anuncios integer := 0;
  v_itens integer := 0;
  v_n integer;
  v_corpos jsonb[];
  v_corpo jsonb;
  v_foto text;
  v_id text;
  v_cab extensions.http_header[];
begin
  -- 1. O que a varredura de anúncios já sabe.
  with da_copia as (
    select a.id, a.foto_url from public.anuncios a
     where a.conta_id = p_conta_id and a.foto_url is not null
  )
  update public.pedido_itens pi
     set foto_url = dc.foto_url
    from da_copia dc
   where pi.ref_anuncio = dc.id
     and pi.foto_url is null
     and pi.pedido_id in (select pd.id from public.pedidos pd where pd.conta_id = p_conta_id);
  get diagnostics v_n = row_count;
  v_itens := v_itens + v_n;

  select array_agg(distinct pi.ref_anuncio) into v_ids
  from public.pedido_itens pi
  join public.pedidos pd on pd.id = pi.pedido_id
  where pd.conta_id = p_conta_id
    and pi.ref_anuncio is not null
    and pi.foto_url is null;

  if v_ids is null or array_length(v_ids, 1) = 0 then
    return query select true, case when v_itens > 0 then 'ok' else 'nada_a_buscar' end, v_anuncios, v_itens;
    return;
  end if;

  select t.token into v_token from privado.token_ml(p_conta_id) t;
  if coalesce(v_token, '') = '' then
    return query select false, 'sem_conexao', v_anuncios, v_itens; return;
  end if;
  v_cab := array[
    extensions.http_header('Accept', 'application/json'),
    extensions.http_header('Authorization', 'Bearer ' || v_token)
  ];
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '8000');

  v_i := 1;
  while v_i <= array_length(v_ids, 1) and v_lote_n < greatest(coalesce(p_lotes, 2), 1) loop
    v_lote := v_ids[v_i : v_i + 19];
    v_lote_n := v_lote_n + 1;
    v_i := v_i + 20;
    v_corpos := array[]::jsonb[];

    -- 2. Em lote, três tentativas.
    v_r := null;
    for v_tentativa in 1 .. 3 loop
      begin
        select * into v_r from extensions.http((
          'GET',
          'https://api.mercadolibre.com/items?ids=' || array_to_string(v_lote, ',')
            || '&attributes=id,thumbnail,secure_thumbnail,pictures',
          v_cab, null, null
        )::extensions.http_request);
      exception when others then
        v_r := null;
      end;
      exit when v_r.status between 200 and 299;
    end loop;

    if v_r.status between 200 and 299 then
      select coalesce(array_agg(e->'body'), array[]::jsonb[]) into v_corpos
        from jsonb_array_elements(v_r.content::jsonb) e
       where coalesce((e->>'code')::integer, 200) = 200;
    else
      -- 3. Um por um.
      foreach v_id in array v_lote loop
        begin
          select * into v_r from extensions.http((
            'GET',
            'https://api.mercadolibre.com/items/' || v_id,
            v_cab, null, null
          )::extensions.http_request);
        exception when others then
          continue;
        end;
        continue when v_r.status not between 200 and 299;
        v_corpos := v_corpos || v_r.content::jsonb;
      end loop;
    end if;

    foreach v_corpo in array v_corpos loop
      v_id := v_corpo->>'id';
      v_foto := coalesce(
        v_corpo#>>'{pictures,0,secure_url}',
        v_corpo#>>'{pictures,0,url}',
        nullif(v_corpo->>'secure_thumbnail', ''),
        nullif(v_corpo->>'thumbnail', ''));

      if v_id is not null and v_foto is not null then
        update public.pedido_itens pi
           set foto_url = v_foto
         where pi.ref_anuncio = v_id
           and pi.foto_url is null
           and pi.pedido_id in (select pd.id from public.pedidos pd where pd.conta_id = p_conta_id);
        get diagnostics v_n = row_count;
        v_itens := v_itens + v_n;
        v_anuncios := v_anuncios + 1;
      end if;
    end loop;
  end loop;

  return query select true, 'ok', v_anuncios, v_itens;
end;
$$;

-- Os anúncios já lidos não têm a lista de fotos: recomeça a varredura para
-- que ela passe de novo por todos.
update public.varreduras_anuncios set scroll_id = null, iniciada_em = null, terminada_em = null, lidos = 0;

select cron.schedule('zyntra-fotos-catalogo', '*/10 * * * *', $c$ select privado.preencher_fotos_do_catalogo() $c$);
