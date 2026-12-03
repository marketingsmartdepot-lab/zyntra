import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { Casca } from "@/components/casca";
import { criarClienteServidor } from "@/lib/supabase/server";
import { permissoesDeAgora } from "@/lib/permissoes";
import { AbaImportacao } from "../../importacao/[conta]/aba";
import { Detalhes, type ContaDetalhe } from "./detalhes";

export const metadata = { title: "Integração — ZYNTRA" };

const SALVO: Record<string, string> = {
  entrada_pausada: "A conta parou de trazer pedidos. Ela segue conectada.",
  entrada_religada: "Voltou a trazer pedidos. Os criados durante a pausa entram nas próximas varreduras.",
  corte_salvo: "Data de corte salva.",
  emissora_definida: "Emissora definida.",
  emissora_removida: "Emissora removida — sem emissora a conta não fatura.",
  emissao_ligada: "Emissão automática ligada. Acompanhe as primeiras notas.",
  emissao_desligada: "Emissão automática desligada.",
  baixa_ligada: "Baixa no Bling ligada. Confirme que a Lexos parou de mandar os pedidos desta conta.",
  baixa_desligada: "Baixa no Bling desligada.",
  nada: "Nada mudou.",
};
const FALHA: Record<string, string> = {
  sem_permissao: "Seu perfil não pode mexer na integração.",
  erro: "Não foi possível salvar.",
  nao_estava_pausada: "A conta não estava pausada.",
};

/**
 * A página de uma integração, como na Lexos: abre no clique da conta na
 * lista; abas no topo e o Salvar integração.
 */
export default async function PaginaConta({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ aba?: string; salvo?: string; falha?: string; busca?: string; status?: string; pagina?: string }>;
}) {
  const { id } = await params;
  const q = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await criarClienteServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/entrar?destino=/integracao/conta/${id}`);

  const [{ data: conta }, { data: emp }, pode] = await Promise.all([
    supabase
      .from("contas")
      .select(
        `id, apelido, ref_externa, situacao, ultimo_erro, entra_na_esteira,
         importar_desde, importacao_pausada_em, importacao_pausa_motivo,
         emissao_automatica, emissao_pausada_em, emissao_pausa_motivo, baixa_estoque_automatica,
         empresa_emissora_id,
         empresas:empresa_emissora_id ( razao_social, faturador_situacao ),
         pools_estoque:pool_estoque_id ( nome ),
         canais ( nome, entra_na_esteira )`,
      )
      .eq("id", id)
      .maybeSingle(),
    supabase.from("empresas").select("id, nome_curto, razao_social").eq("ativa", true).order("nome_curto"),
    permissoesDeAgora(),
  ]);
  if (!conta) notFound();
  const c = conta as unknown as ContaDetalhe;
  const podeMexer = pode.has("mexer_integracao");
  const aba = q.aba === "importacao" ? "importacao" : "detalhes";
  const ehMl = c.canais?.nome?.startsWith("Mercado Livre");

  const salvos = (q.salvo ?? "").split(",").filter(Boolean).map((s) => SALVO[s]).filter(Boolean);

  return (
    <Casca frente="integracao" email={user.email ?? "sem e-mail"}>
      <div className="border-b border-linha bg-superficie px-5 pt-[13px]">
        <div className="text-[11.5px] text-suave">
          <Link href="/integracao?aba=contas" className="text-suave">Integrações</Link> › detalhes
        </div>
        <h1 className="m-0 mt-[6px] text-[22px] font-semibold tracking-[-0.02em]">
          {c.canais?.nome ?? "Mercado Livre"} - {c.apelido}
        </h1>
        <div className="mt-[14px] flex flex-wrap items-end gap-[18px]">
          <Link
            href={`/integracao/conta/${id}?aba=detalhes`}
            className={`border-b-2 px-[1px] py-[9px] text-[11.5px] font-semibold uppercase tracking-[0.07em] ${aba === "detalhes" ? "border-tinta text-tinta" : "border-transparent text-suave"}`}
          >
            Detalhes
          </Link>
          {ehMl && (
            <Link
              href={`/integracao/conta/${id}?aba=importacao`}
              className={`border-b-2 px-[1px] py-[9px] text-[11.5px] font-semibold uppercase tracking-[0.07em] ${aba === "importacao" ? "border-tinta text-tinta" : "border-transparent text-suave"}`}
            >
              Importação
            </Link>
          )}
          {aba === "detalhes" && podeMexer && (
            <button type="submit" form="form-integracao" className="mb-2 ml-auto rounded-lg border border-tinta bg-tinta px-4 py-2 text-[13px] font-semibold text-white">
              Salvar integração
            </button>
          )}
        </div>
      </div>

      {aba === "detalhes" && salvos.length > 0 && (
        <p role="status" className="m-0 border-b border-ok-linha bg-ok-bg px-5 py-[10px] text-[12.5px] font-semibold text-ok">
          {salvos.join(" ")}
        </p>
      )}
      {aba === "detalhes" && q.falha && (
        <p role="status" className="m-0 border-b border-critico-linha bg-critico-bg px-5 py-[10px] text-[12.5px] font-semibold text-critico">
          {FALHA[q.falha] ?? FALHA.erro}
        </p>
      )}

      <div className="flex flex-1 flex-col bg-superficie">
        {aba === "detalhes" ? (
          <Detalhes c={c} empresas={(emp ?? []) as { id: string; nome_curto: string | null; razao_social: string }[]} podeMexer={podeMexer} />
        ) : (
          <AbaImportacao conta={id} q={q} />
        )}
      </div>
    </Casca>
  );
}
