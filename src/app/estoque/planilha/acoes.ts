"use server";

import { revalidatePath } from "next/cache";
import { criarClienteServidor } from "@/lib/supabase/server";
import { lerPlanilha, type LinhaPlanilha } from "@/lib/planilha";

/**
 * A planilha de estoque em duas passadas, como combinado: primeiro a prévia,
 * que não grava nada; depois, conferida, o lançamento.
 *
 * As linhas lidas viajam da prévia para o lançamento dentro do próprio
 * formulário — não se guarda arquivo em lugar nenhum, e o que é lançado é
 * exatamente o que a pessoa viu na prévia.
 */
export type EstadoPlanilha = {
  etapa: "escolher" | "previa" | "lancado";
  falha?: string;
  arquivo?: string;
  tipo?: "balanco" | "entrada";
  observacao?: string;
  linhasJson?: string;
  totalLinhas?: number;
  previa?: {
    casaram: number;
    naoExistem: string[];
    repetidos: string[];
    invalidos: string[];
    foraDaPlanilha: number;
    totalPecas: number;
  };
  lancados?: number;
};

const TAMANHO_MAXIMO = 4 * 1024 * 1024;

export async function previaPlanilha(
  _anterior: EstadoPlanilha,
  formData: FormData,
): Promise<EstadoPlanilha> {
  const arquivo = formData.get("arquivo");
  const tipo = String(formData.get("tipo") ?? "") === "entrada" ? "entrada" : "balanco";
  const observacao = String(formData.get("observacao") ?? "").trim();

  if (!(arquivo instanceof File) || arquivo.size === 0) {
    return { etapa: "escolher", falha: "sem_arquivo", tipo, observacao };
  }
  if (arquivo.size > TAMANHO_MAXIMO) {
    return { etapa: "escolher", falha: "arquivo_grande", tipo, observacao };
  }

  let linhas: LinhaPlanilha[];
  try {
    linhas = lerPlanilha(arquivo.name, new Uint8Array(await arquivo.arrayBuffer()));
  } catch (e) {
    return { etapa: "escolher", falha: `erro:${(e as Error).message}`, tipo, observacao };
  }
  if (!linhas.length) return { etapa: "escolher", falha: "planilha_vazia", tipo, observacao };

  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("importar_planilha_estoque", {
    p_linhas: linhas,
    p_tipo: tipo,
    p_observacao: observacao,
    p_lancar: false,
  });
  if (error) return { etapa: "escolher", falha: `erro:${error.message}`, tipo, observacao };
  const r = Array.isArray(data) ? data[0] : data;
  if (!r?.ok) return { etapa: "escolher", falha: r?.motivo ?? "erro", tipo, observacao };

  return {
    etapa: "previa",
    arquivo: arquivo.name,
    tipo,
    observacao,
    linhasJson: JSON.stringify(linhas),
    totalLinhas: linhas.length,
    previa: {
      casaram: r.casaram,
      naoExistem: r.nao_existem ?? [],
      repetidos: r.repetidos ?? [],
      invalidos: r.invalidos ?? [],
      foraDaPlanilha: r.fora_da_planilha,
      totalPecas: Number(r.total_pecas),
    },
  };
}

export async function lancarPlanilha(
  anterior: EstadoPlanilha,
  formData: FormData,
): Promise<EstadoPlanilha> {
  const observacao = String(formData.get("observacao") ?? "").trim();
  const tipo = anterior.tipo ?? "balanco";

  let linhas: LinhaPlanilha[];
  try {
    linhas = JSON.parse(anterior.linhasJson ?? "[]");
  } catch {
    return { ...anterior, falha: "planilha_vazia" };
  }

  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("importar_planilha_estoque", {
    p_linhas: linhas,
    p_tipo: tipo,
    p_observacao: observacao,
    p_lancar: true,
  });
  if (error) return { ...anterior, observacao, falha: `erro:${error.message}` };
  const r = Array.isArray(data) ? data[0] : data;
  if (!r?.ok) return { ...anterior, observacao, falha: r?.motivo ?? "erro" };

  revalidatePath("/estoque");
  return { ...anterior, etapa: "lancado", observacao, falha: undefined, lancados: r.lancados };
}
