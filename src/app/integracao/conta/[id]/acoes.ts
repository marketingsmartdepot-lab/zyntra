"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { criarClienteServidor } from "@/lib/supabase/server";

/**
 * O "Salvar integração", como na Lexos: grava de uma vez o que mudou na aba
 * Detalhes da conta. Cada coisa continua indo ao banco do jeito de antes —
 * a pausa pela pausar_importacao, o resto direto em contas — e só o que
 * mudou é mandado.
 */
export async function salvarIntegracao(contaId: string, fd: FormData) {
  const destino = `/integracao/conta/${contaId}?aba=detalhes`;
  const supabase = await criarClienteServidor();
  const { data: atual } = await supabase
    .from("contas")
    .select("importar_desde, importacao_pausada_em, empresa_emissora_id, emissao_automatica, baixa_estoque_automatica, emissao_pausada_em")
    .eq("id", contaId)
    .maybeSingle();
  if (!atual) redirect(`${destino}&falha=erro`);
  const a = atual as {
    importar_desde: string | null;
    importacao_pausada_em: string | null;
    empresa_emissora_id: string | null;
    emissao_automatica: boolean;
    baixa_estoque_automatica: boolean;
    emissao_pausada_em: string | null;
  };

  const feitos: string[] = [];
  const falhar = (m: string) => redirect(`${destino}&falha=${m}${feitos.length ? `&salvo=${feitos.join(",")}` : ""}`);

  // Habilitar integração = trazer pedidos (a pausa de antes).
  const habilitada = fd.get("habilitada") === "on";
  if (habilitada === Boolean(a.importacao_pausada_em)) {
    const { data, error } = await supabase.rpc("pausar_importacao", {
      p_conta_id: contaId,
      p_pausar: !habilitada,
      p_motivo: String(fd.get("motivo") ?? "").trim() || null,
    });
    const r = Array.isArray(data) ? data[0] : data;
    if (error || !r?.ok) falhar(error ? "erro" : (r?.motivo ?? "erro"));
    feitos.push(habilitada ? "entrada_religada" : "entrada_pausada");
  }

  const desde = String(fd.get("desde") ?? "").trim();
  const desdeAtual = a.importar_desde ? new Date(a.importar_desde).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }) : "";
  if (desde !== desdeAtual) {
    const { error } = await supabase.from("contas").update({ importar_desde: desde ? `${desde}T00:00:00-03:00` : null }).eq("id", contaId);
    if (error) falhar(error.message.includes("row-level security") ? "sem_permissao" : "erro");
    feitos.push("corte_salvo");
  }

  const empresa = String(fd.get("empresa") ?? "");
  if ((empresa || null) !== a.empresa_emissora_id) {
    const { error } = await supabase.from("contas").update({ empresa_emissora_id: empresa || null }).eq("id", contaId);
    if (error) falhar(error.message.includes("row-level security") ? "sem_permissao" : "erro");
    feitos.push(empresa ? "emissora_definida" : "emissora_removida");
    revalidatePath("/expedicao");
  }

  // Pausada pelo disjuntor, a emissão só volta pelo "Retomar emissão".
  const emissao = fd.get("emissao") === "on";
  if (fd.get("tem_emissao") && !a.emissao_pausada_em && emissao !== a.emissao_automatica) {
    const { error } = await supabase.from("contas").update({ emissao_automatica: emissao }).eq("id", contaId);
    if (error) falhar(error.message.includes("row-level security") ? "sem_permissao" : "erro");
    feitos.push(emissao ? "emissao_ligada" : "emissao_desligada");
  }

  const baixa = fd.get("baixa") === "on";
  if (fd.get("tem_baixa") && baixa !== a.baixa_estoque_automatica) {
    const { error } = await supabase.from("contas").update({ baixa_estoque_automatica: baixa }).eq("id", contaId);
    if (error) falhar(error.message.includes("row-level security") ? "sem_permissao" : "erro");
    feitos.push(baixa ? "baixa_ligada" : "baixa_desligada");
  }

  revalidatePath("/integracao");
  revalidatePath(`/integracao/conta/${contaId}`);
  redirect(`${destino}&salvo=${feitos.length ? feitos.join(",") : "nada"}`);
}
