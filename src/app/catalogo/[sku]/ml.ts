/**
 * O que o Catálogo lê do Mercado Livre sem token: os atributos de uma
 * categoria e a sugestão de categoria pelo título. São endpoints públicos.
 */

export type GrupoAtributo = "obrigatorio" | "condicional" | "principal" | "secundario" | "ml";

export type AtributoML = {
  id: string;
  nome: string;
  grupo: GrupoAtributo;
  /** value_type do ML: string, number, number_unit, boolean, list. */
  tipo: string;
  multi: boolean;
  valores: { id: string; nome: string }[];
  unidades: string[];
  unidadePadrao: string | null;
  dica: string | null;
  max: number | null;
};

type Bruto = {
  id: string;
  name: string;
  value_type: string;
  tags?: Record<string, boolean>;
  values?: { id: string; name: string }[];
  allowed_units?: { id: string; name: string }[];
  default_unit?: string;
  hint?: string;
  tooltip?: string;
  value_max_length?: number;
};

/**
 * Agrupa pelas etiquetas que o próprio ML põe em cada atributo:
 * required → obrigatório · conditional_required → condicional ·
 * read_only → o ML preenche · hidden → secundária · resto → principal.
 */
function grupo(t: Record<string, boolean>): GrupoAtributo {
  if (t.required) return "obrigatorio";
  if (t.conditional_required) return "condicional";
  if (t.read_only) return "ml";
  if (t.hidden) return "secundario";
  return "principal";
}

export async function lerAtributosML(
  categoriaId: string,
): Promise<{ ok: true; atributos: AtributoML[] } | { ok: false; erro: string }> {
  if (!/^MLB\d+$/.test(categoriaId)) return { ok: false, erro: "categoria inválida" };
  try {
    const r = await fetch(`https://api.mercadolibre.com/categories/${categoriaId}/attributes`, {
      headers: { Accept: "application/json" },
      next: { revalidate: 3600 },
    });
    if (!r.ok) return { ok: false, erro: `o ML respondeu ${r.status}` };
    const brutos = (await r.json()) as Bruto[];
    if (!Array.isArray(brutos)) return { ok: false, erro: "resposta estranha do ML" };
    return {
      ok: true,
      atributos: brutos.map((a) => {
        const t = a.tags ?? {};
        return {
          id: a.id,
          nome: a.name,
          grupo: grupo(t),
          tipo: a.value_type,
          multi: !!t.multivalued,
          valores: (a.values ?? []).map((v) => ({ id: String(v.id), nome: v.name })),
          unidades: (a.allowed_units ?? []).map((u) => u.id),
          unidadePadrao: a.default_unit ?? null,
          dica: a.hint ?? a.tooltip ?? null,
          max: a.value_max_length ?? null,
        };
      }),
    };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "sem resposta do ML" };
  }
}

export type Sugestao = { categoria_id: string; categoria: string; dominio: string };

/** O que o ML sugere para um título, na ordem dele. */
export async function preverPeloTitulo(titulo: string): Promise<{ ok: true; sugestoes: Sugestao[] } | { ok: false; erro: string }> {
  const q = titulo.trim();
  if (!q) return { ok: false, erro: "o produto está sem nome" };
  try {
    const r = await fetch(
      `https://api.mercadolibre.com/sites/MLB/domain_discovery/search?limit=8&q=${encodeURIComponent(q)}`,
      { headers: { Accept: "application/json" }, cache: "no-store" },
    );
    if (!r.ok) return { ok: false, erro: `o ML respondeu ${r.status}` };
    const d = (await r.json()) as { category_id: string; category_name: string; domain_name: string }[];
    return {
      ok: true,
      sugestoes: (Array.isArray(d) ? d : []).map((s) => ({
        categoria_id: s.category_id,
        categoria: s.category_name,
        dominio: s.domain_name,
      })),
    };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "sem resposta do ML" };
  }
}
