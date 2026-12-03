-- O "editar" da grade de anúncios: o painel de quatro passos (Geral,
-- Atributos, Envio e exposição, Preço), como na Lexos.
--
-- Regras:
--   * Só vai ao ML o que mudou no painel.
--   * "O que o ZYNTRA pode alterar" fica guardado por anúncio: Todas as
--     informações, Estoque e preço, ou Nenhuma. É o que vai separar o que é
--     do ZYNTRA do que é do Pricing Hub quando a sincronia automática existir.
--   * O ZYNTRA manda só o preço cheio. Anúncio em promoção não tem o preço
--     mexido: o preço cheio novo fica guardado e vai quando a promoção acabar.

alter table public.anuncios
  add column if not exists sincronia text not null default 'nenhuma'
    constraint sincronia_valida check (sincronia in ('total', 'estoque_preco', 'nenhuma'));

create table if not exists public.anuncio_preco_pendente (
  anuncio_id text primary key references public.anuncios(id) on delete cascade,
  preco numeric(12, 2) not null check (preco > 0),
  pedido_por uuid,
  pedido_em timestamptz not null default now(),
  conferido_em timestamptz,
  ultimo_erro text
);
alter table public.anuncio_preco_pendente enable row level security;
create policy anuncio_preco_pendente_equipe_le on public.anuncio_preco_pendente for select using ((select public.e_da_equipe()));

-- Chamada genérica à API do ML com o token da conta. ml_item passa a usá-la.
create or replace function privado.ml_chamar(p_conta_id uuid, p_metodo text, p_caminho text, p_corpo jsonb default null)
returns table(status integer, corpo jsonb, motivo text)
language plpgsql security definer set search_path to ''
as $$
declare
  v_token text;
  v_motivo text;
  v_r extensions.http_response;
begin
  select t.token, t.motivo into v_token, v_motivo from privado.token_ml(p_conta_id) t;
  if coalesce(v_token, '') = '' then
    return query select null::integer, null::jsonb, coalesce(v_motivo, 'sem_conexao'); return;
  end if;
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '15000');
  begin
    select * into v_r from extensions.http((
      p_metodo,
      'https://api.mercadolibre.com' || p_caminho,
      array[extensions.http_header('Accept', 'application/json'),
            extensions.http_header('Authorization', 'Bearer ' || v_token)],
      case when p_corpo is null then null else 'application/json' end,
      case when p_corpo is null then null else p_corpo::text end
    )::extensions.http_request);
  exception when others then
    return query select null::integer, null::jsonb, 'sem_resposta: ' || sqlerrm; return;
  end;
  return query select v_r.status,
    case when v_r.content ~ '^\s*[\{\[]' then v_r.content::jsonb else jsonb_build_object('texto', left(v_r.content, 500)) end,
    case when v_r.status between 200 and 299 then 'ok' else 'ml_recusou' end;
end;
$$;

drop function if exists privado.ml_item(uuid, text, text, jsonb);
create function privado.ml_item(p_conta_id uuid, p_metodo text, p_anuncio_id text, p_corpo jsonb default null)
returns table(status integer, corpo jsonb, motivo text)
language sql security definer set search_path to ''
as $$
  select * from privado.ml_chamar(p_conta_id, p_metodo, '/items/' || p_anuncio_id, p_corpo);
$$;

-- Abre o painel: o anúncio como está no ML agora (e atualiza a cópia).
create or replace function public.ler_anuncio_ml(p_anuncio_id text)
returns table(ok boolean, motivo text, item jsonb, sincronia text, preco_pendente numeric)
language plpgsql security definer set search_path to ''
as $$
declare v_conta uuid; v_r record;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('ver_catalogo') and not public.pode('mexer_catalogo') then
    return query select false, 'sem_permissao', null::jsonb, null::text, null::numeric; return;
  end if;
  select a.conta_id into v_conta from public.anuncios a where a.id = p_anuncio_id;
  if v_conta is null then return query select false, 'anuncio_desconhecido', null::jsonb, null::text, null::numeric; return; end if;
  select * into v_r from privado.ml_item(v_conta, 'GET', p_anuncio_id);
  if v_r.status between 200 and 299 then
    perform privado.gravar_anuncio_ml(v_conta, v_r.corpo);
    return query select true, 'ok', v_r.corpo,
      (select a.sincronia from public.anuncios a where a.id = p_anuncio_id),
      (select pp.preco from public.anuncio_preco_pendente pp where pp.anuncio_id = p_anuncio_id);
  else
    return query select false, coalesce(privado.erro_ml(v_r.corpo), v_r.motivo), null::jsonb, null::text, null::numeric;
  end if;
end;
$$;

-- Salva o painel. p traz só o que mudou:
--   titulo, atributos [{id, value_id, value_name}], frete_gratis, retirada,
--   tipo_anuncio, preco, sincronia.
-- Devolve uma linha por parte mandada, com o que o ML respondeu.
create or replace function public.editar_anuncio_ml(p_anuncio_id text, p jsonb)
returns table(parte text, ok boolean, motivo text)
language plpgsql security definer set search_path to ''
as $$
declare
  v_conta uuid;
  v_r record;
  v_item jsonb;
  v_corpo jsonb := '{}'::jsonb;
  v_preco numeric;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then return query select 'geral', false, 'sem_permissao'; return; end if;
  select a.conta_id into v_conta from public.anuncios a where a.id = p_anuncio_id;
  if v_conta is null then return query select 'geral', false, 'anuncio_desconhecido'; return; end if;

  if p ? 'sincronia' then
    if p->>'sincronia' not in ('total', 'estoque_preco', 'nenhuma') then
      return query select 'sincronia', false, 'sincronia_invalida'; return;
    end if;
    update public.anuncios set sincronia = p->>'sincronia' where id = p_anuncio_id;
    return query select 'sincronia', true, 'ok';
  end if;
  if (p - 'sincronia') = '{}'::jsonb then return; end if;

  -- O estado de agora no ML: frete e promoção dependem dele.
  select * into v_r from privado.ml_item(v_conta, 'GET', p_anuncio_id);
  if v_r.status is null or v_r.status not between 200 and 299 then
    return query select 'leitura', false, coalesce(privado.erro_ml(v_r.corpo), v_r.motivo); return;
  end if;
  v_item := v_r.corpo;

  if p ? 'titulo' then v_corpo := v_corpo || jsonb_build_object('title', btrim(p->>'titulo')); end if;
  if p ? 'atributos' and jsonb_array_length(p->'atributos') > 0 then
    v_corpo := v_corpo || jsonb_build_object('attributes', p->'atributos');
  end if;
  if p ? 'frete_gratis' or p ? 'retirada' then
    v_corpo := v_corpo || jsonb_build_object('shipping', jsonb_strip_nulls(jsonb_build_object(
      'mode', v_item#>>'{shipping,mode}',
      'free_shipping', case when p ? 'frete_gratis' then (p->>'frete_gratis')::boolean end,
      'local_pick_up', case when p ? 'retirada' then (p->>'retirada')::boolean end)));
  end if;

  -- Preço cheio: em promoção não mexe, guarda para depois.
  if p ? 'preco' then
    v_preco := (p->>'preco')::numeric;
    if v_preco is null or v_preco <= 0 then
      return query select 'preco', false, 'preco_invalido';
    elsif nullif(v_item->>'original_price', '') is not null then
      insert into public.anuncio_preco_pendente (anuncio_id, preco, pedido_por)
      values (p_anuncio_id, v_preco, auth.uid())
      on conflict (anuncio_id) do update set preco = excluded.preco, pedido_por = excluded.pedido_por,
        pedido_em = now(), conferido_em = null, ultimo_erro = null;
      return query select 'preco', true, 'guardado_ate_acabar_a_promocao';
    else
      v_corpo := v_corpo || jsonb_build_object('price', v_preco);
      delete from public.anuncio_preco_pendente where anuncio_id = p_anuncio_id;
    end if;
  end if;

  if v_corpo <> '{}'::jsonb then
    select * into v_r from privado.ml_item(v_conta, 'PUT', p_anuncio_id, v_corpo);
    insert into public.anuncio_acoes (anuncio_id, conta_id, acao, pedido, status_http, resposta, ok, motivo, feito_por)
    values (p_anuncio_id, v_conta, 'editar', v_corpo, v_r.status,
            case when v_r.status between 200 and 299 then null else v_r.corpo end,
            coalesce(v_r.status between 200 and 299, false),
            case when v_r.status between 200 and 299 then 'ok' else coalesce(privado.erro_ml(v_r.corpo), v_r.motivo) end,
            auth.uid());
    if v_r.status between 200 and 299 then
      perform privado.gravar_anuncio_ml(v_conta, v_r.corpo);
      return query select 'anuncio', true, 'ok';
    else
      return query select 'anuncio', false, coalesce(privado.erro_ml(v_r.corpo), v_r.motivo);
    end if;
  end if;

  -- O grau de exposição tem endpoint próprio no ML.
  if p ? 'tipo_anuncio' and p->>'tipo_anuncio' is distinct from v_item->>'listing_type_id' then
    select * into v_r from privado.ml_chamar(v_conta, 'POST', '/items/' || p_anuncio_id || '/listing_type',
                                             jsonb_build_object('id', p->>'tipo_anuncio'));
    insert into public.anuncio_acoes (anuncio_id, conta_id, acao, pedido, status_http, resposta, ok, motivo, feito_por)
    values (p_anuncio_id, v_conta, 'exposicao', jsonb_build_object('id', p->>'tipo_anuncio'), v_r.status,
            case when v_r.status between 200 and 299 then null else v_r.corpo end,
            coalesce(v_r.status between 200 and 299, false),
            case when v_r.status between 200 and 299 then 'ok' else coalesce(privado.erro_ml(v_r.corpo), v_r.motivo) end,
            auth.uid());
    if v_r.status between 200 and 299 then
      update public.anuncios set tipo_anuncio = p->>'tipo_anuncio' where id = p_anuncio_id;
      return query select 'exposicao', true, 'ok';
    else
      return query select 'exposicao', false, coalesce(privado.erro_ml(v_r.corpo), v_r.motivo);
    end if;
  end if;
end;
$$;

-- A cada 15 minutos: preço cheio guardado vai ao ML quando a promoção acabou.
create or replace function privado.aplicar_precos_pendentes(p_limite integer default 20)
returns table(conferidos integer, aplicados integer)
language plpgsql security definer set search_path to ''
as $$
declare
  v record; v_r record; v_conf integer := 0; v_apl integer := 0;
begin
  for v in
    select pp.anuncio_id, pp.preco, a.conta_id, pp.pedido_por
      from public.anuncio_preco_pendente pp join public.anuncios a on a.id = pp.anuncio_id
     order by pp.conferido_em nulls first limit p_limite
  loop
    v_conf := v_conf + 1;
    select * into v_r from privado.ml_item(v.conta_id, 'GET', v.anuncio_id);
    if v_r.status is null or v_r.status not between 200 and 299 then
      update public.anuncio_preco_pendente set conferido_em = now(), ultimo_erro = coalesce(privado.erro_ml(v_r.corpo), v_r.motivo)
       where anuncio_id = v.anuncio_id;
      continue;
    end if;
    perform privado.gravar_anuncio_ml(v.conta_id, v_r.corpo);
    if nullif(v_r.corpo->>'original_price', '') is not null then
      update public.anuncio_preco_pendente set conferido_em = now(), ultimo_erro = null where anuncio_id = v.anuncio_id;
      continue;
    end if;
    select * into v_r from privado.ml_item(v.conta_id, 'PUT', v.anuncio_id, jsonb_build_object('price', v.preco));
    insert into public.anuncio_acoes (anuncio_id, conta_id, acao, pedido, status_http, resposta, ok, motivo, feito_por)
    values (v.anuncio_id, v.conta_id, 'preco_pendente', jsonb_build_object('price', v.preco), v_r.status,
            case when v_r.status between 200 and 299 then null else v_r.corpo end,
            coalesce(v_r.status between 200 and 299, false),
            case when v_r.status between 200 and 299 then 'ok' else coalesce(privado.erro_ml(v_r.corpo), v_r.motivo) end,
            v.pedido_por);
    if v_r.status between 200 and 299 then
      perform privado.gravar_anuncio_ml(v.conta_id, v_r.corpo);
      delete from public.anuncio_preco_pendente where anuncio_id = v.anuncio_id;
      v_apl := v_apl + 1;
    else
      update public.anuncio_preco_pendente set conferido_em = now(), ultimo_erro = coalesce(privado.erro_ml(v_r.corpo), v_r.motivo)
       where anuncio_id = v.anuncio_id;
    end if;
  end loop;
  return query select v_conf, v_apl;
end;
$$;

select cron.schedule('zyntra-precos-pendentes', '*/15 * * * *', $c$ select privado.aplicar_precos_pendentes(20) $c$);
