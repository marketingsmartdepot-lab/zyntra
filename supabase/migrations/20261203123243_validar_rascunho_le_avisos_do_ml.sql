-- O /items/validate do ML responde 400 também quando só tem avisos (tipo
-- "warning"), sem erro nenhum. Aviso não impede publicar: o rascunho é
-- válido e o aviso vai junto, para a pessoa ler.
create or replace function privado.so_avisos_ml(p_corpo jsonb)
returns boolean language sql immutable set search_path to ''
as $$
  select jsonb_typeof(p_corpo->'cause') = 'array'
     and jsonb_array_length(p_corpo->'cause') > 0
     and not exists (select 1 from jsonb_array_elements(p_corpo->'cause') c where c->>'type' is distinct from 'warning');
$$;

create or replace function public.validar_rascunhos(p_ids uuid[])
returns table(rascunho_id uuid, ok boolean, motivo text)
language plpgsql security definer set search_path to ''
as $$
declare v_id uuid; r record; c record; v_r record; v_corpo jsonb;
begin
  perform public.exige_perfil_ativo();
  if not public.pode('mexer_catalogo') then return query select null::uuid, false, 'sem_permissao'; return; end if;
  foreach v_id in array coalesce(p_ids, '{}') loop
    select * into r from public.anuncio_rascunhos where id = v_id;
    if r.id is null then return query select v_id, false, 'rascunho_nao_encontrado'; continue; end if;
    select * into c from privado.corpo_do_rascunho(v_id);
    if c.falta is not null then return query select v_id, false, c.falta; continue; end if;
    v_corpo := c.corpo;
    select * into v_r from privado.ml_chamar(r.conta_id, 'POST', '/items/validate', v_corpo);
    if v_r.status between 400 and 499 and v_r.corpo::text ilike '%family_name%' then
      v_corpo := (v_corpo - 'title') || jsonb_build_object('family_name', r.titulo);
      select * into v_r from privado.ml_chamar(r.conta_id, 'POST', '/items/validate', v_corpo);
    end if;
    return query select v_id,
      coalesce(v_r.status between 200 and 299, false) or privado.so_avisos_ml(v_r.corpo),
      case when v_r.status between 200 and 299 then 'valido'
           when privado.so_avisos_ml(v_r.corpo) then 'valido; avisos do ML: ' || privado.erro_ml(v_r.corpo)
           else coalesce(privado.erro_ml(v_r.corpo), v_r.motivo) end;
  end loop;
end;
$$;
