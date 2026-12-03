-- Painel no formato da Lexos: um filtro de data livre e um filtro de contas.
-- Tudo numa chamada só, calculado na hora.

-- "Entregue" virou etapa depois destas views e ficou contando como pedido
-- pendente: o Painel mostrava 1.221 atrasados quando eram zero.
create or replace view public.painel_prazos with (security_invoker = true) as
select
  (count(*) filter (where e.limite_envio_em < now()))::integer as atrasados,
  (count(*) filter (where e.limite_envio_em >= now() and e.limite_envio_em < now() + interval '2 hours'))::integer as vencendo_em_2h,
  (count(*) filter (where e.limite_envio_em >= now() + interval '2 hours' and e.limite_envio_em < now() + interval '8 hours'))::integer as vencendo_hoje,
  (count(*) filter (where e.limite_envio_em is null))::integer as sem_prazo,
  min(e.limite_envio_em) filter (where e.limite_envio_em >= now()) as proximo_limite
from public.pacotes pa
join public.envios e on e.id = pa.envio_id
where pa.etapa <> all (array['enviado','pronto','retido','entregue']::public.etapa[]);

create or replace view public.painel_urgentes with (security_invoker = true) as
select pa.id,
  pa.etapa::text as etapa,
  e.limite_envio_em,
  coalesce(m.nome, 'nao classificada') as modalidade,
  ct.apelido as conta,
  (select p.ref_externa from public.pedidos p where p.envio_id = pa.envio_id order by p.criado_em limit 1) as codigo
from public.pacotes pa
join public.envios e on e.id = pa.envio_id
left join public.modalidades m on m.id = e.modalidade_id
join public.contas ct on ct.id = pa.conta_id
where pa.etapa <> all (array['enviado','pronto','retido','entregue']::public.etapa[])
  and e.limite_envio_em is not null
order by e.limite_envio_em;

/*
 * p_de / p_ate: limites do período (p_ate exclusivo). Qualquer um pode vir
 * nulo — "Antes de", "Depois de" e "Excluir…" são períodos abertos.
 * p_contas: vazio ou nulo = todas.
 * p_excluir: {"dow":[0..6], "mes":[1..12], "tri":[1..4], "hora":[0..23]},
 * no horário de São Paulo; dow 0 = domingo.
 */
create or replace function public.painel_dados(
  p_de timestamptz default null,
  p_ate timestamptz default null,
  p_contas uuid[] default null,
  p_excluir jsonb default null
) returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_contas uuid[] := case when p_contas is null or cardinality(p_contas) = 0 then null else p_contas end;
  v_dow int[] := coalesce((select array_agg(x::int) from jsonb_array_elements_text(coalesce(p_excluir->'dow', '[]')) x), '{}');
  v_mes int[] := coalesce((select array_agg(x::int) from jsonb_array_elements_text(coalesce(p_excluir->'mes', '[]')) x), '{}');
  v_tri int[] := coalesce((select array_agg(x::int) from jsonb_array_elements_text(coalesce(p_excluir->'tri', '[]')) x), '{}');
  v_hora int[] := coalesce((select array_agg(x::int) from jsonb_array_elements_text(coalesce(p_excluir->'hora', '[]')) x), '{}');
  v_de_antes timestamptz;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  r jsonb;
begin
  perform public.exige_perfil_ativo();

  -- Comparação só existe com período fechado: o anterior do mesmo tamanho.
  if p_de is not null and p_ate is not null then
    v_de_antes := p_de - (p_ate - p_de);
  end if;

  with ped as (
    select p.id, p.conta_id, p.total, p.unidades, p.pago_em,
           p.pago_em at time zone 'America/Sao_Paulo' as local,
           (p_de is not null and p.pago_em < p_de) as antes
    from public.pedidos p
    where p.cancelado_em is null
      and p.pago_em is not null
      and (v_contas is null or p.conta_id = any(v_contas))
      and (coalesce(v_de_antes, p_de) is null or p.pago_em >= coalesce(v_de_antes, p_de))
      and (p_ate is null or p.pago_em < p_ate)
      and not (extract(dow from p.pago_em at time zone 'America/Sao_Paulo')::int = any(v_dow))
      and not (extract(month from p.pago_em at time zone 'America/Sao_Paulo')::int = any(v_mes))
      and not (extract(quarter from p.pago_em at time zone 'America/Sao_Paulo')::int = any(v_tri))
      and not (extract(hour from p.pago_em at time zone 'America/Sao_Paulo')::int = any(v_hora))
  ),
  atual as (select * from ped where not antes),
  itens as (
    select i.quantidade, i.preco_unitario, i.titulo, i.foto_url, i.ref_anuncio,
           a.id as pid, s.id as sku_id, s.codigo, s.descricao, s.foto_url as sku_foto, s.categoria_ml_id
    from atual a
    join public.pedido_itens i on i.pedido_id = a.id
    left join public.mapeamentos_anuncio m
      on m.conta_id = a.conta_id and m.ref_anuncio = i.ref_anuncio
     and coalesce(m.ref_variacao, '') = coalesce(i.ref_variacao, '')
    left join public.skus s on s.id = m.sku_id
  ),
  -- O gráfico por dia vai do começo ao fim do período; sem começo, do
  -- primeiro pedido; sem fim, até hoje. Dia sem venda entra com zero.
  dias as (
    select d::date as dia
    from generate_series(
      coalesce((p_de at time zone 'America/Sao_Paulo')::date, (select min(local)::date from atual), v_hoje),
      least(coalesce(((p_ate - interval '1 microsecond') at time zone 'America/Sao_Paulo')::date, v_hoje),
            greatest(v_hoje, coalesce((p_de at time zone 'America/Sao_Paulo')::date, v_hoje))),
      interval '1 day'
    ) d
  )
  select jsonb_build_object(
    'tem_comparacao', v_de_antes is not null,
    'resumo', (
      select jsonb_build_object(
        'faturamento', coalesce(sum(total) filter (where not antes), 0),
        'pedidos', count(*) filter (where not antes),
        'unidades', coalesce(sum(unidades) filter (where not antes), 0),
        'faturamento_antes', coalesce(sum(total) filter (where antes), 0),
        'pedidos_antes', count(*) filter (where antes)
      ) from ped
    ),
    'conferidos', (
      select count(*) from public.conferencias c
      join public.pacotes pa on pa.id = c.pacote_id
      where c.situacao = 'concluida'
        and (v_contas is null or pa.conta_id = any(v_contas))
        and (p_de is null or c.concluida_em >= p_de)
        and (p_ate is null or c.concluida_em < p_ate)
    ),
    'conferidos_antes', (
      select count(*) from public.conferencias c
      join public.pacotes pa on pa.id = c.pacote_id
      where v_de_antes is not null and c.situacao = 'concluida'
        and (v_contas is null or pa.conta_id = any(v_contas))
        and c.concluida_em >= v_de_antes and c.concluida_em < p_de
    ),
    'por_dia', (
      select coalesce(jsonb_agg(jsonb_build_object('dia', d.dia, 'total', coalesce(x.total, 0), 'pedidos', coalesce(x.pedidos, 0)) order by d.dia), '[]')
      from dias d
      left join (select local::date as dia, sum(total) as total, count(*) as pedidos from atual group by 1) x on x.dia = d.dia
    ),
    'por_hora', (
      select jsonb_agg(jsonb_build_object('hora', h, 'pedidos', coalesce(x.n, 0)) order by h)
      from generate_series(0, 23) h
      left join (select extract(hour from local)::int as hr, count(*) as n from atual group by 1) x on x.hr = h
    ),
    'por_conta', (
      select coalesce(jsonb_agg(x order by x.vendas desc), '[]') from (
        select ct.id, ct.apelido, em.nome_curto as empresa,
               coalesce(sum(a.total), 0) as vendas, count(a.id) as pedidos, coalesce(sum(a.unidades), 0) as itens
        from atual a
        join public.contas ct on ct.id = a.conta_id
        left join public.empresas em on em.id = ct.empresa_emissora_id
        group by ct.id, ct.apelido, em.nome_curto
      ) x
    ),
    'por_empresa', (
      select coalesce(jsonb_agg(x order by x.vendas desc), '[]') from (
        select em.id, em.nome_curto as empresa, em.razao_social as razao,
               array_agg(distinct ct.apelido order by ct.apelido) as contas,
               coalesce(sum(a.total), 0) as vendas, count(a.id) as pedidos, coalesce(sum(a.unidades), 0) as itens
        from atual a
        join public.contas ct on ct.id = a.conta_id
        left join public.empresas em on em.id = ct.empresa_emissora_id
        group by em.id, em.nome_curto, em.razao_social
      ) x
    ),
    'por_categoria', (
      select coalesce(jsonb_agg(x order by x.sem, x.vendas desc), '[]') from (
        select coalesce(c.nome, 'Sem categoria no Catálogo') as categoria, (c.nome is null) as sem,
               coalesce(sum(i.quantidade * i.preco_unitario), 0) as vendas
        from itens i left join public.ml_categorias c on c.id = i.categoria_ml_id
        group by c.nome
      ) x
    ),
    'produtos', (
      select coalesce(jsonb_agg(x order by x.vendas desc), '[]') from (
        select coalesce(i.sku_id::text, 'anuncio:' || max(i.ref_anuncio)) as chave,
               coalesce(i.descricao, max(i.titulo)) as titulo,
               i.codigo,
               coalesce(max(i.foto_url), i.sku_foto) as foto_url,
               coalesce(sum(i.quantidade * i.preco_unitario), 0) as vendas,
               count(distinct i.pid) as pedidos,
               coalesce(sum(i.quantidade), 0) as itens,
               (i.sku_id is not null) as mapeado
        from itens i
        group by i.sku_id, i.codigo, i.descricao, i.sku_foto, case when i.sku_id is null then i.ref_anuncio end
        order by 5 desc
        limit 300
      ) x
    ),
    'esteira', (
      select coalesce(jsonb_object_agg(etapa, n), '{}') from (
        select pa.etapa::text as etapa, count(*) as n from public.pacotes pa
        where pa.etapa in ('aberto','faturado','separar','conferir','pronto')
          and (v_contas is null or pa.conta_id = any(v_contas))
        group by 1
      ) x
    ),
    'prazos', (
      select jsonb_build_object(
        'atrasados', count(*) filter (where e.limite_envio_em < now()),
        'vencendo_em_2h', count(*) filter (where e.limite_envio_em >= now() and e.limite_envio_em < now() + interval '2 hours'),
        'vencendo_hoje', count(*) filter (where e.limite_envio_em >= now() + interval '2 hours' and e.limite_envio_em < now() + interval '8 hours')
      )
      from public.pacotes pa join public.envios e on e.id = pa.envio_id
      where pa.etapa <> all (array['enviado','pronto','retido','entregue']::public.etapa[])
        and (v_contas is null or pa.conta_id = any(v_contas))
    )
  ) into r;

  return r;
end;
$$;

revoke all on function public.painel_dados(timestamptz, timestamptz, uuid[], jsonb) from public, anon;
grant execute on function public.painel_dados(timestamptz, timestamptz, uuid[], jsonb) to authenticated;
