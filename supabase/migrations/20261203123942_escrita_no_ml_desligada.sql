-- Chave geral da escrita nos anúncios do ML. Desligada enquanto a Lexos
-- estiver ativa (pedido dela em 03/12/2026): Publicar, Pausar, Ativar,
-- Excluir, o Salvar do editar e o preço cheio guardado não chegam ao ML.
-- Ler (Atualizar, abrir o editar) e o "Conferir no ML" (/items/validate,
-- que não cria nada) seguem funcionando. Rascunho, desvincular e "o que o
-- ZYNTRA pode alterar" são só do ZYNTRA e também seguem.
--
-- A trava fica em privado.ml_chamar, por onde passa toda escrita nova; as
-- rotinas de pedidos e etiquetas não passam por ela e não mudam.

insert into privado.config (chave, valor, atualizado_em)
values ('escrita_ml_ligada', 'nao', now())
on conflict (chave) do nothing;

create or replace function public.escrita_ml_ligada()
returns boolean language sql stable security definer set search_path to ''
as $$
  select coalesce((select c.valor = 'sim' from privado.config c where c.chave = 'escrita_ml_ligada'), false);
$$;

create or replace function privado.ml_chamar(p_conta_id uuid, p_metodo text, p_caminho text, p_corpo jsonb default null)
returns table(status integer, corpo jsonb, motivo text)
language plpgsql security definer set search_path to ''
as $$
declare
  v_token text;
  v_motivo text;
  v_r extensions.http_response;
begin
  if upper(p_metodo) <> 'GET' and p_caminho not like '/items/validate%' and not public.escrita_ml_ligada() then
    return query select null::integer, null::jsonb, 'escrita_desligada'; return;
  end if;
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
