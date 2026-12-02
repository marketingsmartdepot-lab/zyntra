-- As duas portas por onde o estoque entra: recebimento e contagem.
--
-- Nenhuma das duas escreve saldo -- nao existe saldo para escrever. Elas
-- lancam movimento na razao, e o saldo vira soma. Por isso confirmar uma
-- entrada e fechar um inventario sao atos IRREVERSIVEIS: a razao e append-only.
-- Para desfazer, lanca-se o movimento contrario, e os dois ficam visiveis.
--
-- Os DOCUMENTOS (entrada em rascunho, inventario aberto) sao editaveis, e isso
-- nao contradiz nada: enquanto nao confirmou, nada foi para a razao. O que nao
-- volta atras e o lancamento, nao o rascunho.

-- ------------------------------------------------------------ permissoes

create or replace function public.permissoes_possiveis()
returns table(chave text, grupo text, rotulo text, descricao text, onde text, ordem integer)
language sql
stable
set search_path to ''
as $function$
  select * from (values
    ('ver_painel',      'Enxergar', 'Painel',
     'Os números do dia e o que está parado.', 'perfil', 1),
    ('ver_expedicao',   'Enxergar', 'Expedição',
     'A esteira: Aberto, Faturado, Separar, Conferir, Pronto.', 'perfil', 2),
    ('ver_logistica',   'Enxergar', 'Logística',
     'Doca, saída e o fechamento do Flex.', 'perfil', 3),
    ('ver_catalogo',    'Enxergar', 'Catálogo',
     'Os produtos que vieram do Bling.', 'perfil', 4),
    ('ver_estoque',     'Enxergar', 'Estoque',
     'Saldo por SKU, entradas, contagens e o histórico de cada peça.', 'perfil', 5),
    ('ver_integracao',  'Enxergar', 'Integração',
     'Contas, impressoras e pessoas.', 'perfil', 6),
    ('ver_valores',     'Enxergar', 'Valores e custos',
     'Preço do pedido e custo de envio. Sem isto, as colunas de dinheiro somem.', 'perfil', 7),

    ('separar_no_coletor','Enxergar','Separar no coletor',
     'Só a lista de separação e a tela de bipar. É o que a conta do aparelho usa: quem entra por PIN no celular não enxerga mais nada do sistema.', 'perfil', 8),

    ('mexer_integracao','Fazer',    'Conectar contas e impressoras',
     'Ligar conta do Mercado Livre, trocar credencial, mexer em impressora.', 'perfil', 10),
    ('mexer_catalogo',  'Fazer',    'Mexer no catálogo',
     'Apagar produto, restaurar ignorado, sincronizar com o Bling.', 'perfil', 11),
    ('mexer_equipe',    'Fazer',    'Mexer nas pessoas',
     'Cadastrar gente, tirar acesso, mudar o que cada uma pode.', 'perfil', 12),
    ('gerar_lista',     'Fazer',    'Gerar lista de separação',
     'Fechar um lote em Separar e mandar para Conferir.', 'perfil', 13),
    ('reter_pedido',    'Fazer',    'Reter e devolver pedido',
     'Tirar da esteira quando o problema é do canal, e trazer de volta.', 'perfil', 14),
    ('bipar_por_sku',   'Fazer',    'Conferir digitando o SKU',
     'Quando o produto não tem código de barras. Bipar lê o que está na caixa; digitar é alguém afirmando o que está.', 'perfil', 15),
    ('reiniciar_conferencia','Fazer','Reiniciar conferência',
     'Zerar uma conferência em andamento. Apaga as leituras já feitas.', 'perfil', 16),
    ('alterar_etapa',   'Fazer',    'Alterar a etapa na mão',
     'Mover a caixa para qualquer etapa, furando o caminho normal da esteira. Exige motivo escrito, e o motivo fica no histórico da caixa.', 'perfil', 17),
    ('reprocessar_pedido','Fazer',  'Reprocessar pedido',
     'Perguntar ao canal de novo o estado do pedido. Destrava etiqueta que o Mercado Livre já liberou mas que o ZYNTRA ainda não enxergou.', 'perfil', 18),
    ('mexer_estoque',   'Fazer',    'Lançar no estoque',
     'Confirmar recebimento, fechar contagem, lançar perda. O lançamento não volta atrás: erro se conserta com lançamento novo, e os dois ficam no histórico.', 'perfil', 19)
  ) as t(chave, grupo, rotulo, descricao, onde, ordem)
  order by ordem;
$function$;

-- ------------------------------------------------------------ situacoes

create type public.documento_estoque_situacao as enum (
  'rascunho', 'confirmada', 'cancelada'
);

create type public.inventario_situacao as enum (
  'aberto', 'fechado', 'cancelado'
);

-- ------------------------------------------------------------ a entrada

create table public.entradas_estoque (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.pools_estoque(id),
  situacao public.documento_estoque_situacao not null default 'rascunho',
  fornecedor text,
  nota_ref text,
  observacao text,
  criada_por uuid references public.perfis(id),
  criada_em timestamptz not null default now(),
  confirmada_por uuid references public.perfis(id),
  confirmada_em timestamptz,
  atualizado_em timestamptz not null default now()
);

create table public.entradas_estoque_itens (
  id uuid primary key default gen_random_uuid(),
  entrada_id uuid not null references public.entradas_estoque(id) on delete cascade,
  sku_id uuid not null references public.skus(id),
  quantidade integer not null check (quantidade > 0),
  posicao text,
  criado_em timestamptz not null default now(),
  unique (entrada_id, sku_id, posicao)
);

create index entradas_itens_entrada on public.entradas_estoque_itens (entrada_id);

alter table public.entradas_estoque add constraint entradas_confirmada_tem_quem
  check (situacao <> 'confirmada' or confirmada_em is not null);

alter table public.estoque_movimentos
  add constraint movimentos_entrada_fk
  foreign key (entrada_id) references public.entradas_estoque(id);

-- ------------------------------------------------------------ o inventario

create table public.inventarios (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.pools_estoque(id),
  situacao public.inventario_situacao not null default 'aberto',
  rotulo text,
  observacao text,
  aberto_por uuid references public.perfis(id),
  aberto_em timestamptz not null default now(),
  fechado_por uuid references public.perfis(id),
  fechado_em timestamptz,
  atualizado_em timestamptz not null default now()
);

create table public.inventarios_itens (
  id uuid primary key default gen_random_uuid(),
  inventario_id uuid not null references public.inventarios(id) on delete cascade,
  sku_id uuid not null references public.skus(id),
  -- Quanto a pessoa achou na prateleira. Nao e delta: e o que existe.
  contado integer not null check (contado >= 0),
  -- O saldo que o sistema dizia no momento da contagem, congelado aqui. Sem
  -- isto, fechar o inventario horas depois compararia contra um saldo que
  -- outras vendas ja mudaram, e o ajuste sairia errado.
  saldo_na_contagem integer,
  posicao text,
  criado_em timestamptz not null default now(),
  unique (inventario_id, sku_id)
);

create index inventarios_itens_inventario on public.inventarios_itens (inventario_id);

alter table public.estoque_movimentos
  add constraint movimentos_inventario_fk
  foreign key (inventario_id) references public.inventarios(id);

-- ------------------------------------------------------------ leitura

alter table public.entradas_estoque enable row level security;
alter table public.entradas_estoque_itens enable row level security;
alter table public.inventarios enable row level security;
alter table public.inventarios_itens enable row level security;

create policy "equipe le entradas" on public.entradas_estoque
  for select using ((select public.e_da_equipe()));
create policy "equipe le itens de entrada" on public.entradas_estoque_itens
  for select using ((select public.e_da_equipe()));
create policy "equipe le inventarios" on public.inventarios
  for select using ((select public.e_da_equipe()));
create policy "equipe le itens de inventario" on public.inventarios_itens
  for select using ((select public.e_da_equipe()));

-- ------------------------------------------------------------ entrada: api

create or replace function public.criar_entrada(
  p_fornecedor text default null,
  p_nota_ref text default null,
  p_observacao text default null)
returns table(ok boolean, motivo text, entrada uuid)
language plpgsql
security definer
set search_path to ''
as $$
declare v_pool uuid; v_id uuid;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_estoque') then
    return query select false, 'sem_permissao', null::uuid; return;
  end if;

  select id into v_pool from public.pools_estoque where ativo order by criado_em limit 1;
  if v_pool is null then
    return query select false, 'sem_pool_de_estoque', null::uuid; return;
  end if;

  insert into public.entradas_estoque (pool_id, fornecedor, nota_ref, observacao, criada_por)
  values (v_pool, nullif(btrim(p_fornecedor),''), nullif(btrim(p_nota_ref),''),
          nullif(btrim(p_observacao),''), auth.uid())
  returning id into v_id;

  return query select true, 'ok', v_id;
end;
$$;

create or replace function public.lancar_item_de_entrada(
  p_entrada_id uuid,
  p_sku_codigo text,
  p_quantidade integer,
  p_posicao text default null)
returns table(ok boolean, motivo text)
language plpgsql
security definer
set search_path to ''
as $$
declare v_sku uuid; v_sit public.documento_estoque_situacao;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_estoque') then
    return query select false, 'sem_permissao'; return;
  end if;

  select situacao into v_sit from public.entradas_estoque where id = p_entrada_id;
  if not found then return query select false, 'entrada_nao_encontrada'; return; end if;
  if v_sit <> 'rascunho' then return query select false, 'entrada_ja_' || v_sit::text; return; end if;

  if coalesce(p_quantidade, 0) <= 0 then
    return query select false, 'quantidade_invalida'; return;
  end if;

  select id into v_sku from public.skus where codigo = btrim(p_sku_codigo) and ativo;
  if v_sku is null then return query select false, 'sku_nao_encontrado'; return; end if;

  insert into public.entradas_estoque_itens (entrada_id, sku_id, quantidade, posicao)
  values (p_entrada_id, v_sku, p_quantidade, nullif(btrim(p_posicao),''))
  on conflict (entrada_id, sku_id, posicao) do update
    set quantidade = public.entradas_estoque_itens.quantidade + excluded.quantidade;

  update public.entradas_estoque set atualizado_em = now() where id = p_entrada_id;

  return query select true, 'ok';
end;
$$;

/**
 * Confirma o recebimento: cada item vira um movimento de entrada na razao.
 *
 * Nao volta atras. Para corrigir depois, lanca-se saida_avulsa com motivo --
 * e as duas linhas ficam visiveis, que e o ponto da razao.
 */
create or replace function public.confirmar_entrada(p_entrada_id uuid)
returns table(ok boolean, motivo text, lancados integer)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_e record;
  v_n integer := 0;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_estoque') then
    return query select false, 'sem_permissao', 0; return;
  end if;

  select * into v_e from public.entradas_estoque where id = p_entrada_id for update;
  if not found then return query select false, 'entrada_nao_encontrada', 0; return; end if;
  if v_e.situacao <> 'rascunho' then
    return query select false, 'entrada_ja_' || v_e.situacao::text, 0; return;
  end if;

  if not exists (select 1 from public.entradas_estoque_itens where entrada_id = p_entrada_id) then
    return query select false, 'entrada_sem_itens', 0; return;
  end if;

  insert into public.estoque_movimentos
    (sku_id, pool_id, tipo, quantidade, posicao, entrada_id, grupo_id,
     origem_texto, criado_por)
  select i.sku_id, v_e.pool_id, 'entrada_compra', i.quantidade, i.posicao,
         v_e.id, v_e.id,
         coalesce('Entrada' || coalesce(' · NF ' || v_e.nota_ref, '')
                  || coalesce(' · ' || v_e.fornecedor, ''), 'Entrada'),
         auth.uid()
  from public.entradas_estoque_itens i
  where i.entrada_id = p_entrada_id;

  get diagnostics v_n = row_count;

  update public.entradas_estoque
     set situacao = 'confirmada', confirmada_em = now(),
         confirmada_por = auth.uid(), atualizado_em = now()
   where id = p_entrada_id;

  return query select true, 'ok', v_n;
end;
$$;

-- ------------------------------------------------------------ inventario: api

create or replace function public.abrir_inventario(
  p_rotulo text default null,
  p_observacao text default null)
returns table(ok boolean, motivo text, inventario uuid)
language plpgsql
security definer
set search_path to ''
as $$
declare v_pool uuid; v_id uuid;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_estoque') then
    return query select false, 'sem_permissao', null::uuid; return;
  end if;

  select id into v_pool from public.pools_estoque where ativo order by criado_em limit 1;
  if v_pool is null then
    return query select false, 'sem_pool_de_estoque', null::uuid; return;
  end if;

  -- Dois inventarios abertos no mesmo pool fariam duas contagens disputarem o
  -- mesmo saldo, e o segundo a fechar ajustaria contra um numero que o
  -- primeiro acabou de mudar.
  if exists (select 1 from public.inventarios
              where pool_id = v_pool and situacao = 'aberto') then
    return query select false, 'ja_existe_inventario_aberto', null::uuid; return;
  end if;

  insert into public.inventarios (pool_id, rotulo, observacao, aberto_por)
  values (v_pool, nullif(btrim(p_rotulo),''), nullif(btrim(p_observacao),''), auth.uid())
  returning id into v_id;

  return query select true, 'ok', v_id;
end;
$$;

/**
 * Registra o que a pessoa achou na prateleira.
 *
 * `contado` e o que existe, nao a diferenca. E o saldo do sistema fica
 * congelado na linha: fechar o inventario horas depois tem de comparar contra
 * o que o sistema dizia NA CONTAGEM, senao vendas do meio do caminho entram no
 * ajuste como se fossem erro de contagem.
 */
create or replace function public.contar_no_inventario(
  p_inventario_id uuid,
  p_sku_codigo text,
  p_contado integer,
  p_posicao text default null)
returns table(ok boolean, motivo text, saldo_do_sistema integer)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_inv record;
  v_sku uuid;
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

  if coalesce(p_contado, -1) < 0 then
    return query select false, 'contagem_invalida', null::integer; return;
  end if;

  select id into v_sku from public.skus where codigo = btrim(p_sku_codigo) and ativo;
  if v_sku is null then return query select false, 'sku_nao_encontrado', null::integer; return; end if;

  select coalesce(sum(m.quantidade), 0)::integer into v_saldo
    from public.estoque_movimentos m
   where m.sku_id = v_sku and m.pool_id = v_inv.pool_id;

  insert into public.inventarios_itens
    (inventario_id, sku_id, contado, saldo_na_contagem, posicao)
  values (p_inventario_id, v_sku, p_contado, v_saldo, nullif(btrim(p_posicao),''))
  on conflict (inventario_id, sku_id) do update
    set contado = excluded.contado,
        saldo_na_contagem = excluded.saldo_na_contagem,
        posicao = coalesce(excluded.posicao, public.inventarios_itens.posicao);

  update public.inventarios set atualizado_em = now() where id = p_inventario_id;

  return query select true, 'ok', v_saldo;
end;
$$;

/**
 * Fecha a contagem: cada diferenca vira um ajuste na razao.
 *
 * SKU contado igual ao saldo nao gera movimento -- lancar zero sujaria a razao
 * com linhas que nao mudam nada. O motivo de cada ajuste diz o que foi contado
 * e o que o sistema dizia, para a diferenca se explicar sozinha tres semanas
 * depois.
 */
create or replace function public.fechar_inventario(p_inventario_id uuid)
returns table(ok boolean, motivo text, ajustes integer, contados integer)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_inv record;
  v_aj integer := 0;
  v_ct integer := 0;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_estoque') then
    return query select false, 'sem_permissao', 0, 0; return;
  end if;

  select * into v_inv from public.inventarios where id = p_inventario_id for update;
  if not found then return query select false, 'inventario_nao_encontrado', 0, 0; return; end if;
  if v_inv.situacao <> 'aberto' then
    return query select false, 'inventario_ja_' || v_inv.situacao::text, 0, 0; return;
  end if;

  select count(*) into v_ct from public.inventarios_itens where inventario_id = p_inventario_id;
  if v_ct = 0 then
    return query select false, 'inventario_sem_contagem', 0, 0; return;
  end if;

  insert into public.estoque_movimentos
    (sku_id, pool_id, tipo, quantidade, posicao, inventario_id, grupo_id,
     motivo, origem_texto, criado_por)
  select i.sku_id, v_inv.pool_id, 'ajuste_inventario',
         i.contado - coalesce(i.saldo_na_contagem, 0),
         i.posicao, v_inv.id, v_inv.id,
         'Contagem achou ' || i.contado || ', sistema dizia '
           || coalesce(i.saldo_na_contagem, 0),
         coalesce('Inventário ' || v_inv.rotulo, 'Inventário'),
         auth.uid()
  from public.inventarios_itens i
  where i.inventario_id = p_inventario_id
    and i.contado - coalesce(i.saldo_na_contagem, 0) <> 0;

  get diagnostics v_aj = row_count;

  update public.inventarios
     set situacao = 'fechado', fechado_em = now(),
         fechado_por = auth.uid(), atualizado_em = now()
   where id = p_inventario_id;

  return query select true, 'ok', v_aj, v_ct;
end;
$$;
