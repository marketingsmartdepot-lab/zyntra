-- Entregue mostra só os últimos 30 dias, do mais recente para o mais antigo.
-- Antes a aba acumulava tudo (1.219 em 03/12/2026) e, como a lista vinha do
-- mais antigo para o mais novo com limite de 200, os entregues da semana nem
-- apareciam. Nada é apagado: com busca preenchida, a janela não vale.
CREATE OR REPLACE FUNCTION public.pacotes_filtrados(p_etapa etapa, p_busca text DEFAULT NULL::text, p_contas uuid[] DEFAULT NULL::uuid[], p_modalidades uuid[] DEFAULT NULL::uuid[], p_nf text[] DEFAULT NULL::text[], p_etiqueta text[] DEFAULT NULL::text[], p_limite integer DEFAULT 200, p_listas text[] DEFAULT NULL::text[])
 RETURNS TABLE(id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select pa.id
  from public.pacotes pa
  join public.envios e on e.id = pa.envio_id
  where public.e_da_equipe()
    and pa.etapa = p_etapa
    and (p_etapa <> 'entregue'
         or coalesce(btrim(p_busca), '') <> ''
         or pa.etapa_desde >= now() - interval '30 days')
    and (p_contas is null or cardinality(p_contas) = 0 or pa.conta_id = any(p_contas))
    and (p_modalidades is null or cardinality(p_modalidades) = 0
         or e.modalidade_id = any(p_modalidades))
    and (p_nf is null or cardinality(p_nf) = 0 or coalesce((
          select nf.situacao::text from public.notas_fiscais nf
          where nf.pacote_id = pa.id order by nf.atualizado_em desc limit 1
        ), 'sem') = any(p_nf))
    and (p_etiqueta is null or cardinality(p_etiqueta) = 0
         or (case when e.etiqueta_conteudo is not null then 'obtida' else 'pendente' end)
            = any(p_etiqueta))
    and (p_listas is null or cardinality(p_listas) = 0
         or coalesce((
              select lp.lista_id::text from public.listas_pacotes lp
              where lp.pacote_id = pa.id
              order by lp.adicionado_em desc limit 1
            ), 'sem') = any(p_listas))
    and (
      coalesce(btrim(p_busca), '') = ''
      or e.ref_externa ilike '%' || btrim(p_busca) || '%'
      or exists (
        select 1 from public.pedidos pd
        where pd.envio_id = pa.envio_id
          and (pd.ref_externa ilike '%' || btrim(p_busca) || '%'
            or coalesce(pd.pack_ref, '') ilike '%' || btrim(p_busca) || '%'
            or coalesce(pd.comprador, '') ilike '%' || btrim(p_busca) || '%')
      )
      or exists (
        select 1
        from public.pedidos pd
        join public.pedido_itens pi on pi.pedido_id = pd.id
        left join public.mapeamentos_anuncio m
          on m.conta_id = pd.conta_id
         and m.ref_anuncio = pi.ref_anuncio
         and coalesce(m.ref_variacao, '') = coalesce(pi.ref_variacao, '')
        left join public.skus s on s.id = m.sku_id
        where pd.envio_id = pa.envio_id
          and (coalesce(s.codigo, '') ilike '%' || btrim(p_busca) || '%'
            or coalesce(pi.sku_informado, '') ilike '%' || btrim(p_busca) || '%'
            or coalesce(pi.titulo, '') ilike '%' || btrim(p_busca) || '%')
      )
    )
  -- Entregue é histórico: o que interessa é o mais recente. As outras abas
  -- são fila de trabalho e seguem do mais antigo para o mais novo.
  order by case when p_etapa = 'entregue' then -extract(epoch from pa.etapa_desde)
                else extract(epoch from pa.etapa_desde) end
  limit greatest(least(coalesce(p_limite, 200), 500), 1);
$function$;
