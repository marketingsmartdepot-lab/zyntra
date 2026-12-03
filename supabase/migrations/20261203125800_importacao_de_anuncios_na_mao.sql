-- A importação de anúncios passa a rodar só quando alguém clica em
-- "Importar anúncios" (Integração → conta → Importação), como na Lexos.
-- Pedido dela em 03/12/2026: "nao precisa rodar sozinho, deixa que eu rodo na mao".
--
-- O cron zyntra-anuncios-ml continua de minuto em minuto, mas só para levar
-- adiante uma importação que alguém começou: o ML entrega 100 anúncios por
-- vez, e uma conta de 800 leva uns 8 minutos. Terminou, para.

alter table public.varreduras_anuncios add column if not exists iniciada_por uuid;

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
    || 'seller_custom_field,attributes,variations,date_created,last_updated';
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

-- O botão "Importar anúncios".
create or replace function public.importar_anuncios(p_conta_id uuid)
returns table(ok boolean, motivo text)
language plpgsql security definer set search_path to ''
as $$
begin
  perform public.exige_perfil_ativo();
  if not (public.pode('mexer_integracao') or public.pode('mexer_catalogo')) then
    return query select false, 'sem_permissao'; return;
  end if;
  if not exists (select 1 from public.contas c where c.id = p_conta_id and c.situacao = 'conectada') then
    return query select false, 'conta_desconectada'; return;
  end if;
  if exists (select 1 from public.varreduras_anuncios v where v.conta_id = p_conta_id
              and v.iniciada_em > now() - interval '30 minutes' and v.terminada_em is null) then
    return query select false, 'ja_rodando'; return;
  end if;
  insert into public.varreduras_anuncios (conta_id, iniciada_em, iniciada_por, lidos)
  values (p_conta_id, now(), auth.uid(), 0)
  on conflict (conta_id) do update set
    scroll_id = null, iniciada_em = now(), terminada_em = null, lidos = 0, total = null,
    ultimo_erro = null, iniciada_por = auth.uid();
  return query select true, 'ok';
end;
$$;
