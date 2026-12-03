-- O ZYNTRA passa a conhecer todos os anúncios de cada conta, não só os que venderam.
--
-- Até aqui ele só aprendia que um anúncio existe quando chegava um pedido dele:
-- 96 da BEK_STORE e 177 da SMARTDEPOT BR. O ML diz que são 630 e 794. A lista
-- do Catálogo (coluna Plataformas) e a aba Anúncios do produto precisam de
-- todos, então aqui o ZYNTRA varre a conta inteira pelo /items/search em modo
-- scan e lê cada anúncio.
--
-- Só leitura. Nada aqui escreve no Mercado Livre.

create table if not exists public.anuncios (
  id text primary key,
  conta_id uuid not null references public.contas(id),
  sku_id uuid references public.skus(id),
  sku_informado text,
  titulo text,
  categoria_id text,
  status text,
  sub_status text[],
  preco numeric(12, 2),
  preco_original numeric(12, 2),
  estoque integer,
  vendidos integer,
  tipo_anuncio text,
  catalogo boolean,
  frete_modo text,
  logistica text,
  foto_url text,
  permalink text,
  tem_variacoes boolean not null default false,
  criado_no_ml timestamptz,
  atualizado_no_ml timestamptz,
  lido_em timestamptz not null default now()
);
create index if not exists anuncios_sku_idx on public.anuncios (sku_id);
create index if not exists anuncios_conta_idx on public.anuncios (conta_id);

-- Anúncio com variação tem um SKU por variação: é por aqui que ele chega ao produto.
create table if not exists public.anuncio_variacoes (
  anuncio_id text not null references public.anuncios(id) on delete cascade,
  variacao_id text not null,
  sku_id uuid references public.skus(id),
  sku_informado text,
  estoque integer,
  vendidos integer,
  primary key (anuncio_id, variacao_id)
);
create index if not exists anuncio_variacoes_sku_idx on public.anuncio_variacoes (sku_id);

-- Onde parou a varredura de cada conta. O scroll do ML vence em minutos, então
-- a varredura anda um bloco por minuto e recomeça do zero a cada 24 h.
create table if not exists public.varreduras_anuncios (
  conta_id uuid primary key references public.contas(id),
  scroll_id text,
  iniciada_em timestamptz,
  terminada_em timestamptz,
  lidos integer not null default 0,
  total integer,
  ultimo_erro text
);

alter table public.anuncios enable row level security;
alter table public.anuncio_variacoes enable row level security;
alter table public.varreduras_anuncios enable row level security;
create policy anuncios_equipe_le on public.anuncios for select using ((select public.e_da_equipe()));
create policy anuncio_variacoes_equipe_le on public.anuncio_variacoes for select using ((select public.e_da_equipe()));
create policy varreduras_anuncios_equipe_le on public.varreduras_anuncios for select using ((select public.e_da_equipe()));

-- Grava um anúncio lido do ML. Separado porque o anúncio chega por dois
-- caminhos: o lote (/items?ids=) e, quando o ML recusa o lote, um por um.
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
    logistica, foto_url, permalink, tem_variacoes, criado_no_ml, atualizado_no_ml, lido_em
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
    foto_url = excluded.foto_url, permalink = excluded.permalink, tem_variacoes = excluded.tem_variacoes,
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

create or replace function public.varrer_anuncios_ml(p_paginas integer default 1)
returns table(conta text, lidos integer, terminou boolean, erro text)
language plpgsql
security definer
set search_path to ''
as $$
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
    || 'seller_custom_field,attributes,variations,date_created,last_updated';
begin
  for c in
    select ct.id, ct.apelido, ct.ref_externa
      from public.contas ct
      join public.canais ca on ca.id = ct.canal_id
     where ca.slug in ('mercado_livre', 'mercado_livre_full')
       and ct.situacao = 'conectada'
       and ct.ref_externa is not null
     order by ct.apelido
  loop
    v_lidos := 0;
    v_fim := false;

    insert into public.varreduras_anuncios (conta_id) values (c.id) on conflict (conta_id) do nothing;

    -- Terminou há menos de 24 h: nada a fazer agora.
    if exists (select 1 from public.varreduras_anuncios v
                where v.conta_id = c.id and v.terminada_em > now() - interval '24 hours') then
      continue;
    end if;

    -- Nunca começou, ou terminou há mais de 24 h: começa de novo.
    update public.varreduras_anuncios v
       set scroll_id = null, iniciada_em = now(), terminada_em = null, lidos = 0, ultimo_erro = null
     where v.conta_id = c.id
       and v.scroll_id is null
       and (v.iniciada_em is null or v.terminada_em is not null);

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
        -- O scroll vence se ficar parado: recomeça na próxima passada.
        update public.varreduras_anuncios
           set scroll_id = null, iniciada_em = null,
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
$$;

-- Um bloco de 100 por conta por minuto: os 1.424 anúncios das duas contas
-- entram em uns 8 minutos, e depois a rotina só recomeça a cada 24 h.
select cron.schedule('zyntra-anuncios-ml', '* * * * *', $c$ select public.varrer_anuncios_ml(1) $c$);
