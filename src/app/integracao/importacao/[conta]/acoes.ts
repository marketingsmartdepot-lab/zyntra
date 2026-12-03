"use server";

import { revalidatePath } from "next/cache";
import { criarClienteServidor } from "@/lib/supabase/server";

const MOTIVOS: Record<string, string> = {
  sem_permissao: "Seu perfil não pode rodar a importação.",
  conta_desconectada: "A conta não está conectada. Reconecte em Conexão das contas.",
  ja_rodando: "Já tem uma importação rodando nesta conta.",
};

/** O botão "Importar anúncios": começa a importação; o cron leva adiante. */
export async function importarAnuncios(contaId: string): Promise<{ ok: boolean; mensagem?: string }> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("importar_anuncios", { p_conta_id: contaId });
  revalidatePath(`/integracao/importacao/${contaId}`);
  if (error) return { ok: false, mensagem: error.message };
  const r = (Array.isArray(data) ? data[0] : data) as { ok: boolean; motivo: string } | null;
  return r?.ok ? { ok: true } : { ok: false, mensagem: MOTIVOS[r?.motivo ?? ""] ?? r?.motivo ?? "Não deu certo." };
}

/** Reimportar: lê de novo no ML só os anúncios marcados. */
export async function reimportar(contaId: string, ids: string[]): Promise<{ ok: number; falhas: string[] }> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("agir_em_anuncios", { p_anuncios: ids.slice(0, 50), p_acao: "atualizar" });
  revalidatePath(`/integracao/importacao/${contaId}`);
  if (error) return { ok: 0, falhas: [error.message] };
  const r = (data ?? []) as { anuncio_id: string | null; ok: boolean; motivo: string }[];
  return {
    ok: r.filter((x) => x.ok).length,
    falhas: r.filter((x) => !x.ok).map((x) => (x.anuncio_id ? `${x.anuncio_id}: ${x.motivo}` : x.motivo)),
  };
}
