"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { criarClienteServidor } from "@/lib/supabase/server";

/**
 * As ações do Estoque.
 *
 * Nenhuma delas calcula saldo: quem soma é a razão, e o saldo é uma view.
 * Elas só chamam a função do banco e traduzem o motivo que ela devolve — a
 * regra mora num lugar só, e a tela não tem opinião sobre estoque.
 *
 * Nenhuma sai calada. A tela tem frase para cada motivo, e ação que falha sem
 * dizer nada é indistinguível de botão quebrado — foi o que aconteceu com a
 * lista de separação em 10/11.
 */

/** Abre a contagem. Só quem tem `mexer_estoque`: fechar lança os ajustes. */
export async function abrirContagem(formData: FormData) {
  const rotulo = String(formData.get("rotulo") ?? "").trim();

  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("abrir_inventario", {
    p_rotulo: rotulo || null,
    p_observacao: null,
  });

  if (error) {
    redirect(`/estoque?aba=contagem&falha=${encodeURIComponent(`erro:${error.message}`)}`);
  }

  const r = Array.isArray(data) ? data[0] : data;
  if (!r?.ok) redirect(`/estoque?aba=contagem&falha=${r?.motivo ?? "erro"}`);

  revalidatePath("/estoque");
  // Abrir já leva para a contagem: quem abriu está indo contar, não ler a
  // lista de contagens.
  redirect(`/contagem/${r.inventario}`);
}

/**
 * Um bipe, uma peça.
 *
 * Volta para a mesma tela com o resultado na URL, e não devolve dado pela
 * resposta: o leitor de código de barras é um teclado que submete o
 * formulário, então o que a pessoa vê depois do bipe tem de ser a página
 * redesenhada, com o campo focado de novo.
 */
export async function biparPeca(inventarioId: string, formData: FormData) {
  const codigo = String(formData.get("codigo") ?? "").trim();
  const vao = String(formData.get("vao") ?? "").trim();

  const volta = (extra: string) =>
    redirect(`/contagem/${inventarioId}?${extra}${vao ? `&vao=${encodeURIComponent(vao)}` : ""}`);

  if (!codigo) volta("bipe=vazio");

  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("bipar_no_inventario", {
    p_inventario_id: inventarioId,
    p_codigo: codigo,
    p_posicao: vao || null,
  });

  if (error) volta(`bipe=erro&detalhe=${encodeURIComponent(error.message)}`);

  const r = Array.isArray(data) ? data[0] : data;
  revalidatePath(`/contagem/${inventarioId}`);

  if (!r?.ok) volta(`bipe=${r?.motivo ?? "erro"}&lido=${encodeURIComponent(codigo)}`);

  // O SKU bipado fica na URL: é ele que a tela abre. E `duplo` acende o
  // alarme sem precisar reconsultar nada.
  volta(`sku=${r.id_do_sku}${r.bipe_duplo ? "&duplo=1" : ""}`);
}

/** Desfaz o último bipe daquele vão. Marca, não apaga. */
export async function desfazerBipe(inventarioId: string, formData: FormData) {
  const sku = String(formData.get("sku") ?? "");
  const vao = String(formData.get("vao") ?? "").trim();

  const supabase = await criarClienteServidor();
  const { data } = await supabase.rpc("desfazer_ultimo_bipe", {
    p_inventario_id: inventarioId,
    p_sku_id: sku,
    p_posicao: vao || null,
  });

  const r = Array.isArray(data) ? data[0] : data;
  revalidatePath(`/contagem/${inventarioId}`);

  redirect(
    `/contagem/${inventarioId}?sku=${sku}` +
      (vao ? `&vao=${encodeURIComponent(vao)}` : "") +
      (r?.ok ? "" : `&bipe=${r?.motivo ?? "erro"}`),
  );
}

/**
 * Alguém afirma que o vão está vazio.
 *
 * Existe porque bipe não conta zero: sem isto, vão que o sistema diz ter peça
 * e não tem ficaria indistinguível de vão que ninguém visitou.
 */
export async function declararVazio(inventarioId: string, formData: FormData) {
  const codigo = String(formData.get("sku_codigo") ?? "").trim();
  const vao = String(formData.get("vao") ?? "").trim();

  const supabase = await criarClienteServidor();
  const { data } = await supabase.rpc("declarar_vao_vazio", {
    p_inventario_id: inventarioId,
    p_sku_codigo: codigo,
    p_posicao: vao || null,
  });

  const r = Array.isArray(data) ? data[0] : data;
  revalidatePath(`/contagem/${inventarioId}`);

  redirect(
    `/contagem/${inventarioId}` +
      (vao ? `?vao=${encodeURIComponent(vao)}` : "?") +
      (r?.ok ? "&vazio=1" : `&bipe=${r?.motivo ?? "erro"}`),
  );
}

/**
 * Fecha a contagem e lança os ajustes.
 *
 * Irreversível: a razão é append-only. Só quem tem `mexer_estoque` — quem
 * conta informa, quem assume a diferença decide.
 */
export async function fecharContagem(inventarioId: string) {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("fechar_inventario", {
    p_inventario_id: inventarioId,
  });

  if (error) {
    redirect(
      `/contagem/${inventarioId}?falha=${encodeURIComponent(`erro:${error.message}`)}`,
    );
  }

  const r = Array.isArray(data) ? data[0] : data;
  if (!r?.ok) redirect(`/contagem/${inventarioId}?falha=${r?.motivo ?? "erro"}`);

  revalidatePath("/estoque");
  redirect(
    `/estoque?aba=contagem&fechada=${r.ajustes}_${r.vaos}_${r.skus_completos}_${r.skus_incompletos}`,
  );
}
