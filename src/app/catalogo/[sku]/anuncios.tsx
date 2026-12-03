"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Foto } from "../../estoque/foto";
import { agirEmAnuncios, type ResultadoAnuncio } from "./acoes";
import { EditorAnuncio } from "./editor";
import type { Valor } from "./ficha";
import { BTN, BTN_CHEIO, FAIXA_ATENCAO, FAIXA_CRITICO, TD, TH } from "./estilo";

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

const SUB_STATUS: Record<string, string> = {
  out_of_stock: "sem estoque",
  paused_by_seller: "pausado pelo vendedor",
  waiting_for_patch: "esperando correção",
  picture_download_pending: "baixando fotos",
  warning: "com alerta do ML",
};

type Acao = "pausar" | "ativar" | "excluir" | "atualizar";
const PERGUNTA: Record<Exclude<Acao, "atualizar">, (n: number) => string> = {
  pausar: (n) => `Pausar ${n} ${n === 1 ? "anúncio" : "anúncios"} no Mercado Livre? ${n === 1 ? "Ele sai" : "Eles saem"} do ar até alguém ativar de novo.`,
  ativar: (n) => `Ativar ${n} ${n === 1 ? "anúncio" : "anúncios"} no Mercado Livre? Anúncio sem estoque o ML recusa.`,
  excluir: (n) =>
    `Excluir ${n} ${n === 1 ? "anúncio" : "anúncios"} no Mercado Livre? ${n === 1 ? "Ele é finalizado e sai" : "Eles são finalizados e saem"} do ar; ficam na lista como Finalizado e só voltam republicando.`,
};

const reais = (n: number | null) =>
  n === null ? "—" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * A aba Anúncios: a mesma grade da Lexos, lida da cópia que a varredura faz
 * de todos os anúncios das contas conectadas. Pausar, Ativar, Excluir e
 * Atualizar escrevem no ML nos anúncios marcados, depois de confirmar.
 */
export function Anuncios({
  skuId,
  codigo,
  linhas,
  varredura,
  podeMexer,
  valoresDoProduto,
}: {
  skuId: string;
  codigo: string;
  linhas: LinhaAnuncio[];
  varredura: string | null;
  podeMexer: boolean;
  valoresDoProduto: Record<string, Valor>;
}) {
  const [editando, setEditando] = useState<{ id: string; conta: string } | null>(null);
  const router = useRouter();
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [pergunta, setPergunta] = useState<Exclude<Acao, "atualizar"> | null>(null);
  const [resultados, setResultados] = useState<Map<string, ResultadoAnuncio>>(new Map());
  const [falha, setFalha] = useState<string | null>(null);
  const [resumo, setResumo] = useState<string | null>(null);
  const [trabalhando, iniciar] = useTransition();
  const semEscrita = "Chega junto com a publicação pelo ZYNTRA.";
  const todos = linhas.length > 0 && marcados.size === linhas.length;

  function marcar(id: string) {
    const n = new Set(marcados);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setMarcados(n);
  }

  function rodar(acao: Acao) {
    const ids = acao === "atualizar" && marcados.size === 0 ? linhas.map((l) => l.id) : [...marcados];
    setPergunta(null);
    setFalha(null);
    setResumo(null);
    iniciar(async () => {
      const r = await agirEmAnuncios(skuId, ids.slice(0, 50), acao);
      const geral = r.find((x) => !x.anuncio_id);
      if (geral) {
        setFalha(geral.motivo);
        return;
      }
      setResultados(new Map(r.map((x) => [x.anuncio_id as string, x])));
      const ok = r.filter((x) => x.ok).length;
      setResumo(`${ok} de ${r.length} ${acao === "atualizar" ? "atualizados com o ML" : "feitos no Mercado Livre"}${r.length - ok ? ` · ${r.length - ok} recusados — o motivo está em cada linha` : ""}.`);
      setMarcados(new Set());
      router.refresh();
    });
  }

  return (
    <>
      {varredura && <div className="border-b border-[#c4d7e0] bg-[#e7eff3] px-5 py-[11px] text-[12.5px] text-[#17424f]">{varredura}</div>}
      <div className="flex flex-wrap items-center gap-2 border-b border-linha bg-superficie px-5 py-[10px]">
        <button type="button" className={BTN} disabled title={semEscrita}>+ Adicionar</button>
        <button type="button" className={BTN} disabled={!podeMexer || trabalhando || !linhas.length} onClick={() => rodar("atualizar")} title="Lê de novo no ML os marcados, ou todos se nenhum estiver marcado">
          Atualizar
        </button>
        <button type="button" className={BTN_CHEIO} disabled title={semEscrita}>Publicar</button>
        <button type="button" className={BTN} disabled={!podeMexer || trabalhando || !marcados.size} onClick={() => setPergunta("pausar")}>Pausar</button>
        <button type="button" className={BTN} disabled={!podeMexer || trabalhando || !marcados.size} onClick={() => setPergunta("ativar")}>Ativar</button>
        <button type="button" className={BTN} disabled title={semEscrita}>Desvincular</button>
        <button type="button" className={BTN} disabled={!podeMexer || trabalhando || !marcados.size} onClick={() => setPergunta("excluir")}>Excluir</button>
        <span className="ml-auto text-[11.5px] text-suave">
          {trabalhando ? "Falando com o Mercado Livre…" : marcados.size ? `${marcados.size} marcado${marcados.size === 1 ? "" : "s"}` : ""}
        </span>
      </div>
      {pergunta && (
        <div className={FAIXA_ATENCAO}>
          {PERGUNTA[pergunta](marcados.size)}
          <div className="mt-2 flex gap-2">
            <button type="button" className={`${BTN} ${pergunta === "excluir" ? "!border-critico-linha !text-critico" : ""}`} onClick={() => rodar(pergunta)}>
              Sim, {pergunta}
            </button>
            <button type="button" className={BTN} onClick={() => setPergunta(null)}>Não</button>
          </div>
        </div>
      )}
      {falha && <div className={FAIXA_CRITICO}>{falha}</div>}
      {resumo && <div className="border-b border-ok-linha bg-ok-bg px-5 py-[11px] text-[12.5px] font-semibold text-ok">{resumo}</div>}
      <div className="overflow-x-auto bg-superficie">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={`${TH} w-[38px]`}>
                <input type="checkbox" aria-label="Marcar todos" checked={todos} disabled={!podeMexer || !linhas.length} onChange={() => setMarcados(todos ? new Set() : new Set(linhas.map((l) => l.id)))} className="h-[15px] w-[15px] accent-tinta" />
              </th>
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
                <tr key={a.id} className={marcados.has(a.id) ? "bg-[#fdf9f0]" : ""}>
                  <td className={TD}>
                    <input type="checkbox" aria-label={`Marcar ${a.id}`} checked={marcados.has(a.id)} disabled={!podeMexer} onChange={() => marcar(a.id)} className="h-[15px] w-[15px] accent-tinta" />
                  </td>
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
                    {(a.sub_status ?? []).map((x) => (
                      <span key={x} className="mt-1 block text-[10.5px] text-suave">{SUB_STATUS[x] ?? x}</span>
                    ))}
                    {resultados.get(a.id) && (
                      <span className={`mt-1 block text-[10.5px] font-semibold ${resultados.get(a.id)!.ok ? "text-ok" : "text-critico"}`}>
                        {resultados.get(a.id)!.ok ? (resultados.get(a.id)!.motivo === "ok" ? "feito" : resultados.get(a.id)!.motivo) : `ML recusou: ${resultados.get(a.id)!.motivo}`}
                      </span>
                    )}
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
                    <button
                      type="button"
                      onClick={() => setEditando({ id: a.id, conta: a.conta })}
                      className="rounded-lg border border-linha bg-superficie px-[10px] py-[5px] text-[11.5px] font-medium text-tinta"
                    >
                      editar
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editando && (
        <EditorAnuncio
          skuId={skuId}
          anuncioId={editando.id}
          conta={editando.conta}
          valoresDoProduto={valoresDoProduto}
          podeMexer={podeMexer}
          fechar={() => setEditando(null)}
        />
      )}
      <div className="flex flex-wrap items-center gap-[14px] border-t border-linha bg-fundo px-5 py-[9px] text-[12px] text-suave">
        <span className="ml-auto">{linhas.length} {linhas.length === 1 ? "anúncio" : "anúncios"}</span>
      </div>
    </>
  );
}
