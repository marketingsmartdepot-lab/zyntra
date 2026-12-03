"use client";

import { useState } from "react";
import { moeda, numero } from "./graficos";

export type ProdutoDoPainel = {
  chave: string;
  titulo: string | null;
  codigo: string | null;
  foto_url: string | null;
  vendas: number;
  pedidos: number;
  itens: number;
  mapeado: boolean;
};

const MOSTRA = 8;

/** Os 8 primeiros e um "ver todos" — a Lexos mostra a lista inteira numa caixa
    com rolagem; aqui ela abre no lugar, sem rolagem dentro de rolagem. */
export function MaisVendidos({ produtos, veValores }: { produtos: ProdutoDoPainel[]; veValores: boolean }) {
  const [todos, setTodos] = useState(false);
  const linhas = todos ? produtos : produtos.slice(0, MOSTRA);
  const TH = "border-b border-linha px-[10px] py-2 text-left text-[10.5px] font-semibold uppercase tracking-[0.1em] text-suave whitespace-nowrap";
  const TD = "border-b border-linha-suave px-[10px] py-[9px] align-middle";

  return (
    <section className="rounded-[10px] border border-linha bg-superficie px-5 py-4">
      <div className="mb-3 flex flex-wrap items-baseline gap-3">
        <h2 className="m-0 text-[14px] font-bold tracking-[-0.01em]">Produtos mais vendidos</h2>
        <span className="text-[12px] text-suave">{veValores ? "por valor" : "por pedidos"}, no período</span>
        {produtos.length > MOSTRA && (
          <button type="button" onClick={() => setTodos((x) => !x)} className="ml-auto text-[12px] text-suave underline underline-offset-[3px]">
            {todos ? `mostrar só ${MOSTRA}` : `mostrando ${MOSTRA} · ver todos (${produtos.length})`}
          </button>
        )}
      </div>
      {produtos.length === 0 ? (
        <p className="m-0 py-6 text-[13px] text-suave">Nenhum item vendido no período.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr>
                <th className={`${TH} w-[52px]`} />
                <th className={TH}>Produto</th>
                <th className={TH}>SKU</th>
                {veValores && <th className={`${TH} text-right`}>Vendas</th>}
                <th className={`${TH} text-right`}>Pedidos</th>
                <th className={`${TH} text-right`}>Itens</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((p) => (
                <tr key={p.chave}>
                  <td className={TD}>
                    {p.foto_url ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img src={p.foto_url} alt="" width={34} height={34} className="block h-[34px] w-[34px] rounded-md border border-linha object-contain" />
                    ) : (
                      <span className="block h-[34px] w-[34px] rounded-md border border-linha bg-fundo" />
                    )}
                  </td>
                  <td className={`${TD} min-w-[240px]`}>
                    {p.titulo ?? "—"}
                    {!p.mapeado && <span className="mt-[2px] block text-[11px] font-semibold text-critico">anúncio sem SKU</span>}
                  </td>
                  <td className={`${TD} font-mono`}>{p.codigo ?? "—"}</td>
                  {veValores && <td className={`${TD} text-right font-mono tabular-nums`}>{moeda(p.vendas)}</td>}
                  <td className={`${TD} text-right font-mono tabular-nums`}>{numero(p.pedidos)}</td>
                  <td className={`${TD} text-right font-mono tabular-nums`}>{numero(p.itens)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
