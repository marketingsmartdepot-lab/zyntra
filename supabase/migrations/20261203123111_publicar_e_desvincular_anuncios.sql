-- "+ Adicionar", "Publicar" e "Desvincular" na grade de anúncios, como na
-- Lexos.
--
-- + Adicionar cria um rascunho do anúncio em cada conta marcada, já com o
-- que o produto tem (título, preço, estoque). O rascunho se ajusta no mesmo
-- "editar" de quatro passos. Publicar manda os rascunhos marcados ao ML:
-- título, categoria, preço, estoque, fotos (as da conta, senão as padrão),
-- ficha técnica, garantia, frete e descrição — e o rascunho vira o anúncio.
--
-- Desvincular tira o anúncio deste produto no ZYNTRA. No ML nada muda, e a
-- varredura não volta a ligar: o vínculo desfeito fica marcado.

alter table public.anuncios add column if not exists desvinculado boolean not null default false;

create table if not exists public.anuncio_rascunhos (
  id uuid primary key default gen_random_uuid(),
  sku_id uuid not null references public.skus(id) on delete cascade,
  conta_id uuid not null references public.contas(id) on delete cascade,
  titulo text not null,
  preco numeric(12, 2),
  estoque integer,
  tipo_anuncio text not null default 'gold_special',
  frete_gratis boolean not null default false,
  retirada boolean not null default false,
  sincronia text not null default 'total' check (sincronia in ('total', 'estoque_preco', 'nenhuma')),
  criado_por uuid,
  criado_em timestamptz not null default now(),
  ultimo_erro text
);
create index if not exists anuncio_rascunhos_sku_idx on public.anuncio_rascunhos (sku_id);
alter table public.anuncio_rascunhos enable row level security;
create policy anuncio_rascunhos_equipe_le on public.anuncio_rascunhos for select using ((select public.e_da_equipe()));

-- A varredura respeita o vínculo desfeito.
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
    logistica, foto_url, fotos, permalink, tem_variacoes, criado_no_ml, atualizado_no_ml, lido_em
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

create or replace function public.desvincular_anuncios(p_anuncios text[])
returns table(anuncio_id text, ok boolean, motivo text)
language plpgsql security definer set search_path to ''
as $$
declare v_id text; v_conta uuid;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then return query select null::text, false, 'sem_permissao'; return; end if;
  foreach v_id in array coalesce(p_anuncios, '{}') loop
    update public.anuncios set desvinculado = true, sku_id = null where id = v_id returning conta_id into v_conta;
    if v_conta is null then return query select v_id, false, 'anuncio_desconhecido'; continue; end if;
    update public.anuncio_variacoes set sku_id = null where anuncio_variacoes.anuncio_id = v_id;
    insert into public.anuncio_acoes (anuncio_id, conta_id, acao, ok, motivo, feito_por)
    values (v_id, v_conta, 'desvincular', true, 'ok', auth.uid());
    return query select v_id, true, 'ok';
  end loop;
end;
$$;

-- ------------------------------------------------------------ rascunhos

create or replace function public.adicionar_rascunhos(p_sku_id uuid, p_contas uuid[])
returns table(conta_id uuid, ok boolean, motivo text)
language plpgsql security definer set search_path to ''
as $$
declare v_c uuid; v_s record; v_estoque integer;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then return query select null::uuid, false, 'sem_permissao'; return; end if;
  select s.* into v_s from public.skus s where s.id = p_sku_id and s.ativo;
  if v_s.id is null then return query select null::uuid, false, 'sku_nao_encontrado'; return; end if;
  select greatest(coalesce(es.em_estoque, 0), 0) into v_estoque from public.estoque_saldos es where es.sku_id = p_sku_id;
  foreach v_c in array coalesce(p_contas, '{}') loop
    if not exists (select 1 from public.contas c where c.id = v_c) then
      return query select v_c, false, 'conta_desconhecida'; continue;
    end if;
    insert into public.anuncio_rascunhos (sku_id, conta_id, titulo, preco, estoque, frete_gratis, criado_por)
    values (p_sku_id, v_c, left(v_s.descricao, 60), v_s.preco_venda, coalesce(v_estoque, 0),
            coalesce(v_s.preco_venda >= 79, false), auth.uid());
    return query select v_c, true, 'ok';
  end loop;
end;
$$;

create or replace function public.salvar_rascunho(p_id uuid, p jsonb)
returns table(parte text, ok boolean, motivo text)
language plpgsql security definer set search_path to ''
as $$
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then return query select 'rascunho', false, 'sem_permissao'; return; end if;
  if p ? 'titulo' and coalesce(btrim(p->>'titulo'), '') = '' then return query select 'rascunho', false, 'titulo_vazio'; return; end if;
  update public.anuncio_rascunhos r set
    titulo       = case when p ? 'titulo' then left(btrim(p->>'titulo'), 60) else r.titulo end,
    preco        = case when p ? 'preco' then (p->>'preco')::numeric else r.preco end,
    estoque      = case when p ? 'estoque' then greatest((p->>'estoque')::integer, 0) else r.estoque end,
    tipo_anuncio = case when p ? 'tipo_anuncio' then p->>'tipo_anuncio' else r.tipo_anuncio end,
    frete_gratis = case when p ? 'frete_gratis' then (p->>'frete_gratis')::boolean else r.frete_gratis end,
    retirada     = case when p ? 'retirada' then (p->>'retirada')::boolean else r.retirada end,
    sincronia    = case when p ? 'sincronia' then p->>'sincronia' else r.sincronia end
  where r.id = p_id;
  if not found then return query select 'rascunho', false, 'rascunho_nao_encontrado'; return; end if;
  return query select 'rascunho', true, 'ok';
end;
$$;

create or replace function public.excluir_rascunhos(p_ids uuid[])
returns table(rascunho_id uuid, ok boolean, motivo text)
language plpgsql security definer set search_path to ''
as $$
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then return query select null::uuid, false, 'sem_permissao'; return; end if;
  return query
    with apagados as (delete from public.anuncio_rascunhos r where r.id = any(p_ids) returning r.id)
    select a.id, true, 'ok'::text from apagados a;
end;
$$;

-- O corpo que vai ao POST /items, montado do rascunho e do produto.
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

-- Publicar os rascunhos marcados. p_so_validar usa o /items/validate do ML:
-- ele confere tudo e não cria nada.
create or replace function public.publicar_rascunhos(p_ids uuid[], p_so_validar boolean default false)
returns table(rascunho_id uuid, ok boolean, motivo text, anuncio_id text)
language plpgsql security definer set search_path to ''
as $$
declare
  v_id uuid; r record; c record; v_r record; v_corpo jsonb; v_mlb text; v_desc record; v_desc_ok boolean;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then return query select null::uuid, false, 'sem_permissao', null::text; return; end if;
  if coalesce(array_length(p_ids, 1), 0) > 20 then return query select null::uuid, false, 'mais_de_20', null::text; return; end if;

  foreach v_id in array coalesce(p_ids, '{}') loop
    select * into r from public.anuncio_rascunhos where id = v_id;
    if r.id is null then return query select v_id, false, 'rascunho_nao_encontrado', null::text; continue; end if;
    select * into c from privado.corpo_do_rascunho(v_id);
    if c.falta is not null then
      update public.anuncio_rascunhos set ultimo_erro = c.falta where id = v_id;
      return query select v_id, false, c.falta, null::text; continue;
    end if;
    v_corpo := c.corpo;

    select * into v_r from privado.ml_chamar(r.conta_id, 'POST', case when p_so_validar then '/items/validate' else '/items' end, v_corpo);
    -- Categoria do modelo novo do ML pede family_name no lugar do título.
    if v_r.status between 400 and 499 and v_r.corpo::text ilike '%family_name%' then
      v_corpo := (v_corpo - 'title') || jsonb_build_object('family_name', r.titulo);
      select * into v_r from privado.ml_chamar(r.conta_id, 'POST', case when p_so_validar then '/items/validate' else '/items' end, v_corpo);
    end if;

    if p_so_validar then
      return query select v_id, coalesce(v_r.status between 200 and 299, false),
        case when v_r.status between 200 and 299 then 'valido' else coalesce(privado.erro_ml(v_r.corpo), v_r.motivo) end, null::text;
      continue;
    end if;

    v_mlb := case when v_r.status between 200 and 299 then v_r.corpo->>'id' end;
    insert into public.anuncio_acoes (anuncio_id, conta_id, acao, pedido, status_http, resposta, ok, motivo, feito_por)
    values (coalesce(v_mlb, 'rascunho:' || v_id), r.conta_id, 'publicar', v_corpo, v_r.status,
            case when v_mlb is null then v_r.corpo end, v_mlb is not null,
            case when v_mlb is not null then 'ok' else coalesce(privado.erro_ml(v_r.corpo), v_r.motivo) end, auth.uid());

    if v_mlb is null then
      update public.anuncio_rascunhos set ultimo_erro = coalesce(privado.erro_ml(v_r.corpo), v_r.motivo) where id = v_id;
      return query select v_id, false, coalesce(privado.erro_ml(v_r.corpo), v_r.motivo), null::text; continue;
    end if;

    perform privado.gravar_anuncio_ml(r.conta_id, v_r.corpo);
    update public.anuncios set sincronia = r.sincronia where id = v_mlb;
    v_desc_ok := true;
    -- A descrição vai depois, no endpoint dela.
    if coalesce(btrim(c.descricao), '') <> '' then
      select * into v_desc from privado.ml_chamar(r.conta_id, 'POST', '/items/' || v_mlb || '/description',
                                                 jsonb_build_object('plain_text', c.descricao));
      v_desc_ok := coalesce(v_desc.status between 200 and 299, false);
      if not v_desc_ok then
        insert into public.anuncio_acoes (anuncio_id, conta_id, acao, status_http, resposta, ok, motivo, feito_por)
        values (v_mlb, r.conta_id, 'descricao', v_desc.status, v_desc.corpo, false, coalesce(privado.erro_ml(v_desc.corpo), v_desc.motivo), auth.uid());
      end if;
    end if;
    delete from public.anuncio_rascunhos where id = v_id;
    return query select v_id, true,
      case when v_desc_ok then 'ok' else 'publicado_sem_descricao' end,
      v_mlb;
  end loop;
end;
$$;
