-- O estoque passa a receber lançamento à mão e planilha, como no Bling.
--
-- Decisão dela em 03/12: o saldo não entra no cadastro do produto; entra
-- "por fora" — pelo cubinho da lista (Entrada, Saída ou Balanço) ou por
-- planilha. Tudo cai na mesma razão append-only: nada aqui guarda saldo.
--
-- Duas diferenças do Bling, de propósito:
--   * a observação é obrigatória — o lançamento fica para sempre na razão, e
--     é ela que explica por que o saldo mudou;
--   * não há preço de compra nem custo — "só quantidade por enquanto".

-- ------------------------------------------------------------ itens por caixa
-- Mora no Estoque, não no Catálogo (ordem dela). Alimenta o recebimento.
alter table public.skus
  add column if not exists itens_por_caixa integer
  constraint itens_por_caixa_positivo check (itens_por_caixa is null or itens_por_caixa > 0);

-- ----------------------------------------------------- o lançamento do cubinho
create or replace function public.lancar_no_estoque(
  p_sku_id uuid,
  p_tipo text,
  p_quantidade integer,
  p_observacao text
)
returns table(ok boolean, motivo text, lancado integer, saldo integer)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_pool uuid;
  v_saldo integer;
  v_q integer;
  v_obs text := btrim(coalesce(p_observacao, ''));
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_estoque') then
    return query select false, 'sem_permissao', 0, null::integer; return;
  end if;
  if p_tipo is null or p_tipo not in ('entrada', 'saida', 'balanco') then
    return query select false, 'tipo_invalido', 0, null::integer; return;
  end if;
  -- Balanço aceita zero ("não tem nenhum"); entrada e saída de zero não são
  -- lançamento nenhum.
  if p_quantidade is null or p_quantidade < 0
     or (p_tipo <> 'balanco' and p_quantidade = 0) then
    return query select false, 'quantidade_invalida', 0, null::integer; return;
  end if;
  if v_obs = '' then
    return query select false, 'observacao_obrigatoria', 0, null::integer; return;
  end if;
  if not exists (select 1 from public.skus s where s.id = p_sku_id and s.ativo) then
    return query select false, 'sku_nao_encontrado', 0, null::integer; return;
  end if;

  select p.id into v_pool from public.pools_estoque p where p.ativo order by p.criado_em limit 1;
  if v_pool is null then
    return query select false, 'sem_pool_de_estoque', 0, null::integer; return;
  end if;

  -- Dois lançamentos do mesmo produto ao mesmo tempo não podem ler o mesmo
  -- saldo: o balanço calcula a diferença a partir dele.
  perform pg_advisory_xact_lock(hashtextextended('estoque:' || p_sku_id::text, 0));

  select coalesce(sum(m.quantidade), 0)::integer into v_saldo
    from public.estoque_movimentos m
   where m.sku_id = p_sku_id and m.pool_id = v_pool;

  v_q := case p_tipo
           when 'entrada' then p_quantidade
           when 'saida'   then -p_quantidade
           else p_quantidade - v_saldo
         end;

  -- Balanço que bate com o saldo não lança nada: não há diferença a explicar.
  if v_q = 0 then
    return query select true, 'sem_diferenca', 0, v_saldo; return;
  end if;

  insert into public.estoque_movimentos
    (sku_id, pool_id, tipo, quantidade, origem_texto, motivo, criado_por)
  values (
    p_sku_id, v_pool,
    (case p_tipo when 'entrada' then 'entrada_avulsa'
                 when 'saida'   then 'saida_avulsa'
                 else 'ajuste_inventario' end)::public.movimento_estoque_tipo,
    v_q,
    case p_tipo when 'entrada' then 'Lançamento · entrada'
                when 'saida'   then 'Lançamento · saída'
                else 'Lançamento · balanço' end,
    v_obs,
    auth.uid()
  );

  return query select true, 'ok', v_q, v_saldo + v_q;
end;
$$;

-- ------------------------------------------------------------------ a planilha
-- Duas passadas com a mesma função: primeiro a prévia (p_lancar = false), que
-- não grava nada e devolve o que casou e o que não casou; depois, com ela
-- conferida, o lançamento (p_lancar = true).
--
-- Código repetido ou quantidade inválida trava o lançamento inteiro: lançar
-- "a primeira linha" de um código repetido seria escolher por ela.
-- Código que não existe no catálogo não trava — fica de fora, nomeado.
create or replace function public.importar_planilha_estoque(
  p_linhas jsonb,
  p_tipo text,
  p_observacao text,
  p_lancar boolean default false
)
returns table(
  ok boolean, motivo text,
  casaram integer, nao_existem text[], repetidos text[], invalidos text[],
  fora_da_planilha integer, total_pecas bigint, lancados integer
)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_pool uuid;
  v_obs text := btrim(coalesce(p_observacao, ''));
  v_grupo uuid := gen_random_uuid();
  v_casaram integer;
  v_nao text[];
  v_rep text[];
  v_inv text[];
  v_fora integer;
  v_total bigint;
  v_n integer := 0;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_estoque') then
    return query select false, 'sem_permissao', 0, '{}'::text[], '{}'::text[], '{}'::text[], 0, 0::bigint, 0; return;
  end if;
  if p_tipo is null or p_tipo not in ('entrada', 'balanco') then
    return query select false, 'tipo_invalido', 0, '{}'::text[], '{}'::text[], '{}'::text[], 0, 0::bigint, 0; return;
  end if;
  if p_linhas is null or jsonb_typeof(p_linhas) <> 'array' or jsonb_array_length(p_linhas) = 0 then
    return query select false, 'planilha_vazia', 0, '{}'::text[], '{}'::text[], '{}'::text[], 0, 0::bigint, 0; return;
  end if;

  select p.id into v_pool from public.pools_estoque p where p.ativo order by p.criado_em limit 1;
  if v_pool is null then
    return query select false, 'sem_pool_de_estoque', 0, '{}'::text[], '{}'::text[], '{}'::text[], 0, 0::bigint, 0; return;
  end if;

  with linhas as (
    select upper(btrim(e->>'codigo')) as codigo,
           btrim(coalesce(e->>'quantidade', '')) as qtd
      from jsonb_array_elements(p_linhas) e
     where coalesce(btrim(e->>'codigo'), '') <> ''
  ),
  rep as (
    select l.codigo from linhas l group by l.codigo having count(*) > 1
  ),
  -- CASE garante a ordem: o cast só roda no que já se sabe que é número.
  inv as (
    select distinct l.codigo from linhas l
     where case when l.qtd ~ '^[0-9]{1,9}$'
                then (p_tipo = 'entrada' and l.qtd::integer = 0)
                else true end
  ),
  casadas as (
    select s.id as sku_id,
           case when l.qtd ~ '^[0-9]{1,9}$' then l.qtd::integer end as q
      from linhas l
      join public.skus s on upper(btrim(s.codigo)) = l.codigo and s.ativo
     where l.codigo not in (select r.codigo from rep r)
       and l.codigo not in (select i.codigo from inv i)
  )
  select (select count(*) from casadas)::integer,
         (select coalesce(array_agg(distinct l.codigo order by l.codigo), '{}')
            from linhas l
           where not exists (select 1 from public.skus s
                              where upper(btrim(s.codigo)) = l.codigo and s.ativo)),
         (select coalesce(array_agg(r.codigo order by r.codigo), '{}') from rep r),
         (select coalesce(array_agg(i.codigo order by i.codigo), '{}') from inv i),
         (select count(*) from public.skus s
           where s.ativo and upper(btrim(s.codigo)) not in (select l.codigo from linhas l))::integer,
         (select coalesce(sum(c.q), 0) from casadas c)
    into v_casaram, v_nao, v_rep, v_inv, v_fora, v_total;

  if not coalesce(p_lancar, false) then
    return query select true, 'previa', v_casaram, v_nao, v_rep, v_inv, v_fora, v_total, 0; return;
  end if;

  if v_obs = '' then
    return query select false, 'observacao_obrigatoria', v_casaram, v_nao, v_rep, v_inv, v_fora, v_total, 0; return;
  end if;
  if cardinality(v_rep) > 0 or cardinality(v_inv) > 0 then
    return query select false, 'planilha_com_erros', v_casaram, v_nao, v_rep, v_inv, v_fora, v_total, 0; return;
  end if;
  if v_casaram = 0 then
    return query select false, 'nada_para_lancar', v_casaram, v_nao, v_rep, v_inv, v_fora, v_total, 0; return;
  end if;

  -- O balanço lança a diferença contra o saldo de agora; nenhum outro
  -- lançamento pode entrar no meio.
  lock table public.estoque_movimentos in share row exclusive mode;

  with linhas as (
    select upper(btrim(e->>'codigo')) as codigo,
           btrim(coalesce(e->>'quantidade', '')) as qtd
      from jsonb_array_elements(p_linhas) e
     where coalesce(btrim(e->>'codigo'), '') <> ''
  ),
  casadas as (
    select s.id as sku_id, l.qtd::integer as q
      from linhas l
      join public.skus s on upper(btrim(s.codigo)) = l.codigo and s.ativo
  ),
  saldos as (
    select m.sku_id, sum(m.quantidade)::integer as s
      from public.estoque_movimentos m
     where m.pool_id = v_pool
     group by m.sku_id
  ),
  a_lancar as (
    select c.sku_id,
           case when p_tipo = 'entrada' then c.q else c.q - coalesce(sd.s, 0) end as d
      from casadas c
      left join saldos sd on sd.sku_id = c.sku_id
  )
  insert into public.estoque_movimentos
    (sku_id, pool_id, tipo, quantidade, origem_texto, motivo, grupo_id, criado_por)
  select a.sku_id, v_pool,
         (case when p_tipo = 'entrada' then 'entrada_avulsa' else 'ajuste_inventario' end)::public.movimento_estoque_tipo,
         a.d,
         case when p_tipo = 'entrada' then 'Planilha · entrada' else 'Planilha · balanço' end,
         v_obs, v_grupo, auth.uid()
    from a_lancar a
   where a.d <> 0;

  get diagnostics v_n = row_count;

  return query select true, 'ok', v_casaram, v_nao, v_rep, v_inv, v_fora, v_total, v_n;
end;
$$;

-- ------------------------------------------------- a ficha do produto no Estoque
-- Descrição e itens por caixa. A sincronização do Bling não sobrescreve a
-- descrição (o upsert só mexe em erp_ref, foto vazia e data), então o que se
-- escreve aqui fica.
create or replace function public.atualizar_produto_no_estoque(
  p_sku_id uuid,
  p_descricao text,
  p_itens_por_caixa integer
)
returns table(ok boolean, motivo text)
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform public.exige_perfil_ativo();
  if not (public.pode('mexer_estoque') or public.pode('mexer_catalogo')) then
    return query select false, 'sem_permissao'; return;
  end if;
  if coalesce(btrim(p_descricao), '') = '' then
    return query select false, 'descricao_vazia'; return;
  end if;
  if p_itens_por_caixa is not null and p_itens_por_caixa <= 0 then
    return query select false, 'itens_por_caixa_invalido'; return;
  end if;

  update public.skus
     set descricao = btrim(p_descricao),
         itens_por_caixa = p_itens_por_caixa,
         atualizado_em = now()
   where id = p_sku_id and ativo;

  if not found then
    return query select false, 'sku_nao_encontrado'; return;
  end if;
  return query select true, 'ok';
end;
$$;

-- --------------------------------------------------------- códigos de barras
-- Mais de um por produto é normal: a embalagem muda e o galpão tem as duas.
-- O mesmo código em dois produtos não: a bancada não saberia qual é.
create or replace function public.adicionar_codigo_de_barras(p_sku_id uuid, p_codigo text)
returns table(ok boolean, motivo text, outro_produto text)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_cod text := btrim(coalesce(p_codigo, ''));
  v_outro text;
begin
  perform public.exige_perfil_ativo();
  if not (public.pode('mexer_estoque') or public.pode('mexer_catalogo')) then
    return query select false, 'sem_permissao', null::text; return;
  end if;
  if v_cod !~ '^[0-9]{8,14}$' then
    return query select false, 'codigo_invalido', null::text; return;
  end if;
  if not exists (select 1 from public.skus s where s.id = p_sku_id and s.ativo) then
    return query select false, 'sku_nao_encontrado', null::text; return;
  end if;
  if exists (select 1 from public.sku_codigos_barras b where b.sku_id = p_sku_id and b.codigo = v_cod) then
    return query select false, 'ja_cadastrado', null::text; return;
  end if;

  select s.codigo into v_outro
    from public.sku_codigos_barras b
    join public.skus s on s.id = b.sku_id and s.ativo
   where b.codigo = v_cod and b.sku_id <> p_sku_id
   limit 1;
  if v_outro is not null then
    return query select false, 'codigo_em_outro_produto', v_outro; return;
  end if;

  insert into public.sku_codigos_barras (sku_id, codigo, tipo, principal)
  values (p_sku_id, v_cod, 'ean',
          not exists (select 1 from public.sku_codigos_barras b where b.sku_id = p_sku_id and b.principal));

  return query select true, 'ok', null::text;
end;
$$;

create or replace function public.remover_codigo_de_barras(p_id uuid)
returns table(ok boolean, motivo text)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_sku uuid;
  v_principal boolean;
begin
  perform public.exige_perfil_ativo();
  if not (public.pode('mexer_estoque') or public.pode('mexer_catalogo')) then
    return query select false, 'sem_permissao'; return;
  end if;

  delete from public.sku_codigos_barras where id = p_id
  returning sku_id, principal into v_sku, v_principal;
  if v_sku is null then
    return query select false, 'codigo_nao_encontrado'; return;
  end if;

  -- O principal saiu: o mais antigo que sobrou assume, para o produto não
  -- ficar com código mas sem principal.
  if v_principal then
    update public.sku_codigos_barras set principal = true
     where id = (select b.id from public.sku_codigos_barras b
                  where b.sku_id = v_sku order by b.criado_em limit 1);
  end if;

  return query select true, 'ok';
end;
$$;
