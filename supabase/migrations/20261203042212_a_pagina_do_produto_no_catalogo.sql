-- A página do produto no Catálogo, na estrutura da Lexos: Conteúdo, Descrição,
-- Imposto, SEO, Imagens, Ficha técnica e Anúncios.
--
-- O produto é um registro só: o que nasceu no Estoque (nome, código, peso,
-- medidas, marca) já aparece preenchido aqui, como hoje o que está no Bling
-- aparece na Lexos. Estas colunas são o que só o Catálogo usa — o que o
-- anúncio precisa e o galpão não.

alter table public.skus
  add column if not exists categoria_ml_id text,
  add column if not exists categoria_shopee text,
  add column if not exists modelo text,
  add column if not exists voltagem text,
  add column if not exists garantia_valor integer,
  add column if not exists garantia_unidade text
    constraint garantia_unidade_valida check (garantia_unidade is null or garantia_unidade in ('dias', 'meses', 'anos')),
  add column if not exists tipo_garantia text,
  add column if not exists video_url text,
  add column if not exists embalagem_altura_cm numeric(10, 2),
  add column if not exists embalagem_largura_cm numeric(10, 2),
  add column if not exists embalagem_comprimento_cm numeric(10, 2),
  add column if not exists capacidade_embalagem integer,
  add column if not exists descricao_longa text,
  add column if not exists descricao_resumida text,
  add column if not exists descricao_marketplace text,
  add column if not exists ncm text,
  add column if not exists cest text,
  add column if not exists origem smallint
    constraint origem_valida check (origem is null or origem between 0 and 8),
  add column if not exists aliq_importacao numeric(7, 4),
  add column if not exists aliq_nacional numeric(7, 4),
  add column if not exists aliq_estadual numeric(7, 4),
  add column if not exists aliq_municipal numeric(7, 4),
  add column if not exists bc_icms_st_retido numeric(12, 2),
  add column if not exists icms_st_retido numeric(12, 2),
  add column if not exists icms_substituto numeric(12, 2),
  add column if not exists codigo_anvisa text,
  add column if not exists preco_maximo_consumidor numeric(12, 2),
  add column if not exists meta_title text,
  add column if not exists meta_description text;

-- ------------------------------------------------------------ ficha técnica
-- O que se preenche na Ficha técnica, por atributo do ML. A lista de
-- atributos não mora aqui: ela é lida do ML pela categoria, e muda quando a
-- categoria muda. Aqui fica só a resposta, pelo id do atributo — é por ele
-- que o valor sobrevive à troca de categoria.
create table if not exists public.sku_atributos_ml (
  sku_id uuid not null references public.skus(id) on delete cascade,
  atributo_id text not null,
  valor_id text,
  valor_nome text,
  unidade text,
  nao_se_aplica boolean not null default false,
  atualizado_em timestamptz not null default now(),
  primary key (sku_id, atributo_id)
);

-- ----------------------------------------------------- árvore de categorias do ML
-- Cópia da árvore de /sites/MLB/categories/all (12.233 categorias). O campo de
-- categoria do Conteúdo navega por ela, nível por nível, como na Lexos.
create table if not exists public.ml_categorias (
  id text primary key,
  nome text not null,
  pai_id text,
  folha boolean not null default false
);
create index if not exists ml_categorias_pai_idx on public.ml_categorias (pai_id);

alter table public.sku_atributos_ml enable row level security;
alter table public.ml_categorias enable row level security;
create policy sku_atributos_ml_equipe_le on public.sku_atributos_ml for select using ((select public.e_da_equipe()));
create policy ml_categorias_equipe_le on public.ml_categorias for select using ((select public.e_da_equipe()));

-- --------------------------------------------------------- salvar uma aba
-- Cada aba salva só os campos dela: a chave que não veio no JSON fica como
-- estava. Assim salvar o SEO não apaga o Imposto.
create or replace function public.salvar_produto_catalogo(p_sku_id uuid, p jsonb)
returns table(ok boolean, motivo text)
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then
    return query select false, 'sem_permissao'; return;
  end if;
  if p ? 'descricao' and coalesce(btrim(p->>'descricao'), '') = '' then
    return query select false, 'nome_vazio'; return;
  end if;

  update public.skus s set
    descricao              = case when p ? 'descricao' then btrim(p->>'descricao') else s.descricao end,
    categoria_ml_id        = case when p ? 'categoria_ml_id' then nullif(p->>'categoria_ml_id', '') else s.categoria_ml_id end,
    formato                = case when p ? 'formato' then coalesce(nullif(p->>'formato', ''), s.formato) else s.formato end,
    preco_venda            = case when p ? 'preco_venda' then nullif(p->>'preco_venda', '')::numeric else s.preco_venda end,
    unidade                = case when p ? 'unidade' then nullif(btrim(p->>'unidade'), '') else s.unidade end,
    peso_liquido_g         = case when p ? 'peso_liquido_g' then nullif(p->>'peso_liquido_g', '')::integer else s.peso_liquido_g end,
    profundidade_cm        = case when p ? 'profundidade_cm' then nullif(p->>'profundidade_cm', '')::numeric else s.profundidade_cm end,
    largura_cm             = case when p ? 'largura_cm' then nullif(p->>'largura_cm', '')::numeric else s.largura_cm end,
    altura_cm              = case when p ? 'altura_cm' then nullif(p->>'altura_cm', '')::numeric else s.altura_cm end,
    peso_bruto_g           = case when p ? 'peso_bruto_g' then nullif(p->>'peso_bruto_g', '')::integer else s.peso_bruto_g end,
    embalagem_altura_cm    = case when p ? 'embalagem_altura_cm' then nullif(p->>'embalagem_altura_cm', '')::numeric else s.embalagem_altura_cm end,
    embalagem_largura_cm   = case when p ? 'embalagem_largura_cm' then nullif(p->>'embalagem_largura_cm', '')::numeric else s.embalagem_largura_cm end,
    embalagem_comprimento_cm = case when p ? 'embalagem_comprimento_cm' then nullif(p->>'embalagem_comprimento_cm', '')::numeric else s.embalagem_comprimento_cm end,
    capacidade_embalagem   = case when p ? 'capacidade_embalagem' then nullif(p->>'capacidade_embalagem', '')::integer else s.capacidade_embalagem end,
    video_url              = case when p ? 'video_url' then nullif(btrim(p->>'video_url'), '') else s.video_url end,
    modelo                 = case when p ? 'modelo' then nullif(btrim(p->>'modelo'), '') else s.modelo end,
    marca                  = case when p ? 'marca' then nullif(btrim(p->>'marca'), '') else s.marca end,
    condicao               = case when p ? 'condicao' then coalesce(nullif(p->>'condicao', ''), s.condicao) else s.condicao end,
    voltagem               = case when p ? 'voltagem' then nullif(p->>'voltagem', '') else s.voltagem end,
    garantia_valor         = case when p ? 'garantia_valor' then nullif(p->>'garantia_valor', '')::integer else s.garantia_valor end,
    garantia_unidade       = case when p ? 'garantia_unidade' then nullif(p->>'garantia_unidade', '') else s.garantia_unidade end,
    tipo_garantia          = case when p ? 'tipo_garantia' then nullif(p->>'tipo_garantia', '') else s.tipo_garantia end,
    descricao_longa        = case when p ? 'descricao_longa' then nullif(p->>'descricao_longa', '') else s.descricao_longa end,
    descricao_resumida     = case when p ? 'descricao_resumida' then nullif(p->>'descricao_resumida', '') else s.descricao_resumida end,
    descricao_marketplace  = case when p ? 'descricao_marketplace' then nullif(p->>'descricao_marketplace', '') else s.descricao_marketplace end,
    ncm                    = case when p ? 'ncm' then nullif(btrim(p->>'ncm'), '') else s.ncm end,
    cest                   = case when p ? 'cest' then nullif(btrim(p->>'cest'), '') else s.cest end,
    origem                 = case when p ? 'origem' then nullif(p->>'origem', '')::smallint else s.origem end,
    aliq_importacao        = case when p ? 'aliq_importacao' then nullif(p->>'aliq_importacao', '')::numeric else s.aliq_importacao end,
    aliq_nacional          = case when p ? 'aliq_nacional' then nullif(p->>'aliq_nacional', '')::numeric else s.aliq_nacional end,
    aliq_estadual          = case when p ? 'aliq_estadual' then nullif(p->>'aliq_estadual', '')::numeric else s.aliq_estadual end,
    aliq_municipal         = case when p ? 'aliq_municipal' then nullif(p->>'aliq_municipal', '')::numeric else s.aliq_municipal end,
    bc_icms_st_retido      = case when p ? 'bc_icms_st_retido' then nullif(p->>'bc_icms_st_retido', '')::numeric else s.bc_icms_st_retido end,
    icms_st_retido         = case when p ? 'icms_st_retido' then nullif(p->>'icms_st_retido', '')::numeric else s.icms_st_retido end,
    icms_substituto        = case when p ? 'icms_substituto' then nullif(p->>'icms_substituto', '')::numeric else s.icms_substituto end,
    codigo_anvisa          = case when p ? 'codigo_anvisa' then nullif(btrim(p->>'codigo_anvisa'), '') else s.codigo_anvisa end,
    preco_maximo_consumidor = case when p ? 'preco_maximo_consumidor' then nullif(p->>'preco_maximo_consumidor', '')::numeric else s.preco_maximo_consumidor end,
    meta_title             = case when p ? 'meta_title' then nullif(p->>'meta_title', '') else s.meta_title end,
    meta_description       = case when p ? 'meta_description' then nullif(p->>'meta_description', '') else s.meta_description end,
    atualizado_em          = now()
  where s.id = p_sku_id and s.ativo;

  if not found then
    return query select false, 'sku_nao_encontrado'; return;
  end if;
  return query select true, 'ok';
end;
$$;

-- ------------------------------------------------- salvar a ficha técnica
-- Recebe a ficha inteira da categoria: [{atributo_id, valor_id, valor_nome,
-- unidade, nao_se_aplica}]. Atributo de outra categoria que já estava salvo
-- fica guardado — se a categoria voltar, o valor volta junto.
create or replace function public.salvar_ficha_tecnica(p_sku_id uuid, p_atributos jsonb)
returns table(ok boolean, motivo text, salvos integer)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_n integer := 0;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then
    return query select false, 'sem_permissao', 0; return;
  end if;
  if not exists (select 1 from public.skus s where s.id = p_sku_id and s.ativo) then
    return query select false, 'sku_nao_encontrado', 0; return;
  end if;

  insert into public.sku_atributos_ml (sku_id, atributo_id, valor_id, valor_nome, unidade, nao_se_aplica, atualizado_em)
  select p_sku_id, a->>'atributo_id', nullif(a->>'valor_id', ''), nullif(btrim(coalesce(a->>'valor_nome', '')), ''),
         nullif(a->>'unidade', ''), coalesce((a->>'nao_se_aplica')::boolean, false), now()
    from jsonb_array_elements(coalesce(p_atributos, '[]')) a
   where coalesce(a->>'atributo_id', '') <> ''
  on conflict (sku_id, atributo_id) do update set
    valor_id = excluded.valor_id, valor_nome = excluded.valor_nome, unidade = excluded.unidade,
    nao_se_aplica = excluded.nao_se_aplica, atualizado_em = excluded.atualizado_em;
  get diagnostics v_n = row_count;

  -- Atributo que ficou vazio e sem "não se aplica" não é resposta: sai.
  delete from public.sku_atributos_ml
   where sku_id = p_sku_id and valor_id is null and valor_nome is null and not nao_se_aplica;

  return query select true, 'ok', v_n;
end;
$$;

-- --------------------------------------------------------- galeria de fotos
-- A capa (skus.foto_url) é sempre a foto de ordem 0: é ela que a lista, a
-- separação e o coletor mostram.
create or replace function privado.renumerar_galeria(p_sku_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  -- Duas passadas para não esbarrar no unique (sku_id, ordem).
  update public.sku_imagens set ordem = ordem + 100000 where sku_id = p_sku_id;
  with nova as (
    select id, row_number() over (order by ordem) - 1 as o from public.sku_imagens where sku_id = p_sku_id
  )
  update public.sku_imagens i set ordem = n.o from nova n where n.id = i.id;
  update public.skus s
     set foto_url = (select i.url from public.sku_imagens i where i.sku_id = p_sku_id and i.ordem = 0),
         atualizado_em = now()
   where s.id = p_sku_id
     and exists (select 1 from public.sku_imagens i where i.sku_id = p_sku_id);
end;
$$;

create or replace function public.adicionar_imagem_produto(p_sku_id uuid, p_url text)
returns table(ok boolean, motivo text)
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then return query select false, 'sem_permissao'; return; end if;
  if coalesce(btrim(p_url), '') = '' then return query select false, 'url_vazia'; return; end if;
  insert into public.sku_imagens (sku_id, ordem, url, origem)
  values (p_sku_id, coalesce((select max(i.ordem) + 1 from public.sku_imagens i where i.sku_id = p_sku_id), 0), p_url, 'upload');
  perform privado.renumerar_galeria(p_sku_id);
  return query select true, 'ok';
end;
$$;

create or replace function public.remover_imagem_produto(p_imagem_id uuid)
returns table(ok boolean, motivo text)
language plpgsql
security definer
set search_path to ''
as $$
declare v_sku uuid;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then return query select false, 'sem_permissao'; return; end if;
  delete from public.sku_imagens where id = p_imagem_id returning sku_id into v_sku;
  if v_sku is null then return query select false, 'imagem_nao_encontrada'; return; end if;
  perform privado.renumerar_galeria(v_sku);
  return query select true, 'ok';
end;
$$;

-- Muda a ordem de uma imagem — é o "Editar" da Lexos: só a ordem se edita.
create or replace function public.mudar_ordem_imagem(p_imagem_id uuid, p_ordem integer)
returns table(ok boolean, motivo text)
language plpgsql
security definer
set search_path to ''
as $$
declare v_sku uuid; v_atual integer;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then return query select false, 'sem_permissao'; return; end if;
  select sku_id, ordem into v_sku, v_atual from public.sku_imagens where id = p_imagem_id;
  if v_sku is null then return query select false, 'imagem_nao_encontrada'; return; end if;
  if p_ordem is null or p_ordem < 0 then return query select false, 'ordem_invalida'; return; end if;
  -- Leva para a posição pedida empurrando as outras. O unique (sku_id, ordem)
  -- confere linha a linha, então a nova ordem é montada numa faixa livre
  -- (200000+) e só depois volta para 0, 1, 2...
  update public.sku_imagens set ordem = ordem + 100000 where sku_id = v_sku;
  with nova as (
    select i.id, row_number() over (order by
             case when i.id = p_imagem_id
                  then p_ordem * 2 + case when p_ordem < v_atual then -1 else 1 end
                  else (i.ordem - 100000) * 2 end) as rn
      from public.sku_imagens i where i.sku_id = v_sku
  )
  update public.sku_imagens i set ordem = 200000 + n.rn from nova n where n.id = i.id;
  perform privado.renumerar_galeria(v_sku);
  return query select true, 'ok';
end;
$$;

-- ------------------------------------------- categoria vinda dos anúncios
-- Produto sem categoria herda a categoria que os anúncios dele mais usam no
-- ML. É o ponto de partida da Ficha técnica; trocar se faz no Conteúdo.
create or replace function privado.preencher_categorias_do_catalogo()
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare v_n integer;
begin
  with mais_usada as (
    select distinct on (a.sku_id) a.sku_id, a.categoria_id
      from public.anuncios a
     where a.sku_id is not null and a.categoria_id is not null
     group by a.sku_id, a.categoria_id
     order by a.sku_id, count(*) desc, max(a.vendidos) desc nulls last
  )
  update public.skus s set categoria_ml_id = m.categoria_id, atualizado_em = now()
    from mais_usada m
   where m.sku_id = s.id and s.categoria_ml_id is null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

select cron.schedule('zyntra-categorias-catalogo', '5-59/10 * * * *', $c$ select privado.preencher_categorias_do_catalogo() $c$);
