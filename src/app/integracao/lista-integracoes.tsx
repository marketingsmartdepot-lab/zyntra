import Link from "next/link";
import { criarClienteServidor } from "@/lib/supabase/server";
import { permissoesDeAgora } from "@/lib/permissoes";
import { Botao } from "@/components/botao";
import { conectarConta } from "./ml-acoes";
import { Resultado, ResultadoMl } from "./contas";

type Linha = {
  id: string;
  apelido: string;
  ref_externa: string | null;
  situacao: string;
  importar_desde: string | null;
  importacao_pausada_em: string | null;
  emissao_pausada_em: string | null;
  ultimo_erro: string | null;
  canais: { nome: string; entra_na_esteira: boolean } | null;
  empresas: { nome_curto: string | null; razao_social: string; faturador_situacao: string } | null;
  pools_estoque: { nome: string } | null;
};

const TH = "whitespace-nowrap border-b border-linha bg-fundo px-[10px] py-[9px] text-left text-[10px] font-semibold uppercase tracking-[0.12em] text-suave";
const TD = "border-b border-linha-suave px-[10px] py-3 align-middle text-[13px]";

/**
 * A Central de integrações, como na Lexos: uma linha por conta. Clicar na
 * linha abre a conta, com as abas Detalhes e Importação.
 */
export async function ListaIntegracoes({ falha, ml, busca }: { falha?: string; ml?: string; busca?: string }) {
  const supabase = await criarClienteServidor();
  const podeMexer = (await permissoesDeAgora()).has("mexer_integracao");
  const { data, error } = await supabase
    .from("contas")
    .select(
      `id, apelido, ref_externa, situacao, importar_desde, importacao_pausada_em, emissao_pausada_em, ultimo_erro,
       canais ( nome, entra_na_esteira ),
       empresas:empresa_emissora_id ( nome_curto, razao_social, faturador_situacao ),
       pools_estoque:pool_estoque_id ( nome )`,
    )
    .order("apelido");
  const termo = (busca ?? "").trim().toLowerCase();
  const contas = ((data ?? []) as unknown as Linha[]).filter(
    (c) => !termo || c.apelido.toLowerCase().includes(termo) || (c.ref_externa ?? "").includes(termo),
  );

  return (
    <div>
      {falha && <Resultado resultado={falha} />}
      {ml && <ResultadoMl ml={ml} />}
      {error && <p className="m-0 border-b border-critico-linha bg-critico-bg px-5 py-[10px] text-[12.5px] font-semibold text-critico">Não foi possível ler as contas: {error.message}</p>}

      <div className="px-5 pb-1 pt-4">
        <div className="text-[11.5px] text-suave">Home › Integrações</div>
        <h1 className="m-0 mt-[6px] text-[22px] font-semibold tracking-[-0.02em]">Central de integrações</h1>
      </div>
      <div className="flex flex-wrap items-center gap-[18px] border-b border-linha px-5 pb-[10px] pt-2">
        {podeMexer && (
          <form action={conectarConta}>
            <Botao trabalhando="Abrindo o Mercado Livre…" className="whitespace-nowrap text-[13px] font-semibold text-tinta">
              + Adicionar
            </Botao>
          </form>
        )}
        <Link href="/integracao?aba=contas" className="whitespace-nowrap text-[13px] font-semibold text-tinta">⟳ Atualizar</Link>
        <Link href="/integracao?aba=contas" className="whitespace-nowrap text-[13px] font-semibold text-tinta">× Limpar Filtros</Link>
        <form action="/integracao" className="ml-auto">
          <input type="hidden" name="aba" value="contas" />
          <input
            name="busca"
            defaultValue={busca}
            placeholder="Pesquisar"
            className="w-[180px] rounded-lg border border-linha bg-superficie px-[11px] py-[7px] text-[12.5px] outline-none focus:border-tinta"
          />
        </form>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] border-collapse">
          <thead>
            <tr>
              <th className={`${TH} w-[160px]`}>Plataforma</th>
              <th className={TH}>Descrição</th>
              <th className={`${TH} w-[110px] !text-center`}>Status</th>
              <th className={`${TH} w-[190px]`}>Importar pedidos desde</th>
              <th className={`${TH} w-[200px]`}>Empresa emissora</th>
              <th className={`${TH} w-[150px]`}>Estoque</th>
              <th className={`${TH} w-[60px]`} />
            </tr>
          </thead>
          <tbody>
            {contas.length === 0 && (
              <tr>
                <td colSpan={7} className={`${TD} py-8 text-center text-suave`}>
                  {termo ? "Nenhuma conta com esse nome." : "Nenhuma conta conectada. Clique em + Adicionar."}
                </td>
              </tr>
            )}
            {contas.map((c) => {
              const href = `/integracao/conta/${c.id}`;
              const problemas = [
                c.situacao !== "conectada" ? (c.situacao === "erro" ? "conexão com erro" : "desconectada") : null,
                c.emissao_pausada_em ? "emissão pausada pelo disjuntor" : null,
                c.canais?.entra_na_esteira !== false && (!c.empresas || ["nao_configurado", "pausado"].includes(c.empresas.faturador_situacao))
                  ? "faturador não configurado"
                  : null,
              ].filter(Boolean) as string[];
              const celula = (conteudo: React.ReactNode, extra = "") => (
                <td className={`${TD} ${extra}`}>
                  <Link href={href} className="block text-inherit no-underline">{conteudo}</Link>
                </td>
              );
              return (
                <tr key={c.id} className="cursor-pointer hover:bg-[#faf9f6]">
                  {celula(
                    <span className="inline-flex items-center gap-[6px] font-semibold text-[#9a7b00]">
                      <i className="inline-block h-[14px] w-[14px] rounded-full border border-[#e0c900] bg-[#ffe600]" />
                      {c.canais?.nome ?? "—"}
                    </span>,
                  )}
                  {celula(
                    <>
                      {c.canais?.nome ?? ""} - {c.apelido}
                      {c.ref_externa && <span className="font-mono text-[11.5px] text-suave"> · {c.ref_externa}</span>}
                    </>,
                  )}
                  {celula(
                    <span className="inline-flex items-center gap-1" title={[c.importacao_pausada_em ? "entrada de pedidos pausada" : "trazendo pedidos", ...problemas].join(" · ")}>
                      {c.importacao_pausada_em ? (
                        <span className="inline-grid h-[18px] w-[18px] place-items-center rounded-full bg-[#c4c0b6] text-[9px] font-bold text-white">❚❚</span>
                      ) : (
                        <span className="inline-grid h-[18px] w-[18px] place-items-center rounded-full bg-ok text-[9px] font-bold text-white">▶</span>
                      )}
                      {problemas.length > 0 && (
                        <span className="inline-grid h-[18px] w-[18px] place-items-center rounded-full bg-critico text-[11px] font-bold text-white">!</span>
                      )}
                    </span>,
                    "text-center",
                  )}
                  {celula(
                    <span className="font-mono text-[12.5px]">
                      {c.importar_desde
                        ? new Date(c.importar_desde).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })
                        : "últimos 7 dias"}
                    </span>,
                  )}
                  {celula(
                    c.empresas ? (c.empresas.nome_curto ?? c.empresas.razao_social) : <span className="text-critico">sem emissora</span>,
                  )}
                  {celula(c.pools_estoque?.nome ?? "—")}
                  {celula(<span className="text-[15px] text-suave">✎</span>, "text-center")}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-[14px] border-b border-linha bg-fundo px-5 py-[9px] text-[12px] text-suave">
        <span className="ml-auto">
          {contas.length} {contas.length === 1 ? "integração" : "integrações"}
        </span>
      </div>
    </div>
  );
}
