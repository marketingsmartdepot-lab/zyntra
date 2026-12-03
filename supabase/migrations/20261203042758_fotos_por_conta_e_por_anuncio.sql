-- Fotos por conta e por anúncio, além das fotos padrão do produto.
--
-- Diferente da Lexos, por pedido dela: a mesma peça pode ter fotos diferentes
-- em contas diferentes, e um anúncio pode ter fotos só dele. Vale o mais
-- específico — fotos do anúncio, senão as da conta, senão as padrão
-- (sku_imagens). A capa do produto (skus.foto_url) segue vindo só das padrão.

create table if not exists public.sku_imagens_proprias (
  id uuid primary key default gen_random_uuid(),
  sku_id uuid not null references public.skus(id) on delete cascade,
  conta_id uuid references public.contas(id) on delete cascade,
  anuncio_id text references public.anuncios(id) on delete cascade,
  ordem integer not null,
  url text not null,
  criado_em timestamptz not null default now(),
  constraint uma_coisa_so check ((conta_id is null) <> (anuncio_id is null)),
  constraint ordem_unica unique nulls not distinct (sku_id, conta_id, anuncio_id, ordem)
);
create index if not exists sku_imagens_proprias_sku_idx on public.sku_imagens_proprias (sku_id);
alter table public.sku_imagens_proprias enable row level security;
create policy sku_imagens_proprias_equipe_le on public.sku_imagens_proprias for select using ((select public.e_da_equipe()));

create or replace function privado.renumerar_proprias(p_sku_id uuid, p_conta_id uuid, p_anuncio_id text)
returns void language plpgsql security definer set search_path to ''
as $$
begin
  update public.sku_imagens_proprias set ordem = ordem + 100000
   where sku_id = p_sku_id and conta_id is not distinct from p_conta_id and anuncio_id is not distinct from p_anuncio_id;
  with nova as (
    select id, row_number() over (order by ordem) - 1 as o from public.sku_imagens_proprias
     where sku_id = p_sku_id and conta_id is not distinct from p_conta_id and anuncio_id is not distinct from p_anuncio_id
  )
  update public.sku_imagens_proprias i set ordem = n.o from nova n where n.id = i.id;
end;
$$;

-- As fotos que um anúncio usa hoje, na regra do mais específico.
create or replace function public.fotos_do_anuncio(p_sku_id uuid, p_anuncio_id text)
returns table(id uuid, ordem integer, url text, origem text)
language sql stable security definer set search_path to ''
as $$
  with a as (select conta_id from public.anuncios where id = p_anuncio_id),
  do_anuncio as (select i.id, i.ordem, i.url, 'anuncio'::text o from public.sku_imagens_proprias i where i.sku_id = p_sku_id and i.anuncio_id = p_anuncio_id),
  da_conta as (select i.id, i.ordem, i.url, 'conta'::text o from public.sku_imagens_proprias i, a where i.sku_id = p_sku_id and i.conta_id = a.conta_id),
  padrao as (select i.id, i.ordem, i.url, 'padrao'::text o from public.sku_imagens i where i.sku_id = p_sku_id)
  select * from do_anuncio
  union all select * from da_conta where not exists (select 1 from do_anuncio)
  union all select * from padrao where not exists (select 1 from do_anuncio) and not exists (select 1 from da_conta)
  order by 2;
$$;

-- Adicionar agora diz onde: padrão (conta e anúncio nulos), conta ou anúncio.
drop function if exists public.adicionar_imagem_produto(uuid, text);
create or replace function public.adicionar_imagem_produto(p_sku_id uuid, p_url text, p_conta_id uuid default null, p_anuncio_id text default null)
returns table(ok boolean, motivo text)
language plpgsql security definer set search_path to ''
as $$
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then return query select false, 'sem_permissao'; return; end if;
  if coalesce(btrim(p_url), '') = '' then return query select false, 'url_vazia'; return; end if;
  if p_conta_id is not null and p_anuncio_id is not null then return query select false, 'escopo_invalido'; return; end if;
  if p_conta_id is null and p_anuncio_id is null then
    insert into public.sku_imagens (sku_id, ordem, url, origem)
    values (p_sku_id, coalesce((select max(i.ordem) + 1 from public.sku_imagens i where i.sku_id = p_sku_id), 0), p_url, 'upload');
    perform privado.renumerar_galeria(p_sku_id);
  else
    if not exists (select 1 from public.sku_imagens_proprias i where i.sku_id = p_sku_id
                    and i.conta_id is not distinct from p_conta_id and i.anuncio_id is not distinct from p_anuncio_id) then
      return query select false, 'sem_fotos_proprias'; return;
    end if;
    insert into public.sku_imagens_proprias (sku_id, conta_id, anuncio_id, ordem, url)
    values (p_sku_id, p_conta_id, p_anuncio_id,
            (select max(i.ordem) + 1 from public.sku_imagens_proprias i where i.sku_id = p_sku_id
              and i.conta_id is not distinct from p_conta_id and i.anuncio_id is not distinct from p_anuncio_id), p_url);
  end if;
  return query select true, 'ok';
end;
$$;

create or replace function public.remover_imagem_produto(p_imagem_id uuid)
returns table(ok boolean, motivo text)
language plpgsql security definer set search_path to ''
as $$
declare v_sku uuid; v_conta uuid; v_anuncio text;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then return query select false, 'sem_permissao'; return; end if;
  delete from public.sku_imagens where id = p_imagem_id returning sku_id into v_sku;
  if v_sku is not null then
    perform privado.renumerar_galeria(v_sku);
    return query select true, 'ok'; return;
  end if;
  delete from public.sku_imagens_proprias where id = p_imagem_id returning sku_id, conta_id, anuncio_id into v_sku, v_conta, v_anuncio;
  if v_sku is null then return query select false, 'imagem_nao_encontrada'; return; end if;
  perform privado.renumerar_proprias(v_sku, v_conta, v_anuncio);
  return query select true, 'ok';
end;
$$;

create or replace function public.mudar_ordem_imagem(p_imagem_id uuid, p_ordem integer)
returns table(ok boolean, motivo text)
language plpgsql security definer set search_path to ''
as $$
declare v_sku uuid; v_atual integer; v_conta uuid; v_anuncio text;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then return query select false, 'sem_permissao'; return; end if;
  if p_ordem is null or p_ordem < 0 then return query select false, 'ordem_invalida'; return; end if;

  select sku_id, ordem into v_sku, v_atual from public.sku_imagens where id = p_imagem_id;
  if v_sku is not null then
    update public.sku_imagens set ordem = ordem + 100000 where sku_id = v_sku;
    with nova as (
      select i.id, row_number() over (order by
               case when i.id = p_imagem_id then p_ordem * 2 + case when p_ordem < v_atual then -1 else 1 end
                    else (i.ordem - 100000) * 2 end) as rn
        from public.sku_imagens i where i.sku_id = v_sku
    )
    update public.sku_imagens i set ordem = 200000 + n.rn from nova n where n.id = i.id;
    perform privado.renumerar_galeria(v_sku);
    return query select true, 'ok'; return;
  end if;

  select sku_id, ordem, conta_id, anuncio_id into v_sku, v_atual, v_conta, v_anuncio from public.sku_imagens_proprias where id = p_imagem_id;
  if v_sku is null then return query select false, 'imagem_nao_encontrada'; return; end if;
  update public.sku_imagens_proprias set ordem = ordem + 100000
   where sku_id = v_sku and conta_id is not distinct from v_conta and anuncio_id is not distinct from v_anuncio;
  with nova as (
    select i.id, row_number() over (order by
             case when i.id = p_imagem_id then p_ordem * 2 + case when p_ordem < v_atual then -1 else 1 end
                  else (i.ordem - 100000) * 2 end) as rn
      from public.sku_imagens_proprias i
     where i.sku_id = v_sku and i.conta_id is not distinct from v_conta and i.anuncio_id is not distinct from v_anuncio
  )
  update public.sku_imagens_proprias i set ordem = 200000 + n.rn from nova n where n.id = i.id;
  perform privado.renumerar_proprias(v_sku, v_conta, v_anuncio);
  return query select true, 'ok';
end;
$$;

-- "Usar fotos próprias": começa com uma cópia do que aquela conta ou anúncio
-- usa hoje.
create or replace function public.usar_fotos_proprias(p_sku_id uuid, p_conta_id uuid, p_anuncio_id text)
returns table(ok boolean, motivo text)
language plpgsql security definer set search_path to ''
as $$
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then return query select false, 'sem_permissao'; return; end if;
  if (p_conta_id is null) = (p_anuncio_id is null) then return query select false, 'escopo_invalido'; return; end if;
  if exists (select 1 from public.sku_imagens_proprias i where i.sku_id = p_sku_id
              and i.conta_id is not distinct from p_conta_id and i.anuncio_id is not distinct from p_anuncio_id) then
    return query select true, 'ja_tinha'; return;
  end if;
  if p_anuncio_id is not null then
    insert into public.sku_imagens_proprias (sku_id, anuncio_id, ordem, url)
    select p_sku_id, p_anuncio_id, f.ordem, f.url from public.fotos_do_anuncio(p_sku_id, p_anuncio_id) f;
  else
    insert into public.sku_imagens_proprias (sku_id, conta_id, ordem, url)
    select p_sku_id, p_conta_id, i.ordem, i.url from public.sku_imagens i where i.sku_id = p_sku_id;
  end if;
  if not found then return query select false, 'sem_fotos_para_copiar'; return; end if;
  return query select true, 'ok';
end;
$$;

create or replace function public.voltar_fotos_padrao(p_sku_id uuid, p_conta_id uuid, p_anuncio_id text)
returns table(ok boolean, motivo text)
language plpgsql security definer set search_path to ''
as $$
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then return query select false, 'sem_permissao'; return; end if;
  if (p_conta_id is null) = (p_anuncio_id is null) then return query select false, 'escopo_invalido'; return; end if;
  delete from public.sku_imagens_proprias i where i.sku_id = p_sku_id
     and i.conta_id is not distinct from p_conta_id and i.anuncio_id is not distinct from p_anuncio_id;
  return query select true, 'ok';
end;
$$;

-- "Mandar estas fotos para todas as contas e anúncios": as próprias saem e
-- todo mundo volta a usar as padrão.
create or replace function public.mandar_fotos_para_todas(p_sku_id uuid)
returns table(ok boolean, motivo text, removidas integer)
language plpgsql security definer set search_path to ''
as $$
declare v_n integer;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then return query select false, 'sem_permissao', 0; return; end if;
  delete from public.sku_imagens_proprias where sku_id = p_sku_id;
  get diagnostics v_n = row_count;
  return query select true, 'ok', v_n;
end;
$$;

-- O caminho de uma categoria, da raiz até ela: "Construção > ... > Cubas".
create or replace function public.caminho_categoria_ml(p_id text)
returns table(id text, nome text, nivel integer)
language sql stable security invoker set search_path to ''
as $$
  with recursive sobe as (
    select c.id, c.nome, c.pai_id, 0 as d from public.ml_categorias c where c.id = p_id
    union all
    select c.id, c.nome, c.pai_id, s.d + 1 from public.ml_categorias c join sobe s on c.id = s.pai_id where s.d < 12
  )
  select s.id, s.nome, (max(s.d) over () - s.d)::integer from sobe s order by 3;
$$;
