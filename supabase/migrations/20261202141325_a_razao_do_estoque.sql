-- A razao do estoque: saldo e soma de movimentos, nunca coluna atualizada.
--
-- Decisao dela em 02/12/2026: o ZYNTRA passa a ser o ERP do estoque, no lugar
-- do Bling. Por enquanto so quantidade, sem custo.
--
-- POR QUE RAZAO E NAO COLUNA DE SALDO. Tres semanas depois alguem pergunta por
-- que um SKU esta com 184. Com coluna que recebe UPDATE a resposta e "nao sei":
-- o numero anterior foi sobrescrito e nao sobrou rastro. Com movimentos a
-- resposta e a propria tabela. Estoque que nao se audita e estoque em que
-- ninguem confia, e ai o time volta para o Bling.
--
-- E a mesma regra que o razao do Financial OS dela ja usa, pelo mesmo motivo.
-- Aqui ela e cravada por GATILHO, nao por convencao: UPDATE e DELETE em
-- estoque_movimentos levantam excecao. Nem funcao `security definer` passa.
-- Erro se conserta com movimento novo -- e o errado continua visivel, que e o
-- ponto.
--
-- SINAL NO VALOR. `quantidade` e o delta assinado: entrada positiva, saida
-- negativa. Guardar modulo e deduzir o sinal do tipo obriga todo leitor a
-- conhecer a tabela de tipos para somar, e um leitor que erre isso inverte o
-- estoque calado. Somar coluna assinada nao tem como errar.
--
-- POSICAO E TEXTO E ACEITA NULO, por enquanto. O layout do porta-pallet (300
-- posicoes) ainda nao fechou -- faltam o pe-direito e os 5 cm da parede -- e
-- nao existe tabela de posicoes em lugar nenhum do sistema. Quando fechar, a
-- coluna vira referencia; hoje seria inventar numeracao para trocar depois.
--
-- UM POOL SO. O galpao e fisico e as 28 contas vendem do mesmo lugar, entao
-- nasce um pool unico, sem empresa dona -- estoque nao e de CNPJ, e de
-- prateleira. `pools_estoque` ja existia vazia, prevendo isto.

-- ---------------------------------------------------------------- tipos

create type public.movimento_estoque_tipo as enum (
  'entrada_compra',      -- chegou do fornecedor
  'entrada_devolucao',   -- voltou do cliente
  'entrada_avulsa',      -- sobrou na contagem fora de inventario; exige motivo
  'saida_venda',         -- despachado
  'saida_perda',         -- quebra, furto, vencimento; exige motivo
  'saida_avulsa',        -- uso interno, amostra, brinde; exige motivo
  'ajuste_inventario',   -- fechamento de contagem; exige motivo
  'transferencia'        -- muda de posicao: duas linhas no mesmo grupo
);

-- ---------------------------------------------------------------- o pool

insert into public.pools_estoque (nome, erp_deposito_ref)
select 'Galpao Embu das Artes', '9778561579'
where not exists (select 1 from public.pools_estoque);

-- ---------------------------------------------------------------- a razao

create table public.estoque_movimentos (
  id uuid primary key default gen_random_uuid(),
  sku_id uuid not null references public.skus(id),
  pool_id uuid not null references public.pools_estoque(id),
  tipo public.movimento_estoque_tipo not null,

  -- Delta assinado. Zero nao e movimento: seria linha que nao muda nada e
  -- ainda assim pesa na auditoria.
  quantidade integer not null check (quantidade <> 0),

  -- Onde estava ou onde foi. Texto enquanto o layout nao fecha.
  posicao text,

  -- De onde veio o movimento. Cada origem tem sua coluna para a pergunta
  -- "que pedido tirou esta peca?" ser um join, nao uma busca em texto.
  pedido_id uuid references public.pedidos(id),
  entrada_id uuid,     -- FK na migration da entrada
  inventario_id uuid,  -- FK na migration do inventario
  origem_texto text,

  -- Obrigatorio onde um humano escolheu o numero. Ajuste sem motivo e o
  -- comeco de um estoque que ninguem explica.
  motivo text,

  -- Amarra as linhas de uma operacao so (transferencia, fechamento de
  -- inventario, baixa de kit em pecas).
  grupo_id uuid,

  criado_por uuid references public.perfis(id),
  criado_em timestamptz not null default now(),

  -- Sinal coerente com o tipo. Ajuste e transferencia podem ir para os dois
  -- lados; o resto nao.
  constraint entrada_e_positiva check (
    tipo not in ('entrada_compra','entrada_devolucao','entrada_avulsa')
    or quantidade > 0),
  constraint saida_e_negativa check (
    tipo not in ('saida_venda','saida_perda','saida_avulsa')
    or quantidade < 0),
  constraint escolha_humana_exige_motivo check (
    tipo not in ('entrada_avulsa','saida_perda','saida_avulsa','ajuste_inventario')
    or coalesce(btrim(motivo), '') <> '')
);

comment on table public.estoque_movimentos is
  'Razao do estoque: append-only. O saldo e a soma desta tabela, nunca um '
  'numero guardado. UPDATE e DELETE sao impossiveis por gatilho; erro se '
  'conserta com movimento novo.';

create index estoque_movimentos_sku on public.estoque_movimentos (sku_id, pool_id);
create index estoque_movimentos_quando on public.estoque_movimentos (criado_em desc);
create index estoque_movimentos_pedido on public.estoque_movimentos (pedido_id)
  where pedido_id is not null;
create index estoque_movimentos_grupo on public.estoque_movimentos (grupo_id)
  where grupo_id is not null;

-- ------------------------------------------------- append-only de verdade

create or replace function privado.razao_nao_se_reescreve()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  raise exception
    'estoque_movimentos e append-only: % nao e permitido. Para corrigir, '
    'lance um movimento novo -- o errado continua visivel, e e isso que '
    'torna o saldo audidavel.', tg_op;
end;
$$;

create trigger razao_do_estoque_nao_se_reescreve
  before update or delete on public.estoque_movimentos
  for each row execute function privado.razao_nao_se_reescreve();

-- ---------------------------------------------------------------- leitura

alter table public.estoque_movimentos enable row level security;

create policy "equipe le movimentos de estoque"
  on public.estoque_movimentos for select
  using ((select public.e_da_equipe()));

-- Nenhuma politica de escrita, de proposito: quem escreve sao as funcoes
-- `security definer` da entrada, do inventario e da saida. O mesmo padrao das
-- outras tabelas do sistema.

-- ---------------------------------------------------------------- o saldo

create view public.estoque_saldos
with (security_invoker = true)
as
  select
    s.id as sku_id,
    s.codigo,
    s.descricao,
    p.id as pool_id,
    p.nome as pool,
    coalesce(sum(m.quantidade), 0)::integer as em_estoque,
    count(m.id)::integer as movimentos,
    max(m.criado_em) as ultimo_movimento,
    -- As posicoes onde este SKU tem peca. Soma por posicao e mantem so as
    -- que sobraram com saldo: posicao que zerou nao e lugar onde esta.
    (select array_agg(x.posicao order by x.posicao)
       from (select m2.posicao, sum(m2.quantidade) as q
               from public.estoque_movimentos m2
              where m2.sku_id = s.id and m2.pool_id = p.id
                and m2.posicao is not null
              group by m2.posicao
             having sum(m2.quantidade) > 0) x) as posicoes
  from public.skus s
  cross join public.pools_estoque p
  left join public.estoque_movimentos m
    on m.sku_id = s.id and m.pool_id = p.id
  where s.ativo and p.ativo
  group by s.id, s.codigo, s.descricao, p.id, p.nome;

comment on view public.estoque_saldos is
  'Saldo derivado da razao. Nao existe coluna de saldo em lugar nenhum: se '
  'esta view e a razao discordarem, a razao esta certa.';
