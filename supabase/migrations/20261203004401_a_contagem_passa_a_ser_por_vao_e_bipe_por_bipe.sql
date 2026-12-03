-- A contagem passa a ser por vao, bipe por bipe, com rastro de cada bipe.
--
-- Decisoes dela em 02/12/2026, no desenho:
--
--   "bipe produto por produto e ai da o saldo -- assim erra menos"
--   "bipa um, ai vai abrir aquele SKU, ai bipa todo aquele produto e fecha"
--   "pode ser por posicao, mas depois no estoque tem que bater ele cheio"
--   "guarda cada bipe sim"
--
-- QUEM NAO DIGITA NAO ERRA DE DIGITACAO, e quem nao soma de cabeca nao erra a
-- soma: o contado deixa de ser um numero que alguem informa e passa a ser a
-- QUANTIDADE DE BIPES. Entao `contar_no_inventario`, que recebia o total, sai.
--
-- CADA BIPE FICA GUARDADO, com a hora. E o que deixa o sistema achar o bipe
-- duplo sozinho: dois bipes do mesmo vao com menos de um segundo entre eles
-- nao sao duas pecas -- peca na mao nao troca nesse tempo. Sem o rastro, esse
-- erro so apareceria no inventario seguinte, como peca que sumiu, e ninguem
-- ligaria a causa.
--
-- DESFAZER E MARCA, NAO EXCLUSAO. Apagar a linha apagaria junto a prova do
-- bipe duplo -- exatamente o que o rastro existe para mostrar.
--
-- O CONTADO NAO E COLUNA. Guardar o total ao lado dos bipes criaria duas
-- verdades que podem divergir, o mesmo motivo pelo qual o saldo do estoque nao
-- e coluna. Ele vem da view `inventarios_contagem`.
--
-- "BATER CHEIO" E A REGRA MAIS IMPORTANTE DAQUI. Contar por vao e rapido, mas
-- ajustar um SKU contando so um dos vaos dele apagaria da razao as pecas do
-- vao que ninguem visitou -- contagem parcial virando perda, por omissao.
-- Entao o fechamento separa:
--
--   SKU com TODOS os vaos conhecidos contados -> ajusta, vao por vao
--   SKU com algum vao de fora                 -> NAO ajusta, fica listado
--
-- "Vao conhecido" inclui o vao NULO: enquanto o layout do porta-pallet nao
-- fechar, todo movimento nasce sem posicao, e esse estoque tambem precisa ser
-- contado antes de o SKU poder ser ajustado. No saldo inicial isso nao atrapalha
-- -- com saldo zero nao existe vao conhecido, entao a primeira contagem fecha
-- completa e a razao nasce dela.
--
-- A completude e VIEW e nao tabela temporaria dentro da funcao: a tela precisa
-- dela para marcar o SKU incompleto antes de alguem apertar fechar, e duas
-- copias dessa conta divergiriam no pior momento.

-- ----------------------------------------------------------- o rastro

create table public.inventarios_bipes (
  id uuid primary key default gen_random_uuid(),
  inventario_id uuid not null references public.inventarios(id) on delete cascade,
  sku_id uuid not null references public.skus(id),
  posicao text,

  -- clock_timestamp() e nao now(): now() e o inicio da transacao e seria
  -- igual para bipes da mesma chamada, o que apagaria justamente a diferenca
  -- de fracao de segundo que denuncia o bipe duplo.
  bipado_em timestamptz not null default clock_timestamp(),
  bipado_por uuid references public.perfis(id),

  -- O codigo que o leitor mandou, como veio. Serve para explicar depois por
  -- que um bipe casou com este SKU.
  codigo_lido text,

  desfeito_em timestamptz,
  desfeito_por uuid references public.perfis(id)
);

comment on table public.inventarios_bipes is
  'Um bipe, uma peca. O contado e a contagem dos bipes vivos, nunca um numero '
  'informado. Desfazer marca `desfeito_em` em vez de apagar: a linha desfeita '
  'e a prova do bipe duplo.';

create index inventarios_bipes_onde
  on public.inventarios_bipes (inventario_id, sku_id, coalesce(posicao, ''));
create index inventarios_bipes_quando
  on public.inventarios_bipes (inventario_id, bipado_em desc);

alter table public.inventarios_bipes enable row level security;

create policy "equipe le bipes de inventario" on public.inventarios_bipes
  for select using ((select public.e_da_equipe()));

-- ----------------------------------------------------------- a linha do vao

-- Zero linhas nesta tabela, entao da para remodelar sem migrar nada.
alter table public.inventarios_itens
  drop constraint if exists inventarios_itens_inventario_id_sku_id_key;
alter table public.inventarios_itens drop column if exists contado;

alter table public.inventarios_itens
  add column if not exists declarado_vazio boolean not null default false;

comment on column public.inventarios_itens.declarado_vazio is
  'Alguem afirmou que este vao esta vazio. Precisa existir porque bipe nao '
  'conta zero: sem isto, vao que o sistema diz ter peca e nao tem ficaria '
  'indistinguivel de vao que ninguem visitou.';

comment on column public.inventarios_itens.saldo_na_contagem is
  'O que o sistema dizia DESTE VAO quando ele foi aberto. Congelado no primeiro '
  'bipe: fechar horas depois comparando com o saldo de agora culparia a '
  'contagem pelas vendas do dia.';

-- UNIQUE com coalesce porque NULL nao casa com NULL num unique comum, e o vao
-- nulo ("sem posicao") precisa ser uma linha so por SKU.
create unique index inventarios_itens_vao
  on public.inventarios_itens (inventario_id, sku_id, coalesce(posicao, ''));

-- ----------------------------------------------------------- a contagem

create view public.inventarios_contagem
with (security_invoker = true)
as
  select
    i.inventario_id,
    i.sku_id,
    s.codigo,
    s.descricao,
    i.posicao,
    i.declarado_vazio,
    i.saldo_na_contagem,
    (select count(*)::integer from public.inventarios_bipes b
      where b.inventario_id = i.inventario_id
        and b.sku_id = i.sku_id
        and coalesce(b.posicao, '') = coalesce(i.posicao, '')
        and b.desfeito_em is null) as contado,
    (select max(b.bipado_em) from public.inventarios_bipes b
      where b.inventario_id = i.inventario_id
        and b.sku_id = i.sku_id
        and coalesce(b.posicao, '') = coalesce(i.posicao, '')
        and b.desfeito_em is null) as ultimo_bipe
  from public.inventarios_itens i
  join public.skus s on s.id = i.sku_id;

comment on view public.inventarios_contagem is
  'O contado por vao, derivado dos bipes vivos. Se esta view e a tabela de '
  'bipes discordarem, os bipes estao certos.';

-- ----------------------------------------------------------- a completude

create view public.inventarios_completude
with (security_invoker = true)
as
  with alvo as (
    select distinct it.inventario_id, it.sku_id, i.pool_id
      from public.inventarios_itens it
      join public.inventarios i on i.id = it.inventario_id
  ),
  contados as (
    select it.inventario_id, it.sku_id, coalesce(it.posicao, '') as vao
      from public.inventarios_itens it
  ),
  sistema as (
    select a.inventario_id, a.sku_id, coalesce(m.posicao, '') as vao
      from alvo a
      join public.estoque_movimentos m
        on m.sku_id = a.sku_id and m.pool_id = a.pool_id
     group by a.inventario_id, a.sku_id, coalesce(m.posicao, '')
    having sum(m.quantidade) > 0
  )
  select
    a.inventario_id,
    a.sku_id,
    not exists (
      select 1 from sistema s
      where s.inventario_id = a.inventario_id and s.sku_id = a.sku_id
        and not exists (
          select 1 from contados c
          where c.inventario_id = s.inventario_id
            and c.sku_id = s.sku_id and c.vao = s.vao)
    ) as completo,
    (select count(*)::integer from sistema s
      where s.inventario_id = a.inventario_id and s.sku_id = a.sku_id) as vaos_no_sistema,
    (select count(*)::integer from contados c
      where c.inventario_id = a.inventario_id and c.sku_id = a.sku_id) as vaos_contados,
    (select array_agg(s.vao order by s.vao) from sistema s
      where s.inventario_id = a.inventario_id and s.sku_id = a.sku_id
        and not exists (
          select 1 from contados c
          where c.inventario_id = s.inventario_id
            and c.sku_id = s.sku_id and c.vao = s.vao)) as vaos_que_faltam
  from alvo a;

comment on view public.inventarios_completude is
  'Se cada SKU contado bateu cheio: todo vao em que o sistema diz haver peca '
  'dele foi visitado nesta contagem. SKU incompleto nao pode ser ajustado -- '
  'ajustar apagaria da razao o que esta no vao que ninguem contou.';

-- ----------------------------------------------------------- bipar

/**
 * Um bipe, uma peca.
 *
 * Resolve o codigo pela MESMA regra de `bipar_separacao` -- codigo de barras
 * primeiro, codigo do SKU como reserva -- para o coletor se comportar igual nas
 * duas telas. Duas copias de uma regra de leitura divergem, e quem percebe e o
 * operador, na pior hora.
 *
 * No primeiro bipe de um vao, congela o saldo que o sistema tem DAQUELE vao.
 */
create or replace function public.bipar_no_inventario(
  p_inventario_id uuid,
  p_codigo text,
  p_posicao text default null)
returns table(ok boolean, motivo text, id_do_sku uuid, codigo text, descricao text,
              contado integer, saldo_do_sistema integer, bipe_duplo boolean)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_inv record;
  v_lido text := btrim(coalesce(p_codigo, ''));
  v_vao text := nullif(btrim(coalesce(p_posicao, '')), '');
  v_cands uuid[];
  v_sku uuid;
  v_s record;
  v_saldo integer;
  v_antes timestamptz;
  v_duplo boolean := false;
  v_n integer;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_estoque') then
    return query select false, 'sem_permissao', null::uuid, null::text, null::text,
      0, null::integer, false; return;
  end if;

  select * into v_inv from public.inventarios where id = p_inventario_id;
  if not found then
    return query select false, 'inventario_nao_encontrado', null::uuid, null::text,
      null::text, 0, null::integer, false; return;
  end if;
  if v_inv.situacao <> 'aberto' then
    return query select false, 'inventario_ja_' || v_inv.situacao::text, null::uuid,
      null::text, null::text, 0, null::integer, false; return;
  end if;

  if v_lido = '' then
    return query select false, 'codigo_vazio', null::uuid, null::text, null::text,
      0, null::integer, false; return;
  end if;

  select array_agg(distinct cb.sku_id) into v_cands
  from public.sku_codigos_barras cb where cb.codigo = v_lido;

  if v_cands is null or cardinality(v_cands) = 0 then
    select array_agg(s.id) into v_cands
    from public.skus s where upper(btrim(s.codigo)) = upper(v_lido) and s.ativo;
  end if;

  if v_cands is null or cardinality(v_cands) = 0 then
    return query select false, 'desconhecido', null::uuid, v_lido, null::text,
      0, null::integer, false; return;
  end if;

  -- Codigo que casa com mais de um SKU nao vira bipe: contar peca no produto
  -- errado e pior que nao contar.
  if cardinality(v_cands) > 1 then
    return query select false, 'codigo_de_varios_skus', null::uuid, v_lido,
      null::text, 0, null::integer, false; return;
  end if;

  v_sku := v_cands[1];
  select sk.codigo, sk.descricao into v_s from public.skus sk where sk.id = v_sku;

  -- Primeiro bipe deste vao: nasce a linha com o saldo congelado.
  if not exists (
    select 1 from public.inventarios_itens it
    where it.inventario_id = p_inventario_id and it.sku_id = v_sku
      and coalesce(it.posicao, '') = coalesce(v_vao, '')
  ) then
    select coalesce(sum(m.quantidade), 0)::integer into v_saldo
      from public.estoque_movimentos m
     where m.sku_id = v_sku and m.pool_id = v_inv.pool_id
       and coalesce(m.posicao, '') = coalesce(v_vao, '');

    insert into public.inventarios_itens
      (inventario_id, sku_id, posicao, saldo_na_contagem)
    values (p_inventario_id, v_sku, v_vao, v_saldo);
  else
    select it.saldo_na_contagem into v_saldo
      from public.inventarios_itens it
     where it.inventario_id = p_inventario_id and it.sku_id = v_sku
       and coalesce(it.posicao, '') = coalesce(v_vao, '');

    -- Bipar um vao declarado vazio volta atras na declaracao: achou peca.
    update public.inventarios_itens it
       set declarado_vazio = false
     where it.inventario_id = p_inventario_id and it.sku_id = v_sku
       and coalesce(it.posicao, '') = coalesce(v_vao, '')
       and it.declarado_vazio;
  end if;

  -- Um segundo e o piso do humanamente possivel: pegar a peca, apresentar ao
  -- leitor, deixar de lado e pegar outra nao acontece em menos que isso.
  select max(b.bipado_em) into v_antes
    from public.inventarios_bipes b
   where b.inventario_id = p_inventario_id and b.sku_id = v_sku
     and coalesce(b.posicao, '') = coalesce(v_vao, '')
     and b.desfeito_em is null;

  v_duplo := v_antes is not null
             and clock_timestamp() - v_antes < interval '1 second';

  insert into public.inventarios_bipes
    (inventario_id, sku_id, posicao, bipado_por, codigo_lido)
  values (p_inventario_id, v_sku, v_vao, auth.uid(), v_lido);

  select count(*)::integer into v_n
    from public.inventarios_bipes b
   where b.inventario_id = p_inventario_id and b.sku_id = v_sku
     and coalesce(b.posicao, '') = coalesce(v_vao, '')
     and b.desfeito_em is null;

  update public.inventarios set atualizado_em = now() where id = p_inventario_id;

  return query select true, 'ok', v_sku, v_s.codigo, v_s.descricao,
    v_n, v_saldo, v_duplo;
end;
$$;

-- ----------------------------------------------------------- desfazer

/**
 * Desfaz o ultimo bipe vivo daquele vao. Marca, nao apaga.
 */
create or replace function public.desfazer_ultimo_bipe(
  p_inventario_id uuid,
  p_sku_id uuid,
  p_posicao text default null)
returns table(ok boolean, motivo text, contado integer)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_vao text := nullif(btrim(coalesce(p_posicao, '')), '');
  v_id uuid;
  v_n integer;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_estoque') then
    return query select false, 'sem_permissao', 0; return;
  end if;

  if not exists (select 1 from public.inventarios
                  where id = p_inventario_id and situacao = 'aberto') then
    return query select false, 'inventario_nao_esta_aberto', 0; return;
  end if;

  select b.id into v_id
    from public.inventarios_bipes b
   where b.inventario_id = p_inventario_id and b.sku_id = p_sku_id
     and coalesce(b.posicao, '') = coalesce(v_vao, '')
     and b.desfeito_em is null
   order by b.bipado_em desc
   limit 1;

  if v_id is null then
    return query select false, 'nenhum_bipe_para_desfazer', 0; return;
  end if;

  update public.inventarios_bipes
     set desfeito_em = now(), desfeito_por = auth.uid()
   where id = v_id;

  select count(*)::integer into v_n
    from public.inventarios_bipes b
   where b.inventario_id = p_inventario_id and b.sku_id = p_sku_id
     and coalesce(b.posicao, '') = coalesce(v_vao, '')
     and b.desfeito_em is null;

  return query select true, 'ok', v_n;
end;
$$;

-- ----------------------------------------------------------- vao vazio

/**
 * Alguem afirma que o vao esta vazio. Bipe nao conta zero.
 */
create or replace function public.declarar_vao_vazio(
  p_inventario_id uuid,
  p_sku_codigo text,
  p_posicao text default null)
returns table(ok boolean, motivo text, saldo_do_sistema integer)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_inv record;
  v_sku uuid;
  v_vao text := nullif(btrim(coalesce(p_posicao, '')), '');
  v_saldo integer;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_estoque') then
    return query select false, 'sem_permissao', null::integer; return;
  end if;

  select * into v_inv from public.inventarios where id = p_inventario_id;
  if not found then return query select false, 'inventario_nao_encontrado', null::integer; return; end if;
  if v_inv.situacao <> 'aberto' then
    return query select false, 'inventario_ja_' || v_inv.situacao::text, null::integer; return;
  end if;

  select id into v_sku from public.skus
   where upper(btrim(codigo)) = upper(btrim(p_sku_codigo)) and ativo;
  if v_sku is null then return query select false, 'sku_nao_encontrado', null::integer; return; end if;

  -- Declarar vazio um vao com bipe vivo seria afirmar duas coisas opostas.
  if exists (
    select 1 from public.inventarios_bipes b
    where b.inventario_id = p_inventario_id and b.sku_id = v_sku
      and coalesce(b.posicao, '') = coalesce(v_vao, '')
      and b.desfeito_em is null
  ) then
    return query select false, 'vao_tem_bipe', null::integer; return;
  end if;

  select coalesce(sum(m.quantidade), 0)::integer into v_saldo
    from public.estoque_movimentos m
   where m.sku_id = v_sku and m.pool_id = v_inv.pool_id
     and coalesce(m.posicao, '') = coalesce(v_vao, '');

  insert into public.inventarios_itens
    (inventario_id, sku_id, posicao, saldo_na_contagem, declarado_vazio)
  values (p_inventario_id, v_sku, v_vao, v_saldo, true)
  on conflict (inventario_id, sku_id, coalesce(posicao, ''))
    do update set declarado_vazio = true;

  update public.inventarios set atualizado_em = now() where id = p_inventario_id;

  return query select true, 'ok', v_saldo;
end;
$$;

-- ----------------------------------------------------------- fechar

-- Muda o tipo de retorno, entao precisa sair antes.
drop function if exists public.fechar_inventario(uuid);

/**
 * Fecha a contagem. Ajusta vao por vao, e SO os SKUs que bateram cheio.
 */
create function public.fechar_inventario(p_inventario_id uuid)
returns table(ok boolean, motivo text, ajustes integer, vaos integer,
              skus_completos integer, skus_incompletos integer)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_inv record;
  v_aj integer := 0;
  v_vaos integer := 0;
  v_comp integer := 0;
  v_inc integer := 0;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_estoque') then
    return query select false, 'sem_permissao', 0, 0, 0, 0; return;
  end if;

  select * into v_inv from public.inventarios where id = p_inventario_id for update;
  if not found then return query select false, 'inventario_nao_encontrado', 0, 0, 0, 0; return; end if;
  if v_inv.situacao <> 'aberto' then
    return query select false, 'inventario_ja_' || v_inv.situacao::text, 0, 0, 0, 0; return;
  end if;

  select count(*) into v_vaos from public.inventarios_itens
   where inventario_id = p_inventario_id;
  if v_vaos = 0 then
    return query select false, 'inventario_sem_contagem', 0, 0, 0, 0; return;
  end if;

  select count(*) filter (where cp.completo),
         count(*) filter (where not cp.completo)
    into v_comp, v_inc
  from public.inventarios_completude cp
  where cp.inventario_id = p_inventario_id;

  insert into public.estoque_movimentos
    (sku_id, pool_id, tipo, quantidade, posicao, inventario_id, grupo_id,
     motivo, origem_texto, criado_por)
  select cg.sku_id, v_inv.pool_id, 'ajuste_inventario',
         cg.contado - coalesce(cg.saldo_na_contagem, 0),
         cg.posicao, v_inv.id, v_inv.id,
         'Contagem achou ' || cg.contado || ', sistema dizia '
           || coalesce(cg.saldo_na_contagem, 0)
           || coalesce(' no vao ' || cg.posicao, ' sem posicao')
           || case when cg.declarado_vazio then ' (vao declarado vazio)' else '' end,
         coalesce('Inventário ' || v_inv.rotulo, 'Inventário'),
         auth.uid()
  from public.inventarios_contagem cg
  join public.inventarios_completude cp
    on cp.inventario_id = cg.inventario_id and cp.sku_id = cg.sku_id and cp.completo
  where cg.inventario_id = p_inventario_id
    and cg.contado - coalesce(cg.saldo_na_contagem, 0) <> 0;

  get diagnostics v_aj = row_count;

  update public.inventarios
     set situacao = 'fechado', fechado_em = now(),
         fechado_por = auth.uid(), atualizado_em = now()
   where id = p_inventario_id;

  return query select true, 'ok', v_aj, v_vaos::integer, v_comp::integer, v_inc::integer;
end;
$$;

-- Recebia o total digitado. O contado agora vem dos bipes.
drop function if exists public.contar_no_inventario(uuid, text, integer, text);
