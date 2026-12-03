-- O ZYNTRA passa a escrever nos anúncios do ML: pausar, ativar, excluir
-- (finalizar) e atualizar a cópia, nos anúncios marcados na grade.
--
-- Tudo o que vai ao ML fica registrado em anuncio_acoes: quem pediu, o que
-- foi mandado e o que o ML respondeu. É o que responde "quem pausou isto?".

create table if not exists public.anuncio_acoes (
  id bigint generated always as identity primary key,
  anuncio_id text not null,
  conta_id uuid references public.contas(id) on delete set null,
  acao text not null,
  pedido jsonb,
  status_http integer,
  resposta jsonb,
  ok boolean not null,
  motivo text,
  feito_por uuid,
  feito_em timestamptz not null default now()
);
create index if not exists anuncio_acoes_anuncio_idx on public.anuncio_acoes (anuncio_id, feito_em desc);
alter table public.anuncio_acoes enable row level security;
create policy anuncio_acoes_equipe_le on public.anuncio_acoes for select using ((select public.e_da_equipe()));

-- Uma chamada ao /items do ML, com o token da conta.
create or replace function privado.ml_item(p_conta_id uuid, p_metodo text, p_anuncio_id text, p_corpo jsonb default null)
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
      'https://api.mercadolibre.com/items/' || p_anuncio_id,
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

-- O que o ML disse quando recusou, em uma linha legível.
create or replace function privado.erro_ml(p_corpo jsonb)
returns text language sql immutable set search_path to ''
as $$
  select coalesce(
    nullif((select string_agg(c->>'message', ' · ') from jsonb_array_elements(
      case when jsonb_typeof(p_corpo->'cause') = 'array' then p_corpo->'cause' else '[]'::jsonb end) c), ''),
    p_corpo->>'message', p_corpo->>'error', p_corpo->>'texto', 'sem detalhe');
$$;

-- Pausar, ativar, excluir ou atualizar, nos anúncios marcados. "Excluir" é
-- finalizar no ML (status closed): o anúncio sai do ar e fica na lista como
-- Finalizado; o ML deixa republicar depois.
create or replace function public.agir_em_anuncios(p_anuncios text[], p_acao text)
returns table(anuncio_id text, ok boolean, motivo text, status_novo text)
language plpgsql security definer set search_path to ''
as $$
declare
  v_id text;
  v_conta uuid;
  v_status text;
  v_corpo jsonb;
  v_r record;
  v_alvo text;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then
    return query select null::text, false, 'sem_permissao', null::text; return;
  end if;
  if p_acao not in ('pausar', 'ativar', 'excluir', 'atualizar') then
    return query select null::text, false, 'acao_invalida', null::text; return;
  end if;
  if coalesce(array_length(p_anuncios, 1), 0) = 0 then
    return query select null::text, false, 'nenhum_anuncio', null::text; return;
  end if;
  if array_length(p_anuncios, 1) > 50 then
    return query select null::text, false, 'mais_de_50', null::text; return;
  end if;

  v_alvo := case p_acao when 'pausar' then 'paused' when 'ativar' then 'active' when 'excluir' then 'closed' end;

  foreach v_id in array p_anuncios loop
    select a.conta_id, a.status into v_conta, v_status from public.anuncios a where a.id = v_id;
    if v_conta is null then
      return query select v_id, false, 'anuncio_desconhecido', null::text; continue;
    end if;

    if p_acao = 'atualizar' then
      v_corpo := null;
      select * into v_r from privado.ml_item(v_conta, 'GET', v_id);
    elsif v_status = v_alvo then
      return query select v_id, true, 'ja_estava', v_status; continue;
    elsif v_status = 'closed' then
      return query select v_id, false, 'finalizado_nao_muda', v_status; continue;
    else
      v_corpo := jsonb_build_object('status', v_alvo);
      select * into v_r from privado.ml_item(v_conta, 'PUT', v_id, v_corpo);
    end if;

    insert into public.anuncio_acoes (anuncio_id, conta_id, acao, pedido, status_http, resposta, ok, motivo, feito_por)
    values (v_id, v_conta, p_acao, v_corpo, v_r.status,
            case when v_r.status between 200 and 299 then null else v_r.corpo end,
            v_r.status between 200 and 299,
            case when v_r.status between 200 and 299 then 'ok'
                 when v_r.status is null then v_r.motivo
                 else privado.erro_ml(v_r.corpo) end,
            auth.uid());

    if v_r.status between 200 and 299 then
      perform privado.gravar_anuncio_ml(v_conta, v_r.corpo);
      return query select v_id, true, 'ok', (select a.status from public.anuncios a where a.id = v_id);
    else
      return query select v_id, false,
        case when v_r.status is null then v_r.motivo else privado.erro_ml(v_r.corpo) end,
        v_status;
    end if;
  end loop;
end;
$$;
