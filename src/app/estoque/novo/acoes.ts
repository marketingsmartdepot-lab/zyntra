"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { criarClienteServidor } from "@/lib/supabase/server";

export type EstadoNovo = { tentativa: number; falha?: string; outro?: string; valores?: Record<string, string> };

/**
 * "13,4" → 13.4; "1.234,50" → 1234.5; "429.99" → 429.99; "" → null.
 * Com vírgula, a vírgula é o decimal e o ponto é milhar, como se digita no
 * Brasil; sem vírgula, o ponto é o decimal.
 */
function numero(v: string): number | null {
  const s = v.trim();
  const t = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Cria o produto. Os campos vêm como no Bling (peso em kg); o banco guarda
 * gramas, que é a unidade do Mercado Livre.
 */
export async function criarProduto(anterior: EstadoNovo, formData: FormData): Promise<EstadoNovo> {
  const v: Record<string, string> = {};
  for (const [k, x] of formData.entries()) if (typeof x === "string") v[k] = x;
  const falhar = (falha: string, outro?: string): EstadoNovo => ({ tentativa: anterior.tentativa + 1, falha, outro, valores: v });

  const kg = (campo: string) => {
    const n = numero(v[campo] ?? "");
    return n === null ? "" : Number.isNaN(n) ? "x" : String(Math.round(n * 1000));
  };
  const num = (campo: string) => {
    const n = numero(v[campo] ?? "");
    return n === null ? "" : Number.isNaN(n) ? "x" : String(n);
  };

  const payload = {
    nome: v.nome ?? "",
    codigo: v.codigo ?? "",
    ean: v.ean ?? "",
    ativo: v.ativo === "on",
    formato: v.formato,
    tipo_produto: v.tipo_produto,
    condicao: v.condicao,
    preco_venda: num("preco_venda"),
    unidade: v.unidade ?? "",
    marca: v.marca ?? "",
    producao: v.producao ?? "",
    validade: v.validade ?? "",
    frete_gratis: v.frete_gratis === "sim",
    peso_liquido_g: kg("peso_liquido"),
    peso_bruto_g: kg("peso_bruto"),
    largura_cm: num("largura"),
    altura_cm: num("altura"),
    profundidade_cm: num("profundidade"),
    volumes: num("volumes"),
    itens_por_caixa: num("itens_por_caixa"),
    unidade_medida: v.unidade_medida,
    gtin_tributario: v.gtin_tributario ?? "",
    dun: v.dun ?? "",
    estoque_minimo: num("estoque_minimo"),
    estoque_maximo: num("estoque_maximo"),
    crossdocking_dias: num("crossdocking"),
    localizacao: v.localizacao ?? "",
  };
  if (Object.values(payload).includes("x")) return falhar("numero_invalido");

  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("criar_produto", { p: payload });
  if (error) return falhar(`erro:${error.message}`);
  const r = Array.isArray(data) ? data[0] : data;
  if (!r?.ok) return falhar(r?.motivo ?? "erro", r?.outro_produto ?? undefined);

  revalidatePath("/estoque");
  revalidatePath("/catalogo");
  redirect(`/estoque/${r.sku_id}?criado=1`);
}
