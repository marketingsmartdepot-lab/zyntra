-- O produto nasce no Estoque, como hoje nasce no Bling, e aparece no Catálogo.
--
-- Decisão dela em 03/12: "igual é na Bling hoje, cria na Bling e desce para a
-- Lexos". No ZYNTRA é o mesmo registro, então "descer" é aparecer no Catálogo
-- na hora. Os campos são os do cadastro do Bling (Dados básicos,
-- Características e Estoque); imagem fica só no Catálogo.
--
-- Pesos em gramas e medidas em centímetros: é a unidade que o Mercado Livre
-- e a Lexos usam. A tela do Estoque mostra peso em kg, como o Bling, e
-- converte.

alter table public.skus
  add column if not exists formato text not null default 'simples'
    constraint formato_valido check (formato in ('simples', 'com_variacao')),
  add column if not exists tipo_produto text not null default 'produto'
    constraint tipo_produto_valido check (tipo_produto in ('produto', 'servico')),
  add column if not exists condicao text not null default 'nao_especificado'
    constraint condicao_valida check (condicao in ('nao_especificado', 'novo', 'usado')),
  add column if not exists preco_venda numeric(12, 2)
    constraint preco_venda_positivo check (preco_venda is null or preco_venda >= 0),
  add column if not exists unidade text,
  add column if not exists marca text,
  add column if not exists producao text
    constraint producao_valida check (producao is null or producao in ('propria', 'terceiros')),
  add column if not exists validade date,
  add column if not exists frete_gratis boolean not null default false,
  add column if not exists peso_liquido_g integer
    constraint peso_liquido_positivo check (peso_liquido_g is null or peso_liquido_g >= 0),
  add column if not exists peso_bruto_g integer
    constraint peso_bruto_positivo check (peso_bruto_g is null or peso_bruto_g >= 0),
  add column if not exists largura_cm numeric(10, 2),
  add column if not exists altura_cm numeric(10, 2),
  add column if not exists profundidade_cm numeric(10, 2),
  add column if not exists volumes integer
    constraint volumes_positivo check (volumes is null or volumes >= 0),
  add column if not exists unidade_medida text not null default 'centimetros'
    constraint unidade_medida_valida check (unidade_medida in ('metros', 'centimetros', 'milimetros')),
  add column if not exists gtin_tributario text,
  add column if not exists dun text,
  add column if not exists estoque_minimo integer,
  add column if not exists estoque_maximo integer,
  add column if not exists crossdocking_dias integer,
  add column if not exists localizacao text,
  add column if not exists criado_no_zyntra_por uuid references public.perfis(id);

-- ------------------------------------------------------------- criar produto
-- Recebe o formulário inteiro como JSON: são duas dezenas de campos, e uma
-- função de vinte parâmetros posicionais é o jeito mais fácil de trocar dois
-- de lugar sem ninguém perceber.
create or replace function public.criar_produto(p jsonb)
returns table(ok boolean, motivo text, sku_id uuid, outro_produto text)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_nome text := btrim(coalesce(p->>'nome', ''));
  v_codigo text := btrim(coalesce(p->>'codigo', ''));
  v_ean text := nullif(btrim(coalesce(p->>'ean', '')), '');
  v_outro text;
  v_id uuid;
begin
  perform public.exige_perfil_ativo();
  if not (public.pode('mexer_estoque') or public.pode('mexer_catalogo')) then
    return query select false, 'sem_permissao', null::uuid, null::text; return;
  end if;
  if v_nome = '' then
    return query select false, 'nome_vazio', null::uuid, null::text; return;
  end if;
  if v_codigo = '' then
    return query select false, 'codigo_vazio', null::uuid, null::text; return;
  end if;

  -- O código é a chave com o Bling e com os anúncios: o mesmo código em dois
  -- produtos, nem com maiúscula diferente.
  select s.codigo into v_outro from public.skus s
   where upper(btrim(s.codigo)) = upper(v_codigo) limit 1;
  if v_outro is not null then
    return query select false, 'codigo_ja_existe', null::uuid, v_outro; return;
  end if;

  if v_ean is not null then
    if v_ean !~ '^[0-9]{8,14}$' then
      return query select false, 'ean_invalido', null::uuid, null::text; return;
    end if;
    select s.codigo into v_outro
      from public.sku_codigos_barras b join public.skus s on s.id = b.sku_id and s.ativo
     where b.codigo = v_ean limit 1;
    if v_outro is not null then
      return query select false, 'ean_em_outro_produto', null::uuid, v_outro; return;
    end if;
  end if;

  insert into public.skus (
    codigo, descricao, ativo, formato, tipo_produto, condicao, preco_venda, unidade,
    marca, producao, validade, frete_gratis, peso_liquido_g, peso_bruto_g,
    largura_cm, altura_cm, profundidade_cm, volumes, itens_por_caixa, unidade_medida,
    gtin_tributario, dun, estoque_minimo, estoque_maximo, crossdocking_dias, localizacao,
    criado_no_zyntra_por
  ) values (
    v_codigo, v_nome, coalesce((p->>'ativo')::boolean, true),
    coalesce(nullif(p->>'formato', ''), 'simples'),
    coalesce(nullif(p->>'tipo_produto', ''), 'produto'),
    coalesce(nullif(p->>'condicao', ''), 'nao_especificado'),
    nullif(p->>'preco_venda', '')::numeric,
    nullif(btrim(coalesce(p->>'unidade', '')), ''),
    nullif(btrim(coalesce(p->>'marca', '')), ''),
    nullif(p->>'producao', ''),
    nullif(p->>'validade', '')::date,
    coalesce((p->>'frete_gratis')::boolean, false),
    nullif(p->>'peso_liquido_g', '')::integer,
    nullif(p->>'peso_bruto_g', '')::integer,
    nullif(p->>'largura_cm', '')::numeric,
    nullif(p->>'altura_cm', '')::numeric,
    nullif(p->>'profundidade_cm', '')::numeric,
    nullif(p->>'volumes', '')::integer,
    nullif(p->>'itens_por_caixa', '')::integer,
    coalesce(nullif(p->>'unidade_medida', ''), 'centimetros'),
    nullif(btrim(coalesce(p->>'gtin_tributario', '')), ''),
    nullif(btrim(coalesce(p->>'dun', '')), ''),
    nullif(p->>'estoque_minimo', '')::integer,
    nullif(p->>'estoque_maximo', '')::integer,
    nullif(p->>'crossdocking_dias', '')::integer,
    nullif(btrim(coalesce(p->>'localizacao', '')), ''),
    auth.uid()
  )
  returning id into v_id;

  if v_ean is not null then
    insert into public.sku_codigos_barras (sku_id, codigo, tipo, principal)
    values (v_id, v_ean, 'ean', true);
  end if;

  return query select true, 'ok', v_id, null::text;
end;
$$;
