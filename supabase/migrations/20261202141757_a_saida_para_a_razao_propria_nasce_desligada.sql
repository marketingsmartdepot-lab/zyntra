-- A saida para a razao propria do ZYNTRA. NASCE DESLIGADA, por ordem dela:
-- "saida tambem pra quando mudarmos para esse sistema, mas deixa desligado por
-- enquanto".
--
-- O ponto desta migration nao e fazer a saida funcionar hoje -- e tornar a
-- BAIXA DUPLA IMPOSSIVEL quando ela ligar. Enquanto Bling e ZYNTRA puderem
-- baixar o mesmo pedido, a troca e um risco; depois dela, e um interruptor.
--
-- POR CONTA, nao por lote. Decisao dela de 22/09: "corte da Lexos por CNPJ,
-- conforme migra, nunca por lote". Entao o destino da baixa e escolhido conta
-- por conta, e as duas chaves da mesma conta nao podem estar ligadas juntas --
-- isso e CHECK no banco, nao disciplina de quem clica.
--
-- POR QUE A FILA E NAO MOVIMENTO DIRETO NO GATILHO. O gatilho roda no INSERT do
-- pedido, e nesse instante os itens dele ainda nao foram gravados: a varredura
-- grava o pedido primeiro e os itens em seguida. Era por isso que a baixa do
-- Bling ja nascia como fila. A razao propria herda a mesma forma -- uma fila,
-- dois drenos, e o destino decide qual.
--
-- O MOMENTO DA BAIXA nao muda: na chegada da venda, como ela decidiu em 16/10.
-- O motivo segue valendo e ficou provado em 10/11, quando 19 pedidos passaram
-- dias sem nota porque o ML segurou o envio: se a baixa esperasse a nota,
-- aquelas pecas estariam vendidas e anunciadas como disponiveis por dias.

-- ------------------------------------------------- o interruptor, por conta

alter table public.contas
  add column if not exists estoque_proprio boolean not null default false;

comment on column public.contas.estoque_proprio is
  'Esta conta baixa no estoque do proprio ZYNTRA em vez de mandar ao Bling. '
  'Ligar isto E o corte daquela conta: e mutuamente exclusivo com '
  'baixa_estoque_automatica, por CHECK.';

-- A garantia que faz a troca ser segura. Sem ela, um clique distraido baixa a
-- mesma peca duas vezes e ninguem descobre ate o inventario.
alter table public.contas
  add constraint uma_baixa_so_por_conta
  check (not (baixa_estoque_automatica and estoque_proprio));

-- ------------------------------------------------- o destino de cada baixa

alter table public.baixas_estoque
  add column if not exists destino text not null default 'bling'
  check (destino in ('bling', 'zyntra'));

comment on column public.baixas_estoque.destino is
  'Para onde esta baixa vai: o Bling pela API, ou a razao propria do ZYNTRA. '
  'Gravado na hora de enfileirar, pelo interruptor da conta -- nao relido '
  'depois, senao uma baixa enfileirada antes do corte sairia pelo caminho '
  'novo e a outra ponta nunca saberia.';

create index if not exists baixas_estoque_destino
  on public.baixas_estoque (destino, situacao)
  where situacao = 'pendente';

-- ------------------------------------------------- o gatilho escolhe o destino

create or replace function public.enfileirar_baixa_do_pedido()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_geral boolean;
  v_deposito text;
  v_para_bling boolean;
  v_proprio boolean;
  v_destino text;
begin
  select c.ativo, c.deposito_ref into v_geral, v_deposito
  from public.erp_config c where c.id;

  -- A venda chegou.
  if tg_op = 'INSERT' then
    if coalesce(new.situacao_canal, '') = 'cancelled' then
      return new;
    end if;

    select ct.baixa_estoque_automatica, ct.estoque_proprio
      into v_para_bling, v_proprio
    from public.contas ct where ct.id = new.conta_id;

    -- As duas nunca sao verdade juntas (CHECK em contas), entao esta escolha
    -- nao tem empate possivel.
    if coalesce(v_proprio, false) then
      v_destino := 'zyntra';
    elsif coalesce(v_geral, false) and coalesce(v_para_bling, false) then
      v_destino := 'bling';
    else
      -- Nenhum dos dois ligado: a fila nao acumula. Mesma regra de 16/10 --
      -- venda anterior ao corte nao entra, senao ligar faria dias de acumulo
      -- disparar de uma vez sobre estoque que a outra ponta ja baixou.
      return new;
    end if;

    insert into public.baixas_estoque (pedido_id, tipo, deposito_ref, destino)
    values (new.id, 'baixa', v_deposito, v_destino)
    on conflict (pedido_id, tipo) do nothing;

    return new;
  end if;

  -- A venda foi cancelada. Só devolve o que REALMENTE saiu: se a baixa não
  -- chegou a ser enviada, não há nada para estornar, e mandar um estorno
  -- sozinho criaria estoque que nunca existiu.
  --
  -- Sem nenhuma das travas aqui, de propósito: peça que já saiu da
  -- prateleira tem que voltar mesmo que alguém desligue a conta ou o
  -- geral no meio do caminho. E o estorno volta pelo MESMO destino por onde a
  -- baixa saiu -- devolver no Bling o que saiu da razao do ZYNTRA criaria
  -- estoque dos dois lados.
  if coalesce(new.situacao_canal, '') = 'cancelled'
     and coalesce(old.situacao_canal, '') is distinct from 'cancelled' then

    declare
      v_dep_da_baixa text;
      v_dest_da_baixa text;
    begin
      select b.deposito_ref, b.destino into v_dep_da_baixa, v_dest_da_baixa
      from public.baixas_estoque b
      where b.pedido_id = new.id and b.tipo = 'baixa' and b.situacao = 'enviada';

      if found then
        insert into public.baixas_estoque (pedido_id, tipo, deposito_ref, destino)
        values (new.id, 'estorno', v_dep_da_baixa, v_dest_da_baixa)
        on conflict (pedido_id, tipo) do nothing;
      end if;
    end;
  end if;

  return new;
end;
$function$;

-- ------------------------------------------------- o dreno do Bling se limita

-- Troca cirurgica: o dreno do Bling passa a ignorar o que e da razao propria.
-- Sem isto, ligar a conta nova faria a mesma baixa sair pelos dois lados.
do $mig$
declare
  v_def text;
  v_novo text;
begin
  v_def := pg_get_functiondef('public.drenar_baixas'::regproc);

  if (select count(*) from regexp_matches(v_def,
        'where b\.situacao = ''pendente''', 'g')) <> 1 then
    raise exception 'ancora do dreno nao apareceu exatamente uma vez';
  end if;

  v_novo := replace(v_def,
    'where b.situacao = ''pendente''',
    'where b.situacao = ''pendente''' || E'\n      -- Baixa da razao propria do ZYNTRA nao vai ao Bling: quem a lanca e'
    || E'\n      -- lancar_baixas_no_estoque(). Sem este filtro, ligar o estoque'
    || E'\n      -- proprio baixaria a mesma peca nos dois lugares.'
    || E'\n      and b.destino = ''bling''');

  execute v_novo;
end;
$mig$;

-- ------------------------------------------------- o dreno da razao propria

/**
 * Lanca na razao as baixas cuja conta ja foi cortada para o ZYNTRA.
 *
 * Sem cron, de proposito: nasce desligada. Quando a primeira conta for
 * cortada, isto entra no agendador -- e so ai.
 *
 * Nao fala com ninguem de fora: le a fila, materializa os itens e lanca
 * movimento. Por isso nao tem tentativa nem reenvio -- lancamento local nao
 * falha por rede, e se falhar por dado, falhar alto e melhor que insistir.
 */
create or replace function public.lancar_baixas_no_estoque(p_limite integer default 50)
returns table(baixas integer, movimentos integer, sem_item integer)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_b record;
  v_pool uuid;
  v_itens integer;
  v_n integer;
  n_b integer := 0; n_m integer := 0; n_s integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('zyntra.lancar_baixas_no_estoque')) then
    return query select 0, 0, 0; return;
  end if;

  select id into v_pool from public.pools_estoque where ativo order by criado_em limit 1;
  if v_pool is null then
    return query select 0, 0, 0; return;
  end if;

  for v_b in
    select b.id, b.tipo, b.pedido_id,
           (select p.ref_externa from public.pedidos p where p.id = b.pedido_id)
             as pedido_no_canal
    from public.baixas_estoque b
    where b.situacao = 'pendente'
      and b.destino = 'zyntra'
    order by b.criada_em
    limit greatest(coalesce(p_limite, 50), 1)
    for update skip locked
  loop
    n_b := n_b + 1;

    -- Os itens nao existiam quando o gatilho enfileirou. Materializa agora.
    v_itens := public.materializar_itens_da_baixa(v_b.id);

    if coalesce(v_itens, 0) = 0 then
      n_s := n_s + 1;
      update public.baixas_estoque
         set situacao = 'pendente',
             erro = 'sem item para lancar: pedido sem item mapeado a SKU',
             tentar_apos = now() + interval '30 minutes'
       where id = v_b.id;
      continue;
    end if;

    -- Baixa sai negativa, estorno volta positivo. O sinal e do tipo do
    -- documento, nunca do leitor.
    insert into public.estoque_movimentos
      (sku_id, pool_id, tipo, quantidade, pedido_id, grupo_id, origem_texto)
    select i.sku_id, v_pool,
           case when v_b.tipo = 'estorno' then 'entrada_devolucao'::public.movimento_estoque_tipo
                else 'saida_venda'::public.movimento_estoque_tipo end,
           case when v_b.tipo = 'estorno' then i.quantidade else -i.quantidade end,
           v_b.pedido_id, v_b.id,
           case when v_b.tipo = 'estorno' then 'Estorno do pedido ' else 'Pedido ' end
             || coalesce(v_b.pedido_no_canal, '?')
    from public.baixas_estoque_itens i
    where i.baixa_id = v_b.id
      and i.quantidade > 0;

    get diagnostics v_n = row_count;
    n_m := n_m + v_n;

    update public.baixas_estoque
       set situacao = 'enviada', enviada_em = now(), erro = null
     where id = v_b.id;

    update public.baixas_estoque_itens
       set situacao = 'enviada', enviada_em = now()
     where baixa_id = v_b.id;
  end loop;

  return query select n_b, n_m, n_s;
end;
$$;
