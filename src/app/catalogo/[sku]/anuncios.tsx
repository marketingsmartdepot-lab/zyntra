import { Foto } from "../../estoque/foto";
import { BTN, BTN_CHEIO, TD, TH } from "./estilo";

export type LinhaAnuncio = {
  id: string;
  conta: string;
  titulo: string;
  categoria: string | null;
  status: string;
  sub_status: string[] | null;
  preco: number | null;
  estoque: number | null;
  vendidos: number | null;
  tipo_anuncio: string | null;
  catalogo: boolean | null;
  frete_modo: string | null;
  logistica: string | null;
  foto_url: string | null;
  permalink: string | null;
  tem_variacoes: boolean | null;
  origem_fotos: "padrao" | "conta" | "anuncio";
};

const STATUS: Record<string, [string, string]> = {
  active: ["Ativo", "border-ok-linha bg-ok-bg text-ok"],
  paused: ["Pausado", "border-atencao-linha bg-atencao-bg text-atencao"],
  closed: ["Finalizado", "border-critico-linha bg-critico-bg text-critico"],
  under_review: ["Em revisão", "border-linha bg-fundo text-suave"],
  inactive: ["Inativo", "border-linha bg-fundo text-suave"],
};

const reais = (n: number | null) =>
  n === null ? "—" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * A aba Anúncios: a mesma grade da Lexos, lida da cópia que a varredura faz
 * de todos os anúncios das contas conectadas. Os botões da barra só escrevem
 * no ML quando a publicação existir; até lá ficam apagados.
 */
export function Anuncios({ codigo, linhas, varredura }: { codigo: string; linhas: LinhaAnuncio[]; varredura: string | null }) {
  const semEscrita = "Chega junto com a publicação pelo ZYNTRA.";
  return (
    <>
      {varredura && <div className="border-b border-[#c4d7e0] bg-[#e7eff3] px-5 py-[11px] text-[12.5px] text-[#17424f]">{varredura}</div>}
      <div className="flex flex-wrap items-center gap-2 border-b border-linha bg-superficie px-5 py-[10px]">
        <button type="button" className={BTN} disabled title={semEscrita}>+ Adicionar</button>
        <button type="button" className={BTN} disabled title={semEscrita}>Atualizar</button>
        <button type="button" className={BTN_CHEIO} disabled title={semEscrita}>Publicar</button>
        <button type="button" className={BTN} disabled title={semEscrita}>Pausar</button>
        <button type="button" className={BTN} disabled title={semEscrita}>Ativar</button>
        <button type="button" className={BTN} disabled title={semEscrita}>Desvincular</button>
        <button type="button" className={BTN} disabled title={semEscrita}>Excluir</button>
      </div>
      <div className="overflow-x-auto bg-superficie">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={`${TH} w-[38px]`}><span className="inline-block h-[15px] w-[15px] rounded border-[1.5px] border-linha align-middle" /></th>
              <th className={`${TH} w-[92px] !text-center`}>Imagem</th>
              <th className={`${TH} w-[280px]`}>Detalhes</th>
              <th className={`${TH} w-[110px]`}>Status</th>
              <th className={`${TH} w-[100px]`}>Estoque</th>
              <th className={`${TH} w-[190px]`}>Tarifas e custos</th>
              <th className={`${TH} w-[175px]`}>Precificação</th>
              <th className={`${TH} w-[66px] !text-center`}>Proc.</th>
              <th className={`${TH} w-[66px] !text-center`}>Editar</th>
            </tr>
          </thead>
          <tbody>
            {linhas.length === 0 && (
              <tr>
                <td colSpan={9} className={`${TD} py-8 text-center text-[13px] text-suave`}>
                  Nenhum anúncio com o SKU {codigo} nas contas conectadas.
                </td>
              </tr>
            )}
            {linhas.map((a) => {
              const st = STATUS[a.status] ?? [a.status, "border-linha bg-fundo text-suave"];
              const etqs = [
                a.tem_variacoes ? "Com variação" : "Simples",
                a.tipo_anuncio === "gold_pro" ? "Premium" : a.tipo_anuncio === "gold_special" ? "Clássico" : a.tipo_anuncio,
                a.catalogo ? "Catálogo" : null,
                a.logistica === "fulfillment" ? "Full" : a.frete_modo ? a.frete_modo.toUpperCase() : null,
              ].filter(Boolean) as string[];
              return (
                <tr key={a.id}>
                  <td className={TD}><span className="inline-block h-[15px] w-[15px] rounded border-[1.5px] border-linha align-middle" /></td>
                  <td className={`${TD} text-center`}>
                    <div className="flex justify-center"><Foto src={a.foto_url} tamanho={50} /></div>
                    <span className="mt-1 block text-center font-mono text-[10px] text-suave">{a.id}</span>
                    <span
                      className={`mt-[3px] block text-center text-[9.5px] font-bold uppercase tracking-[0.05em] ${
                        a.origem_fotos === "anuncio" ? "text-[#7a3b9a]" : a.origem_fotos === "conta" ? "text-[#1d4466]" : "text-[#a29e94]"
                      }`}
                    >
                      fotos {a.origem_fotos === "anuncio" ? "do anúncio" : a.origem_fotos === "conta" ? "da conta" : "padrão"}
                    </span>
                    {a.vendidos !== null && <span className="mt-1 block text-center font-mono text-[10px] text-suave">Vendas {a.vendidos}</span>}
                  </td>
                  <td className={TD}>
                    <div className="text-[12.5px] leading-[1.3]">
                      {a.permalink ? <a href={a.permalink} target="_blank" rel="noreferrer" className="text-tinta">{a.titulo}</a> : a.titulo}
                    </div>
                    {a.categoria && <div className="mt-[3px] text-[11px] text-suave">{a.categoria}</div>}
                    <div className="mt-1 flex items-center gap-[5px] text-[12px] font-semibold">
                      <span className="rounded-[3px] border border-[#e8d79a] bg-[#fff6d9] px-1 py-[1px] text-[9px] font-bold tracking-[0.06em] text-[#7a5c00]">ML</span>
                      Mercado Livre - {a.conta}
                    </div>
                    <div className="mt-[3px] font-mono text-[11px] text-suave">SKU: {codigo}</div>
                    <div className="mt-[6px] flex flex-wrap gap-1">
                      {etqs.map((e) => (
                        <span key={e} className="rounded border border-linha bg-fundo px-[6px] py-[2px] text-[10px] text-suave">{e}</span>
                      ))}
                    </div>
                  </td>
                  <td className={TD}>
                    <span className={`inline-block whitespace-nowrap rounded-full border px-[9px] py-[3px] text-[10.5px] font-semibold ${st[1]}`}>{st[0]}</span>
                  </td>
                  <td className={TD}>
                    {a.estoque ? (
                      <span className="font-mono text-[12.5px]">{a.estoque}</span>
                    ) : (
                      <span className="text-[12px] font-medium text-critico">Sem estoque</span>
                    )}
                  </td>
                  <td className={TD}>
                    <div className="text-[11.5px] leading-[1.75]">
                      {["Comissão:", "Custo de envio:", "Impostos:", "Custo médio do produto:", "Custo total da venda:"].map((r) => (
                        <div key={r} className="flex justify-between gap-[10px]">
                          <span className="text-suave">{r}</span>
                          <span className="font-semibold">—</span>
                        </div>
                      ))}
                    </div>
                  </td>
                  <td className={TD}>
                    <div className="text-[11.5px] leading-[1.75]">
                      <div className="flex justify-between gap-[10px]">
                        <span className="text-suave">Preço:</span>
                        <span className="whitespace-nowrap font-semibold tabular-nums">{reais(a.preco)}</span>
                      </div>
                    </div>
                  </td>
                  <td className={`${TD} text-center`}>
                    <span className="inline-grid h-[19px] w-[19px] place-items-center rounded-full bg-[#c4c0b6] text-[11px] font-bold text-white">–</span>
                  </td>
                  <td className={`${TD} text-center`}>
                    <button type="button" disabled title={semEscrita} className="rounded-lg border border-linha bg-superficie px-[10px] py-[5px] text-[11.5px] font-medium text-[#a9a69d]">
                      editar
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-[14px] border-t border-linha bg-fundo px-5 py-[9px] text-[12px] text-suave">
        <span className="ml-auto">{linhas.length} {linhas.length === 1 ? "anúncio" : "anúncios"}</span>
      </div>
    </>
  );
}
