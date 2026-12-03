-- "Pedidos enviados" no lugar de "Pedidos conferidos": a conferência ainda é
-- feita na Lexos, então a bancada do ZYNTRA contava zero. Enviado é o pacote
-- que saiu do galpão — entrou na etapa Enviado — dentro do período.
create or replace function public.painel_enviados(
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
  r jsonb;
begin
  perform public.exige_perfil_ativo();
  if p_de is not null and p_ate is not null then
    v_de_antes := p_de - (p_ate - p_de);
  end if;

  -- A primeira vez que cada pacote entrou em Enviado: um pacote que voltou e
  -- saiu de novo conta uma vez só.
  with saidas as (
    select ev.pacote_id, min(ev.em) as em
    from public.eventos_pacote ev
    join public.pacotes pa on pa.id = ev.pacote_id
    where ev.tipo = 'etapa' and ev.para = 'enviado'
      and (v_contas is null or pa.conta_id = any(v_contas))
    group by ev.pacote_id
  ),
  filtradas as (
    select s.em from saidas s
    where (coalesce(v_de_antes, p_de) is null or s.em >= coalesce(v_de_antes, p_de))
      and (p_ate is null or s.em < p_ate)
      and not (extract(dow from s.em at time zone 'America/Sao_Paulo')::int = any(v_dow))
      and not (extract(month from s.em at time zone 'America/Sao_Paulo')::int = any(v_mes))
      and not (extract(quarter from s.em at time zone 'America/Sao_Paulo')::int = any(v_tri))
      and not (extract(hour from s.em at time zone 'America/Sao_Paulo')::int = any(v_hora))
  )
  select jsonb_build_object(
    'enviados', count(*) filter (where p_de is null or em >= p_de),
    'enviados_antes', count(*) filter (where p_de is not null and em < p_de)
  ) into r
  from filtradas;

  return r;
end;
$$;

revoke all on function public.painel_enviados(timestamptz, timestamptz, uuid[], jsonb) from public, anon;
grant execute on function public.painel_enviados(timestamptz, timestamptz, uuid[], jsonb) to authenticated;
